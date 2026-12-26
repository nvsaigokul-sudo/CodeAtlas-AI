import { EventEmitter } from 'node:events';
import mongoose from 'mongoose';
import {
  ANALYSIS_STAGES,
  type AnalysisStageName,
  type AnalysisStatus,
  type SseProgressEvent,
  type StageStatus,
} from '@codeatlas/shared';
import { AnalysisModel } from '../models/index.js';
import { getEnv } from '../config/env.js';
import { logger } from '../config/logger.js';
import { executeAnalysisJob } from './worker.js';

const LEASE_DURATION_MS = 60_000;
const HEARTBEAT_INTERVAL_MS = 15_000;
const RETRY_BACKOFF_MS = [10_000, 60_000, 300_000];
const PERMANENT_ERROR_CODES = new Set([
  'REPO_NOT_FOUND',
  'REPO_TOO_LARGE',
  'REPO_EMPTY',
  'NO_SUPPORTED_FILES',
  'INVALID_REPO_URL',
]);

class AnalysisEventBus extends EventEmitter {
  private seqMap = new Map<string, number>();

  emitProgress(analysisId: string, payload: Omit<SseProgressEvent, 'seq'>): SseProgressEvent {
    const seq = (this.seqMap.get(analysisId) ?? 0) + 1;
    this.seqMap.set(analysisId, seq);
    const evt: SseProgressEvent = { ...payload, seq };
    this.emit(`analysis:${analysisId}`, evt);
    return evt;
  }

  subscribe(analysisId: string, listener: (evt: SseProgressEvent) => void): () => void {
    const channel = `analysis:${analysisId}`;
    this.on(channel, listener);
    return () => {
      this.off(channel, listener);
    };
  }
}

export const analysisEvents = new AnalysisEventBus();

export function createInitialStages() {
  return ANALYSIS_STAGES.map((stage) => ({
    stage,
    status: 'pending' as StageStatus,
    done: 0,
    total: 0,
    message: 'Waiting',
  }));
}

export async function updateAnalysisStage(
  analysisId: mongoose.Types.ObjectId,
  stage: AnalysisStageName,
  update: { status: StageStatus; done: number; total: number; message: string },
  analysisStatus?: AnalysisStatus,
): Promise<void> {
  const now = new Date();
  const setFields: Record<string, unknown> = {
    'stages.$.status': update.status,
    'stages.$.done': update.done,
    'stages.$.total': update.total,
    'stages.$.message': update.message,
  };
  if (update.status === 'running') {
    setFields['stages.$.startedAt'] = now;
  }
  if (update.status === 'done' || update.status === 'failed' || update.status === 'skipped') {
    setFields['stages.$.completedAt'] = now;
  }

  await AnalysisModel.updateOne({ _id: analysisId, 'stages.stage': stage }, { $set: setFields });

  analysisEvents.emitProgress(analysisId.toString(), {
    stage,
    status: update.status,
    done: update.done,
    total: update.total,
    message: update.message,
    ...(analysisStatus ? { analysisStatus } : {}),
  });
}

export async function checkStorageCapacity(): Promise<{
  ok: boolean;
  usedMb: number;
  budgetMb: number;
}> {
  const budgetMb = getEnv().STORAGE_BUDGET_MB;
  try {
    const db = mongoose.connection.db;
    if (!db) return { ok: true, usedMb: 0, budgetMb };
    const stats = (await db.stats()) as { dataSize?: number; storageSize?: number };
    const usedMb = (stats.storageSize ?? stats.dataSize ?? 0) / (1024 * 1024);
    return {
      ok: usedMb < budgetMb * 0.85,
      usedMb: Math.round(usedMb * 10) / 10,
      budgetMb,
    };
  } catch {
    return { ok: true, usedMb: 0, budgetMb };
  }
}

let workerTimer: NodeJS.Timeout | null = null;
let isRunningJob = false;

export async function claimAndRunNextJob(): Promise<boolean> {
  if (isRunningJob) return false;
  if (mongoose.connection.readyState !== 1) return false;

  const now = new Date();
  const leaseUntil = new Date(now.getTime() + LEASE_DURATION_MS);

  // Atomic claim: either a queued job ready to run, or a running job whose lease expired
  const job = await AnalysisModel.findOneAndUpdate(
    {
      $or: [
        { status: 'queued', nextAttemptAt: mongoose.trusted({ $lte: now }) },
        { status: 'running', leaseUntil: mongoose.trusted({ $lte: now }) },
      ],
    },
    {
      $set: { status: 'running', leaseUntil },
      $inc: { attempts: 1 },
    },
    {
      sort: { createdAt: 1 },
      returnDocument: 'after',
    },
  );

  if (!job) return false;

  isRunningJob = true;
  const analysisId = job._id as mongoose.Types.ObjectId;
  const heartbeat = setInterval(() => {
    AnalysisModel.updateOne(
      { _id: analysisId, status: 'running' },
      { $set: { leaseUntil: new Date(Date.now() + LEASE_DURATION_MS) } },
    ).catch(() => {});
  }, HEARTBEAT_INTERVAL_MS);

  try {
    await executeAnalysisJob(analysisId);
  } catch (err: unknown) {
    const code =
      err && typeof err === 'object' && 'code' in err && typeof err.code === 'string'
        ? err.code
        : 'INTERNAL';
    const message = err instanceof Error ? err.message : 'Analysis failed unexpectedly.';

    logger.error({ err, analysisId: analysisId.toString(), code }, 'Analysis job failed');

    const isPermanent = PERMANENT_ERROR_CODES.has(code) || job.attempts >= 3;
    if (isPermanent) {
      await AnalysisModel.updateOne(
        { _id: analysisId, status: mongoose.trusted({ $ne: 'cancelled' }) },
        {
          $set: {
            status: 'failed',
            leaseUntil: null,
            error: { code, message },
          },
        },
      );
      analysisEvents.emitProgress(analysisId.toString(), {
        stage: 'assemble',
        status: 'failed',
        done: 0,
        total: 0,
        message,
        analysisStatus: 'failed',
      });
    } else {
      const backoff =
        RETRY_BACKOFF_MS[Math.min(job.attempts - 1, RETRY_BACKOFF_MS.length - 1)] ?? 60_000;
      await AnalysisModel.updateOne(
        { _id: analysisId, status: mongoose.trusted({ $ne: 'cancelled' }) },
        {
          $set: {
            status: 'queued',
            leaseUntil: null,
            nextAttemptAt: new Date(Date.now() + backoff),
            error: { code, message: `Retry scheduled (${job.attempts}/3): ${message}` },
          },
        },
      );
    }
  } finally {
    clearInterval(heartbeat);
    isRunningJob = false;
  }

  return true;
}

export function startInProcessWorker(pollMs = 1500): void {
  if (workerTimer) return;
  workerTimer = setInterval(() => {
    claimAndRunNextJob().catch((err) => {
      logger.error({ err }, 'Worker loop error');
    });
  }, pollMs);
}

export function stopInProcessWorker(): void {
  if (workerTimer) {
    clearInterval(workerTimer);
    workerTimer = null;
  }
}
