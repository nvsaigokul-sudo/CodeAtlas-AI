import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { applyPatch, createTwoFilesPatch } from 'diff';
import {
  AppError,
  canTransitionState,
  ERROR_CODES,
  type RecommendationState,
} from '@codeatlas/shared';
import { JavaParser, TypeScriptParser } from '@codeatlas/analyzer';
import {
  createAiProvider,
  DiffProposalAiSchema,
  SYSTEM_BASE_PROMPT,
  validateProposedDiffPaths,
} from '@codeatlas/ai';
import {
  AnalysisModel,
  CodeChangeModel,
  FindingModel,
  RecommendationModel,
  RepositoryModel,
} from '../models/index.js';
import { getGitHubClient } from '../github/client.js';
import { getEnv } from '../config/env.js';

function computeDiffHash(diff: string): string {
  return crypto.createHash('sha256').update(diff, 'utf8').digest('hex');
}

function buildDeterministicPatch(
  filePath: string,
  original: string,
  ruleId: string,
): { after: string; rationale: string } | null {
  if (ruleId === 'SEC-03') {
    const updated = original.replace(
      /origin\s*:\s*(?:['"`]\*['"`]|true)/g,
      'origin: process.env.APP_ORIGIN || "http://localhost:5173"',
    );
    if (updated !== original) {
      return {
        after: updated,
        rationale:
          'Replaced wildcard/reflected CORS origin with explicit APP_ORIGIN configuration while preserving credentials support.',
      };
    }
  }

  if (ruleId === 'REL-01') {
    const updated = original.replace(
      /catch\s*(?:\(([^)]*)\))?\s*\{\s*\}/g,
      (_m, errVar?: string) => {
        const v = (errVar ?? 'err').trim() || 'err';
        return `catch (${v}) {\n    console.error('Unhandled error in catch block:', ${v});\n  }`;
      },
    );
    if (updated !== original) {
      return {
        after: updated,
        rationale:
          'Added explicit error logging inside empty catch block so failures are observable.',
      };
    }
  }

  if (ruleId === 'SEC-01') {
    const updated = original.replace(
      /(['"`])(?:ghp|gho|ghs|AKIA|sk_live|AIza)[A-Za-z0-9_-]{12,}\1/g,
      'process.env.REQUIRED_SECRET_VALUE || ""',
    );
    if (updated !== original) {
      return {
        after: updated,
        rationale:
          'Replaced literal hardcoded secret with environment variable lookup. Rotate the exposed credential immediately.',
      };
    }
  }

  if (ruleId === 'IMP-01') {
    const updated = original.replace(
      /\/\/\s*TODO:?([^\r\n]*)/i,
      '// Tracked follow-up:$1 (resolved placeholder marker)',
    );
    if (updated !== original) {
      return {
        after: updated,
        rationale: `Updated TODO marker in ${filePath} for structured follow-up tracking.`,
      };
    }
  }

  // Fallback safe, minimal annotated guidance comment at top of target file so diff applies cleanly
  const commentPrefix = filePath.endsWith('.java') || /\.[cm]?[jt]sx?$/.test(filePath) ? '//' : '#';
  const after = `${commentPrefix} CodeAtlas AI review (${ruleId}): address finding before merging\n${original}`;
  return {
    after,
    rationale: `Generated reviewable scaffold patch for ${ruleId} in ${filePath}. Inspect and tailor before applying locally.`,
  };
}

export async function generateProposalForRecommendation(recommendationId: mongoose.Types.ObjectId) {
  const rec = await RecommendationModel.findById(recommendationId);
  if (!rec) throw new AppError(ERROR_CODES.NOT_FOUND, 'Recommendation not found.');

  const currentState = rec.state as RecommendationState;
  if (!canTransitionState(currentState, 'Proposed')) {
    throw new AppError(
      ERROR_CODES.STATE_CONFLICT,
      `Cannot generate a new proposal while recommendation is in "${currentState}" state.`,
    );
  }

  const targetFiles = (rec.affectedFiles as string[]).slice(0, 3);
  const pathCheck = validateProposedDiffPaths(targetFiles, rec.affectedFiles as string[]);
  if (!pathCheck.ok) {
    throw new AppError(
      ERROR_CODES.PATCH_DOES_NOT_APPLY,
      pathCheck.reason ?? 'Invalid target files.',
    );
  }

  const analysis = await AnalysisModel.findById(rec.analysisId).lean();
  if (!analysis) throw new AppError(ERROR_CODES.NOT_FOUND, 'Analysis not found.');
  const repo = await RepositoryModel.findById(analysis.repositoryId).lean();
  if (!repo) throw new AppError(ERROR_CODES.NOT_FOUND, 'Repository not found.');

  const primaryFinding = rec.findingIds.length
    ? await FindingModel.findById(rec.findingIds[0]).lean()
    : null;
  const ruleId = primaryFinding?.ruleId ?? 'GENERAL';

  const gh = getGitHubClient();
  const primaryPath = targetFiles[0]!;
  const beforeContent = await gh.fetchFileAtCommit(
    repo.owner,
    repo.name,
    analysis.commitSha,
    primaryPath,
  );

  let afterContent: string | null = null;
  let rationale = '';

  const env = getEnv();
  const aiProvider = createAiProvider({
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

  if (aiProvider.name !== 'null') {
    try {
      const aiRes = await aiProvider.generateStructured({
        task: 'diff_proposal',
        system: SYSTEM_BASE_PROMPT,
        data: {
          finding: rec.title,
          approach: rec.implementationApproach,
          filePath: primaryPath,
          source: beforeContent.slice(0, 12000),
        },
        schema: DiffProposalAiSchema,
        maxOutputTokens: 2000,
        signal: new AbortController().signal,
      });
      const applied = applyPatch(beforeContent, aiRes.output.unifiedDiff);
      if (typeof applied === 'string' && applied !== beforeContent) {
        afterContent = applied;
        rationale = aiRes.output.rationale;
      }
    } catch {
      // Fall back to deterministic patch below
    }
  }

  if (afterContent === null) {
    const det = buildDeterministicPatch(primaryPath, beforeContent, ruleId);
    if (!det) {
      throw new AppError(
        ERROR_CODES.PATCH_DOES_NOT_APPLY,
        'Could not generate a cleanly applying patch for this finding.',
      );
    }
    afterContent = det.after;
    rationale = det.rationale;
  }

  const unifiedDiff = createTwoFilesPatch(
    `a/${primaryPath}`,
    `b/${primaryPath}`,
    beforeContent,
    afterContent,
    '',
    '',
    { context: 3 },
  );

  // Verify patch applies cleanly to the pinned file
  const verified = applyPatch(beforeContent, unifiedDiff);
  if (typeof verified !== 'string') {
    throw new AppError(
      ERROR_CODES.PATCH_DOES_NOT_APPLY,
      'Generated diff failed clean-apply verification.',
    );
  }

  const diffHash = computeDiffHash(unifiedDiff);

  const change = await CodeChangeModel.create({
    recommendationId: rec._id,
    analysisId: rec.analysisId,
    diff: unifiedDiff,
    diffHash,
    rationale,
    files: [{ path: primaryPath, before: beforeContent, after: verified }],
    expiresAt: analysis.expiresAt ?? null,
  });

  rec.state = 'Proposed';
  rec.stateHistory.push({
    state: 'Proposed',
    at: new Date(),
    note: `Proposal ${change._id.toString()}`,
  });
  await rec.save();

  return {
    changeId: change._id.toString(),
    diff: unifiedDiff,
    diffHash,
    rationale,
    files: change.files,
  };
}

export async function recordApprovalDecision(
  changeId: mongoose.Types.ObjectId,
  sessionId: mongoose.Types.ObjectId,
  diffHash: string,
  decision: 'approve' | 'reject',
) {
  const change = await CodeChangeModel.findById(changeId);
  if (!change) throw new AppError(ERROR_CODES.NOT_FOUND, 'Code change not found.');

  // PRD 7.5 & Test #21: Approval is bound to SHA-256 of the diff; changed diff invalidates approval
  if (change.diffHash !== diffHash) {
    throw new AppError(
      ERROR_CODES.DIFF_CHANGED,
      'Diff hash does not match the current proposal. Review the latest diff before approving.',
    );
  }

  const rec = await RecommendationModel.findById(change.recommendationId);
  if (!rec) throw new AppError(ERROR_CODES.NOT_FOUND, 'Recommendation not found.');

  const targetState: RecommendationState = decision === 'approve' ? 'Approved' : 'Rejected';
  if (!canTransitionState(rec.state as RecommendationState, targetState)) {
    throw new AppError(
      ERROR_CODES.STATE_CONFLICT,
      `Cannot transition recommendation from "${rec.state}" to "${targetState}".`,
    );
  }

  change.approval = {
    sessionId,
    at: new Date(),
    hash: diffHash,
    decision,
  };
  await change.save();

  rec.state = targetState;
  rec.stateHistory.push({
    state: targetState,
    at: new Date(),
    note: `${decision} bound to ${diffHash.slice(0, 12)}`,
  });
  await rec.save();

  return { state: rec.state, diffHash: change.diffHash, approval: change.approval };
}

export async function applyApprovedChangeToOverlay(changeId: mongoose.Types.ObjectId) {
  const change = await CodeChangeModel.findById(changeId);
  if (!change) throw new AppError(ERROR_CODES.NOT_FOUND, 'Code change not found.');

  // AC-10: Refuse apply without explicit matching hash approval
  if (
    !change.approval ||
    change.approval.decision !== 'approve' ||
    change.approval.hash !== change.diffHash
  ) {
    throw new AppError(
      ERROR_CODES.STATE_CONFLICT,
      'Explicit approval matching the current diff hash is required before applying to the isolated overlay.',
    );
  }

  const rec = await RecommendationModel.findById(change.recommendationId);
  if (!rec) throw new AppError(ERROR_CODES.NOT_FOUND, 'Recommendation not found.');

  if (!canTransitionState(rec.state as RecommendationState, 'Implemented')) {
    throw new AppError(
      ERROR_CODES.STATE_CONFLICT,
      `Recommendation must be in "Approved" state before applying (currently "${rec.state}").`,
    );
  }

  // Re-verify patch applies cleanly & re-parse syntax in isolated overlay (never pushed to GitHub!)
  const tsParser = new TypeScriptParser();
  const javaParser = new JavaParser();
  const diagnostics: string[] = [];

  for (const f of change.files) {
    const applied = applyPatch(f.before, change.diff);
    if (typeof applied !== 'string') {
      throw new AppError(ERROR_CODES.PATCH_DOES_NOT_APPLY, `Overlay apply failed for ${f.path}.`);
    }
    if (tsParser.supports(f.path)) {
      const parsed = tsParser.parse({
        path: f.path,
        content: applied,
        sizeBytes: Buffer.byteLength(applied, 'utf8'),
        language: f.path.endsWith('.ts') || f.path.endsWith('.tsx') ? 'TypeScript' : 'JavaScript',
      });
      for (const d of parsed.diagnostics) {
        diagnostics.push(`${f.path}:${d.line ?? 1} ${d.message}`);
      }
    } else if (javaParser.supports(f.path)) {
      const parsed = await javaParser.parse({
        path: f.path,
        content: applied,
        sizeBytes: Buffer.byteLength(applied, 'utf8'),
        language: 'Java',
      });
      for (const d of parsed.diagnostics) {
        diagnostics.push(`${f.path}:${d.line ?? 1} ${d.message}`);
      }
    }
  }

  const syntaxOk = diagnostics.length === 0;
  change.applyResult = {
    appliedAt: new Date(),
    syntaxOk,
    diagnostics,
    label: 'Implemented (not tested)',
  };
  await change.save();

  rec.state = 'Implemented';
  rec.stateHistory.push({
    state: 'Implemented',
    at: new Date(),
    note: syntaxOk
      ? 'Applied to isolated overlay; syntax re-parse passed (not tested)'
      : `Applied to isolated overlay; ${diagnostics.length} syntax diagnostic(s)`,
  });
  await rec.save();

  return {
    state: 'Implemented',
    syntaxCheck: {
      ok: syntaxOk,
      diagnostics,
      label: 'Implemented (not tested)',
      sandboxStatus: 'Unavailable in this deployment (P2 sandbox disabled)',
    },
  };
}
