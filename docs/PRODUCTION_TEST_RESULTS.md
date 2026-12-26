# CodeAtlas AI — Production & Local Verification Test Results

**Date:** 2026-12-27  
**Local Environment:** Windows, Node.js `v24.17.0`, npm `11.13.0`  
**Live Production Audited:** `https://codeatlas-ai-j76j.onrender.com` _(running prior commit before local fixes are pushed)_

---

## 1. Live Production Verification (Before Local Fixes Pushed)

| Check                                | Endpoint / Target                                                                                                      | Result                                             | Evidence                                                                                           |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Liveness probe                       | `GET https://codeatlas-ai-j76j.onrender.com/health`                                                                    | **PASS (`200`)**                                   | `{"status":"ok","service":"codeatlas-api"}` (`req_4f076c084b2330f4`)                               |
| MongoDB Atlas readiness              | `GET https://codeatlas-ai-j76j.onrender.com/ready`                                                                     | **PASS (`200`)**                                   | `{"status":"ready","database":"connected"}` (`req_8d8695095e4c319b`)                               |
| Unauthenticated session check        | `GET https://codeatlas-ai-j76j.onrender.com/api/v1/sessions/current`                                                   | **EXPECTED (`401`)**                               | `AUTH_REQUIRED: "No active session."` (`req_65e12028c451c417`)                                     |
| Guest session creation (same-origin) | `POST https://codeatlas-ai-j76j.onrender.com/api/v1/sessions/guest` (`Origin: https://codeatlas-ai-j76j.onrender.com`) | **FAIL (`403`)** _(Fixed locally; deploy pending)_ | `CSRF_FAILED: "Origin header does not match allowed application origin."` (`req_274ed50c0740ef66`) |
| SeatSpot repository accessibility    | `GET https://api.github.com/repos/nvsaigokul-sudo/SeatSpot`                                                            | **PASS (`200`)**                                   | Public repo, `sizeKb: 14837`, `defaultBranch: main`, `languages: { Kotlin: 65394, Java: 2315 }`    |

---

## 2. Local Automated Quality & Test Suite (After All Fixes)

| Suite / Gate                             | Command                                 | Result   | Exact Metrics                                                                                                                                                                     |
| ---------------------------------------- | --------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Production Dependency Audit              | `npm audit --omit=dev`                  | **PASS** | `found 0 vulnerabilities`                                                                                                                                                         |
| Full Dependency Audit                    | `npm audit`                             | **PASS** | `found 0 vulnerabilities` _(down from 2 high-severity findings after removing unused `jsdom@26.1.0`)_                                                                             |
| Code Formatting                          | `npm run format` (`prettier --write .`) | **PASS** | 0 unformatted files                                                                                                                                                               |
| Static Linting (TS + React Hooks + a11y) | `npm run lint` (`eslint .`)             | **PASS** | 0 errors, 0 warnings                                                                                                                                                              |
| Full Monorepo Production Build           | `npm run build`                         | **PASS** | All 7 workspaces built cleanly; Vite built in `1.51s`; **`[MISSING_NAME_OPTION_FOR_IIFE_EXPORT]` warning eliminated**; Landing initial JS = `188.77 kB` gzip (`<= 200 kB` target) |
| Unit & Integration Test Suite            | `npm test` (`vitest run`)               | **PASS** | **6 / 6 test files passed, 25 / 25 tests passed** in `14.23s`                                                                                                                     |

### Detailed Vitest Breakdown (`25 / 25` Passed)

1. `packages/shared/src/shared.test.ts` — **7 / 7 passed** (GitHub URL/SSRF validation, secret redaction, state machine transitions).
2. `packages/ai/src/ai.test.ts` — **4 / 4 passed** (Claim validation, hallucination/URL rejection, protected diff path blocking, NullProvider behavior).
3. `packages/analyzer/src/analyzer.test.ts` — **3 / 3 passed** (TypeScript/React/Express/Mongoose AST, Java Tree-sitter WASM AST, empty/unsupported/broken-syntax fixtures).
4. `packages/graph/src/graph.test.ts` — **2 / 2 passed** (Multigraph, Tarjan SCC cycles, 3-hop reverse impact, Express+React & Spring flow inference).
5. `packages/rules/src/rules.test.ts` — **3 / 3 passed** (16 deterministic rules, Express 5 negative fixture, malicious fixture redaction).
6. `tests/integration/api.test.ts` — **6 / 6 passed**:
   - `/health` & `/ready` endpoints.
   - Invalid GitHub URL (`400`) & missing repository (`404`).
   - Full guest analysis on `express-react`, all 4 workspace endpoints, PDF export, P1 diff proposal -> SHA-256 approval -> overlay apply -> `.patch` download, ownership `404` isolation, guest expiry enforcement.
   - Secret redaction across API Report JSON and generated PDF bytes on `malicious` fixture.
   - Registration, email verification, login, guest-to-user analysis transfer, history CRUD, Google `409 ACCOUNT_LINK_REQUIRED`, password reset.
   - **New production regression test:** Trailing-slash `APP_ORIGIN` + `RENDER_EXTERNAL_URL` normalization (`POST /sessions/guest` -> `201`), foreign `Origin` rejection (`403 CSRF_FAILED`), runtime `GET /api/v1/auth/config` (`googleClientId`), and new Google OAuth user login -> session persistence -> logout (`401`).

---

## 3. Real End-to-End Pipeline Test Against `https://github.com/nvsaigokul-sudo/SeatSpot`

Executed directly against the live GitHub repository (`commitSha: 84606bbaa5bc137df2ae8c8aed7e478f2d31b3ca`) using `RealGitHubClient`, `safeExtractTarGz`, `analyzeDirectory`, `buildRepositoryGraph`, `runRuleEngine`, `assembleReport`, and `generateReportPdfBuffer`:

- **Download:** `15,574,700` bytes (`.tar.gz`) — **PASS**
- **Safe Extraction:** `107` files (`7,810,756` bytes), `1` skipped entry — **PASS**
- **Discovery & AST Parsing:** `66` files discovered, `1` Java file parsed (`app/pgfix/PGPropertyMaxResultBufferParser.java`, 4 symbols, 0 errors), `63` skipped (`42` unsupported language incl. 9 Kotlin files, `20` binary/media, `1` excluded dir) — **PASS**
- **Graph & Flows:** `6` nodes, `7` edges, `0` cycles, `0` flows (honestly reports no supported JS/TS/Java entry flow pattern) — **PASS**
- **Rules & Evidence:** `16` rules ran, `2` findings, `2` prioritized recommendations, `2` evidence records — **PASS**
- **Vector PDF Generation:** `57,120` bytes valid PDF buffer — **PASS**

---

## 4. Tests Not Yet Executed (Blocked on Deployment / Local Daemon / Manual Console)

| Test                                                                              | Status                                         | Reason / Next Step                                                                                                                                                                             |
| --------------------------------------------------------------------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Local `docker build`                                                              | **NOT EXECUTED**                               | Docker Desktop Linux engine daemon is stopped on this Windows workstation (`docker info` exited 1). Will build automatically on Render once pushed, or locally after starting Docker Desktop.  |
| Live Production Guest E2E (Report, Flowchart, Relations, Improvements, PDF)       | **PENDING DEPLOYMENT**                         | Local fixes have not been pushed to `origin main` yet (per Rule 9: wait for owner approval).                                                                                                   |
| Live Production Registered User E2E (Signup, Login, Refresh Persistence, History) | **PENDING DEPLOYMENT**                         | Same — ready immediately after push & Render redeploy.                                                                                                                                         |
| Live Production Real Google OAuth E2E                                             | **REQUIRES MANUAL CONFIGURATION + DEPLOYMENT** | Requires creating/configuring the Google Cloud Console OAuth Web Client ID for `https://codeatlas-ai-j76j.onrender.com`, setting `GOOGLE_CLIENT_ID` in Render, and deploying the updated code. |
| Playwright Browser E2E (`tests/e2e/core.spec.ts`)                                 | **NOT EXECUTED IN THIS RUN**                   | Ready to run against local preview or deployed URL once redeployed.                                                                                                                            |
