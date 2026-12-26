import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import { AppError, ERROR_CODES } from '@codeatlas/shared';
import { analyzeDirectory } from '@codeatlas/analyzer';
import { buildRepositoryGraph } from '@codeatlas/graph';
import { runRuleEngine } from '@codeatlas/rules';
import {
  createAiProvider,
  ExecutiveSummaryAiSchema,
  FinalAssessmentAiSchema,
  SYSTEM_BASE_PROMPT,
  validateClaims,
  type AiProvider,
  type ExecutiveSummaryAiOutput,
  type FinalAssessmentAiOutput,
} from '@codeatlas/ai';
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

    const graph = buildRepositoryGraph(parseResults);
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
      title: f.title,
      description: f.description,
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

    // STAGE 8: AI explanation + strict validation
    await ensureNotCancelled(analysisId);
    await updateAnalysisStage(analysisId, 'ai', {
      status: 'running',
      done: 0,
      total: 2,
      message: 'Generating evidence-cited AI explanations',
    });

    const aiProvider =
      testAiProviderOverride ??
      createAiProvider({
        provider: env.AI_PROVIDER,
        apiKey: env.AI_API_KEY,
        model: env.AI_MODEL,
        maxRpm: env.AI_MAX_RPM,
      });

    let aiSummary: ExecutiveSummaryAiOutput | null = null;
    let aiAssessment: FinalAssessmentAiOutput | null = null;
    let aiStatus: 'available' | 'unavailable' | 'partial' = 'unavailable';
    let droppedAiClaims = 0;

    // Ensure at least one metadata evidence item exists for AI summary citations
    const suppliedEvidence = ruleRes.evidence.slice(0, 60);
    const fileLineCounts = new Map<string, number>();
    for (const pr of parseResults) fileLineCounts.set(pr.path, pr.lineCount);
    const symbolNames = new Set(parseResults.flatMap((pr) => pr.symbols.map((s) => s.name)));

    if (aiProvider.name !== 'null' && suppliedEvidence.length > 0) {
      const abortCtrl = new AbortController();
      const manifest = {
        suppliedEvidenceIds: new Set(suppliedEvidence.map((e) => e.id)),
        fileLineCounts,
        symbolNames,
      };

      try {
        const sumRes = await aiProvider.generateStructured({
          task: 'executive_summary',
          system: SYSTEM_BASE_PROMPT,
          data: {
            repository: repo.fullName,
            languages: detection.languages,
            frameworks: detection.frameworks,
            coverage: discovery.coverage,
            evidence: suppliedEvidence.map((e) => ({
              id: e.id,
              path: e.path,
              lines: `${e.startLine}-${e.endLine}`,
              excerpt: e.excerpt.slice(0, 300),
            })),
          },
          schema: ExecutiveSummaryAiSchema,
          maxOutputTokens: 1200,
          signal: abortCtrl.signal,
        });

        const vPurpose = validateClaims(sumRes.output.purposeClaims, manifest);
        const vArch = validateClaims(sumRes.output.architectureClaims, manifest);
        const vStrength = validateClaims(sumRes.output.strengthClaims, manifest);
        const vConcern = validateClaims(sumRes.output.concernClaims, manifest);
        const vOverall = validateClaims([sumRes.output.overallAssessment], manifest);
        droppedAiClaims +=
          vPurpose.droppedCount +
          vArch.droppedCount +
          vStrength.droppedCount +
          vConcern.droppedCount +
          vOverall.droppedCount;

        if (vOverall.validClaims[0]) {
          aiSummary = {
            purposeClaims: vPurpose.validClaims,
            architectureClaims: vArch.validClaims,
            strengthClaims: vStrength.validClaims,
            concernClaims: vConcern.validClaims,
            overallAssessment: vOverall.validClaims[0],
          };
        }

        await updateAnalysisStage(analysisId, 'ai', {
          status: 'running',
          done: 1,
          total: 2,
          message: 'Validated executive summary claims; generating final assessment',
        });

        const assessRes = await aiProvider.generateStructured({
          task: 'final_assessment',
          system: SYSTEM_BASE_PROMPT,
          data: {
            findingsSummary: ruleRes.findings.slice(0, 30).map((f) => ({
              ruleId: f.ruleId,
              severity: f.severity,
              title: f.title,
              evidenceIds: f.evidenceIds,
            })),
            evidenceIds: Array.from(manifest.suppliedEvidenceIds),
          },
          schema: FinalAssessmentAiSchema,
          maxOutputTokens: 1000,
          signal: abortCtrl.signal,
        });

        const vStr = validateClaims(assessRes.output.strengths, manifest);
        const vWeak = validateClaims(assessRes.output.weaknesses, manifest);
        const vRoad = validateClaims(assessRes.output.roadmap, manifest);
        droppedAiClaims += vStr.droppedCount + vWeak.droppedCount + vRoad.droppedCount;
        aiAssessment = {
          strengths: vStr.validClaims,
          weaknesses: vWeak.validClaims,
          roadmap: vRoad.validClaims,
        };
        aiStatus = aiSummary && aiAssessment ? 'available' : 'partial';

        await updateAnalysisStage(analysisId, 'ai', {
          status: 'done',
          done: 2,
          total: 2,
          message: `AI explanations validated (${droppedAiClaims} unverified claim(s) dropped)`,
        });
      } catch {
        aiStatus = 'unavailable';
        await updateAnalysisStage(analysisId, 'ai', {
          status: 'skipped',
          done: 0,
          total: 2,
          message: 'AI explanation unavailable — continuing with deterministic results',
        });
      }
    } else {
      aiStatus = 'unavailable';
      await updateAnalysisStage(analysisId, 'ai', {
        status: 'skipped',
        done: 0,
        total: 0,
        message: 'AI provider disabled or no evidence to summarize',
      });
    }

    // STAGE 9: assemble report & recommendations
    await ensureNotCancelled(analysisId);
    await updateAnalysisStage(analysisId, 'assemble', {
      status: 'running',
      done: 0,
      total: 2,
      message: 'Assembling report and prioritized recommendations',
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
      aiSummary,
      aiAssessment,
      droppedAiClaims,
      aiStatus,
    });

    await ReportModel.create({
      analysisId,
      sections: assembled.sections,
      charts: assembled.charts,
      cycles: graph.cycles,
      aiStatus: assembled.aiStatus,
      droppedAiClaims: assembled.droppedAiClaims,
      expiresAt,
    });

    const now = new Date();
    await insertInBatches(
      RecommendationModel,
      ruleRes.recommendations.map((rec) => ({
        analysisId,
        findingIds: rec.findingFingerprints
          .map((fp) => findingIdByFp.get(fp))
          .filter((id): id is mongoose.Types.ObjectId => Boolean(id)),
        title: rec.title,
        explanation: rec.explanation,
        reason: rec.reason,
        category: rec.category,
        severity: rec.severity,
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
        source: rec.source,
        state: 'Identified',
        stateHistory: [{ state: 'Identified', at: now, note: 'Detected by static rule engine' }],
        saved: false,
        expiresAt,
      })),
    );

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
