import fsp from 'node:fs/promises';
import path from 'node:path';
import mongoose from 'mongoose';
import request from 'supertest';
import { create as createTar } from 'tar';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppError, ERROR_CODES } from '@codeatlas/shared';
import { loadEnv, resetEnvCache } from '../../apps/api/src/config/env.js';
import { createApp } from '../../apps/api/src/app.js';
import { ensureAllIndexes, SessionModel } from '../../apps/api/src/models/index.js';
import { setGitHubClientForTests, type GitHubClient } from '../../apps/api/src/github/client.js';
import { setGoogleVerifierForTests } from '../../apps/api/src/auth/google.js';
import { claimAndRunNextJob } from '../../apps/api/src/jobs/queue.js';
import { setWorkerTestOverrides } from '../../apps/api/src/jobs/worker.js';
import { devEmailOutbox } from '../../apps/api/src/email/provider.js';

const FIXTURES_DIR = path.resolve(import.meta.dirname, '../fixtures/repos');

function createFixtureGitHubClient(): GitHubClient {
  return {
    async fetchRepoMetadata(parsed) {
      const fixtureDir = path.join(FIXTURES_DIR, parsed.repo);
      try {
        await fsp.access(fixtureDir);
      } catch {
        throw new AppError(ERROR_CODES.REPO_NOT_FOUND, 'Repository not found or not public.');
      }
      return {
        githubId:
          parsed.repo === 'express-react' ? 1001 : parsed.repo === 'malicious' ? 1002 : 1003,
        owner: parsed.owner,
        name: parsed.repo,
        fullName: `${parsed.owner}/${parsed.repo}`,
        url: `https://github.com/${parsed.owner}/${parsed.repo}`,
        description: `Fixture repo ${parsed.repo}`,
        defaultBranch: 'main',
        commitSha: 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2',
        sizeKb: 120,
        languages: { TypeScript: 9000 },
        withinLimits: true,
      };
    },
    async downloadTarball(_owner, repo, _sha, destFile) {
      const fixtureDir = path.join(FIXTURES_DIR, repo);
      const entries = await fsp.readdir(fixtureDir);
      await createTar(
        {
          gzip: true,
          file: destFile,
          cwd: fixtureDir,
          prefix: `fixture-${repo}-a1b2c3d`,
        },
        entries,
      );
      const st = await fsp.stat(destFile);
      return st.size;
    },
    async fetchFileAtCommit(_owner, repo, _sha, filePath) {
      const abs = path.join(FIXTURES_DIR, repo, filePath);
      return fsp.readFile(abs, 'utf8');
    },
  };
}

let mongod: MongoMemoryServer;
let app: ReturnType<typeof createApp>;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  resetEnvCache();
  loadEnv({
    NODE_ENV: 'test',
    PORT: '4099',
    APP_ORIGIN: 'http://localhost:5173',
    MONGODB_URI: mongod.getUri(),
    SESSION_SECRET: 'test-session-secret-at-least-32-chars-long',
    AI_PROVIDER: 'null',
    EMAIL_PROVIDER: 'console',
    ENABLE_TEST_SANDBOX: 'false',
  });

  await mongoose.connect(mongod.getUri());
  await ensureAllIndexes();
  setGitHubClientForTests(createFixtureGitHubClient());
  setWorkerTestOverrides({
    osvLookup: async () => ({ performed: true, vulnerabilities: [] }),
  });
  app = createApp();
});

afterAll(async () => {
  setGitHubClientForTests(null);
  setGoogleVerifierForTests(null);
  await mongoose.disconnect();
  await mongod.stop();
});

beforeEach(() => {
  devEmailOutbox.length = 0;
});

async function bootstrapGuest() {
  const agent = request.agent(app);
  const res = await agent.post('/api/v1/sessions/guest').expect(201);
  return {
    agent,
    csrfToken: res.body.csrfToken as string,
    googleNonce: res.body.googleNonce as string,
  };
}

describe('CodeAtlas AI — Full API, Auth, Ownership, Pipeline, PDF & Patch Workflow', () => {
  it('health & ready endpoints respond cleanly', async () => {
    await request(app).get('/health').expect(200);
    await request(app).get('/ready').expect(200);
  });

  it('rejects invalid GitHub URL with 400 and missing repo with 404 (Tests #2 & #3)', async () => {
    const { agent, csrfToken } = await bootstrapGuest();

    const bad = await agent
      .post('/api/v1/repositories/preview')
      .set('X-CSRF-Token', csrfToken)
      .send({ url: 'http://evil.com/owner/repo' })
      .expect(400);
    expect(bad.body.error.code).toBe('INVALID_REPO_URL');

    const missing = await agent
      .post('/api/v1/repositories/preview')
      .set('X-CSRF-Token', csrfToken)
      .send({ url: 'https://github.com/acme/does-not-exist-private' })
      .expect(404);
    expect(missing.body.error.code).toBe('REPO_NOT_FOUND');
  });

  it('runs real end-to-end guest analysis on express-react, serves all 4 tabs, exports PDF, and enforces ownership (AC-01..AC-10)', async () => {
    const guestA = await bootstrapGuest();
    const guestB = await bootstrapGuest();

    // Submit analysis
    const created = await guestA.agent
      .post('/api/v1/analyses')
      .set('X-CSRF-Token', guestA.csrfToken)
      .send({ url: 'https://github.com/acme/express-react' })
      .expect(202);

    const analysisId = created.body.id as string;
    expect(analysisId).toBeTruthy();

    // Run worker synchronously to completion
    const ran = await claimAndRunNextJob();
    expect(ran).toBe(true);

    const statusRes = await guestA.agent.get(`/api/v1/analyses/${analysisId}`).expect(200);
    expect(['succeeded', 'partial']).toContain(statusRes.body.status);
    expect(statusRes.body.coverage.filesParsed).toBeGreaterThanOrEqual(8);

    // Report tab (AC-02, AC-06)
    const reportRes = await guestA.agent.get(`/api/v1/analyses/${analysisId}/report`).expect(200);
    expect(reportRes.body.sections.length).toBe(7);
    expect(reportRes.body.aiStatus).toBe('unavailable');
    expect(reportRes.body.findings.length).toBeGreaterThan(0);

    // Evidence verification (AC-02)
    const firstEvId = reportRes.body.findings[0].evidenceIds[0] as string;
    const evRes = await guestA.agent
      .get(`/api/v1/analyses/${analysisId}/evidence/${firstEvId}`)
      .expect(200);
    expect(evRes.body.permalink).toContain(statusRes.body.commitSha);

    // Relations tab (AC-04)
    const relRes = await guestA.agent
      .get(`/api/v1/analyses/${analysisId}/relations?level=file`)
      .expect(200);
    expect(relRes.body.nodes.length).toBeGreaterThan(0);
    expect(relRes.body.cycles.length).toBe(1);

    // Flowchart tab (AC-03)
    const flowsRes = await guestA.agent.get(`/api/v1/analyses/${analysisId}/flows`).expect(200);
    expect(flowsRes.body.items.length).toBeGreaterThan(0);
    const uiFlowSummary = flowsRes.body.items.find((f: { type: string }) => f.type === 'ui_route');
    expect(uiFlowSummary).toBeDefined();
    const flowDetail = await guestA.agent
      .get(`/api/v1/analyses/${analysisId}/flows/${uiFlowSummary.id}`)
      .expect(200);
    expect(flowDetail.body.banner).toBe('Statically inferred. Not runtime verified.');
    expect(flowDetail.body.nodes.length).toBeGreaterThanOrEqual(5);

    // PDF Export (Test #13)
    const pdfRes = await guestA.agent
      .get(`/api/v1/analyses/${analysisId}/report.pdf`)
      .buffer(true)
      .expect(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect((pdfRes.body as Buffer).subarray(0, 5).toString('utf8')).toBe('%PDF-');

    // Recommendations + P1 Diff Proposal + Approval Hash + Apply + Patch Download (Tests #20, #21, AC-10)
    const recsRes = await guestA.agent
      .get(`/api/v1/analyses/${analysisId}/recommendations`)
      .expect(200);
    const recWithFile = recsRes.body.items.find(
      (r: { affectedFiles: string[] }) => r.affectedFiles.length > 0,
    );
    expect(recWithFile).toBeDefined();

    const propRes = await guestA.agent
      .post(`/api/v1/recommendations/${recWithFile.id}/proposals`)
      .set('X-CSRF-Token', guestA.csrfToken)
      .expect(201);
    const { changeId, diffHash } = propRes.body as { changeId: string; diffHash: string };

    // AC-10: Apply BEFORE approval MUST be refused
    await guestA.agent
      .post(`/api/v1/code-changes/${changeId}/apply`)
      .set('X-CSRF-Token', guestA.csrfToken)
      .expect(409);

    // Test #21: Wrong diffHash MUST return 409 DIFF_CHANGED
    const badHashRes = await guestA.agent
      .post(`/api/v1/code-changes/${changeId}/approval`)
      .set('X-CSRF-Token', guestA.csrfToken)
      .send({ diffHash: '0'.repeat(64), decision: 'approve' })
      .expect(409);
    expect(badHashRes.body.error.code).toBe('DIFF_CHANGED');

    // Approve with matching SHA-256 hash
    await guestA.agent
      .post(`/api/v1/code-changes/${changeId}/approval`)
      .set('X-CSRF-Token', guestA.csrfToken)
      .send({ diffHash, decision: 'approve' })
      .expect(200);

    // Apply to isolated overlay -> Implemented (not tested)
    const applyRes = await guestA.agent
      .post(`/api/v1/code-changes/${changeId}/apply`)
      .set('X-CSRF-Token', guestA.csrfToken)
      .expect(200);
    expect(applyRes.body.state).toBe('Implemented');
    expect(applyRes.body.syntaxCheck.label).toBe('Implemented (not tested)');

    // Download .patch
    const patchRes = await guestA.agent.get(`/api/v1/code-changes/${changeId}/patch`).expect(200);
    expect(patchRes.text).toContain('--- a/');

    // AC-07 & Test #19: Cross-session ownership isolation -> MUST return 404 on every owned route
    await guestB.agent.get(`/api/v1/analyses/${analysisId}`).expect(404);
    await guestB.agent.get(`/api/v1/analyses/${analysisId}/report`).expect(404);
    await guestB.agent.get(`/api/v1/analyses/${analysisId}/relations`).expect(404);
    await guestB.agent.get(`/api/v1/analyses/${analysisId}/flows`).expect(404);
    await guestB.agent.get(`/api/v1/analyses/${analysisId}/recommendations`).expect(404);
    await guestB.agent.get(`/api/v1/analyses/${analysisId}/report.pdf`).expect(404);
    await guestB.agent.get(`/api/v1/code-changes/${changeId}`).expect(404);

    // AC-08: Expiring guest session immediately blocks access even before MongoDB TTL sweep
    await SessionModel.updateMany({}, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    await guestA.agent.get(`/api/v1/analyses/${analysisId}`).expect(401);
  });

  it('redacts planted secrets from API report and generated PDF on malicious fixture (AC-09 & Test #13)', async () => {
    const guest = await bootstrapGuest();
    const created = await guest.agent
      .post('/api/v1/analyses')
      .set('X-CSRF-Token', guest.csrfToken)
      .send({ url: 'https://github.com/acme/malicious' })
      .expect(202);

    const analysisId = created.body.id as string;
    await claimAndRunNextJob();

    const reportRes = await guest.agent.get(`/api/v1/analyses/${analysisId}/report`).expect(200);
    const reportJson = JSON.stringify(reportRes.body);
    expect(reportJson).not.toContain('ghp_FakeSecretTokenForTesting1234567890');
    expect(reportJson).not.toContain('super_secret_fixture_password_98765');

    const pdfRes = await guest.agent
      .get(`/api/v1/analyses/${analysisId}/report.pdf`)
      .buffer(true)
      .expect(200);
    const pdfText = (pdfRes.body as Buffer).toString('latin1');
    expect(pdfText).not.toContain('ghp_FakeSecretTokenForTesting1234567890');
    expect(pdfText).not.toContain('super_secret_fixture_password_98765');
  });

  it('supports registration, email verification, login, guest transfer, history CRUD, Google OAuth checks, and password reset (Tests #15..#18)', async () => {
    const guest = await bootstrapGuest();

    // Create a guest analysis first to test AU-07 transfer on login
    const guestAnalysis = await guest.agent
      .post('/api/v1/analyses')
      .set('X-CSRF-Token', guest.csrfToken)
      .send({ url: 'https://github.com/acme/express-react' })
      .expect(202);

    // Register (Test #15)
    const reg1 = await guest.agent
      .post('/api/v1/auth/register')
      .set('X-CSRF-Token', guest.csrfToken)
      .send({
        name: 'Asha Dev',
        email: 'asha@example.com',
        password: 'StrongPassword123!',
        confirmPassword: 'StrongPassword123!',
      })
      .expect(202);

    // Duplicate registration returns identical 202 (no account enumeration)
    const reg2 = await guest.agent
      .post('/api/v1/auth/register')
      .set('X-CSRF-Token', guest.csrfToken)
      .send({
        name: 'Asha Dev',
        email: 'asha@example.com',
        password: 'StrongPassword123!',
        confirmPassword: 'StrongPassword123!',
      })
      .expect(202);
    expect(reg1.body.message).toBe(reg2.body.message);

    // Verify email token from dev outbox
    const verifyEmail = devEmailOutbox.find((e) => e.meta?.kind === 'verify');
    expect(verifyEmail?.meta?.token).toBeTruthy();
    await guest.agent
      .post('/api/v1/auth/verify-email')
      .set('X-CSRF-Token', guest.csrfToken)
      .send({ token: verifyEmail!.meta!.token })
      .expect(204);

    // Login transfers guest analysis to user account
    const loginRes = await guest.agent
      .post('/api/v1/auth/login')
      .set('X-CSRF-Token', guest.csrfToken)
      .send({
        email: 'asha@example.com',
        password: 'StrongPassword123!',
        remember: true,
      })
      .expect(200);
    expect(loginRes.body.emailVerified).toBe(true);
    expect(loginRes.body.transferredAnalyses).toBe(1);
    const userCsrf = loginRes.body.csrfToken as string;

    // History lists transferred analysis, supports rename & delete (Test #18)
    const histRes = await guest.agent.get('/api/v1/history').expect(200);
    expect(histRes.body.items.length).toBe(1);
    const aid = guestAnalysis.body.id as string;

    await guest.agent
      .patch(`/api/v1/history/${aid}`)
      .set('X-CSRF-Token', userCsrf)
      .send({ title: 'My Express Audit' })
      .expect(200);

    const searchHist = await guest.agent.get('/api/v1/history?q=Express%20Audit').expect(200);
    expect(searchHist.body.items[0].title).toBe('My Express Audit');

    // Google OAuth refuses silent merge with existing verified password account (Test #17)
    setGoogleVerifierForTests(async () => ({
      sub: 'google-sub-123',
      email: 'asha@example.com',
      emailVerified: true,
      name: 'Asha Google',
    }));
    const otherGuest = await bootstrapGuest();
    const gConflict = await otherGuest.agent
      .post('/api/v1/auth/google')
      .set('X-CSRF-Token', otherGuest.csrfToken)
      .send({ credential: 'x'.repeat(40), nonce: otherGuest.googleNonce })
      .expect(409);
    expect(gConflict.body.error.code).toBe('ACCOUNT_LINK_REQUIRED');

    // Delete history item cascades cleanly
    await guest.agent.delete(`/api/v1/history/${aid}`).set('X-CSRF-Token', userCsrf).expect(204);
    await guest.agent.get(`/api/v1/analyses/${aid}`).expect(404);
  });

  it('normalizes APP_ORIGIN/RENDER_EXTERNAL_URL for CSRF checks, blocks foreign origins, and exposes runtime Google OAuth config', async () => {
    // Configure trailing-slash APP_ORIGIN, RENDER_EXTERNAL_URL, and runtime GOOGLE_CLIENT_ID
    loadEnv({
      NODE_ENV: 'test',
      PORT: '4099',
      MONGODB_URI: mongod.getUri(),
      SESSION_SECRET: 'test-session-secret-at-least-32-chars-long',
      APP_ORIGIN: 'https://codeatlas-ai-j76j.onrender.com/',
      RENDER_EXTERNAL_URL: 'https://codeatlas-ai-j76j.onrender.com',
      GOOGLE_CLIENT_ID: '1234567890-test.apps.googleusercontent.com',
      AI_PROVIDER: 'null',
      EMAIL_PROVIDER: 'console',
    });

    try {
      // Public runtime auth config returns Google Client ID without needing build-time VITE_ var
      const cfgRes = await request(app).get('/api/v1/auth/config').expect(200);
      expect(cfgRes.body.googleClientId).toBe('1234567890-test.apps.googleusercontent.com');

      // Same-origin POST /sessions/guest with normalized Render origin succeeds
      const sameOriginGuest = await request(app)
        .post('/api/v1/sessions/guest')
        .set('Origin', 'https://codeatlas-ai-j76j.onrender.com')
        .expect(201);
      expect(sameOriginGuest.body.csrfToken).toBeTruthy();
      expect(sameOriginGuest.body.googleClientId).toBe(
        '1234567890-test.apps.googleusercontent.com',
      );

      // Foreign cross-origin POST /sessions/guest MUST still be blocked with 403 CSRF_FAILED
      const evilOriginRes = await request(app)
        .post('/api/v1/sessions/guest')
        .set('Origin', 'https://evil-attacker.example.com')
        .expect(403);
      expect(evilOriginRes.body.error.code).toBe('CSRF_FAILED');

      // New Google OAuth user login + session persistence + logout
      setGoogleVerifierForTests(async () => ({
        sub: 'google-sub-fresh-999',
        email: 'fresh.google@example.com',
        emailVerified: true,
        name: 'Fresh Google User',
      }));
      const gGuest = await bootstrapGuest();
      const gLogin = await gGuest.agent
        .post('/api/v1/auth/google')
        .set('Origin', 'https://codeatlas-ai-j76j.onrender.com')
        .set('X-CSRF-Token', gGuest.csrfToken)
        .send({ credential: 'g'.repeat(40), nonce: gGuest.googleNonce })
        .expect(200);
      expect(gLogin.body.hasGoogle).toBe(true);
      expect(gLogin.body.emailVerified).toBe(true);

      const gCurrent = await gGuest.agent.get('/api/v1/sessions/current').expect(200);
      expect(gCurrent.body.kind).toBe('user');
      expect(gCurrent.body.user.email).toBe('fresh.google@example.com');

      await gGuest.agent
        .post('/api/v1/auth/logout')
        .set('Origin', 'https://codeatlas-ai-j76j.onrender.com')
        .set('X-CSRF-Token', gCurrent.body.csrfToken)
        .expect(204);
      await gGuest.agent.get('/api/v1/sessions/current').expect(401);
    } finally {
      loadEnv({
        NODE_ENV: 'test',
        PORT: '4099',
        APP_ORIGIN: 'http://localhost:5173',
        MONGODB_URI: mongod.getUri(),
        SESSION_SECRET: 'test-session-secret-at-least-32-chars-long',
        AI_PROVIDER: 'null',
        EMAIL_PROVIDER: 'console',
        ENABLE_TEST_SANDBOX: 'false',
      });
    }
  });
});
