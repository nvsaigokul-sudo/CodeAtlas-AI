# CodeAtlas AI — Implementation Verification Report

> **Audit date:** 26 December 2026 | **Audited commit:** `713fde1` | **Runtime:** Node.js `v24.17.0`, npm `11.13.0`, TypeScript `~6.0.3`
>
> Every status below is derived strictly from inspecting the implemented source code and executing real build, lint, test, and coverage commands. No test results or feature capabilities are fabricated.

---

## 1. Implementation Status Matrix (4-Tier Honest Classification)

### Tier 1 — Implemented and Tested (Verified by Automated Tests)

| Capability                                                                                                                                                        | Verification Evidence                                                                                                                                                                      |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **FR-02 / SSRF GitHub URL validation & scope path validation**                                                                                                    | `packages/shared/src/shared.test.ts` (7 tests) + `tests/integration/api.test.ts` (`INVALID_REPO_URL` 400, `REPO_NOT_FOUND` 404).                                                           |
| **Secret detection & redaction (`[REDACTED_SECRET]`) across DB, API report, and PDF**                                                                             | `packages/shared/src/shared.test.ts`, `packages/rules/src/rules.test.ts`, `tests/integration/api.test.ts` (AC-09 verified against planted secrets in `malicious` fixture & raw PDF bytes). |
| **JS/TS AST parsing (`ts-morph` on TS 6.0.3)**                                                                                                                    | `packages/analyzer/src/analyzer.test.ts` (`express-react`, `empty`, `unsupported`, `large-generated`, `broken-syntax` — **86.54% line coverage**).                                         |
| **Java AST parsing (`web-tree-sitter` + `@vscode/tree-sitter-wasm`)**                                                                                             | `packages/analyzer/src/analyzer.test.ts` (`spring-rest` — **90.21% line coverage**).                                                                                                       |
| **Directed multigraph, directory/file/symbol aggregation, Tarjan SCC cycles, Impact BFS**                                                                         | `packages/graph/src/graph.test.ts` + `tests/integration/api.test.ts` (**84.64% line coverage**).                                                                                           |
| **Static Execution Flow Inference (Express+React AC-03 & Spring Boot)**                                                                                           | `packages/graph/src/graph.test.ts` + `tests/integration/api.test.ts` (**90.64% line coverage**).                                                                                           |
| **Deterministic Rules (`SEC-01..05`, `REL-01..03`, `MNT-01`, `MNT-03`, `MNT-04`, `DOC-01`, `IMP-01`) + Express 4 vs 5 negative check**                            | `packages/rules/src/rules.test.ts` (**85.38% line coverage**; 100% evidence linkage verified).                                                                                             |
| **AI Claim Validator & Disallowed Diff Path Validator + `NullProvider`**                                                                                          | `packages/ai/src/ai.test.ts` (**92.45% line coverage** on `validator.ts`).                                                                                                                 |
| **Safe Streaming Tarball Extraction (`tar@8`) & 9-Stage MongoDB Pipeline**                                                                                        | `tests/integration/api.test.ts` (real `.tar.gz` creation -> `safeExtractTarGz` -> `claimAndRunNextJob` -> all 4 API views).                                                                |
| **7-Section Report Assembly & Vector `pdfmake` PDF Export**                                                                                                       | `tests/integration/api.test.ts` (verifies `%PDF-` header, 7 sections, `aiStatus: 'unavailable'`, zero leaked secrets).                                                                     |
| **Guest Sessions, 24h API-Layer Expiry Check, & Centralized `404` Ownership Isolation**                                                                           | `tests/integration/api.test.ts` (AC-07 verified across 7 owned routes; AC-08 expiry verified immediately before MongoDB TTL sweep).                                                        |
| **Registration (anti-enumeration), Email Verification, Login, Guest Transfer (AU-07), History CRUD, Google Account-Link Conflict Guard**                          | `tests/integration/api.test.ts` (Tests #15–#18).                                                                                                                                           |
| **P1 Code Changes: Diff Proposal, SHA-256 Approval, `DIFF_CHANGED` Rejection, Refused Unapproved Apply (AC-10), Overlay Apply + Syntax Check, `.patch` Download** | `tests/integration/api.test.ts` (Tests #20, #21, AC-10).                                                                                                                                   |

### Tier 2 — Implemented, Compiles & Lints Cleanly, But Not Yet End-to-End Tested

| Capability                                                                                             | Why Not Fully Tested Yet                                                                                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Live `RealGitHubClient` against `api.github.com` / `codeload.github.com`**                           | Integration tests swap in a fixture tarball client to avoid flaky external network calls in CI; live GitHub calls need manual/smoke verification with `GITHUB_TOKEN`.                                                                                                                |
| **Live `GeminiProvider` (`@google/genai`) structured output calls**                                    | No `AI_API_KEY` was configured in this workspace (`providers.ts` line coverage is 9.43%).                                                                                                                                                                                            |
| **Live `queryOsvAdvisories` (`packages/rules/src/osvClient.ts`)**                                      | `osvLookup` was stubbed offline in automated tests (`osvClient.ts` coverage is 0%).                                                                                                                                                                                                  |
| **Live `ResendEmailProvider` & `BrevoEmailProvider`**                                                  | No email API key or verified sender domain configured locally; tests used `ConsoleEmailProvider`.                                                                                                                                                                                    |
| **Live Google Identity Services OAuth sign-in (`verifyGoogleIdToken`)**                                | Verified conflict/linking logic via test verifier hook; live JWKS verification requires real `GOOGLE_CLIENT_ID` & browser sign-in.                                                                                                                                                   |
| **Rules `MNT-02` (30-token duplication) & `TST-01` (untested module directory)**                       | Implemented in `maintainabilityRules.ts` and executed in `runRuleEngine`, but lack dedicated targeted positive/negative fixture assertions.                                                                                                                                          |
| **Password Forgot / Reset (`POST /auth/password/forgot`, `/reset`) & Account Deletion (`DELETE /me`)** | Implemented in `authRoutes.ts` and `AuthPages.tsx`, compiles cleanly, not explicitly asserted in `api.test.ts` yet.                                                                                                                                                                  |
| **FR-05 SHA Cache Reuse & `POST /analyses/:id/{retry,cancel}` & SSE live reconnect**                   | Implemented in `analysisRoutes.ts` and `WorkspaceLayout.tsx`, not yet covered by dedicated integration assertions.                                                                                                                                                                   |
| **React 19 Frontend UI, Visual Layout, & Responsive Behavior (`apps/web`)**                            | TypeScript 6 build, Vite bundling, and `eslint-plugin-jsx-a11y` pass with 0 errors; `tests/e2e/core.spec.ts` is written, but Playwright E2E + axe-core + live browser screenshots have **not** been completed (the live browser subagent was canceled by the user before finishing). |
| **Docker Multi-Stage Build (`Dockerfile`, `render.yaml`, `docker-compose.yml`)**                       | Authored and audited against Node 24 / `argon2` / `web-tree-sitter` / Render `PORT=10000` requirements, but `docker build` could not run locally because Docker Desktop's engine daemon was not started.                                                                             |

### Tier 3 — Partially Implemented

| Requirement                                                                           | Actual State & Gap                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Parser isolation in `worker_threads` + 5s per-file timeout (PRD D7 & Section 7.1)** | Worker runs in-process asynchronously via `apps/api/src/jobs/queue.ts` + `worker.ts`, structurally decoupled for extraction, **but** `analyzeDirectory()` runs directly on the API event loop without spawning `worker_threads` or enforcing a hard 5s per-file kill timer.                                 |
| **AI Tasks Scope (PRD 17.2)**                                                         | `worker.ts` invokes `executive_summary` and `final_assessment`, and `codeChangeService.ts` invokes `diff_proposal`. Two additional enum tasks (`section_explanation` and `finding_recommendations`) are declared in `packages/ai/src/types.ts` but not yet wired into `worker.ts`.                          |
| **Backend-only endpoints without dedicated UI screens yet**                           | `GET/POST/DELETE /api/v1/search-history`, `GET /api/v1/history/implementations`, `POST /api/v1/auth/google/link`, and `GET /api/v1/analyses/:id/source` are implemented and route-mounted on Express, but do not yet have dedicated frontend UI components (evidence viewing uses `/evidence/:evidenceId`). |
| **Per-instance vs. distributed short-window rate limiting**                           | Daily analysis quotas persist in MongoDB (`JobsUsageModel`), whereas 15-min API/auth and 1-hour PDF limiters (`middleware/rateLimit.ts`) use an in-memory `Map` (sufficient for 1 Render instance; resets on container restart).                                                                            |

### Tier 4 — Planned & Intentionally Not Implemented (Out of Scope / P2 / P3)

| Requirement                                                                                                       | Status                                                                                                                                                                                           |
| ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **P2 Isolated Sandbox Test Execution (`Tested` / `Verified` states)**                                             | Intentionally disabled (`ENABLE_TEST_SANDBOX=false`); `POST /api/v1/code-changes/:id/test-runs` returns `503 FEATURE_UNAVAILABLE` and the UI explicitly states _Unavailable in this deployment_. |
| **P2 Incremental Re-Analysis & Additional Frameworks (NestJS/Fastify deep flow)**                                 | Not implemented (future P2).                                                                                                                                                                     |
| **P3 Private Repositories, GitHub App / PR Creation, Python/Go AST Parsers, Teams, Runtime Tracing, Light Theme** | Not implemented (future P3 per PRD Section 3 & 25).                                                                                                                                              |

---

## 2. Automated Test Suite & Verification Results

### Executed Commands & Verified Outcomes

| Command                     | Result   | Key Metrics                                                                                                                                   |
| --------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run format:check`      | **PASS** | 100% Prettier compliant                                                                                                                       |
| `npm run lint`              | **PASS** | 0 errors, 0 warnings across all workspaces (`typescript-eslint`, `react-hooks`, `jsx-a11y`, `no-restricted-imports`)                          |
| `npm run build`             | **PASS** | All 7 workspaces compiled cleanly on TypeScript `6.0.3`; Vite built in `2.08 s`; Landing initial JS = **`187.04 kB` gzip** (<= 200 kB target) |
| `npm test` (`vitest run`)   | **PASS** | **6/6 test files passed, 24/24 tests passed** (`11.94 s`); saved in `docs/test-results/vitest-summary.txt`                                    |
| `npx vitest run --coverage` | **PASS** | **83.61% line coverage**, 81.50% statements, 80.51% functions, 69.56% branches across core packages (exceeds PRD's 80% line target)           |

### Audited V8 Line Coverage Breakdown (`npx vitest run --coverage`)

| Package / File                                      |   % Stmts |  % Branch |   % Funcs |   % Lines |
| --------------------------------------------------- | --------: | --------: | --------: | --------: |
| **All core packages**                               | **81.50** | **69.56** | **80.51** | **83.61** |
| `packages/analyzer/src/index.ts`                    |     92.75 |     78.94 |    100.00 |     93.84 |
| `packages/analyzer/src/discovery.ts`                |     80.00 |     81.60 |    100.00 |     81.60 |
| `packages/analyzer/src/detector.ts`                 |     69.56 |     59.29 |    100.00 |     73.91 |
| `packages/analyzer/src/parsers/typescriptParser.ts` |     85.36 |     75.19 |     76.47 |     86.54 |
| `packages/analyzer/src/parsers/javaParser.ts`       |     89.10 |     70.62 |     95.23 |     90.21 |
| `packages/graph/src/graphBuilder.ts`                |     83.03 |     70.38 |     74.19 |     84.64 |
| `packages/graph/src/flowInference.ts`               |     86.25 |     77.69 |     75.00 |     90.64 |
| `packages/rules/src/index.ts`                       |     96.07 |     82.14 |    100.00 |    100.00 |
| `packages/rules/src/securityRules.ts`               |     88.88 |     58.82 |    100.00 |     92.30 |
| `packages/rules/src/reliabilityRules.ts`            |    100.00 |     95.83 |    100.00 |    100.00 |
| `packages/rules/src/maintainabilityRules.ts`        |     86.04 |     66.12 |    100.00 |     89.18 |
| `packages/rules/src/osvClient.ts`                   |      0.00 |      0.00 |      0.00 |      0.00 |
| `packages/ai/src/validator.ts`                      |     92.72 |     80.64 |    100.00 |     92.45 |
| `packages/ai/src/prompts.ts`                        |    100.00 |    100.00 |    100.00 |    100.00 |
| `packages/ai/src/providers.ts`                      |      9.09 |      5.26 |     20.00 |      9.43 |

### Important Scenarios Not Yet Automatically Tested

1. **Browser E2E & Accessibility (`tests/e2e/core.spec.ts` + `@axe-core/playwright`):** Playwright Chromium suite has not been executed yet; responsive layouts (360/768/1440px), keyboard navigation, and Lighthouse Core Web Vitals (LCP, CLS, INP) still need a live browser run.
2. **Malicious Archive Extraction Tests:** `safeExtractTarGz` rejects `..` and symlinks in code, but there is not yet a dedicated unit test feeding a crafted zip-slip/symlink `.tar.gz` directly into `safeExtractTarGz`.
3. **Live External Integrations:** Real `api.github.com` / `codeload.github.com`, live `osv.dev` batch query, live `GeminiProvider`, live Resend/Brevo email delivery, and live Google OAuth sign-in.
4. **Worker Lease Recovery & Retry Backoff:** Lease expiration requeueing and 3-attempt backoff in `queue.ts` are implemented but do not yet have a dedicated timer/lease-expiry test.
5. **Password Reset & Account Cascade Delete API Tests:** Implemented in `authRoutes.ts` but not yet covered by `api.test.ts` assertions.

---

## 3. Code Audit Findings & Minor Cleanup Items

1. **Unused Installed Dependencies (Non-Breaking Cleanup Opportunities):**
   - `apps/api/package.json`: `yauzl` (and `@types/yauzl`) has 0 imports because GitHub archives use `.tar.gz` via `tar@8`.
   - `apps/web/package.json`: `@radix-ui/react-dropdown-menu`, `@radix-ui/react-scroll-area`, `@radix-ui/react-select`, `@radix-ui/react-separator`, `@radix-ui/react-tabs`, and `@radix-ui/react-tooltip` have 0 imports (only `@radix-ui/react-dialog` and `@radix-ui/react-slot` are currently imported; Vite tree-shakes unused packages out of the bundle, so they do not bloat production JS).
2. **`npm audit` Advisory Note:** `npm install` reported 2 high-severity transitive audit advisories in dev/dependency trees; review with `npm audit` before production release.
3. **Docker Build Not Run Locally:** `Docker 29.7.2` CLI is installed, but the Docker Desktop Linux engine was stopped during the audit; validate with `docker compose up --build` locally or via Render's Docker build log on first deploy.

---

## 4. Questions for the Project Owner (Part 15)

The following details cannot be determined from the repository alone and require your confirmation:

### 1. Essential Questions

1. **MongoDB Atlas Cluster:** Have you created a MongoDB Atlas cluster and database user yet, and do you have a `MONGODB_URI` ready for Render?
2. **GitHub Token:** Do you have a public read-only GitHub Personal Access Token (`GITHUB_TOKEN`) ready so Render isn't constrained to 60 unauthenticated requests/hour?
3. **AI Provider Choice:** For your deployment/demo, do you intend to enable **Gemini** (`AI_PROVIDER=gemini` with a Google AI Studio `AI_API_KEY`, and if so, which exact model ID is enabled on your key—e.g. `gemini-3.8-flash` vs `gemini-2.5-flash`), or run initially in deterministic-only mode (`AI_PROVIDER=null`)?

### 2. Optional Feature Questions

4. **Google Sign-In:** Have you created a Google Cloud OAuth 2.0 Web Client (`GOOGLE_CLIENT_ID` / `VITE_GOOGLE_CLIENT_ID`), or will you rely on email/password + guest mode first?
5. **Email Verification Provider:** Which HTTPS email service (Resend or Brevo) do you plan to verify a sender domain for, or should `EMAIL_PROVIDER=console` remain set during initial testing?
6. **Unused Dependencies & `worker_threads`:** Would you like a follow-up cleanup commit to remove the unused packages (`yauzl`, unused `@radix-ui/*` packages) and add `worker_threads` parsing + extra unit tests for `osvClient`, `safeExtractTarGz` tar-slip, and password reset?

### 3. Deployment & Demonstration Questions

7. **Render Deployment Status:** Have you connected `https://github.com/nvsaigokul-sudo/CodeAtlas-AI.git` to Render yet, and what is your target `APP_ORIGIN` URL (`https://<service>.onrender.com`)?
8. **Target Demo Repositories:** Which 1–2 real public GitHub repositories (one JS/TS MERN/Express repo and one Java Spring Boot repo) do you want to pre-test live before your assessment or demo?
9. **Live Browser / Playwright Verification:** Once your Render URL (or local Docker Desktop) is live, would you like me to run the Playwright E2E + responsive + screenshot + accessibility verification pass against it and archive the screenshots into `docs/`?
