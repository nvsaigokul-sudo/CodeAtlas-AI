# CodeAtlas AI — Production Error Audit

**Audit Date:** 2026-12-27  
**Production URL Audited:** `https://codeatlas-ai-j76j.onrender.com`  
**Hosting:** Render Docker Web Service (Free Plan, Oregon / US West)  
**Database:** MongoDB Atlas  
**GitHub Repository:** `https://github.com/nvsaigokul-sudo/CodeAtlas-AI` (branch `main`)

---

## 1. Executive Summary & Dependency Chain of Failures

A live probe of `https://codeatlas-ai-j76j.onrender.com` combined with a full source-code audit revealed that **almost all observed frontend failures cascaded from one primary root cause** plus three independent configuration/UX defects:

```text
Render env APP_ORIGIN missing / mismatched / trailing-slash
        │
        ▼
requireOriginCheck() rejects same-origin Origin: https://codeatlas-ai-j76j.onrender.com
        │
        ▼
POST /api/v1/sessions/guest ──► 403 CSRF_FAILED (No session cookie, no CSRF token, no googleNonce)
        │
        ├──► POST /api/v1/analyses (SeatSpot) fails before reaching GitHub
        │      └─► bootstrapSession() swallowed JSON error into generic Error
        │      └─► LandingPage displayed "Could not start repository analysis. Please try again."
        │
        ├──► POST /api/v1/auth/login, /auth/register, /auth/google, /auth/password/forgot
        │      └─► All mutating routes blocked with 403 CSRF_FAILED
        │
        └──► GoogleSignInBlock never received session.googleNonce AND only read build-time VITE_GOOGLE_CLIENT_ID
```

Meanwhile, **MongoDB Atlas connectivity is already live and healthy** in production (`GET /ready` returned `200 OK {"status":"ready","database":"connected"}`), confirming that whitelisting Render Oregon's outbound CIDRs (`74.220.48.0/24` and `74.220.56.0/24`) resolved the earlier `MongooseServerSelectionError`.

---

## 2. Live Production Endpoint Audit Table

Probed directly against `https://codeatlas-ai-j76j.onrender.com` on 2026-12-26T19:52Z (before deploying local fixes):

| API Endpoint                                                                          | Expected Behavior                                                         | Actual Prod Status                                                                                       | Root Cause                                                                                                                                       | Fix Applied / Required                                                                                                                                                      |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /health`                                                                         | `200 OK` liveness check                                                   | `200 OK` (`req_4f076c084b2330f4`)                                                                        | Healthy                                                                                                                                          | No change needed                                                                                                                                                            |
| `GET /ready`                                                                          | `200 OK` when MongoDB connected                                           | `200 OK` `{"status":"ready","database":"connected"}` (`req_8d8695095e4c319b`)                            | Healthy (Render Oregon IP CIDRs resolved initial Atlas failure)                                                                                  | Added startup retry + runtime disconnect/reconnect listeners in `apps/api/src/index.ts`                                                                                     |
| `GET /api/v1/sessions/current`                                                        | `401 AUTH_REQUIRED` when visitor has no cookie; `200` when cookie present | `401 AUTH_REQUIRED` (`req_65e12028c451c417`)                                                             | **Expected behavior** for a first-time unauthenticated visitor                                                                                   | Not a defect; improved frontend `sessionReady` state and CSRF retry handling                                                                                                |
| `POST /api/v1/sessions/guest` (with `Origin: https://codeatlas-ai-j76j.onrender.com`) | `201 Created` + `__Host-sid` cookie + `csrfToken` + `googleNonce`         | `403 CSRF_FAILED` (`req_274ed50c0740ef66`): `"Origin header does not match allowed application origin."` | `env.ts` defaulted `APP_ORIGIN` to `http://localhost:5173`, did not strip trailing slashes, and ignored Render's automatic `RENDER_EXTERNAL_URL` | Normalized `APP_ORIGIN`, added automatic `RENDER_EXTERNAL_URL` fallback & `ALLOWED_ORIGINS` support in `env.ts` + `session.ts`; still strictly blocks cross-origin requests |
| `POST /api/v1/analyses` (`SeatSpot`)                                                  | `202 Accepted` + background job + workspace navigation                    | Blocked upstream at guest bootstrap (`403 CSRF_FAILED`), UI showed generic error                         | Cascaded from `POST /sessions/guest` 403 + `bootstrapSession()` throwing plain `Error` instead of `ApiClientError`                               | Fixed origin check (above) + preserved `ApiClientError` in `apps/web/src/lib/api.ts`; verified `SeatSpot` end-to-end locally                                                |
| `GET /api/v1/auth/config`                                                             | `200 OK` with runtime `{ googleClientId, emailDeliveryConfigured }`       | Did not exist yet (`404`)                                                                                | Frontend relied solely on Docker build-time `VITE_GOOGLE_CLIENT_ID`                                                                              | Added `GET /api/v1/auth/config` + `googleClientId` in session responses so runtime `GOOGLE_CLIENT_ID` works in Docker without rebuild args                                  |
| `POST /api/v1/auth/register`, `/login`, `/google`, `/password/forgot`, `/logout`      | Enforce Origin + rate limit + auth logic                                  | Blocked by `403 CSRF_FAILED` from same Render origin                                                     | Same `APP_ORIGIN` mismatch in `requireOriginCheck`                                                                                               | Fixed via `getAllowedOrigins(env)` normalization; regression-tested in `tests/integration/api.test.ts`                                                                      |

---

## 3. Detailed Audit of All 12 Reported Areas

### Issue 1 — MongoDB Atlas Connection Failure

- **Observed Production Evidence:** `GET https://codeatlas-ai-j76j.onrender.com/ready` returned `200 OK {"status":"ready","database":"connected"}`.
- **Previously Observed Error:** `MongooseServerSelectionError` occurred before Render's Oregon outbound IP ranges (`74.220.48.0/24`, `74.220.56.0/24`) were whitelisted in MongoDB Atlas Network Access.
- **Code Gaps Found in `apps/api/src/index.ts`:**
  1. Single-shot `mongoose.connect()` exited immediately (`process.exit(1)`) on any transient startup blip.
  2. Missing `family: 4`, `socketTimeoutMS: 45_000`, and `heartbeatFrequencyMS: 10_000` driver options.
  3. Missing `mongoose.connection.on('disconnected' | 'reconnected' | 'error')` operational logs.
- **Runtime Availability Behavior Verified:** In `apps/api/src/app.ts` lines 38–59, if MongoDB disconnects transiently after startup, Express does **not** crash: `/health` stays `200`, `/ready` returns `503`, and `/api/v1/*` returns `503 CAPACITY_REACHED ("Database unavailable.")` until the driver reconnects.

### Issue 2 — Guest Session `POST /api/v1/sessions/guest` Returning `403 Forbidden`

- **Root Cause (Confirmed Live):** `apps/api/src/middleware/session.ts` (`requireOriginCheck`) checked `allowed.has(req.headers.origin)` where `allowed` only contained `env.APP_ORIGIN` (default `http://localhost:5173`), `http://localhost:${PORT}`, and `http://127.0.0.1:${PORT}`.
  - If `APP_ORIGIN` was unset on Render, or had a trailing slash (`https://codeatlas-ai-j76j.onrender.com/`), or pointed to a different hostname, `allowed.has('https://codeatlas-ai-j76j.onrender.com')` returned `false` and threw `403 CSRF_FAILED`.
  - Render automatically injects `RENDER_EXTERNAL_URL=https://codeatlas-ai-j76j.onrender.com`, which `env.ts` never read.
- **Empty POST Body Check:** Confirmed `express.json()` and `POST /sessions/guest` handle `Content-Length: 0` cleanly; the empty body was **not** the cause of the 403.

### Issue 3 — `GET /api/v1/sessions/current` Returning `401 Unauthorized`

- **Root Cause:** Intentional, expected design (PRD Section 16.5). On first visit, no `__Host-sid` cookie exists, so `GET /sessions/current` returns `401 AUTH_REQUIRED`, triggering `bootstrapSession()` to call `POST /sessions/guest`.
- **Newly Discovered Session Bugs:**
  1. `apps/web/src/lib/api.ts`: `bootstrapSession()` threw `new Error('Could not initialize guest session.')`, losing the server's `ApiClientError` code and message.
  2. `apps/web/src/lib/api.ts`: No single automatic retry if a synchronizer `X-CSRF-Token` became stale across multiple browser tabs.
  3. `apps/web/src/lib/store.ts` & `SettingsPage`: Missing `sessionReady` flag caused `/settings` to flash the "Log in" prompt and initialize the Display Name input as `""` after a page refresh.

### Issue 4 — Repository Analysis Fails on `https://github.com/nvsaigokul-sudo/SeatSpot`

- **Root Cause:** Directly cascaded from Issue 2 (`403 CSRF_FAILED` on `POST /sessions/guest`) + Issue 3 (`bootstrapSession()` throwing plain `Error`), causing `LandingPage.tsx` line 100 to display `"Could not start repository analysis. Please try again."`.
- **Real Repository Verification (`nvsaigokul-sudo/SeatSpot`):**
  - Public repository (`private: false`), `defaultBranch: main`, `commitSha: 84606bbaa5bc137df2ae8c8aed7e478f2d31b3ca`.
  - `sizeKb: 14837` (~14.85 MB tarball), cleanly under `MAX_ARCHIVE_MB = 25`.
  - Languages on GitHub: `Kotlin: 65394`, `Java: 2315`.
  - Actual pipeline execution locally: downloaded 15,574,700 bytes, extracted 107 files, discovered 66 files, parsed 1 Java file (`app/pgfix/PGPropertyMaxResultBufferParser.java`, 4 symbols, 0 errors), honestly skipped 42 unsupported-language files (including 9 Kotlin files), built 6 graph nodes / 7 edges, ran 16 static rules -> 2 real findings + 2 recommendations + 2 evidence records, and generated a 57,120-byte PDF report.
  - **Note on GitHub Rate Limits:** Without `GITHUB_TOKEN`, GitHub allows only **60 API requests/hour per Render shared outbound IP**. Setting a read-only GitHub PAT (`GITHUB_TOKEN`) raises this to 5,000 requests/hour and prevents `403/429` GitHub rate-limit failures on Render Free shared IPs.

### Issue 5 — Google OAuth Not Configured / Placeholder Shown in Production

- **Root Causes:**
  1. `apps/web/src/features/auth/AuthPages.tsx` ONLY read `import.meta.env.VITE_GOOGLE_CLIENT_ID`, which Vite inlines at **Docker build time**. On Render Docker services, setting `GOOGLE_CLIENT_ID` as a runtime env var never populated `VITE_GOOGLE_CLIENT_ID`.
  2. When empty, the login page displayed an internal developer message (`Google sign-in is ready once VITE_GOOGLE_CLIENT_ID is configured.`) to end users.
  3. `RegisterPage` had no Google Sign-In button, `GoogleSignInBlock` used a hardcoded `width: 360` (overflowing narrow viewports) and appended duplicate `<script>` tags across page transitions, and `SettingsPage` did not expose `POST /auth/google/link` or Google re-authentication for `DELETE /me`.
  4. Helmet CSP `imgSrc` did not include `https://*.googleusercontent.com` for Google avatar images inside the GSI button.

### Issue 6 — Login, Signup, Forgot Password, Reset Password & Settings UI Defects

- `ForgotPasswordPage`: Missing `catch` block caused unhandled promise rejections and silent failures on rate-limit/validation errors; missing "Back to Log in" navigation.
- `ResetPasswordPage`: Missing `busy` disabled state, missing `?token=` validation, missing password visibility toggle, and missing client-side length/match validation.
- `SettingsPage`: `Resend verification` button had no loading, success, or error feedback; Display Name initialized empty on reload; Google-only users could not delete their account because only password confirmation was rendered.

### Issue 7 — Frontend/Backend Communication & SSE Hardening

- Same-origin `/api/v1/*` proxy & static serving in `apps/api/src/app.ts` are architecturally sound.
- `GET /analyses/:id/events` (SSE) lacked a `res.writableEnded` guard before writing keepalive/progress frames and did not clear `keepAlive` immediately on `complete`. Fixed in `apps/api/src/routes/analysisRoutes.ts`.

### Issue 8 — Background Jobs on Render Free Tier

- **Verified Architecture (`apps/api/src/jobs/queue.ts`):** Jobs persist in MongoDB (`analyses` collection) with atomic `findOneAndUpdate`, 60-second `leaseUntil`, 15-second heartbeat renewal, idempotent partial-output cleanup on retry, and up to 3 attempts (10s / 60s / 300s backoff).
- **Render Free Reality (Honest Limitation):** Render Free spins down idle services after ~15 minutes of zero HTTP traffic and wipes `/tmp`. If the container sleeps mid-job, the job is **not lost** — MongoDB retains the `running` record, the 60s lease expires, and on the next incoming request `startInProcessWorker()` reclaims and re-runs the job cleanly from GitHub. However, jobs will **not** advance while the Free instance is asleep, and AST parsing currently runs in-process (concurrency = 1).

### Issue 9 — Four Core Workspace Features

- Verified across real fixtures (`express-react`, `malicious`, `java-spring`) and live `nvsaigokul-sudo/SeatSpot`:
  - **Report:** 7 structured sections, Recharts + accessible HTML tables, clickable Evidence dialog, and `pdfmake` vector PDF export — **Implemented & Tested**.
  - **Flowchart:** Entry points, React Flow + ELK layout, permanent `"Statically inferred. Not runtime verified."` banner, accessible Outline view, node inspector — **Implemented & Tested**. Note: Kotlin-dominant repos like `SeatSpot` legitimately show `"No supported flow patterns detected"` (JS/TS/Java v1 scope).
  - **Relations:** Directory/File/Symbol aggregation, Tarjan SCC circular-dependency banner, 3-hop reverse Impact View, Graph + Table views, GitHub permalink — **Implemented & Tested**.
  - **Improvements:** Prioritized list, filters, Save/Dismiss, P1 diff proposal, CodeMirror 6 Side-by-Side & Unified diff, SHA-256 `diffHash` approval, isolated overlay syntax check, `.patch` download — **Implemented & Tested**. P2 isolated test-execution sandbox remains intentionally disabled (`ENABLE_TEST_SANDBOX=false`) per PRD D1.

### Issue 10 — Security Audit

- Verified intact and hardened: Argon2id password hashing (19 MiB), SHA-256 hashed session tokens in `__Host-sid` (`HttpOnly`, `Secure`, `SameSite=Lax`), strict canonical Origin matching + per-session `X-CSRF-Token`, SSRF-safe GitHub URL parser + redirect host allowlist, Tar-Slip/symlink extraction guards, Mongoose `sanitizeFilter: true` + `mongoose.trusted()`, secret redaction before DB/PDF/AI, `404` anti-enumeration ownership checks, non-merging Google OAuth protection (`409 ACCOUNT_LINK_REQUIRED`), and zero execution of untrusted repository code.
- **Remaining Security Trade-Offs:** Short-window rate limits (`apps/api/src/middleware/rateLimit.ts`) remain in-memory `Map` (fine for single Render Free instance; should move to Redis/MongoDB if scaled horizontally). Daily analysis quotas already persist in MongoDB (`JobsUsageModel`).

### Issue 11 — Build & Dependency Warnings

1. **2 High-Severity `npm audit` Findings:** Both originated from `parse5` inside `jsdom@26.1.0`, which was an **unused** `devDependency` in `apps/web/package.json`. Production dependencies (`npm audit --omit=dev`) already had **0 vulnerabilities**. Removing unused `jsdom` (plus unused `@testing-library/*` and `yauzl`) brought full `npm audit` to **0 vulnerabilities**.
2. **`argon2` Install-Script Warning:** `argon2@0.45.3` includes prebuilt N-API v8 binaries (`prebuilds/linux-x64/argon2.glibc.node`) matching `node:24-slim` in Docker. Running `npm ci --omit=dev` (without `--ignore-scripts`) executes `node-gyp-build`, detects the prebuild cleanly, and requires no C++ build tools.
3. **Vite `[MISSING_NAME_OPTION_FOR_IIFE_EXPORT]` Warning:** Caused by bundling `elkjs/lib/elk-worker.min.js` as a classic IIFE worker without `worker.rollupOptions.output.name`. Fixed in `apps/web/vite.config.ts` (`name: 'elkWorker'`).
4. **1.44 MB `elk-worker.min.js` Bundle:** Verified via Vite build output that `elkLayout.ts` is ONLY imported by lazy-loaded `FlowchartTab` and `RelationsTab`. The Landing page (`188.77 kB` gzip total initial JS) and Report tab **never** download `elk-worker.min.js`.

### Issue 12 — Docker & Render Deployment

- Multi-stage `Dockerfile` (`node:24-slim` builder + `node:24-slim` non-root `USER node` runner, `PORT=10000`, `HEALTHCHECK` on `/health`) is clean and self-contained with zero local-machine dependencies.
- Local Docker Desktop engine daemon was stopped during this audit (`docker info` exited 1), so a local `docker build` could not be executed on this workstation; Render's Docker build pipeline will execute the exact same `Dockerfile` once approved and pushed.
