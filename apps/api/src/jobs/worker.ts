import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import { AppError, ERROR_CODES, makeNodeKey } from '@codeatlas/shared';
import { analyzeDirectory } from '@codeatlas/analyzer';
import { buildRepositoryGraph } from '@codeatlas/graph';
import { runRuleEngine } from '@codeatlas/rules';
import {
  buildHybridAiContext,
  createAiProvider,
  NullProvider,
  runHybridAiAnalysis,
  type AiProvider,
  type HybridAiAnalysisResult,
} from '@codeatlas/ai';
import { logger } from '../config/logger.js';
import {
  AnalysisModel,
  EvidenceModel,
  ExecutionFlowModel,
  FileRelationModel,
  FindingModel,
  RecommendationModel,
  ReportModel,
  RepositoryModel,
} from '../models/index.js';
import { getEnv } from '../config/env.js';
import { getGitHubClient } from '../github/client.js';
import { safeExtractTarGz } from '../github/extractor.js';
import { assembleReport } from '../report/assembler.js';
import { updateAnalysisStage } from './queue.js';

let testAiProviderOverride: AiProvider | null = null;
let testOsvLookupOverride:
  (() => Promise<{ performed: boolean; vulnerabilities: []; note?: string }>) | null = null;

export function setWorkerTestOverrides(opts: {
  aiProvider?: AiProvider | null;
  osvLookup?: (() => Promise<{ performed: boolean; vulnerabilities: []; note?: string }>) | null;
}): void {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Test overrides are forbidden in production.');
  }
  if (opts.aiProvider !== undefined) testAiProviderOverride = opts.aiProvider;
  if (opts.osvLookup !== undefined) testOsvLookupOverride = opts.osvLookup;
}

async function insertInBatches<T>(
  model: mongoose.Model<T>,
  docs: Record<string, unknown>[],
  batchSize = 500,
): Promise<void> {
  for (let i = 0; i < docs.length; i += batchSize) {
    const slice = docs.slice(i, i + batchSize);
    if (slice.length > 0) {
      await model.insertMany(slice as never[], { ordered: false });
    }
  }
}

async function ensureNotCancelled(analysisId: mongoose.Types.ObjectId): Promise<void> {
  const doc = await AnalysisModel.findById(analysisId).select('status').lean();
  if (!doc || doc.status === 'cancelled') {
    throw new AppError(ERROR_CODES.STATE_CONFLICT, 'Analysis was cancelled.');
  }
}

export async function executeAnalysisJob(analysisId: mongoose.Types.ObjectId): Promise<void> {
  const env = getEnv();
  const analysis = await AnalysisModel.findById(analysisId);
  if (!analysis) return;

  const repo = await RepositoryModel.findById(analysis.repositoryId).lean();
  if (!repo) {
    throw new AppError(ERROR_CODES.REPO_NOT_FOUND, 'Associated repository record not found.');
  }

  const expiresAt = analysis.expiresAt ?? null;
  const workDir = await fsp.mkdtemp(path.join(os.tmpdir(), `codeatlas-${analysisId.toString()}-`));
  const extractDir = path.join(workDir, 'repo');
  const archiveFile = path.join(workDir, 'archive.tar.gz');

  try {
    // Clear any prior partial outputs before idempotent retry
    await Promise.all([
      FileRelationModel.deleteMany({ analysisId }),
      ExecutionFlowModel.deleteMany({ analysisId }),
      EvidenceModel.deleteMany({ analysisId }),
      FindingModel.deleteMany({ analysisId }),
      ReportModel.deleteMany({ analysisId }),
      RecommendationModel.deleteMany({ analysisId }),
    ]);

    // STAGE 1: retrieve
    await ensureNotCancelled(analysisId);
    await updateAnalysisStage(analysisId, 'retrieve', {
      status: 'running',
      done: 0,
      total: 1,
      message: `Downloading ${repo.fullName}@${analysis.commitSha.slice(0, 8)}`,
    });

    const gh = getGitHubClient();
    const maxBytes = env.MAX_ARCHIVE_MB * 1024 * 1024;
    await gh.downloadTarball(repo.owner, repo.name, analysis.commitSha, archiveFile, maxBytes);
    const extracted = await safeExtractTarGz(archiveFile, extractDir);

    await updateAnalysisStage(analysisId, 'retrieve', {
      status: 'done',
      done: extracted.extractedFiles,
      total: extracted.extractedFiles,
      message: `Extracted ${extracted.extractedFiles} file(s)`,
    });

    if (extracted.extractedFiles === 0) {
      throw new AppError(ERROR_CODES.REPO_EMPTY, 'Repository archive contained no files.');
    }

    // STAGE 2, 3, 4: discover, detect, parse
    await ensureNotCancelled(analysisId);
    await updateAnalysisStage(analysisId, 'discover', {
      status: 'running',
      done: 0,
      total: extracted.extractedFiles,
      message: 'Discovering and filtering source files',
    });

    let lastReported = 0;
    const analyzed = await analyzeDirectory(extractDir, {
      scopePath: analysis.scopePath || undefined,
      maxParsedFiles: env.MAX_PARSED_FILES,
      onFileParsed: (done, total, filePath) => {
        if (done === total || done - lastReported >= 5 || done === 1) {
          lastReported = done;
          void updateAnalysisStage(analysisId, 'parse', {
            status: 'running',
            done,
            total,
            message: `Parsed ${done} of ${total} files (${filePath})`,
          });
        }
      },
    });

    const { discovery, detection, parseResults, fileContents } = analyzed;

    await updateAnalysisStage(analysisId, 'discover', {
      status: 'done',
      done: discovery.coverage.totalFilesDiscovered,
      total: discovery.coverage.totalFilesDiscovered,
      message: `Discovered ${discovery.coverage.totalFilesDiscovered} files (${discovery.files.length} supported for AST)`,
    });

    await updateAnalysisStage(analysisId, 'detect', {
      status: 'done',
      done: Object.keys(detection.languages).length,
      total: Object.keys(detection.languages).length,
      message: `Detected ${detection.frameworks.join(', ') || Object.keys(detection.languages).join(', ') || 'inventory only'}`,
    });

    await updateAnalysisStage(analysisId, 'parse', {
      status: 'done',
      done: discovery.coverage.filesParsed,
      total: discovery.files.length,
      message: `Parsed ${discovery.coverage.filesParsed} of ${discovery.files.length} files (${discovery.coverage.filesFailed} failed)`,
    });

    // STAGE 5: relate (graph build + persist -> Relations tab becomes ready!)
    await ensureNotCancelled(analysisId);
    await updateAnalysisStage(analysisId, 'relate', {
      status: 'running',
      done: 0,
      total: parseResults.length,
      message: 'Building dependency multigraph and detecting cycles',
    });

    const graph = buildRepositoryGraph(parseResults, {
      inventoryFiles: discovery.inventoryFiles,
      directoryTree: discovery.directoryTree,
    });
    discovery.coverage.unresolvedCalls = graph.unresolvedCalls;

    const relationDocs: Record<string, unknown>[] = [
      ...graph.nodes.map((n) => ({
        analysisId,
        kind: 'node',
        key: n.key,
        nodeKind: n.nodeKind,
        name: n.name,
        qualifiedName: n.qualifiedName,
        path: n.path,
        lines: n.lines,
        parentKey: n.parentKey,
        metrics: n.metrics,
        meta: n.meta,
        expiresAt,
      })),
      ...graph.edges.map((e) => ({
        analysisId,
        kind: 'edge',
        key: e.key,
        edgeKind: e.edgeKind,
        from: e.from,
        to: e.to,
        confidence: e.confidence,
        label: e.label,
        count: e.count ?? 1,
        line: e.line,
        expiresAt,
      })),
    ];
    await insertInBatches(FileRelationModel, relationDocs);

    await updateAnalysisStage(analysisId, 'relate', {
      status: 'done',
      done: graph.nodes.length,
      total: graph.nodes.length,
      message: `Indexed ${graph.nodes.length} nodes, ${graph.edges.length} edges, ${graph.cycles.length} cycle(s)`,
    });

    // STAGE 6: flow (persist flows -> Flowchart tab becomes ready!)
    await ensureNotCancelled(analysisId);
    await updateAnalysisStage(analysisId, 'flow', {
      status: 'running',
      done: 0,
      total: graph.flows.length,
      message: 'Storing statically inferred execution flows',
    });

    if (graph.flows.length > 0) {
      await insertInBatches(
        ExecutionFlowModel,
        graph.flows.map((f) => ({
          analysisId,
          entryKey: f.entryKey,
          title: f.title,
          type: f.type,
          pathConfidence: f.pathConfidence,
          nodes: f.nodes,
          edges: f.edges,
          truncated: f.truncated,
          expiresAt,
        })),
      );
    }

    await updateAnalysisStage(analysisId, 'flow', {
      status: 'done',
      done: graph.flows.length,
      total: graph.flows.length,
      message:
        graph.flows.length > 0
          ? `Inferred ${graph.flows.length} execution flow(s)`
          : 'No supported flow patterns detected',
    });

    // STAGE 7: rules & evidence
    await ensureNotCancelled(analysisId);
    await updateAnalysisStage(analysisId, 'rules', {
      status: 'running',
      done: 0,
      total: 16,
      message: 'Running deterministic security, reliability, and maintainability rules',
    });

    const ruleRes = await runRuleEngine({
      parseResults,
      fileContents,
      envFiles: discovery.envFiles,
      readmeFile: discovery.readmeFile,
      dependencies: detection.dependencies,
      expressMajorVersion: detection.expressMajorVersion,
      graph,
      ...(testOsvLookupOverride ? { osvLookup: testOsvLookupOverride } : {}),
    });

    discovery.coverage.rulesRun = ruleRes.rulesRun;

    await insertInBatches(
      EvidenceModel,
      ruleRes.evidence.map((ev) => ({
        analysisId,
        evidenceKey: ev.id,
        type: ev.type,
        path: ev.path,
        startLine: ev.startLine,
        endLine: ev.endLine,
        excerpt: ev.excerpt,
        parserFact: ev.parserFact,
        contentHash: ev.contentHash,
        expiresAt,
      })),
    );

    const findingDocs = ruleRes.findings.map((f) => ({
      analysisId,
      ruleId: f.ruleId,
      fingerprint: f.fingerprint,
      category: f.category,
      severity: f.severity,
      status: f.status,
      confidence: f.status === 'confirmed' ? 'high' : 'medium',
      analysisMethod: 'deterministic_rule' as const,
      title: f.title,
      description: f.description,
      suggestedResolution: f.recommendationTemplate.implementationApproach,
      lineReference: '',
      evidenceIds: f.evidenceIds,
      nodeKeys: f.nodeKeys,
      affectedFiles: f.affectedFiles,
      affectedSymbols: f.affectedSymbols,
      expiresAt,
    }));
    const insertedFindings = findingDocs.length ? await FindingModel.insertMany(findingDocs) : [];
    const findingIdByFp = new Map<string, mongoose.Types.ObjectId>();
    for (const fDoc of insertedFindings) {
      findingIdByFp.set(fDoc.fingerprint, fDoc._id as mongoose.Types.ObjectId);
    }

    await updateAnalysisStage(analysisId, 'rules', {
      status: 'done',
      done: ruleRes.rulesRun,
      total: ruleRes.rulesRun,
      message: `Completed ${ruleRes.rulesRun} rules (${ruleRes.findings.length} finding(s))`,
    });

    // STAGE 8: Hybrid AI Analysis (shared pipeline across Ollama/Qwen locally & Gemini on Render)
    await ensureNotCancelled(analysisId);
    await updateAnalysisStage(analysisId, 'ai', {
      status: 'running',
      done: 0,
      total: 4,
      message: 'Preparing bounded repository context for hybrid AI analysis',
    });

    const aiContext = buildHybridAiContext({
      repository: {
        fullName: repo.fullName,
        description: repo.description ?? '',
        url: repo.url,
        defaultBranch: repo.defaultBranch,
      },
      commitSha: analysis.commitSha,
      languages: detection.languages,
      frameworks: detection.frameworks,
      packageManagers: detection.packageManagers,
      testFrameworks: detection.testFrameworks,
      dependencies: detection.dependencies,
      directoryTree: discovery.directoryTree,
      allManifestPaths: discovery.allManifestPaths,
      ...(discovery.readmeFile ? { readmeFile: discovery.readmeFile } : {}),
      packageManifests: discovery.packageManifests,
      parseResults,
      fileContents,
      graph,
      existingEvidence: ruleRes.evidence,
      findings: ruleRes.findings,
    });

    // Persist retrieved context evidence (CTX-xxxx) so every AI citation is clickable & verifiable
    if (aiContext.contextEvidence.length > 0) {
      await insertInBatches(
        EvidenceModel,
        aiContext.contextEvidence.map((ev) => ({
          analysisId,
          evidenceKey: ev.id,
          type: ev.type,
          path: ev.path,
          startLine: ev.startLine,
          endLine: ev.endLine,
          excerpt: ev.excerpt,
          parserFact: ev.parserFact,
          contentHash: ev.contentHash,
          expiresAt,
        })),
      );
    }

    const aiProvider =
      testAiProviderOverride ??
      createAiProvider({
        provider: env.AI_PROVIDER,
        nodeEnv: env.NODE_ENV,
        geminiApiKey: env.GEMINI_API_KEY,
        googleApiKey: env.GOOGLE_API_KEY,
        apiKey: env.AI_API_KEY,
        geminiModel: env.GEMINI_MODEL,
        model: env.AI_MODEL,
        ollamaBaseUrl: env.OLLAMA_BASE_URL,
        ollamaModel: env.OLLAMA_MODEL,
        maxRpm: env.AI_MAX_RPM,
      });

    let hybridAi: HybridAiAnalysisResult | null = null;
    let aiStatus: 'available' | 'unavailable' | 'partial' = 'unavailable';
    let droppedAiClaims = 0;

    if (aiProvider.name !== 'null') {
      const abortCtrl = new AbortController();
      hybridAi = await runHybridAiAnalysis({
        provider: aiProvider,
        context: aiContext,
        existingFindingTitles: ruleRes.findings.map((f) => f.title),
        signal: abortCtrl.signal,
        onStageProgress: async (done, total, message) => {
          await updateAnalysisStage(analysisId, 'ai', {
            status: 'running',
            done,
            total,
            message,
          });
        },
      });
      aiStatus = hybridAi.status;
      droppedAiClaims = hybridAi.droppedItems;

      if (hybridAi.errors.length > 0) {
        logger.warn(
          {
            analysisId: analysisId.toString(),
            provider: hybridAi.provider,
            model: hybridAi.model,
            stagesCompleted: hybridAi.stagesCompleted,
            errors: hybridAi.errors,
          },
          'Hybrid AI analysis encountered stage error(s)',
        );
      }

      // Persist validated AI-interpreted findings alongside deterministic findings
      if (hybridAi.aiFindings.length > 0) {
        const aiFindingDocs = hybridAi.aiFindings.map((af, idx) => ({
          analysisId,
          ruleId: `AI-${String(idx + 1).padStart(2, '0')}`,
          fingerprint: crypto
            .createHash('sha256')
            .update(`ai:${af.category}:${af.title}:${af.affectedFiles.join(',')}`)
            .digest('hex')
            .slice(0, 32),
          category: af.category,
          severity: af.severity,
          status: af.analysisMethod === 'ai_interpreted' ? 'potential' : 'potential',
          confidence: af.confidence,
          analysisMethod: af.analysisMethod,
          title: af.title,
          description: af.explanation,
          suggestedResolution: af.suggestedResolution,
          lineReference: af.lineReference ?? '',
          evidenceIds: af.evidenceIds,
          nodeKeys: af.affectedFiles.map((fp) => makeNodeKey('file', fp)),
          affectedFiles: af.affectedFiles,
          affectedSymbols: [],
          expiresAt,
        }));
        await insertInBatches(FindingModel, aiFindingDocs);
      }

      await updateAnalysisStage(analysisId, 'ai', {
        status: aiStatus === 'unavailable' ? 'skipped' : 'done',
        done: hybridAi.stagesCompleted,
        total: hybridAi.totalStages,
        message:
          aiStatus === 'unavailable'
            ? `AI provider (${hybridAi.provider}/${hybridAi.model}) failed: ${hybridAi.errors[0] ?? 'unavailable'} — continuing with deterministic results`
            : `Hybrid AI (${hybridAi.provider}/${hybridAi.model}) completed ${hybridAi.stagesCompleted}/${hybridAi.totalStages} stages (${droppedAiClaims} unverified item(s) dropped)`,
      });
    } else {
      const reason =
        aiProvider instanceof NullProvider
          ? aiProvider.unavailableReason
          : 'AI provider is disabled (AI_PROVIDER=null).';
      aiStatus = 'unavailable';
      if (env.AI_PROVIDER !== 'null') {
        logger.warn(
          { analysisId: analysisId.toString(), configuredProvider: env.AI_PROVIDER, reason },
          'Configured AI provider could not be initialized',
        );
      }
      hybridAi = {
        provider: env.AI_PROVIDER,
        model: 'none',
        status: 'unavailable',
        understanding: null,
        assessment: null,
        aiFindings: [],
        codeImprovements: [],
        productFeatures: [],
        droppedItems: 0,
        stagesCompleted: 0,
        totalStages: 4,
        usage: { inputTokens: 0, outputTokens: 0 },
        errors: env.AI_PROVIDER !== 'null' ? [reason] : [],
      };
      await updateAnalysisStage(analysisId, 'ai', {
        status: 'skipped',
        done: 0,
        total: 0,
        message: reason,
      });
    }

    // STAGE 9: assemble report & recommendations (Engineering + Product Features)
    await ensureNotCancelled(analysisId);
    await updateAnalysisStage(analysisId, 'assemble', {
      status: 'running',
      done: 0,
      total: 2,
      message: 'Assembling detailed engineering report and prioritized recommendations',
    });

    const assembled = assembleReport({
      repository: {
        fullName: repo.fullName,
        description: repo.description ?? '',
        url: repo.url,
        defaultBranch: repo.defaultBranch,
      },
      commitSha: analysis.commitSha,
      coverage: discovery.coverage,
      detection,
      directoryTree: discovery.directoryTree,
      parseResults,
      graph,
      findings: ruleRes.findings,
      osvStatus: ruleRes.osvStatus,
      hybridAi,
      droppedAiClaims,
      aiStatus,
    });

    await ReportModel.create({
      analysisId,
      sections: assembled.sections,
      charts: assembled.charts,
      cycles: graph.cycles,
      aiStatus: assembled.aiStatus,
      aiProvider: assembled.aiProvider,
      aiModel: assembled.aiModel,
      aiErrors: assembled.aiErrors,
      droppedAiClaims: assembled.droppedAiClaims,
      expiresAt,
    });

    const now = new Date();
    const deterministicRecDocs = ruleRes.recommendations.map((rec) => ({
      analysisId,
      findingIds: rec.findingFingerprints
        .map((fp) => findingIdByFp.get(fp))
        .filter((id): id is mongoose.Types.ObjectId => Boolean(id)),
      improvementType: 'engineering' as const,
      title: rec.title,
      explanation: rec.explanation,
      problemIdentified: rec.explanation,
      whyItMatters: rec.reason,
      suggestedSolution: rec.implementationApproach,
      reason: rec.reason,
      category: rec.category,
      severity: rec.severity,
      complexity:
        rec.category === 'architecture' || rec.category === 'testing'
          ? ('high' as const)
          : rec.category === 'documentation' || rec.category === 'missing_implementation'
            ? ('low' as const)
            : ('medium' as const),
      confidence: rec.confidence,
      priorityRank: rec.priorityRank,
      evidenceIds: rec.evidenceIds,
      affectedFiles: rec.affectedFiles,
      affectedSymbols: rec.affectedSymbols,
      graphNodeKeys: rec.graphNodeKeys,
      flowNodeIds: rec.flowNodeIds,
      expectedBenefit: rec.expectedBenefit,
      implementationApproach: rec.implementationApproach,
      verificationApproach: rec.verificationApproach,
      productDetails: null,
      source: rec.source,
      state: 'Identified',
      stateHistory: [{ state: 'Identified', at: now, note: 'Detected by static rule engine' }],
      saved: false,
      expiresAt,
    }));

    // Category A (AI-identified engineering improvements)
    const aiEngStartRank = deterministicRecDocs.length + 1;
    const aiEngineeringRecDocs = (hybridAi?.codeImprovements ?? []).map((imp, idx) => ({
      analysisId,
      findingIds: [],
      improvementType: 'engineering' as const,
      title: imp.title,
      explanation: imp.problemIdentified,
      problemIdentified: imp.problemIdentified,
      whyItMatters: imp.whyItMatters,
      suggestedSolution: imp.suggestedSolution,
      reason: imp.whyItMatters,
      category: imp.category,
      severity: imp.severity,
      complexity: imp.complexity,
      confidence: 'medium' as const,
      priorityRank: aiEngStartRank + idx,
      evidenceIds: imp.evidenceIds,
      affectedFiles: imp.affectedFiles,
      affectedSymbols: [],
      graphNodeKeys: imp.affectedFiles.map((fp) => makeNodeKey('file', fp)),
      flowNodeIds: [],
      expectedBenefit: imp.expectedTechnicalBenefit,
      implementationApproach: imp.implementationApproach,
      verificationApproach: imp.verificationApproach,
      productDetails: null,
      source: 'ai_generated' as const,
      state: 'Identified',
      stateHistory: [
        {
          state: 'Identified',
          at: now,
          note: `Proposed by hybrid AI (${hybridAi?.provider}/${hybridAi?.model}) over verified evidence`,
        },
      ],
      saved: false,
      expiresAt,
    }));

    // Category B (Repository-specific Product Feature recommendations)
    const productRecDocs = (hybridAi?.productFeatures ?? []).map((feat, idx) => ({
      analysisId,
      findingIds: [],
      improvementType: 'product_feature' as const,
      title: feat.featureName,
      explanation: feat.proposedFunctionality,
      problemIdentified: feat.problemSolved,
      whyItMatters: feat.relevanceToProject,
      suggestedSolution: feat.proposedFunctionality,
      reason: feat.relevanceToProject,
      category: 'future_enhancement',
      severity: feat.priority,
      complexity: feat.complexity,
      confidence: 'medium' as const,
      priorityRank: idx + 1,
      evidenceIds: feat.evidenceIds,
      affectedFiles: feat.relatedExistingModules,
      affectedSymbols: [],
      graphNodeKeys: feat.relatedExistingModules.map((fp) => makeNodeKey('file', fp)),
      flowNodeIds: [],
      expectedBenefit: feat.expectedBenefit,
      implementationApproach: feat.implementationApproach,
      verificationApproach:
        'Validate proposed feature workflows with unit, integration, and end-to-end acceptance tests before release.',
      productDetails: {
        featureName: feat.featureName,
        relevanceToProject: feat.relevanceToProject,
        problemSolved: feat.problemSolved,
        intendedUsers: feat.intendedUsers,
        expectedBenefit: feat.expectedBenefit,
        proposedFunctionality: feat.proposedFunctionality,
        implementationApproach: feat.implementationApproach,
        backendChanges: feat.backendChanges,
        frontendChanges: feat.frontendChanges,
        databaseChanges: feat.databaseChanges,
        externalIntegrations: feat.externalIntegrations,
        complexity: feat.complexity,
        priority: feat.priority,
        relatedExistingModules: feat.relatedExistingModules,
        isProposedNewFeature: true,
      },
      source: 'ai_generated' as const,
      state: 'Identified',
      stateHistory: [
        {
          state: 'Identified',
          at: now,
          note: `New product capability proposed by hybrid AI (${hybridAi?.provider}/${hybridAi?.model})`,
        },
      ],
      saved: false,
      expiresAt,
    }));

    await insertInBatches(RecommendationModel, [
      ...deterministicRecDocs,
      ...aiEngineeringRecDocs,
      ...productRecDocs,
    ]);

    const isPartial =
      discovery.coverage.filesFailed > 0 ||
      (env.AI_PROVIDER !== 'null' && aiStatus !== 'available') ||
      discovery.coverage.isPartialScope;
    const finalStatus = isPartial ? 'partial' : 'succeeded';

    await AnalysisModel.updateOne(
      { _id: analysisId },
      {
        $set: {
          status: finalStatus,
          coverage: discovery.coverage,
          detectedTech: detection,
          manifestPaths: discovery.allManifestPaths.slice(0, 5000),
          limitations: assembled.limitations,
          leaseUntil: null,
          error: null,
        },
      },
    );

    await updateAnalysisStage(
      analysisId,
      'assemble',
      {
        status: 'done',
        done: 2,
        total: 2,
        message: `Analysis complete (${finalStatus})`,
      },
      finalStatus,
    );
  } finally {
    // PRD Section 18: Always delete temporary files when job ends, including on failure
    await fsp.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}
