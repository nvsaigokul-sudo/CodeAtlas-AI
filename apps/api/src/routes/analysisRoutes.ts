import { Router } from 'express';
import mongoose from 'mongoose';
import {
  ANALYZER_VERSION,
  AppError,
  CreateAnalysisRequestSchema,
  ERROR_CODES,
  normalizeScopePath,
  parseGitHubRepoUrl,
  redactSecrets,
  RepoPreviewRequestSchema,
  type Confidence,
  type EdgeKind,
} from '@codeatlas/shared';
import {
  aggregateGraphView,
  computeImpact,
  type DependencyCycle,
  type GraphEdge,
  type GraphNode,
} from '@codeatlas/graph';
import {
  AnalysisHistoryModel,
  AnalysisModel,
  EvidenceModel,
  ExecutionFlowModel,
  FileRelationModel,
  FindingModel,
  RecommendationModel,
  ReportModel,
  RepositoryModel,
  JobsUsageModel,
} from '../models/index.js';
import {
  getOwnerFromSession,
  requireAnalysisOwnership,
  requireSession,
} from '../middleware/session.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { getGitHubClient } from '../github/client.js';
import { getEnv } from '../config/env.js';
import {
  analysisEvents,
  checkStorageCapacity,
  claimAndRunNextJob,
  createInitialStages,
} from '../jobs/queue.js';
import { createAiProvider } from '@codeatlas/ai';
import { generateReportPdfBuffer } from '../report/pdfGenerator.js';
import type { ReportCharts, ReportSection } from '../report/assembler.js';

const pdfRateLimiter = createRateLimiter({
  windowMs: 60 * 60 * 1000,
  max: process.env.NODE_ENV === 'test' ? 100 : 5,
  keyFn: (req) => `pdf:${req.sessionData?.id.toString() ?? req.ip}`,
  message: 'PDF export limit reached (5 per hour). Please try again later.',
});

async function enforceDailyQuota(subjectKey: string, limit: number): Promise<void> {
  const day = new Date().toISOString().slice(0, 10);
  const usage = await JobsUsageModel.findOneAndUpdate(
    { subjectKey, day },
    { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date(Date.now() + 2 * 86400_000) } },
    { upsert: true, returnDocument: 'after' },
  );
  if (usage.count > limit) {
    throw new AppError(
      ERROR_CODES.QUOTA_EXCEEDED,
      `Daily analysis limit (${limit}/day) reached for your account or session.`,
    );
  }
}

async function cloneCachedAnalysis(
  sourceAnalysisId: mongoose.Types.ObjectId,
  newAnalysisId: mongoose.Types.ObjectId,
  expiresAt: Date | null,
): Promise<void> {
  const [relations, flows, evidence, findings, report, recs] = await Promise.all([
    FileRelationModel.find({ analysisId: sourceAnalysisId }).lean(),
    ExecutionFlowModel.find({ analysisId: sourceAnalysisId }).lean(),
    EvidenceModel.find({ analysisId: sourceAnalysisId }).lean(),
    FindingModel.find({ analysisId: sourceAnalysisId }).lean(),
    ReportModel.findOne({ analysisId: sourceAnalysisId }).lean(),
    RecommendationModel.find({ analysisId: sourceAnalysisId }).lean(),
  ]);

  const stripMeta = <T extends Record<string, unknown>>(doc: T) => {
    const copy = { ...doc };
    delete copy._id;
    delete copy.__v;
    delete copy.createdAt;
    delete copy.updatedAt;
    return { ...copy, analysisId: newAnalysisId, expiresAt };
  };

  if (relations.length) {
    await FileRelationModel.insertMany(
      relations.map((d) => stripMeta(d as unknown as Record<string, unknown>)),
    );
  }
  if (flows.length) {
    await ExecutionFlowModel.insertMany(
      flows.map((d) => stripMeta(d as unknown as Record<string, unknown>)),
    );
  }
  if (evidence.length) {
    await EvidenceModel.insertMany(
      evidence.map((d) => stripMeta(d as unknown as Record<string, unknown>)),
    );
  }

  const oldToNewFinding = new Map<string, mongoose.Types.ObjectId>();
  if (findings.length) {
    const inserted = await FindingModel.insertMany(
      findings.map((d) => stripMeta(d as unknown as Record<string, unknown>)),
    );
    for (let i = 0; i < findings.length; i++) {
      oldToNewFinding.set(String(findings[i]!._id), inserted[i]!._id as mongoose.Types.ObjectId);
    }
  }

  if (report) {
    await ReportModel.create(stripMeta(report as unknown as Record<string, unknown>));
  }

  if (recs.length) {
    await RecommendationModel.insertMany(
      recs.map((r) => {
        const cleaned = stripMeta(r as unknown as Record<string, unknown>);
        return {
          ...cleaned,
          findingIds: ((r.findingIds as mongoose.Types.ObjectId[]) ?? [])
            .map((id) => oldToNewFinding.get(String(id)))
            .filter(Boolean),
          state: 'Identified',
          stateHistory: [
            { state: 'Identified', at: new Date(), note: 'Cloned from cached analysis' },
          ],
          saved: false,
        };
      }),
    );
  }
}

export function createAnalysisRouter(): Router {
  const router = Router();

  // GET /ai/health — explicit non-secret AI provider health check (dev/test or authenticated user only, never exposes secrets)
  router.get('/ai/health', async (req, res, next) => {
    try {
      const env = getEnv();
      if (env.NODE_ENV === 'production' && (!req.sessionData || req.sessionData.isGuest)) {
        throw new AppError(ERROR_CODES.AUTH_REQUIRED, 'Authentication required.');
      }
      const provider = createAiProvider({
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
      const status = provider.checkHealth
        ? await provider.checkHealth()
        : {
            provider: provider.name,
            model: provider.modelName,
            available: provider.name !== 'null',
            checkedAt: new Date().toISOString(),
          };
      res.json({
        configuredProvider: env.AI_PROVIDER,
        ...status,
      });
    } catch (err) {
      next(err);
    }
  });

  // POST /repositories/preview
  router.post('/repositories/preview', requireSession, async (req, res, next) => {
    try {
      const { url } = RepoPreviewRequestSchema.parse(req.body);
      const parsed = parseGitHubRepoUrl(url);
      const meta = await getGitHubClient().fetchRepoMetadata(parsed);
      res.json({
        fullName: meta.fullName,
        description: meta.description,
        defaultBranch: meta.defaultBranch,
        commitSha: meta.commitSha,
        sizeKb: meta.sizeKb,
        languages: meta.languages,
        withinLimits: meta.withinLimits,
      });
    } catch (err) {
      next(err);
    }
  });

  // GET /repositories/:id
  router.get('/repositories/:id', requireSession, async (req, res, next) => {
    try {
      const repoId = String(req.params.id);
      if (!mongoose.Types.ObjectId.isValid(repoId)) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Repository not found.');
      }
      const owner = getOwnerFromSession(req.sessionData!);
      const ownedAnalysis = await AnalysisModel.findOne({
        repositoryId: repoId,
        'owner.type': owner.type,
        'owner.id': owner.id,
      }).lean();
      if (!ownedAnalysis) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Repository not found.');
      }
      const repo = await RepositoryModel.findById(repoId).lean();
      if (!repo) throw new AppError(ERROR_CODES.NOT_FOUND, 'Repository not found.');
      res.json(repo);
    } catch (err) {
      next(err);
    }
  });

  // POST /analyses
  router.post('/analyses', requireSession, async (req, res, next) => {
    try {
      const body = CreateAnalysisRequestSchema.parse(req.body);
      const parsed = parseGitHubRepoUrl(body.url);
      const scopePath = normalizeScopePath(body.scopePath);
      const idempotencyKey =
        typeof req.headers['idempotency-key'] === 'string'
          ? req.headers['idempotency-key'].slice(0, 128)
          : null;

      const sess = req.sessionData!;
      const owner = getOwnerFromSession(sess);

      // Idempotency check
      if (idempotencyKey) {
        const existingIdem = await AnalysisModel.findOne({
          'owner.type': owner.type,
          'owner.id': owner.id,
          idempotencyKey,
        }).lean();
        if (existingIdem) {
          res.status(202).json({
            id: existingIdem._id.toString(),
            status: existingIdem.status,
            reused: false,
          });
          return;
        }
      }

      // Capacity guard (PRD Section 15: reject above 85% of storage budget)
      const cap = await checkStorageCapacity();
      if (!cap.ok) {
        throw new AppError(
          ERROR_CODES.CAPACITY_REACHED,
          `Database storage budget reached (${cap.usedMb}/${cap.budgetMb} MB). Try again later.`,
        );
      }

      // Daily quotas (PRD 7.1 & AU-02: unverified users get guest limits)
      const env = getEnv();
      const isVerifiedUser = !sess.isGuest && Boolean(sess.user?.emailVerified);
      const limit = isVerifiedUser ? env.REGISTERED_DAILY_LIMIT : env.GUEST_DAILY_LIMIT;
      await enforceDailyQuota(`${owner.type}:${owner.id.toString()}`, limit);
      if (sess.isGuest && req.ip) {
        await enforceDailyQuota(`guest-ip:${req.ip}`, env.GUEST_DAILY_LIMIT * 2);
      }

      const meta = await getGitHubClient().fetchRepoMetadata(parsed, body.ref);
      if (!meta.withinLimits && !scopePath) {
        throw new AppError(
          ERROR_CODES.REPO_TOO_LARGE,
          `Repository size (${meta.sizeKb} KB) exceeds default limits. Provide a subdirectory scopePath to run a partial analysis.`,
        );
      }

      const repoDoc = await RepositoryModel.findOneAndUpdate(
        { githubId: meta.githubId },
        {
          $set: {
            owner: meta.owner,
            name: meta.name,
            fullName: meta.fullName,
            url: meta.url,
            description: meta.description,
            defaultBranch: meta.defaultBranch,
            sizeKb: meta.sizeKb,
            languages: meta.languages,
          },
        },
        { upsert: true, returnDocument: 'after' },
      );

      const expiresAt = sess.isGuest ? sess.expiresAt : null;

      // FR-05: Reuse cached completed analysis for same repo + commitSha + analyzerVersion + scopePath
      // Do NOT reuse an aiStatus='unavailable' cache once an AI provider (Gemini/Ollama) is configured!
      const cachedCandidates = await AnalysisModel.find({
        repositoryId: repoDoc._id,
        commitSha: meta.commitSha,
        analyzerVersion: ANALYZER_VERSION,
        scopePath,
        status: mongoose.trusted({ $in: ['succeeded', 'partial'] }),
      })
        .sort({ createdAt: -1 })
        .limit(5)
        .lean();

      let cached: (typeof cachedCandidates)[number] | null = null;
      const aiEnabled = env.AI_PROVIDER !== 'null';
      for (const cand of cachedCandidates) {
        if (!aiEnabled) {
          cached = cand;
          break;
        }
        const candReport = await ReportModel.findOne({ analysisId: cand._id })
          .select('aiStatus')
          .lean();
        if (candReport && candReport.aiStatus === 'available') {
          cached = cand;
          break;
        }
      }

      if (cached) {
        const cloned = await AnalysisModel.create({
          owner,
          repositoryId: repoDoc._id,
          commitSha: meta.commitSha,
          analyzerVersion: ANALYZER_VERSION,
          scopePath,
          status: cached.status,
          stages: cached.stages,
          coverage: cached.coverage,
          detectedTech: cached.detectedTech,
          manifestPaths: cached.manifestPaths,
          limitations: cached.limitations,
          idempotencyKey,
          expiresAt,
        });

        await cloneCachedAnalysis(
          cached._id as mongoose.Types.ObjectId,
          cloned._id as mongoose.Types.ObjectId,
          expiresAt,
        );

        if (owner.type === 'user') {
          await AnalysisHistoryModel.create({
            userId: owner.id,
            analysisId: cloned._id,
            title: meta.fullName,
            repoFullName: meta.fullName,
            searchText: meta.fullName.toLowerCase(),
          });
        }

        res.status(202).json({
          id: cloned._id.toString(),
          status: cloned.status,
          reused: true,
        });
        return;
      }

      const analysis = await AnalysisModel.create({
        owner,
        repositoryId: repoDoc._id,
        commitSha: meta.commitSha,
        analyzerVersion: ANALYZER_VERSION,
        scopePath,
        status: 'queued',
        stages: createInitialStages(),
        idempotencyKey,
        expiresAt,
      });

      if (owner.type === 'user') {
        await AnalysisHistoryModel.create({
          userId: owner.id,
          analysisId: analysis._id,
          title: meta.fullName,
          repoFullName: meta.fullName,
          searchText: meta.fullName.toLowerCase(),
        });
      }

      // Trigger immediate in-process pickup without blocking HTTP 202 response (in tests, worker is invoked deterministically)
      if (env.NODE_ENV !== 'test') {
        setImmediate(() => {
          claimAndRunNextJob().catch(() => {});
        });
      }

      res.status(202).json({
        id: analysis._id.toString(),
        status: analysis.status,
        reused: false,
      });
    } catch (err) {
      next(err);
    }
  });

  // GET /analyses/:id
  router.get('/analyses/:id', requireSession, async (req, res, next) => {
    try {
      const analysis = await requireAnalysisOwnership(String(req.params.id), req.sessionData);
      const repo = await RepositoryModel.findById(analysis.repositoryId).lean();
      res.json({
        id: analysis._id.toString(),
        repository: repo
          ? {
              id: repo._id.toString(),
              owner: repo.owner,
              name: repo.name,
              fullName: repo.fullName,
              url: repo.url,
              description: repo.description,
              defaultBranch: repo.defaultBranch,
              sizeKb: repo.sizeKb,
              languages: repo.languages,
            }
          : null,
        commitSha: analysis.commitSha,
        analyzerVersion: analysis.analyzerVersion,
        scopePath: analysis.scopePath,
        status: analysis.status,
        stages: analysis.stages,
        coverage: analysis.coverage,
        detectedTech: analysis.detectedTech,
        limitations: analysis.limitations,
        error: analysis.error,
        createdAt: analysis.createdAt,
        expiresAt: analysis.expiresAt,
      });
    } catch (err) {
      next(err);
    }
  });

  // GET /analyses/:id/events (SSE)
  router.get('/analyses/:id/events', requireSession, async (req, res, next) => {
    try {
      const analysis = await requireAnalysisOwnership(String(req.params.id), req.sessionData);
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      // Replay current stage snapshot from DB on connect/reconnect
      let seq = 0;
      for (const s of analysis.stages) {
        seq++;
        res.write(
          `id: ${seq}\nevent: progress\ndata: ${JSON.stringify({
            stage: s.stage,
            status: s.status,
            done: s.done,
            total: s.total,
            message: s.message,
            seq,
            analysisStatus: analysis.status,
          })}\n\n`,
        );
      }

      if (['succeeded', 'partial', 'failed', 'cancelled'].includes(analysis.status)) {
        res.write(`event: complete\ndata: ${JSON.stringify({ status: analysis.status })}\n\n`);
        res.end();
        return;
      }

      const unsubscribe = analysisEvents.subscribe(analysis._id.toString(), (evt) => {
        if (res.writableEnded) return;
        res.write(`id: ${evt.seq}\nevent: progress\ndata: ${JSON.stringify(evt)}\n\n`);
        if (
          evt.analysisStatus &&
          ['succeeded', 'partial', 'failed', 'cancelled'].includes(evt.analysisStatus)
        ) {
          res.write(`event: complete\ndata: ${JSON.stringify({ status: evt.analysisStatus })}\n\n`);
          clearInterval(keepAlive);
          unsubscribe();
          res.end();
        }
      });

      const keepAlive = setInterval(() => {
        if (res.writableEnded) {
          clearInterval(keepAlive);
          return;
        }
        res.write(': keepalive\n\n');
      }, 15_000);

      req.on('close', () => {
        clearInterval(keepAlive);
        unsubscribe();
      });
    } catch (err) {
      next(err);
    }
  });

  // POST /analyses/:id/retry
  router.post('/analyses/:id/retry', requireSession, async (req, res, next) => {
    try {
      const analysis = await requireAnalysisOwnership(String(req.params.id), req.sessionData);
      if (analysis.status !== 'failed' && analysis.status !== 'partial') {
        throw new AppError(
          ERROR_CODES.STATE_CONFLICT,
          `Only failed or partial analyses can be retried (current: ${analysis.status}).`,
        );
      }

      await AnalysisModel.updateOne(
        { _id: analysis._id },
        {
          $set: {
            status: 'queued',
            stages: createInitialStages(),
            attempts: 0,
            nextAttemptAt: new Date(),
            leaseUntil: null,
            error: null,
          },
        },
      );

      setImmediate(() => {
        void claimAndRunNextJob();
      });

      res.status(202).json({ id: analysis._id.toString(), status: 'queued' });
    } catch (err) {
      next(err);
    }
  });

  // POST /analyses/:id/cancel
  router.post('/analyses/:id/cancel', requireSession, async (req, res, next) => {
    try {
      const analysis = await requireAnalysisOwnership(String(req.params.id), req.sessionData);
      if (analysis.status !== 'queued' && analysis.status !== 'running') {
        throw new AppError(
          ERROR_CODES.STATE_CONFLICT,
          `Only queued or running analyses can be cancelled (current: ${analysis.status}).`,
        );
      }
      await AnalysisModel.updateOne(
        { _id: analysis._id },
        { $set: { status: 'cancelled', leaseUntil: null } },
      );
      analysisEvents.emitProgress(analysis._id.toString(), {
        stage: 'assemble',
        status: 'failed',
        done: 0,
        total: 0,
        message: 'Cancelled by user',
        analysisStatus: 'cancelled',
      });
      res.status(202).json({ id: analysis._id.toString(), status: 'cancelled' });
    } catch (err) {
      next(err);
    }
  });

  // GET /analyses/:id/report
  router.get('/analyses/:id/report', requireSession, async (req, res, next) => {
    try {
      const analysis = await requireAnalysisOwnership(String(req.params.id), req.sessionData);
      const report = await ReportModel.findOne({ analysisId: analysis._id }).lean();
      if (!report) {
        throw new AppError(ERROR_CODES.NOT_READY, 'Report is not ready yet.');
      }
      const sectionFilter = typeof req.query.section === 'string' ? req.query.section : null;
      const sections = sectionFilter
        ? (report.sections as ReportSection[]).filter((s) => s.key === sectionFilter)
        : report.sections;

      const findings = await FindingModel.find({ analysisId: analysis._id }).lean();
      res.setHeader(
        'ETag',
        `"report-${analysis._id.toString()}-${analysis.commitSha.slice(0, 8)}"`,
      );
      res.json({
        sections,
        charts: report.charts,
        coverage: analysis.coverage,
        limitations: analysis.limitations,
        aiStatus: report.aiStatus,
        aiProvider: (report as { aiProvider?: string }).aiProvider ?? 'null',
        aiModel: (report as { aiModel?: string }).aiModel ?? 'none',
        aiErrors: (report as { aiErrors?: string[] }).aiErrors ?? [],
        droppedAiClaims: report.droppedAiClaims,
        findings: findings.map((f) => ({
          id: f._id.toString(),
          ruleId: f.ruleId,
          category: f.category,
          severity: f.severity,
          status: f.status,
          confidence:
            (f as { confidence?: string }).confidence ??
            (f.status === 'confirmed' ? 'high' : 'medium'),
          analysisMethod: (f as { analysisMethod?: string }).analysisMethod ?? 'deterministic_rule',
          title: f.title,
          description: f.description,
          suggestedResolution: (f as { suggestedResolution?: string }).suggestedResolution ?? '',
          lineReference: (f as { lineReference?: string }).lineReference ?? '',
          evidenceIds: f.evidenceIds,
          nodeKeys: f.nodeKeys,
          affectedFiles: f.affectedFiles,
          affectedSymbols: f.affectedSymbols,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  // GET /analyses/:id/report.pdf (P0)
  router.get('/analyses/:id/report.pdf', requireSession, pdfRateLimiter, async (req, res, next) => {
    try {
      const analysis = await requireAnalysisOwnership(String(req.params.id), req.sessionData);
      const [report, repo, findings, recommendations] = await Promise.all([
        ReportModel.findOne({ analysisId: analysis._id }).lean(),
        RepositoryModel.findById(analysis.repositoryId).lean(),
        FindingModel.find({ analysisId: analysis._id }).lean(),
        RecommendationModel.find({ analysisId: analysis._id }).sort({ priorityRank: 1 }).lean(),
      ]);

      if (!report || !repo) {
        throw new AppError(ERROR_CODES.NOT_READY, 'Report is not ready for PDF export.');
      }

      const pdfBuffer = await generateReportPdfBuffer({
        repoFullName: repo.fullName,
        repoUrl: repo.url,
        branch: repo.defaultBranch,
        commitSha: analysis.commitSha,
        analyzedAt: new Date(analysis.createdAt).toISOString(),
        aiStatus: report.aiStatus,
        aiProvider: (report as { aiProvider?: string }).aiProvider ?? 'null',
        aiModel: (report as { aiModel?: string }).aiModel ?? 'none',
        coverage: analysis.coverage as never,
        sections: report.sections as ReportSection[],
        charts: report.charts as ReportCharts,
        findings: findings.map((f) => ({
          ruleId: f.ruleId,
          severity: f.severity,
          status: f.status,
          analysisMethod: (f as { analysisMethod?: string }).analysisMethod ?? 'deterministic_rule',
          title: f.title,
          affectedFiles: f.affectedFiles,
          evidenceIds: f.evidenceIds,
        })),
        recommendations: recommendations.map((r) => ({
          improvementType:
            (r as { improvementType?: 'engineering' | 'product_feature' }).improvementType ??
            'engineering',
          priorityRank: r.priorityRank,
          severity: r.severity,
          complexity: (r as { complexity?: string }).complexity ?? 'medium',
          source: (r as { source?: string }).source ?? 'deterministic',
          title: r.title,
          explanation: r.explanation,
          problemIdentified: (r as { problemIdentified?: string }).problemIdentified ?? '',
          suggestedSolution: (r as { suggestedSolution?: string }).suggestedSolution ?? '',
          implementationApproach: r.implementationApproach,
          expectedBenefit: r.expectedBenefit,
          affectedFiles: r.affectedFiles,
          productDetails: (r as { productDetails?: Record<string, unknown> | null })
            .productDetails as never,
        })),
      });

      const safeFile = `${repo.owner}-${repo.name}-${analysis.commitSha.slice(0, 8)}.pdf`.replace(
        /[^A-Za-z0-9._-]/g,
        '_',
      );
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${safeFile}"`);
      res.send(pdfBuffer);
    } catch (err) {
      next(err);
    }
  });

  // GET /analyses/:id/flows
  router.get('/analyses/:id/flows', requireSession, async (req, res, next) => {
    try {
      const analysis = await requireAnalysisOwnership(String(req.params.id), req.sessionData);
      const flowStage = analysis.stages.find((s) => s.stage === 'flow');
      if (!flowStage || (flowStage.status !== 'done' && analysis.status === 'running')) {
        throw new AppError(ERROR_CODES.NOT_READY, 'Execution flows are not ready yet.');
      }
      const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 50)));
      const flows = await ExecutionFlowModel.find({ analysisId: analysis._id }).limit(limit).lean();

      res.json({
        items: flows.map((f) => ({
          id: f._id.toString(),
          entryKey: f.entryKey,
          title: f.title,
          type: f.type,
          pathConfidence: f.pathConfidence,
          nodeCount: (f.nodes as unknown[]).length,
          truncated: f.truncated,
        })),
        nextCursor: null,
      });
    } catch (err) {
      next(err);
    }
  });

  // GET /analyses/:id/flows/:flowId
  router.get('/analyses/:id/flows/:flowId', requireSession, async (req, res, next) => {
    try {
      const analysis = await requireAnalysisOwnership(String(req.params.id), req.sessionData);
      const flowId = String(req.params.flowId);
      if (!mongoose.Types.ObjectId.isValid(flowId)) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Flow not found.');
      }
      const flow = await ExecutionFlowModel.findOne({
        _id: flowId,
        analysisId: analysis._id,
      }).lean();
      if (!flow) throw new AppError(ERROR_CODES.NOT_FOUND, 'Flow not found.');

      const maxVisible = 60;
      const allNodes = flow.nodes as Array<{ id: string; [k: string]: unknown }>;
      const nodes = allNodes.slice(0, maxVisible);
      const visibleIds = new Set(nodes.map((n) => n.id));
      const edges = (flow.edges as Array<{ from: string; to: string }>).filter(
        (e) => visibleIds.has(e.from) && visibleIds.has(e.to),
      );

      res.json({
        id: flow._id.toString(),
        entryKey: flow.entryKey,
        title: flow.title,
        type: flow.type,
        pathConfidence: flow.pathConfidence,
        nodes,
        edges,
        truncated: flow.truncated || allNodes.length > maxVisible,
        banner: 'Statically inferred. Not runtime verified.',
      });
    } catch (err) {
      next(err);
    }
  });

  // GET /analyses/:id/relations
  router.get('/analyses/:id/relations', requireSession, async (req, res, next) => {
    try {
      const analysis = await requireAnalysisOwnership(String(req.params.id), req.sessionData);
      const relateStage = analysis.stages.find((s) => s.stage === 'relate');
      if (!relateStage || (relateStage.status !== 'done' && analysis.status === 'running')) {
        throw new AppError(ERROR_CODES.NOT_READY, 'Relations graph is not ready yet.');
      }

      const levelRaw = String(req.query.level ?? 'directory');
      const level = (
        ['directory', 'file', 'symbol'].includes(levelRaw) ? levelRaw : 'directory'
      ) as 'directory' | 'file' | 'symbol';
      const parent =
        typeof req.query.parent === 'string' && req.query.parent ? req.query.parent : undefined;
      const types =
        typeof req.query.types === 'string' && req.query.types
          ? (req.query.types.split(',').filter(Boolean) as EdgeKind[])
          : undefined;
      const confidence =
        typeof req.query.confidence === 'string' && req.query.confidence
          ? (req.query.confidence.split(',').filter(Boolean) as Confidence[])
          : undefined;

      const [docs, report] = await Promise.all([
        FileRelationModel.find({ analysisId: analysis._id }).lean(),
        ReportModel.findOne({ analysisId: analysis._id }).select('cycles').lean(),
      ]);

      const nodes: GraphNode[] = [];
      const edges: GraphEdge[] = [];
      for (const d of docs) {
        if (d.kind === 'node') {
          nodes.push({
            key: d.key,
            nodeKind: d.nodeKind as GraphNode['nodeKind'],
            name: d.name ?? d.key,
            qualifiedName: d.qualifiedName ?? d.name ?? d.key,
            path: d.path ?? '',
            lines: (d.lines as [number, number]) ?? [1, 1],
            ...(d.parentKey ? { parentKey: d.parentKey } : {}),
            metrics: (d.metrics as GraphNode['metrics']) ?? { fanIn: 0, fanOut: 0 },
            ...(d.meta ? { meta: d.meta as Record<string, unknown> } : {}),
          });
        } else {
          edges.push({
            key: d.key,
            edgeKind: d.edgeKind as EdgeKind,
            from: d.from ?? '',
            to: d.to ?? '',
            confidence: (d.confidence as Confidence) ?? 'medium',
            ...(d.label ? { label: d.label } : {}),
            ...(d.count != null ? { count: d.count } : {}),
            ...(d.line != null ? { line: d.line } : {}),
          });
        }
      }

      const cycles = (report?.cycles as DependencyCycle[] | undefined) ?? [];
      const view = aggregateGraphView(nodes, edges, cycles, {
        level,
        ...(parent ? { parent } : {}),
        ...(types ? { types } : {}),
        ...(confidence ? { confidence } : {}),
      });

      res.json(view);
    } catch (err) {
      next(err);
    }
  });

  // GET /analyses/:id/relations/search
  router.get('/analyses/:id/relations/search', requireSession, async (req, res, next) => {
    try {
      const analysis = await requireAnalysisOwnership(String(req.params.id), req.sessionData);
      const q = String(req.query.q ?? '').trim();
      if (!q || q.length > 100) {
        throw new AppError(
          ERROR_CODES.VALIDATION_FAILED,
          'Query parameter "q" (1-100 chars) is required.',
        );
      }
      const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      const matches = await FileRelationModel.find(
        mongoose.trusted({
          analysisId: analysis._id,
          kind: 'node',
          $or: [{ name: regex }, { path: regex }, { qualifiedName: regex }],
        }),
      )
        .limit(50)
        .lean();

      res.json({
        items: matches.map((m) => ({
          key: m.key,
          nodeKind: m.nodeKind,
          name: m.name,
          qualifiedName: m.qualifiedName,
          path: m.path,
          lines: m.lines,
        })),
        nextCursor: null,
      });
    } catch (err) {
      next(err);
    }
  });

  // GET /analyses/:id/nodes/:key
  router.get('/analyses/:id/nodes/:key', requireSession, async (req, res, next) => {
    try {
      const analysis = await requireAnalysisOwnership(String(req.params.id), req.sessionData);
      const key = decodeURIComponent(String(req.params.key));
      const node = await FileRelationModel.findOne({
        analysisId: analysis._id,
        kind: 'node',
        key,
      }).lean();
      if (!node) throw new AppError(ERROR_CODES.NOT_FOUND, 'Graph node not found.');

      const [incoming, outgoing, findings, repo] = await Promise.all([
        FileRelationModel.find({ analysisId: analysis._id, kind: 'edge', to: key })
          .limit(100)
          .lean(),
        FileRelationModel.find({ analysisId: analysis._id, kind: 'edge', from: key })
          .limit(100)
          .lean(),
        FindingModel.find({ analysisId: analysis._id, nodeKeys: key }).lean(),
        RepositoryModel.findById(analysis.repositoryId).lean(),
      ]);

      const permalink =
        repo && node.path && node.nodeKind !== 'external' && node.nodeKind !== 'directory'
          ? `${repo.url}/blob/${analysis.commitSha}/${node.path}#L${(node.lines as number[] | undefined)?.[0] ?? 1}-L${(node.lines as number[] | undefined)?.[1] ?? 1}`
          : null;

      res.json({
        node,
        incoming,
        outgoing,
        findings: findings.map((f) => ({
          id: f._id.toString(),
          ruleId: f.ruleId,
          severity: f.severity,
          title: f.title,
          status: f.status,
        })),
        permalink,
      });
    } catch (err) {
      next(err);
    }
  });

  // GET /analyses/:id/nodes/:key/impact (RL-07)
  router.get('/analyses/:id/nodes/:key/impact', requireSession, async (req, res, next) => {
    try {
      const analysis = await requireAnalysisOwnership(String(req.params.id), req.sessionData);
      const key = decodeURIComponent(String(req.params.key));
      const depth = Math.min(5, Math.max(1, Number(req.query.depth ?? 3)));

      const docs = await FileRelationModel.find({ analysisId: analysis._id }).lean();
      const nodes: GraphNode[] = [];
      const edges: GraphEdge[] = [];
      for (const d of docs) {
        if (d.kind === 'node') {
          nodes.push({
            key: d.key,
            nodeKind: d.nodeKind as GraphNode['nodeKind'],
            name: d.name ?? d.key,
            qualifiedName: d.qualifiedName ?? d.name ?? d.key,
            path: d.path ?? '',
            lines: (d.lines as [number, number]) ?? [1, 1],
            metrics: (d.metrics as GraphNode['metrics']) ?? { fanIn: 0, fanOut: 0 },
          });
        } else {
          edges.push({
            key: d.key,
            edgeKind: d.edgeKind as EdgeKind,
            from: d.from ?? '',
            to: d.to ?? '',
            confidence: (d.confidence as Confidence) ?? 'medium',
          });
        }
      }

      if (!nodes.some((n) => n.key === key)) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Node not found.');
      }

      const result = computeImpact(nodes, edges, key, depth);
      res.json({
        label: 'Potentially affected',
        ...result,
      });
    } catch (err) {
      next(err);
    }
  });

  // GET /analyses/:id/source (re-fetches pinned SHA from GitHub, redacted, max 300 lines)
  router.get('/analyses/:id/source', requireSession, async (req, res, next) => {
    try {
      const analysis = await requireAnalysisOwnership(String(req.params.id), req.sessionData);
      const filePath = String(req.query.path ?? '')
        .replace(/\\/g, '/')
        .replace(/^\/+/, '');
      if (!filePath || !(analysis.manifestPaths as string[]).includes(filePath)) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'File path is not in this analysis manifest.');
      }
      const start = Math.max(1, Number(req.query.start ?? 1));
      const requestedEnd = Math.max(start, Number(req.query.end ?? start + 120));
      const end = Math.min(requestedEnd, start + 299); // max 300 lines

      const repo = await RepositoryModel.findById(analysis.repositoryId).lean();
      if (!repo) throw new AppError(ERROR_CODES.NOT_FOUND, 'Repository not found.');

      const fullText = await getGitHubClient().fetchFileAtCommit(
        repo.owner,
        repo.name,
        analysis.commitSha,
        filePath,
      );
      const lines = fullText.split(/\r?\n/);
      const slice = lines.slice(start - 1, end).join('\n');

      res.json({
        path: filePath,
        startLine: start,
        endLine: Math.min(end, lines.length),
        totalLines: lines.length,
        excerpt: redactSecrets(slice),
        permalink: `${repo.url}/blob/${analysis.commitSha}/${filePath}#L${start}-L${Math.min(end, lines.length)}`,
      });
    } catch (err) {
      next(err);
    }
  });

  // GET /analyses/:id/evidence/:evidenceId
  router.get('/analyses/:id/evidence/:evidenceId', requireSession, async (req, res, next) => {
    try {
      const analysis = await requireAnalysisOwnership(String(req.params.id), req.sessionData);
      const evKey = String(req.params.evidenceId);
      const ev = await EvidenceModel.findOne({
        analysisId: analysis._id,
        evidenceKey: evKey,
      }).lean();
      if (!ev) throw new AppError(ERROR_CODES.NOT_FOUND, 'Evidence record not found.');

      const repo = await RepositoryModel.findById(analysis.repositoryId).lean();
      const permalink = repo
        ? `${repo.url}/blob/${analysis.commitSha}/${ev.path}#L${ev.startLine}-L${ev.endLine}`
        : null;

      res.json({
        id: ev.evidenceKey,
        type: ev.type,
        path: ev.path,
        startLine: ev.startLine,
        endLine: ev.endLine,
        excerpt: ev.excerpt,
        parserFact: ev.parserFact,
        contentHash: ev.contentHash,
        permalink,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
