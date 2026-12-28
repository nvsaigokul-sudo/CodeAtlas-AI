# CodeAtlas AI — Testing & Verification Report

- **Last Executed:** 2026-12-28
- **Environment:** Windows workstation, Node.js `v24.17.0`, Vitest `5.1.2`, Playwright `1.66.1` (Chrome channel), TypeScript `6.0.3`, Vite `8.4.6`
- **Live Production URL Verified:** https://codeatlas-ai-j76j.onrender.com

---

## 1. Execution Summary

| Verification Gate            | Command                                                            | Scope                                                                                                      | Result                                       | Measured Duration |
| ---------------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- | -------------------------------------------- | ----------------: |
| TypeScript Check             | `npm run typecheck`                                                | 5 packages + `@codeatlas/api` + `@codeatlas/web`                                                           | **PASSED** (0 errors)                        |              ~5 s |
| ESLint Check                 | `npm run lint`                                                     | Entire monorepo (TS, React Hooks, `jsx-a11y`, boundaries)                                                  | **PASSED** (0 errors, 0 warnings)            |              ~4 s |
| Formatting Check             | `npm run format:check`                                             | Entire monorepo (Prettier)                                                                                 | **PASSED**                                   |              ~2 s |
| Production Build             | `npm run build`                                                    | All 5 packages + API `tsc` + Web Vite build                                                                | **PASSED** (Landing JS = `197.65 kB` gzip)   |     3.02 s (Vite) |
| Unit & Integration Tests     | `npm test`                                                         | 6 Vitest test files, 33 test cases                                                                         | **PASSED** (33 / 33)                         |           24.70 s |
| End-to-End Browser Tests     | `npm run test:e2e` (against `tests/e2e/run-demo-server.ts`)        | 2 Playwright specs across 5 viewports                                                                      | **PASSED** (2 / 2)                           |            10.9 s |
| Production Dependency Audit  | `npm audit --omit=dev`                                             | Production runtime dependencies                                                                            | **PASSED** (0 vulnerabilities)               |              ~2 s |
| Live Render Production Audit | Playwright + HTTP against `https://codeatlas-ai-j76j.onrender.com` | `/health`, `/ready`, `/api/v1/auth/config`, `/api/v1/ai/health`, `expressjs/cors` analysis, 14-section PDF | **PASSED** (`AI Completed`, `119,202` B PDF) |              Live |

> **Honest Code Coverage Note:** Line/branch code coverage percentages (`vitest --coverage`) were **not** executed in this verification pass; no coverage percentage is claimed here.

---

## 2. Detailed Test Suite Breakdown

### 2.1 Shared Domain & Security Unit Tests

- **File:** [`packages/shared/src/shared.test.ts`](../packages/shared/src/shared.test.ts)
- **Command:** `npx vitest run packages/shared/src/shared.test.ts`
- **Status:** **EXECUTED & PASSED (7 / 7 tests, 17 ms)**
- **What It Verifies:**
  - `parseGitHubRepoUrl`: accepts canonical GitHub URLs, `.git` suffix, trailing slashes, and `/tree/<ref>`; rejects HTTP, non-GitHub hosts, ports, embedded credentials, query strings, fragments, `..` traversal, `127.0.0.1`, and `file://` URLs (SSRF prevention).
  - `normalizeScopePath`: normalizes safe relative directory paths and rejects path traversal (`../`) and absolute Windows drive paths.
  - `redactSecrets` & `redactEnvContent`: scrubs GitHub tokens, AWS keys, MongoDB SRV credentials, secret assignments, and `.env` values while preserving key names.
  - `canTransitionState`: enforces legal recommendation lifecycle transitions (`Identified -> Proposed -> Approved -> Implemented`; blocks skipping approval).
  - `makeNodeKey`: produces normalized cross-platform graph node keys.

### 2.2 Static Analyzer & Parser Tests

- **File:** [`packages/analyzer/src/analyzer.test.ts`](../packages/analyzer/src/analyzer.test.ts)
- **Command:** `npx vitest run packages/analyzer/src/analyzer.test.ts`
- **Status:** **EXECUTED & PASSED (3 / 3 tests, 6,836 ms)**
- **What It Verifies:**
  - `express-react` fixture: parses TypeScript/TSX/React/Express/Mongoose files with 0 parse failures, detects Express v4, React, and Mongoose, extracts Express routes (`GET/POST /api/orders`) and React Router routes (`/orders`), and resolves relative imports (`./routes/orders` -> `server/src/routes/orders.ts`).
  - `spring-rest` fixture: parses 5 Java files using `web-tree-sitter` WASM, detects Spring Boot & Spring Data JPA, extracts `GET/POST /api/users`, and detects `Application.java` `main` method / server bootstrap.
  - Edge-case fixtures (`empty`, `unsupported`, `large-generated`, `broken-syntax`): reports 0 parsed files honestly on empty/Python-only repos, skips excluded directories/minified/generated files with categorized counts, and isolates syntax failures (`src/broken.ts`) without crashing the job.

### 2.3 Multigraph, Cycle Detection, Impact & Flow Tests

- **File:** [`packages/graph/src/graph.test.ts`](../packages/graph/src/graph.test.ts)
- **Command:** `npx vitest run packages/graph/src/graph.test.ts`
- **Status:** **EXECUTED & PASSED (3 / 3 tests, 5,845 ms)**
- **What It Verifies:**
  - Graph referential integrity (zero dangling edges).
  - Tarjan Strongly Connected Components (SCC) circular import detection (`server/src/utils/a.ts <-> server/src/utils/b.ts`).
  - Reverse-BFS Impact View (`computeImpact`) tracing upstream impact from `Order.ts` to `orderService.ts`.
  - Directory-level graph aggregation (`aggregateGraphView`).
  - Full React -> API call -> Express route -> middleware -> controller -> service -> Mongoose model -> response flow inference.
  - Spring Boot Java controller -> service -> repository flow inference (`GET /api/users`).
  - Directory hierarchy and file inventory graph construction for unsupported-language repositories (`main.py`).

### 2.4 Deterministic Static Rules & Secret Redaction Tests

- **File:** [`packages/rules/src/rules.test.ts`](../packages/rules/src/rules.test.ts)
- **Command:** `npx vitest run packages/rules/src/rules.test.ts`
- **Status:** **EXECUTED & PASSED (3 / 3 tests, 9,138 ms)**
- **What It Verifies:**
  - Fires expected rules (`SEC-04`, `REL-01`, `REL-02`, `REL-03`, `MNT-01`, `MNT-03`, `MNT-04`, `IMP-01`) on `express-react` while passing negative check (`DOC-01` not fired because README has Setup instructions).
  - Enforces `"Possibly unused"` wording on `MNT-04` and 100% evidence ID traceability for every finding.
  - Negative fixture verification: `REL-02` does **not** fire on Express 5 projects.
  - `malicious` fixture verification: fires `SEC-01`, `SEC-02`, `SEC-03`, `SEC-05` and verifies planted secrets never appear in serialized findings, evidence, or recommendations (`[REDACTED_SECRET]` enforced).

### 2.5 AI Claim Validation & Provider Factory Tests

- **File:** [`packages/ai/src/ai.test.ts`](../packages/ai/src/ai.test.ts)
- **Command:** `npx vitest run packages/ai/src/ai.test.ts`
- **Status:** **EXECUTED & PASSED (8 / 8 tests, 32 ms)**
- **What It Verifies:**
  - Accepts grounded AI claims citing real files, valid line bounds, and supplied evidence IDs.
  - Rejects claims with missing/unknown evidence IDs, invented file paths, out-of-range line numbers, and forbidden claims (`"All tests passed"`, `"runtime verified"`, `"100% secure"`).
  - Blocks disallowed patch targets (`.github/workflows/*`, `package-lock.json`, `.env`, unrelated files).
  - `NullProvider` throws `AiUnavailableError` cleanly and exposes `unavailableReason`.
  - Provider factory guards: allows `OllamaProvider` locally, strictly forbids `AI_PROVIDER=ollama` in `NODE_ENV=production`, supports `GOOGLE_API_KEY` fallback and quote stripping, resolves legacy/unsupported Gemini models (`gemini-3.8-flash`, `gemini-pro`, `gemini-1.5-*-001`) to `gemini-2.5-flash`.
  - `sanitizeJsonSchemaForGemini()` strips Zod v4 `$schema`, `default`, and `additionalProperties` keywords.
  - `classifyGeminiError()` classifies `auth`, `quota`, `model_not_found`, `timeout`, and `schema` errors while redacting secrets.

### 2.6 Full-Stack API & Integration Tests

- **File:** [`tests/integration/api.test.ts`](../tests/integration/api.test.ts)
- **Command:** `npx vitest run tests/integration/api.test.ts`
- **Status:** **EXECUTED & PASSED (9 / 9 tests, 13,030 ms)**
- **Stack Used:** Supertest + Express 5 (`createApp()`) + `mongodb-memory-server` + real `tar` extraction + real worker pipeline (`claimAndRunNextJob()`).
- **What It Verifies:**
  1. `GET /health` and `GET /ready` responses.
  2. Invalid GitHub URL (`400`) and nonexistent repo (`404`) handling.
  3. Full guest end-to-end analysis of `express-react`: 10-section Report (`executive_summary` first), evidence permalink check, Relations (`cycles.length === 1`), Flowchart (`Statically inferred. Not runtime verified.`), PDF export (`%PDF-`), P1 diff proposal -> premature apply blocked (`409`) -> wrong SHA-256 hash rejected (`409 DIFF_CHANGED`) -> matching hash approval -> overlay apply (`Implemented (not tested)`) -> `.patch` download -> cross-session `404` ownership isolation -> immediate `401` rejection after guest expiry.
  4. Secret redaction across JSON API report and generated PDF bytes on `malicious` fixture.
  5. Registration, email verification, login, guest analysis transfer, history CRUD, Google OAuth account-link guard, and password reset.
  6. `APP_ORIGIN` / `RENDER_EXTERNAL_URL` normalization for CSRF, foreign origin rejection, and `GET /api/v1/auth/config` runtime exposure.
  7. 12-scenario registration, Argon2id hash verification, CSRF, cookie attributes, refresh persistence, login, logout, and guest isolation.
  8. `GET /api/v1/ai/health` non-secret response + hybrid AI persistence of Category A engineering and Category B product feature recommendations + 14-section hybrid PDF export (`>20 KB`).
  9. Missing `GEMINI_API_KEY` diagnostics surfaced in `/api/v1/ai/health` and `report.aiErrors`, plus cache bypass when a prior analysis has `aiStatus: 'unavailable'`.

### 2.7 End-to-End Browser & Responsive Tests (Playwright)

- **Files:** [`tests/e2e/core.spec.ts`](../tests/e2e/core.spec.ts) & [`tests/e2e/run-demo-server.ts`](../tests/e2e/run-demo-server.ts)
- **Command:** Start `npx tsx tests/e2e/run-demo-server.ts` on `http://127.0.0.1:4173`, then run `npm run test:e2e` (using `PW_CHANNEL=chrome` on local Windows or installed Playwright Chromium).
- **Status:** **EXECUTED & PASSED (2 / 2 tests, 10.9 s)**
- **What It Verifies:**
  - Landing page renders with zero horizontal overflow at `1440px`, `768px`, and `360px`.
  - Guest submits `express-react`, navigates to the 14-section Report, verifies independent desktop scrolling (`overflow-y: auto` on sidebar and `report-content-pane`, `window.scrollY === 0` after scrolling content pane) at `1440px` and `1280px`, verifies one-section-at-a-time switching, inline evidence code expansion, `768px` and `390px` zero horizontal overflow, mobile `Sections` drawer switching, and navigation across Flowchart, Relations, and Improvements tabs.

---

## 3. Available Test Fixtures (`tests/fixtures/repos/`)

| Fixture Directory | Purpose                                                                                                                                |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `express-react`   | Full TypeScript React + Express 4 + Mongoose app with circular imports (`utils/a.ts <-> utils/b.ts`), complexity hotspot, and routes   |
| `spring-rest`     | Java Spring Boot + Spring Data JPA app testing `web-tree-sitter` WASM parsing and controller -> service -> repository flows            |
| `malicious`       | Planted secrets, committed `.env`, wildcard CORS with credentials, and `eval`/`exec`/SQL concatenation for `SEC-*` and redaction tests |
| `empty`           | Empty repository handling                                                                                                              |
| `unsupported`     | Python-only repo (`main.py`) verifying language inventory and directory/file graph fallback                                            |
| `large-generated` | Excluded directories, minified bundles, and generated files verifying skip-reason categorization                                       |
| `broken-syntax`   | Intentional syntax error file (`src/broken.ts`) verifying fault-tolerant partial parsing                                               |

---

## 4. Test Execution Matrix (Transparency Summary)

### Executed and Passed

- All 6 Vitest suites (`33 / 33` tests) — `2026-12-28`
- Both Playwright E2E specs (`2 / 2` tests across 5 viewports) — `2026-12-28`
- `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm run build`, `npm audit --omit=dev` — `2026-12-28`
- Live Render verification (`https://codeatlas-ai-j76j.onrender.com`): `/health`, `/ready`, `/api/v1/auth/config`, `/api/v1/ai/health` (`provider: "gemini"`, `model: "gemini-2.5-flash"`, `available: true`), live Gemini-powered `expressjs/cors` analysis (`AI Completed`, 8 engineering + 4 product feature recommendations), and `119,202`-byte 14-section PDF — `2026-12-28`

### Executed and Failed

- **Local automated suites:** 0 failures.
- **Live Render audit note:** An initial Playwright check against Render Free tier timed out at `60 s` while a cold uncached 4-stage Gemini analysis of `expressjs/cors` was running under free-tier CPU + 10 RPM throttling; re-running with a `120 s` wait confirmed the completed Gemini analysis and `119,202`-byte PDF download.

### Exist but Not Executed in GitHub Actions CI

- `.github/workflows/ci.yml` executes `typecheck`, `lint`, `format:check`, `build`, and `npm test` on every push/PR to `main`, but does **not** currently run `npm run test:e2e` (Playwright) automatically in CI.
- Live external OSV.dev network calls are mocked inside unit/integration tests so CI remains deterministic and offline-safe.
- Interactive Google OAuth popup flow cannot be automated in headless Playwright without test Google credentials; server-side token verification and account-linking guards are tested in `tests/integration/api.test.ts`, and live `googleConfigured: true` is verified on Render.

### Missing Tests (Recommended Future Additions)

1. **Dedicated `KotlinParser` unit test fixture** inside `packages/analyzer/src/analyzer.test.ts` (currently verified manually against real repo `nvsaigokul-sudo/SeatSpot`, not yet codified as a fixture in `tests/fixtures/repos/`).
2. **Frontend component unit tests** (Vitest + React Testing Library) for individual UI components (`ReportSectionViews`, `FlowchartTab`, `RelationsTab`, `ImprovementsTab`).
3. **Playwright E2E job in `.github/workflows/ci.yml`** and E2E specs covering authenticated user registration/login, History CRUD, and diff approval/patch download in browser.
4. **Vitest coverage reporting** (`vitest run --coverage`) wired into CI with explicit thresholds.
5. **Isolated P2 test-sandbox execution tests** (deferred because `ENABLE_TEST_SANDBOX=false` in current deployments).
