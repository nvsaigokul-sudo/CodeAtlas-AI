import { Router } from 'express';
import mongoose from 'mongoose';
import {
  AppError,
  ApprovalDecisionSchema,
  canTransitionState,
  CreateSearchHistorySchema,
  ERROR_CODES,
  PatchHistorySchema,
  PatchRecommendationSchema,
  type RecommendationState,
} from '@codeatlas/shared';
import {
  AnalysisHistoryModel,
  AnalysisModel,
  CodeChangeModel,
  deleteAnalysisCascade,
  RecommendationModel,
  SearchHistoryModel,
} from '../models/index.js';
import { requireAnalysisOwnership, requireSession, requireUser } from '../middleware/session.js';
import {
  applyApprovedChangeToOverlay,
  generateProposalForRecommendation,
  recordApprovalDecision,
} from '../services/codeChangeService.js';
import { getEnv } from '../config/env.js';

export function createImprovementAndHistoryRouter(): Router {
  const router = Router();

  // GET /analyses/:id/recommendations
  router.get('/analyses/:id/recommendations', requireSession, async (req, res, next) => {
    try {
      const analysis = await requireAnalysisOwnership(String(req.params.id), req.sessionData);
      const assembleStage = analysis.stages.find((s) => s.stage === 'assemble');
      if (!assembleStage || (assembleStage.status !== 'done' && analysis.status === 'running')) {
        throw new AppError(ERROR_CODES.NOT_READY, 'Recommendations are not ready yet.');
      }

      const filter: Record<string, unknown> = { analysisId: analysis._id };
      if (
        typeof req.query.type === 'string' &&
        ['engineering', 'product_feature'].includes(req.query.type)
      ) {
        filter.improvementType = req.query.type;
      }
      if (typeof req.query.category === 'string' && req.query.category) {
        filter.category = req.query.category;
      }
      if (typeof req.query.severity === 'string' && req.query.severity) {
        filter.severity = req.query.severity;
      }
      if (typeof req.query.state === 'string' && req.query.state) {
        filter.state = req.query.state;
      }

      const [recs, engineeringCount, productFeatureCount] = await Promise.all([
        RecommendationModel.find(filter).sort({ improvementType: 1, priorityRank: 1 }).lean(),
        RecommendationModel.countDocuments({
          analysisId: analysis._id,
          improvementType: 'engineering',
        }),
        RecommendationModel.countDocuments({
          analysisId: analysis._id,
          improvementType: 'product_feature',
        }),
      ]);

      res.json({
        items: recs.map((r) => ({
          id: r._id.toString(),
          analysisId: r.analysisId.toString(),
          improvementType: (r as { improvementType?: string }).improvementType ?? 'engineering',
          title: r.title,
          explanation: r.explanation,
          problemIdentified:
            (r as { problemIdentified?: string }).problemIdentified || r.explanation,
          whyItMatters: (r as { whyItMatters?: string }).whyItMatters || r.reason,
          suggestedSolution:
            (r as { suggestedSolution?: string }).suggestedSolution || r.implementationApproach,
          reason: r.reason,
          category: r.category,
          severity: r.severity,
          complexity: (r as { complexity?: string }).complexity ?? 'medium',
          confidence: r.confidence,
          priorityRank: r.priorityRank,
          evidenceIds: r.evidenceIds,
          affectedFiles: r.affectedFiles,
          affectedSymbols: r.affectedSymbols,
          graphNodeKeys: r.graphNodeKeys,
          flowNodeIds: r.flowNodeIds,
          expectedBenefit: r.expectedBenefit,
          implementationApproach: r.implementationApproach,
          verificationApproach: r.verificationApproach,
          productDetails: (r as { productDetails?: unknown }).productDetails ?? null,
          state: r.state,
          stateHistory: r.stateHistory,
          saved: r.saved,
          source: r.source,
        })),
        engineeringCount,
        productFeatureCount,
        nextCursor: null,
        rulesRun: (analysis.coverage as { rulesRun?: number } | undefined)?.rulesRun ?? 16,
      });
    } catch (err) {
      next(err);
    }
  });

  // GET /recommendations/:id
  router.get('/recommendations/:id', requireSession, async (req, res, next) => {
    try {
      const recId = String(req.params.id);
      if (!mongoose.Types.ObjectId.isValid(recId)) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Recommendation not found.');
      }
      const rec = await RecommendationModel.findById(recId).lean();
      if (!rec) throw new AppError(ERROR_CODES.NOT_FOUND, 'Recommendation not found.');
      await requireAnalysisOwnership(rec.analysisId.toString(), req.sessionData);

      const latestChange = await CodeChangeModel.findOne({ recommendationId: rec._id })
        .sort({ createdAt: -1 })
        .lean();

      res.json({
        id: rec._id.toString(),
        ...rec,
        latestChange: latestChange
          ? {
              id: latestChange._id.toString(),
              diff: latestChange.diff,
              diffHash: latestChange.diffHash,
              rationale: latestChange.rationale,
              files: latestChange.files,
              approval: latestChange.approval,
              applyResult: latestChange.applyResult,
            }
          : null,
      });
    } catch (err) {
      next(err);
    }
  });

  // PATCH /recommendations/:id
  router.patch('/recommendations/:id', requireSession, async (req, res, next) => {
    try {
      const recId = String(req.params.id);
      if (!mongoose.Types.ObjectId.isValid(recId)) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Recommendation not found.');
      }
      const body = PatchRecommendationSchema.parse(req.body);
      const rec = await RecommendationModel.findById(recId);
      if (!rec) throw new AppError(ERROR_CODES.NOT_FOUND, 'Recommendation not found.');
      await requireAnalysisOwnership(rec.analysisId.toString(), req.sessionData);

      if (body.state === 'Dismissed') {
        if (!canTransitionState(rec.state as RecommendationState, 'Dismissed')) {
          throw new AppError(
            ERROR_CODES.STATE_CONFLICT,
            `Cannot dismiss recommendation from "${rec.state}" state.`,
          );
        }
        rec.state = 'Dismissed';
        rec.stateHistory.push({ state: 'Dismissed', at: new Date(), note: 'Dismissed by user' });
      }
      if (body.saved !== undefined) {
        rec.saved = body.saved;
      }
      await rec.save();

      res.json({ id: rec._id.toString(), state: rec.state, saved: rec.saved });
    } catch (err) {
      next(err);
    }
  });

  // POST /recommendations/:id/proposals (P1)
  router.post('/recommendations/:id/proposals', requireSession, async (req, res, next) => {
    try {
      const recId = String(req.params.id);
      if (!mongoose.Types.ObjectId.isValid(recId)) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Recommendation not found.');
      }
      const rec = await RecommendationModel.findById(recId).lean();
      if (!rec) throw new AppError(ERROR_CODES.NOT_FOUND, 'Recommendation not found.');
      await requireAnalysisOwnership(rec.analysisId.toString(), req.sessionData);

      const proposal = await generateProposalForRecommendation(rec._id as mongoose.Types.ObjectId);
      res.status(201).json(proposal);
    } catch (err) {
      next(err);
    }
  });

  // GET /code-changes/:id
  router.get('/code-changes/:id', requireSession, async (req, res, next) => {
    try {
      const changeId = String(req.params.id);
      if (!mongoose.Types.ObjectId.isValid(changeId)) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Code change not found.');
      }
      const change = await CodeChangeModel.findById(changeId).lean();
      if (!change) throw new AppError(ERROR_CODES.NOT_FOUND, 'Code change not found.');
      await requireAnalysisOwnership(change.analysisId.toString(), req.sessionData);

      res.json({
        id: change._id.toString(),
        recommendationId: change.recommendationId.toString(),
        analysisId: change.analysisId.toString(),
        diff: change.diff,
        diffHash: change.diffHash,
        rationale: change.rationale,
        files: change.files,
        approval: change.approval,
        applyResult: change.applyResult,
        testRun: change.testRun,
      });
    } catch (err) {
      next(err);
    }
  });

  // POST /code-changes/:id/approval
  router.post('/code-changes/:id/approval', requireSession, async (req, res, next) => {
    try {
      const changeId = String(req.params.id);
      if (!mongoose.Types.ObjectId.isValid(changeId)) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Code change not found.');
      }
      const body = ApprovalDecisionSchema.parse(req.body);
      const change = await CodeChangeModel.findById(changeId).lean();
      if (!change) throw new AppError(ERROR_CODES.NOT_FOUND, 'Code change not found.');
      await requireAnalysisOwnership(change.analysisId.toString(), req.sessionData);

      const result = await recordApprovalDecision(
        change._id as mongoose.Types.ObjectId,
        req.sessionData!.id,
        body.diffHash,
        body.decision,
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // POST /code-changes/:id/apply (AC-10: approved only; applies to isolated overlay only)
  router.post('/code-changes/:id/apply', requireSession, async (req, res, next) => {
    try {
      const changeId = String(req.params.id);
      if (!mongoose.Types.ObjectId.isValid(changeId)) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Code change not found.');
      }
      const change = await CodeChangeModel.findById(changeId).lean();
      if (!change) throw new AppError(ERROR_CODES.NOT_FOUND, 'Code change not found.');
      await requireAnalysisOwnership(change.analysisId.toString(), req.sessionData);

      const result = await applyApprovedChangeToOverlay(change._id as mongoose.Types.ObjectId);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // POST /code-changes/:id/test-runs (P2 sandbox disabled by default per D1)
  router.post('/code-changes/:id/test-runs', requireUser, async (req, res, next) => {
    try {
      const changeId = String(req.params.id);
      if (!mongoose.Types.ObjectId.isValid(changeId)) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Code change not found.');
      }
      const change = await CodeChangeModel.findById(changeId).lean();
      if (!change) throw new AppError(ERROR_CODES.NOT_FOUND, 'Code change not found.');
      await requireAnalysisOwnership(change.analysisId.toString(), req.sessionData);

      if (!getEnv().ENABLE_TEST_SANDBOX) {
        throw new AppError(
          ERROR_CODES.FEATURE_UNAVAILABLE,
          'Sandbox test execution (P2) is unavailable in this deployment. Download the .patch file and run tests locally.',
        );
      }
      res.status(503).json({
        error: {
          code: ERROR_CODES.FEATURE_UNAVAILABLE,
          message: 'Isolated sandbox host is not attached.',
          details: [],
          requestId: req.requestId,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  // GET /code-changes/:id/test-runs/:runId
  router.get('/code-changes/:id/test-runs/:runId', requireUser, async (req, res, next) => {
    try {
      const changeId = String(req.params.id);
      if (!mongoose.Types.ObjectId.isValid(changeId)) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Code change not found.');
      }
      const change = await CodeChangeModel.findById(changeId).lean();
      if (!change) throw new AppError(ERROR_CODES.NOT_FOUND, 'Code change not found.');
      await requireAnalysisOwnership(change.analysisId.toString(), req.sessionData);
      throw new AppError(ERROR_CODES.NOT_FOUND, 'Test run not found.');
    } catch (err) {
      next(err);
    }
  });

  // GET /code-changes/:id/patch (approved only)
  router.get('/code-changes/:id/patch', requireSession, async (req, res, next) => {
    try {
      const changeId = String(req.params.id);
      if (!mongoose.Types.ObjectId.isValid(changeId)) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Code change not found.');
      }
      const change = await CodeChangeModel.findById(changeId).lean();
      if (!change) throw new AppError(ERROR_CODES.NOT_FOUND, 'Code change not found.');
      await requireAnalysisOwnership(change.analysisId.toString(), req.sessionData);

      if (
        !change.approval ||
        change.approval.decision !== 'approve' ||
        change.approval.hash !== change.diffHash
      ) {
        throw new AppError(
          ERROR_CODES.STATE_CONFLICT,
          'Approve the current diff before downloading the .patch file.',
        );
      }

      res.setHeader('Content-Type', 'text/x-diff; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="codeatlas-${change._id.toString().slice(-8)}.patch"`,
      );
      res.send(change.diff);
    } catch (err) {
      next(err);
    }
  });

  // --- HISTORY & SEARCH HISTORY (PRD 16.5) ---

  // GET /history
  router.get('/history', requireUser, async (req, res, next) => {
    try {
      const userId = req.sessionData!.user!.id;
      const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 30)));
      const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';

      const filter: Record<string, unknown> = { userId };
      if (q) {
        const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        filter.searchText = new RegExp(escaped, 'i');
      }

      const items = await AnalysisHistoryModel.find(filter)
        .sort({ updatedAt: -1 })
        .limit(limit)
        .lean();

      const analysisIds = items.map((i) => i.analysisId);
      const analyses = await AnalysisModel.find({ _id: mongoose.trusted({ $in: analysisIds }) })
        .select('status commitSha createdAt coverage')
        .lean();
      const byId = new Map(analyses.map((a) => [a._id.toString(), a]));

      res.json({
        items: items.map((h) => {
          const a = byId.get(h.analysisId.toString());
          return {
            analysisId: h.analysisId.toString(),
            title: h.title,
            repoFullName: h.repoFullName,
            status: a?.status ?? 'unknown',
            commitSha: a?.commitSha ?? '',
            createdAt: a?.createdAt ?? h.createdAt,
            updatedAt: h.updatedAt,
          };
        }),
        nextCursor: null,
      });
    } catch (err) {
      next(err);
    }
  });

  // PATCH /history/:analysisId
  router.patch('/history/:analysisId', requireUser, async (req, res, next) => {
    try {
      const { title } = PatchHistorySchema.parse(req.body);
      const analysisId = String(req.params.analysisId);
      if (!mongoose.Types.ObjectId.isValid(analysisId)) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'History item not found.');
      }
      const userId = req.sessionData!.user!.id;
      const existing = await AnalysisHistoryModel.findOne({ userId, analysisId });
      if (!existing) throw new AppError(ERROR_CODES.NOT_FOUND, 'History item not found.');

      existing.title = title;
      existing.searchText = `${title} ${existing.repoFullName}`.toLowerCase();
      await existing.save();

      res.json({
        analysisId: existing.analysisId.toString(),
        title: existing.title,
        repoFullName: existing.repoFullName,
      });
    } catch (err) {
      next(err);
    }
  });

  // DELETE /history/:analysisId
  router.delete('/history/:analysisId', requireUser, async (req, res, next) => {
    try {
      const analysisId = String(req.params.analysisId);
      const analysis = await requireAnalysisOwnership(analysisId, req.sessionData);
      await deleteAnalysisCascade(analysis._id);
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  // GET /history/implementations
  router.get('/history/implementations', requireUser, async (req, res, next) => {
    try {
      const userId = req.sessionData!.user!.id;
      const userAnalyses = await AnalysisModel.find({
        'owner.type': 'user',
        'owner.id': userId,
      })
        .select('_id')
        .lean();
      const ids = userAnalyses.map((a) => a._id);
      const changes = await CodeChangeModel.find({
        analysisId: mongoose.trusted({ $in: ids }),
        applyResult: mongoose.trusted({ $ne: null }),
      })
        .sort({ updatedAt: -1 })
        .limit(50)
        .lean();

      res.json({
        items: changes.map((c) => ({
          id: c._id.toString(),
          analysisId: c.analysisId.toString(),
          recommendationId: c.recommendationId.toString(),
          diffHash: c.diffHash,
          applyResult: c.applyResult,
          updatedAt: c.updatedAt,
        })),
        nextCursor: null,
      });
    } catch (err) {
      next(err);
    }
  });

  // GET /search-history
  router.get('/search-history', requireUser, async (req, res, next) => {
    try {
      const items = await SearchHistoryModel.find({ userId: req.sessionData!.user!.id })
        .sort({ createdAt: -1 })
        .limit(30)
        .lean();
      res.json({
        items: items.map((s) => ({
          id: s._id.toString(),
          query: s.query,
          createdAt: s.createdAt,
        })),
        nextCursor: null,
      });
    } catch (err) {
      next(err);
    }
  });

  // POST /search-history
  router.post('/search-history', requireUser, async (req, res, next) => {
    try {
      const { query } = CreateSearchHistorySchema.parse(req.body);
      const created = await SearchHistoryModel.create({
        userId: req.sessionData!.user!.id,
        query,
      });
      res.status(201).json({
        id: created._id.toString(),
        query: created.query,
        createdAt: created.createdAt,
      });
    } catch (err) {
      next(err);
    }
  });

  // DELETE /search-history
  router.delete('/search-history', requireUser, async (req, res, next) => {
    try {
      await SearchHistoryModel.deleteMany({ userId: req.sessionData!.user!.id });
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  return router;
}
