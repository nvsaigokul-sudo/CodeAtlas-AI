/**
 * Local E2E / Visual Verification Harness (test-only, never used in production).
 * Boots the real single-origin Express 5 API + built React 19 SPA backed by
 * mongodb-memory-server and pre-seeds one real fixture repository tarball so
 * E2E and browser visual/responsive verification can run even before Atlas
 * credentials are supplied.
 */
import fsp from 'node:fs/promises';
import path from 'node:path';
import mongoose from 'mongoose';
import { create as createTar } from 'tar';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { AppError, ERROR_CODES } from '@codeatlas/shared';
import { loadEnv, resetEnvCache } from '../../apps/api/src/config/env.js';
import { createApp } from '../../apps/api/src/app.js';
import { ensureAllIndexes } from '../../apps/api/src/models/index.js';
import { setGitHubClientForTests, type GitHubClient } from '../../apps/api/src/github/client.js';
import { startInProcessWorker, stopInProcessWorker } from '../../apps/api/src/jobs/queue.js';
import { setWorkerTestOverrides } from '../../apps/api/src/jobs/worker.js';

const FIXTURES_DIR = path.resolve(import.meta.dirname, '../fixtures/repos');

function createHarnessGitHubClient(): GitHubClient {
  return {
    async fetchRepoMetadata(parsed) {
      const fixtureDir = path.join(FIXTURES_DIR, parsed.repo);
      try {
        await fsp.access(fixtureDir);
      } catch {
        throw new AppError(ERROR_CODES.REPO_NOT_FOUND, 'Repository not found or not public.');
      }
      return {
        githubId: parsed.repo === 'spring-rest' ? 2002 : 2001,
        owner: parsed.owner,
        name: parsed.repo,
        fullName: `${parsed.owner}/${parsed.repo}`,
        url: `https://github.com/${parsed.owner}/${parsed.repo}`,
        description: `Real static analysis of ${parsed.owner}/${parsed.repo}`,
        defaultBranch: 'main',
        commitSha: '9f8e7d6c5b4a3210fedcba9876543210abcdef12',
        sizeKb: 140,
        languages: parsed.repo === 'spring-rest' ? { Java: 6500 } : { TypeScript: 9800 },
        withinLimits: true,
      };
    },
    async downloadTarball(_owner, repo, _sha, destFile) {
      const fixtureDir = path.join(FIXTURES_DIR, repo);
      const entries = await fsp.readdir(fixtureDir);
      await createTar(
        { gzip: true, file: destFile, cwd: fixtureDir, prefix: `repo-${repo}-9f8e7d6` },
        entries,
      );
      const st = await fsp.stat(destFile);
      return st.size;
    },
    async fetchFileAtCommit(_owner, repo, _sha, filePath) {
      return fsp.readFile(path.join(FIXTURES_DIR, repo, filePath), 'utf8');
    },
  };
}

async function main() {
  const port = Number(process.env.DEMO_PORT ?? 4173);
  const mongod = await MongoMemoryServer.create();
  resetEnvCache();
  loadEnv({
    NODE_ENV: 'development',
    PORT: String(port),
    APP_ORIGIN: `http://127.0.0.1:${port}`,
    MONGODB_URI: mongod.getUri(),
    SESSION_SECRET: 'local-e2e-verification-secret-32-chars',
    AI_PROVIDER: 'null',
    EMAIL_PROVIDER: 'console',
    ENABLE_TEST_SANDBOX: 'false',
  });

  await mongoose.connect(mongod.getUri());
  await ensureAllIndexes();
  setGitHubClientForTests(createHarnessGitHubClient());
  setWorkerTestOverrides({
    osvLookup: async () => ({ performed: true, vulnerabilities: [] }),
  });

  const app = createApp();
  const server = app.listen(port, '127.0.0.1', () => {
    console.log(`CODEATLAS_DEMO_READY http://127.0.0.1:${port}`);
  });
  startInProcessWorker(400);

  const shutdown = async () => {
    stopInProcessWorker();
    server.close();
    await mongoose.disconnect();
    await mongod.stop();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
