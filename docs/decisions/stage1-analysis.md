# Stage 1 — PRD Analysis & Implementation Plan

> **Historical Design Record:** Captured during initial v1.0 architecture planning (26 December 2026). For the current implemented architecture, live deployment configuration, and latest test results, see [`docs/architecture.md`](../architecture.md) and [`docs/TESTING_REPORT.md`](../TESTING_REPORT.md).

## 1. Feature Inventory & Acceptance Criteria Summary

CodeAtlas AI analyzes a public GitHub repository at a pinned commit SHA and produces four connected, evidence-backed views from a single immutable analysis:

| Area                             | Priority                                              | Key Capabilities                                                                                                                                                                                                                                                                                                                                                                                    | Acceptance Criteria        |
| -------------------------------- | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| **Landing & Submission**         | P0 (P1: cache reuse, subdirectory scope)              | Minimal dark-first hero, URL input (`https://github.com/{owner}/{repo}`, optional `.git`, trailing slash, `/tree/{ref}`), strict host/scheme/credential rejection, GitHub metadata & SHA pin, configurable limits & exclusions                                                                                                                                                                      | AC-01, FR-01..FR-06        |
| **Guest Sessions & Auth**        | P0 (P1: password reset, guest transfer)               | `__Host-sid` (`sid` in local HTTP) HttpOnly cookies, CSRF synchronizer token + `Origin` validation, 24h guest expiry enforced by API + TTL index, email/password register (Argon2id, 10–128 chars) + 24h email verification token, Remember Me login, Google Identity Services ID token verification (`google-auth-library`), account linking safety                                                | AC-07, AC-08, AU-01..AU-07 |
| **History & Profile**            | P0 (P1: search history, saved plans)                  | Collapsible history sidebar (reopen, rename, delete with cascading cleanup), search by repo/title, profile rename & verified account deletion                                                                                                                                                                                                                                                       | HI-01..HI-03               |
| **Analysis Pipeline & Jobs**     | P0                                                    | MongoDB-backed lease queue (`queued -> running -> succeeded                                                                                                                                                                                                                                                                                                                                         | partial                    | failed | cancelled`), 60s lease + 15s heartbeat, 3 retries with backoff, SSE live stage progress with real counts (no fake %), safe streaming archive extraction (anti-traversal, symlink rejection, size/entry caps), JS/TS (`ts-morph`) + Java (`web-tree-sitter` WASM) parsing in worker threads | AC-01, AC-02, AC-09 |
| **Relations Graph**              | P0 (P1: impact view)                                  | Directed multigraph with stable node keys `kind:path#qualifiedName(signature)`, directory/file/symbol aggregation, 300-node/600-edge cap, `@xyflow/react` + `elkjs` web worker layout, Tarjan SCC cycle detection, neighbor highlight, search/filter, accessible table view, reverse impact traversal (depth 3)                                                                                     | AC-04, RL-01..RL-08        |
| **Flowchart**                    | P0 (P1: conditional/try-catch branches, outline view) | Entry-point detection (Express routes, React Router, Spring `@RestController`, `main`, server bootstrap, scheduled jobs), DFS flow inference (default depth 6, max 60 nodes), path confidence = weakest edge, permanent `Statically inferred. Not runtime verified.` banner, node detail panel, accessible nested outline                                                                           | AC-03, FL-01..FL-08        |
| **Report & PDF**                 | P0                                                    | 7 fixed sections (Executive Summary, Repo Overview, Architecture, Codebase, Security, Testing & Reliability, Final Assessment), `Not detected` / `Insufficient evidence` explicit labels, Recharts + data tables, `pdfmake` PDF with cover, TOC + page numbers, vector SVG charts, repeating table headers, redacted secrets                                                                        | AC-02, AC-09, Section 7.2  |
| **Rules & Evidence**             | P0 (P1: MNT-02 duplication)                           | 16 deterministic rules (SEC-01..06 incl. OSV.dev, REL-01..03, MNT-01..04, TST-01, DOC-01, IMP-01), secret redaction prior to storage/logging/AI/PDF, positive & negative test fixtures for every rule                                                                                                                                                                                               | AC-02, AC-09, Section 18   |
| **AI Intelligence & Validation** | P0                                                    | `AiProvider` interface (`GeminiProvider`, `NullProvider`, `FakeProvider` blocked in production), Zod-enforced structured output, strict claim validator (drops unbacked claims, invalid paths/symbols/lines, forbidden assertions, preserves rule severity), prompt injection defenses, graceful `partial` fallback                                                                                 | AC-06, Section 17          |
| **Improvements & Diffs**         | P0 list / P1 diffs / P2 sandbox                       | Priority-ranked recommendations with evidence & cross-links (`?node=`, `?finding=`), pinned queue, unified diff generation (<=3 files, blocks CI/lockfiles/manifests/env), side-by-side & unified CodeMirror merge view, SHA-256-bound approval, server-side overlay apply + syntax re-parse (`Implemented, not tested`), `.patch` download; P2 sandbox explicitly disabled (`FEATURE_UNAVAILABLE`) | AC-05, AC-10, Section 7.5  |

## 2. Architectural Dependencies

1. **Single-origin deployment (D9):** Express 5 serves `/api/v1/*` and built static assets from `apps/web/dist` in production; Vite dev proxy forwards `/api` to Express in development so cookies remain first-party.
2. **Strict package boundaries:** `packages/shared`, `packages/analyzer`, `packages/graph`, `packages/rules`, `packages/ai` MUST NOT import Express or Mongoose.
3. **One source of truth for graph keys:** `packages/graph` generates `kind:path#qualifiedName(signature)` node keys used identically across Relations, Flowchart, Findings, and Recommendations for cross-linking.
4. **TypeScript 6.x pin (D10):** npm `latest` is currently `7.1.2` (`tsgo`, no programmatic Compiler API). `typescript-eslint@8.77.0` requires `typescript >=4.8.4 <6.1.0` and `ts-morph@29.1.1` requires the JS Compiler API. Entire workspace is pinned to `typescript@~6.0.3`.
5. **Java WASM grammar:** `tree-sitter-java` on npm ships C bindings rather than a prebuilt `.wasm`; we pair `web-tree-sitter` with `@vscode/tree-sitter-wasm` (precompiled `tree-sitter-java.wasm`, zero native compiler or JVM dependency).
6. **MongoDB Atlas + TTL enforcement:** Every analysis-derived collection stores `analysisId` and `expiresAt`. Because MongoDB TTL background sweeps run roughly every 60 seconds, the ownership/auth middleware MUST also enforce `expiresAt > now` at read time (AC-08).

## 3. Technical Risks & Mitigations

| Risk                                                                        | Mitigation                                                                                                                                                                                                                                                          |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `web-tree-sitter` WASM ABI version mismatch with `@vscode/tree-sitter-wasm` | Verify WASM loading in a unit test immediately after installation; align `web-tree-sitter` version to match the WASM ABI if needed.                                                                                                                                 |
| Large archive zip-bomb / path traversal / symlink attack                    | Stream zip/tar entries with strict path normalization, reject `..`, absolute paths, symlinks, enforce compressed/extracted byte caps and entry count caps before writing inside an isolated per-job temp dir; delete temp dir in `finally`.                         |
| Windows path separators (`\`) vs POSIX repository paths (`/`)               | Normalize all repository-relative paths to forward slashes (`/`) immediately at discovery so node keys, evidence paths, and GitHub permalinks are OS-independent.                                                                                                   |
| Memory usage on 512 MB host with `ts-morph`                                 | Parse files with per-file timeout, skip excluded/generated/large (>300 KB) files, clear AST project memory immediately after symbol extraction, and run 1 concurrent job by default.                                                                                |
| Unauthenticated GitHub rate limits (60 req/hr)                              | Support `GITHUB_TOKEN` (5,000 req/hr), parse `x-ratelimit-reset` and `Retry-After`, and surface honest rate-limit retry messaging.                                                                                                                                  |
| Missing external credentials during local development                       | Keep `.env.example` complete with blank values; fail fast on missing required runtime config with clear messages; support `AI_PROVIDER=null`, `EMAIL_PROVIDER=console` (dev only), and `mongodb-memory-server` for automated tests without fabricating credentials. |

## 4. Missing Credentials & External Service Requirements

No `.env` file or local `mongod` service is currently present in the workspace. The following external credentials are required from the project owner for live/production integrations (never hardcoded or pasted into code):

- `MONGODB_URI` — MongoDB Atlas SRV connection string (free M0 cluster or local MongoDB).
- `SESSION_SECRET` — Cryptographically random 32+ byte secret.
- `GITHUB_TOKEN` — Public read-only GitHub personal access token (recommended to raise rate limit from 60/hr to 5,000/hr).
- `GOOGLE_CLIENT_ID` (and `VITE_GOOGLE_CLIENT_ID`) — Google Cloud OAuth 2.0 Web Client ID for Google Identity Services.
- `AI_API_KEY` — Google AI Studio Gemini API key (with `AI_PROVIDER=gemini`, `AI_MODEL=gemini-3.8-flash`); when omitted or `AI_PROVIDER=null`, `NullProvider` runs cleanly and marks AI sections unavailable.
- `EMAIL_API_KEY` & `EMAIL_FROM` — Resend or Brevo HTTPS API credentials for email verification & password reset (in non-production dev/test mode, a dev console/outbox provider captures verification links cleanly without blocking development).

## 5. Conflicts & Technically Impossible Requirements Check

All 12 product/technical conflicts in PRD Section 0 (`D1`–`D12`) are formally resolved and honored:

- **D1:** No repository code execution during analysis; P2 test sandbox is disabled (`ENABLE_TEST_SANDBOX=false` -> `FEATURE_UNAVAILABLE`).
- **D2:** Server-side overlay + `.patch` download only; never pushes to GitHub.
- **D3 & D4:** Flows statically inferred; edges carry confidence (`high` / `medium` / `low`); ambiguous targets stay `Unresolved`.
- **D5–D12:** 24h guest TTL + API expiry checks; real stage counts (no fake %); in-process worker with `worker_threads` designed for extraction; HTTPS email API; single origin; TS 6.x pin; redacted excerpts only; no full repo source stored in MongoDB.

No additional unresolvable conflicts were found. One implementation detail was clarified during research:

- **Node/TS version:** Host has Node.js `v24.17.0` and npm `11.13.0` (matches PRD). `typescript@latest` is `7.1.2`, so we explicitly pin `typescript@~6.0.3` per D10.

## 6. Initial Stage Plan (Historical)

1. **Stage 1:** PRD review, risk analysis, credential inventory, and implementation plan.
2. **Stage 2:** Official documentation review and Tool Selection Report (`docs/decisions/tools.md`).
3. **Stage 3:** Monorepo workspace setup, strict TS 6.x, Tailwind CSS 4, Radix UI, Express 5, Mongoose, ESLint/Prettier, Vitest/Playwright, and `.env.example`.
4. **Stage 4:** Design system tokens, self-hosted Inter & JetBrains Mono fonts, shared UI primitives, and reduced-motion utilities.
5. **Stage 5.1:** `packages/shared` Zod schemas, error codes, URL validator, and redaction helpers.
6. **Stage 5.2:** Test fixtures (`tests/fixtures/repos`: `express-react`, `spring-rest`, `empty`, `unsupported`, `large-generated`, `malicious`, `broken-syntax`).
7. **Stage 5.3:** API core (env validation, Pino logger, Helmet/CSP, CSRF/Origin, rate limits, health/ready, Mongoose models & indexes).
8. **Stage 5.4:** Guest sessions, Auth (register, verify, login, logout, Google OAuth, password reset, guest transfer), `requireOwnership`, History & Search History.
9. **Stage 5.5:** GitHub retrieval, safe archive extractor, discovery, tech detector, JS/TS parser (`ts-morph`), Java parser (`web-tree-sitter`), MongoDB job queue + SSE.
10. **Stage 5.6:** `packages/graph` (multigraph, directory/file/symbol aggregation, Tarjan SCC cycles, impact traversal, flow inference).
11. **Stage 5.7:** `packages/rules` (all 16 rules + OSV.dev client + evidence builder & secret redaction + rule fixture tests).
12. **Stage 5.8:** `packages/ai` (`AiProvider`, `GeminiProvider`, `NullProvider`, `FakeProvider`, prompts, strict claim validator).
13. **Stage 5.9:** Report assembly + `pdfmake` PDF generator (cover, TOC, repeating tables, inline SVG charts, redacted secrets).
14. **Stage 5.10:** P1 Improvements & Code Changes (diff proposal, SHA-256 approval, overlay apply + syntax check, `.patch` download, P2 sandbox guard).
15. **Stage 5.11:** Full React 19 SPA (Landing, Auth, Workspace shell + History sidebar, Report, Flowchart, Relations with `elkjs` worker, Improvements with CodeMirror merge view, Settings, `Ctrl/Cmd+K` command menu).
16. **Stage 6:** Typecheck, ESLint, Prettier, unit/integration/API/ownership/E2E tests, responsive verification, and performance profiling.
17. **Stage 7:** README, architecture, API, setup, deployment, performance docs, and progress tracking.
