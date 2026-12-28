# CodeAtlas AI — API Reference (`/api/v1`)

All endpoints return JSON unless otherwise specified. Errors follow the standard envelope:

```json
{
  "error": {
    "code": "REPO_NOT_FOUND",
    "message": "Repository not found or not public.",
    "details": [],
    "requestId": "req_1a2b3c4d5e6f7a8b"
  }
}
```

## Authentication & CSRF Rules

- Session cookie: `__Host-sid` in production (`HttpOnly`, `Secure`, `SameSite=Lax`), `sid` in local HTTP development.
- Every state-changing request (`POST`, `PATCH`, `DELETE`) requires `X-CSRF-Token` matching the session's current token (except `POST /api/v1/sessions/guest` bootstrap, which still enforces `Origin` and rate limits).
- Any resource not owned by the active session/user—or past its guest `expiresAt`—returns `404 NOT_FOUND`.

## Endpoints

### Health & Diagnostics

- `GET /health` — Process liveness check (`200 { status: "ok", service: "codeatlas-api", time }`).
- `GET /ready` — Database readiness check (`200 { status: "ready", database: "connected" }`, `503` otherwise).
- `GET /api/v1/ai/health` — Safe non-secret AI provider availability check (`configuredProvider`, `provider`, `model`, `available`, `checkedAt`, `reason`). Requires an authenticated user session in production; never exposes API keys.

### Sessions, Auth & Profile

- `GET /api/v1/auth/config` — Public runtime auth configuration (`googleClientId`, `googleConfigured`, `emailDeliveryConfigured`).
- `POST /api/v1/sessions/guest` — Create 24-hour guest session (`201 { expiresAt, csrfToken, googleNonce }`).
- `GET /api/v1/sessions/current` — Hydrate current guest/user session & fresh CSRF token (`401` if none).
- `DELETE /api/v1/sessions/guest` — Delete guest session and cascade-delete its analyses (`204`).
- `POST /api/v1/auth/register` — Register account in MongoDB with Argon2id hashing, transfer guest analyses, rotate into authenticated session (`201`), and reject duplicate emails with `409 EMAIL_ALREADY_REGISTERED`.
- `POST /api/v1/auth/verify-email` — Consume 24h single-use verification token (`204`).
- `POST /api/v1/auth/verify-email/resend` — Re-send verification email (`202`).
- `POST /api/v1/auth/login` — Authenticate, rotate session, transfer guest analyses (`200`).
- `POST /api/v1/auth/logout` — Revoke session and clear cookie (`204`).
- `POST /api/v1/auth/google` — Verify Google Identity Services ID token + nonce (`200`, `409 ACCOUNT_LINK_REQUIRED` if matching verified password account).
- `POST /api/v1/auth/google/link` — Explicitly link Google to an authenticated password account (`204`).
- `POST /api/v1/auth/password/forgot` — Issue 30m reset token (`202` identical response).
- `POST /api/v1/auth/password/reset` — Reset password and revoke all active sessions (`204`).
- `GET /api/v1/me`, `PATCH /api/v1/me`, `DELETE /api/v1/me` — Read, rename, or verified cascade-delete user account.

### Repositories & Analyses

- `POST /api/v1/repositories/preview` — Validate GitHub URL & return public repo metadata + commit SHA.
- `GET /api/v1/repositories/:id` — Fetch metadata for a repository owned by an analysis.
- `POST /api/v1/analyses` — Enqueue analysis (supports `ref`, `scopePath`, `Idempotency-Key`, and SHA cache reuse; automatically bypasses stale `aiStatus !== 'available'` caches when an AI provider is enabled) (`202`).
- `GET /api/v1/analyses/:id` — Status, stages, coverage, detected tech, limitations, and `createdAt`.
- `GET /api/v1/analyses/:id/events` — Server-Sent Events stream (`progress` and `complete` events, DB state replay on connect).
- `POST /api/v1/analyses/:id/retry` — Retry `failed` or `partial` analysis (`202`).
- `POST /api/v1/analyses/:id/cancel` — Cancel `queued` or `running` analysis (`202`).

### Results

- `GET /api/v1/analyses/:id/report` — 10 narrative sections (`executive_summary` through `ai_engineering_assessment`), charts, findings, `aiStatus`, `aiProvider`, `aiModel`, `aiErrors`, `droppedAiClaims`, and `ETag`. Paired with `/recommendations` in the 14-section Report UI.
- `GET /api/v1/analyses/:id/report.pdf` — Vector `pdfmake` PDF download exporting all 14 numbered sections + Coverage & Limitations Appendix (5/hour rate limit).
- `GET /api/v1/analyses/:id/flows` & `GET /api/v1/analyses/:id/flows/:flowId` — Detected entry points and statically inferred flow graph.
- `GET /api/v1/analyses/:id/relations` — Aggregated graph (`level=directory|file|symbol`, `parent`, `types`, `confidence`, max 300 nodes / 600 edges).
- `GET /api/v1/analyses/:id/relations/search?q=` — Search indexed nodes.
- `GET /api/v1/analyses/:id/nodes/:key` & `GET /api/v1/analyses/:id/nodes/:key/impact?depth=3` — Node neighborhood, findings, permalink, and reverse Impact View.
- `GET /api/v1/analyses/:id/source?path=&start=&end=` — Redacted source range (max 300 lines) fetched at pinned commit SHA.
- `GET /api/v1/analyses/:id/evidence/:evidenceId` — Stored redacted evidence excerpt & GitHub permalink.

### Improvements, Code Changes & History

- `GET /api/v1/analyses/:id/recommendations` — Priority-ranked recommendations supporting `?type=engineering|product_feature`, returning `items`, `engineeringCount`, `productFeatureCount`, and `rulesRun`.
- `GET /api/v1/recommendations/:id` & `PATCH /api/v1/recommendations/:id` — Detail, save toggle, dismiss.
- `POST /api/v1/recommendations/:id/proposals` — Generate verified unified diff (<=3 files, blocks CI/lockfiles/manifests/env).
- `GET /api/v1/code-changes/:id`, `POST /api/v1/code-changes/:id/approval`, `POST /api/v1/code-changes/:id/apply`, `GET /api/v1/code-changes/:id/patch` — Diff review, SHA-256-bound approval, isolated overlay syntax re-check, and `.patch` download.
- `POST /api/v1/code-changes/:id/test-runs` — Returns `503 FEATURE_UNAVAILABLE` when `ENABLE_TEST_SANDBOX=false`.
- `GET /api/v1/history`, `PATCH /api/v1/history/:analysisId`, `DELETE /api/v1/history/:analysisId`, `GET /api/v1/history/implementations`.
- `GET /api/v1/search-history`, `POST /api/v1/search-history`, `DELETE /api/v1/search-history`.
