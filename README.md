# CodeAtlas AI

> **Any developer can understand how a repository is built, and see the proof for every claim.**

CodeAtlas AI is a full-stack, evidence-backed static code analysis platform for public GitHub repositories. Given a public GitHub URL, it pins the repository to an exact commit SHA, extracts and parses the codebase without ever executing untrusted code, and produces four interconnected engineering views from one immutable analysis:

1. **Report** — Seven structured engineering sections backed by file-line source evidence, Recharts visualizations paired with accessible data tables, explicit certainty labels, and vector `pdfmake` PDF export.
2. **Flowchart** — Statically inferred end-to-end execution flows across React Router UI routes, client `fetch`/`axios` calls, Express & Spring MVC routes, middleware chains, controllers, services, and Mongoose/JPA models.
3. **Relations** — Interactive directed multigraph (`@xyflow/react` + `elkjs` Web Worker layout) spanning directories, files, classes, interfaces, functions, methods, routes, models, and external packages—complete with Tarjan SCC circular dependency detection, reverse Impact View, and an accessible table mode.
4. **Improvements** — Priority-ranked security, reliability, architecture, and maintainability recommendations with cross-links into Report/Flowchart/Relations, CodeMirror 6 side-by-side & unified diff review, SHA-256-bound approval, isolated server-side overlay syntax re-checks, and downloadable `.patch` files.

---

## Core Engineering Principle

**Parsers and deterministic rules establish facts. AI explains and prioritizes only cited facts. AI never invents graph nodes, edges, file paths, symbols, or severity levels.**

- **100% Evidence Traceability:** Every finding and recommendation links to stored, secret-redacted evidence records with exact file paths, line ranges, and GitHub permalinks at the pinned commit SHA.
- **Strict AI Claim Validation:** AI responses are Zod-enforced, wrapped against prompt injection, and filtered by a claim validator that drops unbacked claims, nonexistent paths, out-of-range lines, and forbidden runtime/security claims.
- **Zero Untrusted Code Execution:** Standard analysis never installs packages, runs builds, or executes repository code.
- **Honest Coverage & Limitations:** Every view displays parsed, skipped, and failed file counts, unresolved call counts, and explicit certainty badges (`Detected`, `Inferred`, `AI interpretation`, `Unknown`).

---

## Table of Contents

- [System Architecture](#system-architecture)
- [Key Features](#key-features)
- [Static Analysis Rule Catalog](#static-analysis-rule-catalog)
- [Technology Stack](#technology-stack)
- [Security & Privacy Controls](#security--privacy-controls)
- [Repository Structure](#repository-structure)
- [Docker & Render Deployment](#docker--render-deployment)
- [Local Development Setup](#local-development-setup)
- [Environment Variables Reference](#environment-variables-reference)
- [API Overview](#api-overview)
- [Testing & Quality Verification](#testing--quality-verification)
- [Demo Walkthrough](#demo-walkthrough)
- [Known Limitations](#known-limitations)
- [Documentation Index](#documentation-index)

---

## System Architecture

CodeAtlas AI ships as a **single-origin production application**: Express 5 serves both the `/api/v1/*` REST/SSE API and the compiled React 19 SPA (`apps/web/dist`) from the same origin, keeping `__Host-sid` session cookies strictly first-party (`HttpOnly`, `Secure`, `SameSite=Lax`).

```mermaid
flowchart LR
  Browser["React 19 SPA (Vite + Tailwind 4)"] -->|"HTTPS REST & SSE"| API["Express 5 API"]
  API --> Auth["Sessions, CSRF, Argon2id, Google GIS & Ownership"]
  API --> DB[("MongoDB Atlas")]
  API --> Queue["MongoDB Lease Job Queue"]
  Queue --> Worker["In-Process Analysis Worker"]
  Worker --> GH["GitHub REST API & codeload"]
  Worker --> Extract["Safe Streaming Tarball Extractor"]
  Extract --> Parsers["ts-morph (JS/TS on TS 6.x) & web-tree-sitter (Java WASM)"]
  Parsers --> Graph["Multigraph, Tarjan SCC Cycles & Flow Inference"]
  Graph --> Rules["16 Deterministic Rules + OSV.dev Advisories"]
  Rules --> AI["AiProvider (Gemini / Null) + Claim Validator"]
  AI --> DB
  API --> PDF["pdfmake Vector PDF Generator"]
  API --> Mail["Resend / Brevo HTTPS Email API"]
```

### Analysis Pipeline (9 Idempotent Stages)

```mermaid
flowchart LR
  S1[retrieve] --> S2[discover] --> S3[detect] --> S4[parse] --> S5[relate] --> S6[flow] --> S7[rules] --> S8[ai] --> S9[assemble]
```

Live stage updates stream over Server-Sent Events (`GET /api/v1/analyses/:id/events`) with real counts (e.g., _"Parsed 84 of 212 files"_)—never synthetic percentage estimates. Tabs unlock progressively as their data becomes ready: **Relations** after `relate`, **Flowchart** after `flow`, and **Report** & **Improvements** after `assemble`.

---

## Key Features

### 1. Evidence-Backed Report & PDF Export

- Fixed 7-section structure: **1. Executive Summary**, **2. Repository Overview**, **3. Architecture**, **4. Codebase**, **5. Security**, **6. Testing & Reliability**, **7. Final Assessment**.
- Sections without supporting data honestly display **Not detected** or **Insufficient evidence**—never silently omitted or padded.
- Recharts charts (**Findings by Severity**, **Language Distribution**) paired with accessible HTML data tables.
- Permanent disclaimer: _"Static analysis only. This is not a complete security audit. Tests were not executed."_
- **Vector PDF Export (`GET /api/v1/analyses/:id/report.pdf`):** Cover page, dynamic Table of Contents with page numbers, headers/footers, repeating table headers, embedded inline SVG vector charts, coverage appendix, and guaranteed secret redaction.

### 2. Statically Inferred Flowchart

- Lists detected entry points: React Router UI routes, Express HTTP routes, Spring Boot `@RestController` mappings, Java `main` methods, server bootstrap files, and scheduled jobs.
- Traces `entry -> component -> api_request -> route -> middleware -> controller -> service -> database -> response` (linking client API requests to server routes only when HTTP method and normalized path match uniquely; ambiguous calls become **Unresolved target**).
- Permanent **Statically inferred. Not runtime verified.** banner, selected-path SVG dash animation, node detail panel, and an accessible **Outline** view.

### 3. Interactive Relations Graph

- Default directory-level aggregation with drill-down to **File** and **Symbol** levels (300 visible nodes / 600 visible edges cap to guarantee smooth pan/zoom).
- Off-main-thread layered layout via `elkjs` Web Worker with position caching.
- **Tarjan Strongly Connected Components (SCC)** circular import cycle detection.
- **Impact View (Potentially affected):** Reverse BFS traversal up to depth 3 showing upstream dependents of any file or symbol.
- Accessible **Table** view (default on viewports <768 px) and `Ctrl/Cmd+K` global symbol/file command menu.

### 4. Prioritized Improvements & Safe Diff Workflow

- Priority ranking: `category rank -> severity -> certainty (confirmed > potential) -> affected fan-in`.
- Pinned, collapsible **Improvement Queue** preserving state across sessions for signed-in users.
- Cross-links jump directly to the corresponding finding in **Report**, node in **Relations**, or step in **Flowchart**.
- **P1 Diff & Overlay Workflow:**
  1. **Generate Diff Proposal** (strictly <=3 files from the finding; blocks CI workflows, lockfiles, manifests, and `.env` files).
  2. Inspect in **CodeMirror 6** side-by-side (`MergeView`) or unified diff mode alongside the diff's **SHA-256 hash**.
  3. **Approve** or **Reject** (approval is cryptographically bound to the exact SHA-256 hash; any changed diff invalidates approval).
  4. **Apply to Isolated Overlay:** Re-verifies clean patch application and re-parses AST syntax in memory -> status **Implemented (not tested)**. Nothing is ever pushed to GitHub.
  5. **Download `.patch`** for local application and testing.

### 5. Guest Access, Authentication & Persistent History

- **Full Guest Access:** Guests use all 4 tabs and PDF export without registering; guest sessions and all derived documents expire after 24 hours (enforced immediately by the API AND cleaned by MongoDB TTL indexes).
- **Email/Password Auth:** Argon2id password hashing (`19 MiB` memory, 2 iterations, parallelism 1), 10–128 char passwords, 24h single-use email verification tokens, Remember Me (30d vs 24h), 30m single-use password reset tokens that revoke all sessions, and anti-enumeration responses.
- **Google Identity Services:** Server-side ID token verification (`signature`, `aud`, `iss`, `exp`, `nonce`, `email_verified`) with explicit account-link protection (never silently merges with an existing verified password account).
- **Automatic Guest Conversion:** Logging in or signing up transfers active guest analyses to the user's permanent history sidebar (list, search, reopen, rename, cascading delete).

---

## Static Analysis Rule Catalog

All 16 deterministic rules run inside `@codeatlas/rules` with positive and negative fixture test coverage:

| Rule ID  | Check                                                                              | Certainty | Severity     |
| -------- | ---------------------------------------------------------------------------------- | --------- | ------------ |
| `SEC-01` | Hardcoded secret / credential (provider key patterns + Shannon entropy, redacted)  | Confirmed | Critical     |
| `SEC-02` | Committed `.env` file with populated values (redacted)                             | Confirmed | Critical     |
| `SEC-03` | Wildcard/reflected CORS origin with `credentials: true`                            | Confirmed | High         |
| `SEC-04` | Mutating HTTP route without detected authentication middleware or annotation       | Potential | High         |
| `SEC-05` | `eval()`, shell `exec()`, or SQL query built by string concatenation               | Potential | High         |
| `SEC-06` | Vulnerable dependency version via OSV.dev batch API (exact versions only)          | Confirmed | Advisory     |
| `REL-01` | Empty `catch` block                                                                | Confirmed | Medium       |
| `REL-02` | Async Express 4 route handler without error path (skipped on Express 5)            | Potential | Medium       |
| `REL-03` | Request body (`req.body` / `@RequestBody`) used without detected schema validation | Potential | Medium       |
| `MNT-01` | Cyclomatic complexity > 15                                                         | Confirmed | Medium       |
| `MNT-02` | Duplicated logic block (>= 30 normalized tokens)                                   | Confirmed | Low          |
| `MNT-03` | Circular import dependency (Tarjan SCC)                                            | Confirmed | Medium       |
| `MNT-04` | Possibly unused export (zero static inbound references)                            | Potential | Low          |
| `TST-01` | Module directory without detected test files                                       | Potential | Medium       |
| `DOC-01` | Missing README or setup/run instructions                                           | Confirmed | Low          |
| `IMP-01` | `TODO`, `FIXME`, or stub throwing `"not implemented"`                              | Confirmed | Low / Medium |

---

## Technology Stack

| Layer                      | Technology                                                                             | Notes                                                                                |
| -------------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| **Runtime & Language**     | Node.js 24 LTS, TypeScript `~6.0.3` (strict)                                           | TS 6.x pinned per ADR-001 (`ts-morph` & `typescript-eslint` require JS Compiler API) |
| **Frontend**               | React 19, Vite 8, React Router 7, Tailwind CSS 4, shadcn/ui (Radix), Motion, Lucide    | Dark-first design system, self-hosted Inter & JetBrains Mono, `reducedMotion="user"` |
| **Client State**           | TanStack Query v5 + Zustand v5                                                         | Server cache + isolated UI/graph state                                               |
| **Visualizations & Diffs** | `@xyflow/react`, `elkjs` (Web Worker), Recharts, CodeMirror 6 (`@codemirror/merge`)    | Route-level lazy loading keeps Landing initial JS at ~187 KB gzip (<= 200 KB target) |
| **Backend**                | Express 5, Mongoose 9, Zod 4, Pino, Helmet, Argon2, `google-auth-library`, `pdfmake`   | Single-origin serving, `sanitizeFilter: true`, `strict: "throw"` schemas             |
| **Static Parsers**         | `ts-morph` (JS/TS), `web-tree-sitter` + `@vscode/tree-sitter-wasm` (Java)              | Pure WASM Java parsing (no JVM or native C++ build tools)                            |
| **AI & Advisories**        | `@google/genai` (`GeminiProvider`), `NullProvider`, OSV.dev REST API                   | Strict claim validation, prompt-injection delimiters, graceful `partial` fallback    |
| **Testing & Tooling**      | Vitest, Supertest, `mongodb-memory-server`, Playwright, ESLint 9 flat config, Prettier | Automated CI pipeline in `.github/workflows/ci.yml`                                  |
| **Container & Hosting**    | Multi-stage `Dockerfile` (`node:24-slim`), `render.yaml`, `docker-compose.yml`         | Non-root container, built-in Node `HEALTHCHECK`, Render Docker ready                 |

---

## Security & Privacy Controls

- **SSRF Prevention:** Never fetches user-supplied URLs directly. Strictly validates `https://github.com/{owner}/{repo}` (rejecting ports, embedded credentials, queries, fragments, non-GitHub hosts) and builds requests exclusively to `api.github.com` and `codeload.github.com` with redirect host verification.
- **Archive Hardening:** Streaming `tar@8` extraction rejects symlinks, hardlinks, absolute paths, drive letters, and `..` traversal; enforces entry-count (10,000) and extracted-size (60 MB) caps inside isolated per-job temp directories deleted in `finally`.
- **Ownership Isolation:** Centralized `requireAnalysisOwnership` service checks both owner identity and `expiresAt > now`, returning `404 NOT_FOUND` (never `403`) to prevent resource enumeration.
- **CSRF & Headers:** `Origin` validation + constant-time `X-CSRF-Token` verification on all mutations; Helmet CSP (`frame-ancestors 'none'`, `Cross-Origin-Opener-Policy: same-origin-allow-popups` for Google GIS).
- **Secret Redaction:** Known token/key patterns and `.env` values are replaced with `[REDACTED_SECRET]` before MongoDB storage, Pino logging, AI submission, UI rendering, and PDF generation.

---

## Repository Structure

```text
CodeAtlas-AI/
├── apps/
│   ├── api/                  # Express 5 REST/SSE API, Mongoose models, job worker, PDF & diff services
│   └── web/                  # React 19 SPA (Landing, Auth, History, Report, Flowchart, Relations, Improvements)
├── packages/
│   ├── shared/               # Zod schemas, error codes, URL validator, secret redaction, node keys
│   ├── analyzer/             # File discovery, framework/dep detectors, ts-morph & web-tree-sitter Java parsers
│   ├── graph/                # Multigraph builder, directory/file/symbol aggregator, Tarjan SCC, impact & flows
│   ├── rules/                # 16 deterministic rules, OSV.dev client, evidence store, recommendation ranker
│   └── ai/                   # AiProvider abstraction, Gemini/Null/Fake providers, prompts, claim validator
├── tests/
│   ├── fixtures/repos/       # 7 fixture repos + expected manifests (express-react, spring-rest, malicious, etc.)
│   ├── integration/          # Supertest + mongodb-memory-server full API, PDF, auth, ownership & patch tests
│   └── e2e/                  # Playwright E2E spec + local demo harness
├── docs/                     # architecture.md, api.md, setup.md, deployment.md, performance.md, decisions/
├── Dockerfile                # Production multi-stage Docker build (Render ready)
├── .dockerignore             # Clean minimal Docker build context
├── render.yaml               # Render Infrastructure-as-Code Blueprint (Docker runtime)
├── docker-compose.yml        # Local Docker + MongoDB 7 stack
├── .env.example              # Environment template (all secret values blank)
└── PROJECT_PROGRESS.md       # Live implementation and verification log
```

---

## Docker & Render Deployment

CodeAtlas AI is pre-configured for **Docker deployment on Render** via `Dockerfile` and `render.yaml`.

### Option A: Deploy to Render via Blueprint (`render.yaml`) — Recommended

1. Push this repository to GitHub.
2. In the [Render Dashboard](https://dashboard.render.com/), click **New + -> Blueprint** and select your `CodeAtlas-AI` repository.
3. Render automatically detects `render.yaml` (`runtime: docker`, `dockerfilePath: ./Dockerfile`, `healthCheckPath: /health`).
4. Set the secret environment variables when prompted:
   - `APP_ORIGIN` = `https://<your-service-name>.onrender.com`
   - `MONGODB_URI` = Your MongoDB Atlas SRV connection string
   - `GITHUB_TOKEN` = Public read-only GitHub personal access token (recommended for 5,000 req/hr)
   - `AI_PROVIDER` = `gemini` (with `AI_API_KEY` and `AI_MODEL=gemini-3.8-flash`) or `null` (deterministic mode)
   - `GOOGLE_CLIENT_ID` & `VITE_GOOGLE_CLIENT_ID` (optional, for Google Sign-In)
   - `EMAIL_PROVIDER` (`resend` or `brevo`), `EMAIL_API_KEY`, `EMAIL_FROM` (for email verification & password resets)
5. Click **Apply**. Render builds the multi-stage Docker image, starts the non-root container on `PORT=10000`, and verifies `/health`.

### Option B: Deploy to Render Manually (Web Service -> Docker)

1. In Render, click **New + -> Web Service** and connect `https://github.com/nvsaigokul-sudo/CodeAtlas-AI.git`.
2. Choose **Language / Runtime: Docker**.
3. Leave **Dockerfile Path** as `./Dockerfile` and **Docker Build Context** as `.`.
4. Set **Health Check Path** to `/health`.
5. Add all required environment variables from [Environment Variables Reference](#environment-variables-reference) (set `NODE_ENV=production` and `PORT=10000`).
6. Deploy and verify `GET /health` (`200 OK`) and `GET /ready` (`200 { database: "connected" }`).

> **Note on `VITE_GOOGLE_CLIENT_ID` in Docker:** Vite embeds `VITE_*` variables at build time. The `Dockerfile` declares `ARG VITE_GOOGLE_CLIENT_ID`, which Render passes automatically from your service environment variables during Docker builds.

### Run Locally with Docker Compose

Verify the exact production Docker image locally alongside MongoDB 7:

```bash
docker compose up --build
```

Then open **http://localhost:10000** (single-origin SPA + API).

Or build and run the standalone container against MongoDB Atlas:

```bash
docker build -t codeatlas-ai .
docker run --rm -p 10000:10000 --env-file .env codeatlas-ai
```

---

## Local Development Setup

### Prerequisites

- **Node.js 24 LTS** (`node -v` >= `24.0.0`) and **npm 11+**
- **MongoDB Atlas** free M0 cluster (or local MongoDB instance / `docker compose up mongo`)

### Steps

```bash
# 1. Install all workspace dependencies
npm install

# 2. Create local .env from template (never commit .env)
cp .env.example .env

# 3. Synchronize MongoDB unique, compound, and TTL indexes
npm run db:indexes

# 4. Run Express 5 API (port 4000) and Vite React 19 dev server (port 5173) concurrently
npm run dev
```

Open **http://localhost:5173** in your browser. Vite proxies `/api`, `/health`, and `/ready` to `http://127.0.0.1:4000`.

### Available NPM Scripts

| Script                            | Description                                                                               |
| --------------------------------- | ----------------------------------------------------------------------------------------- |
| `npm run dev`                     | Starts both `@codeatlas/api` (`tsx watch`) and `@codeatlas/web` (Vite) concurrently       |
| `npm run build`                   | Compiles all 5 `@codeatlas/*` packages, `@codeatlas/api`, and production `@codeatlas/web` |
| `npm start`                       | Runs compiled single-origin production server (`node apps/api/dist/index.js`)             |
| `npm run db:indexes`              | Synchronizes all Mongoose schema indexes and TTL indexes                                  |
| `npm run typecheck`               | Strict TypeScript 6.0.3 verification across all workspaces                                |
| `npm run lint`                    | ESLint 9 flat config check (TypeScript, React Hooks, `jsx-a11y`, package boundaries)      |
| `npm run format` / `format:check` | Format / verify formatting with Prettier                                                  |
| `npm test`                        | Runs full Vitest unit + Supertest + `mongodb-memory-server` integration suite             |
| `npm run test:e2e`                | Runs Playwright E2E tests (`tests/e2e/core.spec.ts`)                                      |

---

## Environment Variables Reference

See [`.env.example`](.env.example) for the complete blank template.

| Variable                | Required            | Default                    | Description                                                             |
| ----------------------- | ------------------- | -------------------------- | ----------------------------------------------------------------------- |
| `NODE_ENV`              | Yes                 | `development`              | `development`, `test`, or `production`                                  |
| `PORT`                  | Yes                 | `4000` (`10000` in Docker) | HTTP listen port (`0.0.0.0`)                                            |
| `APP_ORIGIN`            | Yes                 | `http://localhost:5173`    | Public origin for CSRF `Origin` validation & email links                |
| `MONGODB_URI`           | Yes                 | —                          | MongoDB Atlas SRV string or local MongoDB URI                           |
| `SESSION_SECRET`        | Yes                 | —                          | Cryptographically random secret (>= 16 chars; use 32+ bytes in prod)    |
| `GITHUB_TOKEN`          | Recommended         | `""`                       | Public read-only GitHub PAT (5,000 req/hr vs 60 req/hr unauthenticated) |
| `GOOGLE_CLIENT_ID`      | Optional            | `""`                       | Google OAuth 2.0 Web Client ID for server ID token verification         |
| `VITE_GOOGLE_CLIENT_ID` | Optional            | `""`                       | Public Google Client ID passed into the Vite build for the GIS button   |
| `AI_PROVIDER`           | Yes                 | `null`                     | `null` (deterministic only) or `gemini`                                 |
| `AI_API_KEY`            | If `gemini`         | `""`                       | Google AI Studio Gemini API key                                         |
| `AI_MODEL`              | If `gemini`         | `gemini-3.8-flash`         | Gemini model ID                                                         |
| `AI_MAX_RPM`            | Optional            | `10`                       | Per-minute throttling limit for AI requests                             |
| `EMAIL_PROVIDER`        | Yes                 | `console`                  | `console` (dev only), `resend`, or `brevo`                              |
| `EMAIL_API_KEY`         | If `resend`/`brevo` | `""`                       | HTTPS Email API key (SMTP is blocked on Render Free)                    |
| `EMAIL_FROM`            | If `resend`/`brevo` | `noreply@codeatlas.local`  | Verified sender address                                                 |
| `STORAGE_BUDGET_MB`     | Optional            | `450`                      | Storage capacity guard threshold (85% rejects new jobs)                 |
| `ENABLE_TEST_SANDBOX`   | Yes                 | `false`                    | Keep `false` unless an isolated P2 sandbox host is attached             |

---

## API Overview

Full specification is documented in [`docs/api.md`](docs/api.md). Summary of `/api/v1` groups:

- **Health:** `GET /health`, `GET /ready`
- **Sessions & Auth:** `POST/DELETE /sessions/guest`, `GET /sessions/current`, `POST /auth/{register,verify-email,login,logout,google,google/link,password/forgot,password/reset}`, `GET/PATCH/DELETE /me`
- **Analyses:** `POST /repositories/preview`, `POST /analyses`, `GET /analyses/:id`, `GET /analyses/:id/events` (SSE), `POST /analyses/:id/{retry,cancel}`
- **Results:** `GET /analyses/:id/{report,report.pdf,flows,flows/:flowId,relations,relations/search,nodes/:key,nodes/:key/impact,source,evidence/:evidenceId}`
- **Improvements & Diffs:** `GET /analyses/:id/recommendations`, `GET/PATCH /recommendations/:id`, `POST /recommendations/:id/proposals`, `GET /code-changes/:id`, `POST /code-changes/:id/{approval,apply,test-runs}`, `GET /code-changes/:id/patch`
- **History:** `GET/PATCH/DELETE /history`, `GET /history/implementations`, `GET/POST/DELETE /search-history`

---

## Testing & Quality Verification

All automated quality gates pass cleanly (full report saved in [`docs/test-results/vitest-summary.txt`](docs/test-results/vitest-summary.txt)):

- **TypeScript 6.0.3 (`npm run build`):** 0 errors across all 7 workspaces (`apps/web` initial landing JS = **187.03 KB gzip**, meeting the <= 200 KB target).
- **ESLint 9 (`npm run lint`):** 0 errors, 0 warnings (`@typescript-eslint`, `react-hooks`, `jsx-a11y`, and core package boundary rules).
- **Prettier (`npm run format:check`):** 100% formatted.
- **Vitest (`npm test`):** **24/24 tests passing across 6 test files**:
  - `packages/shared/src/shared.test.ts` (7 tests) — FR-02/SSRF URL validation, scope path validation, secret redaction, state transitions, node keys.
  - `packages/analyzer/src/analyzer.test.ts` (3 tests) — `express-react` (TS/React/Express/Mongoose), `spring-rest` (Java WASM), `empty`, `unsupported`, `large-generated`, `broken-syntax`.
  - `packages/graph/src/graph.test.ts` (2 tests) — Multigraph integrity, Tarjan SCC cycle detection, reverse impact BFS, AC-03 full Express+React flow, Spring Boot flow.
  - `packages/rules/src/rules.test.ts` (3 tests) — All deterministic rules, Express 4 vs Express 5 negative fixture (`REL-02`), 100% evidence traceability, `malicious` fixture redaction (AC-09).
  - `packages/ai/src/ai.test.ts` (4 tests) — Strict claim validator (drops missing IDs, invented paths, out-of-range lines, forbidden runtime/security claims), disallowed patch target blocking, `NullProvider` fallback.
  - `tests/integration/api.test.ts` (5 tests) — Full Supertest + `mongodb-memory-server` end-to-end tests: real tarball extraction, 9-stage pipeline, Report, Flowchart, Relations, `pdfmake` PDF export with secret redaction, P1 diff proposal + SHA-256 approval + changed-diff rejection + overlay apply + `.patch` download, cross-user `404` ownership isolation (AC-07), 24h guest expiry enforcement (AC-08), registration/verification/login/guest-transfer/Google OAuth account-link guard/history CRUD.

---

## Demo Walkthrough

1. Open the app as a guest (no account needed).
2. Paste any public JavaScript, TypeScript, or Java repository URL (for example, `https://github.com/expressjs/express`) and press **Enter**.
3. Watch live SSE stage updates report real file discovery and AST parsing counts.
4. Inspect the **Report** tab, click **View evidence** to view redacted code excerpts + GitHub permalinks, and click **Download PDF**.
5. Open **Flowchart** to inspect statically inferred routes and switch between Canvas and accessible **Outline** views.
6. Open **Relations** to explore Directory -> File -> Symbol dependencies, Tarjan SCC circular import alerts, and **Impact View (Potentially affected)**.
7. Open **Improvements**, click **Generate Diff Proposal**, inspect the CodeMirror 6 diff, **Approve Diff**, **Apply to Isolated Overlay**, and **Download `.patch`**.
8. Sign up or log in to transfer your guest analyses into permanent **History**.

---

## Known Limitations

- **Static Analysis Only:** Code is never built or executed during analysis; this is not a certified security audit, and tests are not executed.
- **Language Support (v1):** Symbol-level AST parsing, call resolution, and flow inference support **JavaScript, TypeScript, and Java** only. Other languages receive file and language inventory only.
- **Dynamic Code Resolution:** Dynamic imports, computed calls, reflection, and runtime dependency injection cannot be resolved statically; ambiguous calls are counted in `unresolvedCalls` rather than guessed.
- **P2 Test Sandbox Disabled by Default:** Without an isolated disposable sandbox host (`ENABLE_TEST_SANDBOX=false`), recommendations reach **Implemented (not tested)** via AST syntax verification; **Tested** and **Verified** report _Unavailable in this deployment_.
- **Public Repositories Only:** Private repositories and automated GitHub PR creation are planned for future versions (P3).
- **Render Free Tier Constraints:** Free Render web services (512 MB RAM, 0.1 CPU) sleep after 15 idle minutes (~60s cold start). Warm up the instance before live demos, or use a paid Render instance for production traffic.

---

## Documentation Index

- [`docs/architecture.md`](docs/architecture.md) — System architecture, package boundaries, and security design
- [`docs/api.md`](docs/api.md) — Full `/api/v1` REST & SSE endpoint reference
- [`docs/setup.md`](docs/setup.md) — MongoDB Atlas, GitHub, Google OAuth, Gemini, and Email API setup
- [`docs/deployment.md`](docs/deployment.md) — Render Docker & MongoDB Atlas production deployment checklist
- [`docs/performance.md`](docs/performance.md) — Bundle measurements, pipeline benchmarks, and accessibility notes
- [`docs/decisions/stage1-analysis.md`](docs/decisions/stage1-analysis.md) — Stage 1 PRD analysis & checklist
- [`docs/decisions/tools.md`](docs/decisions/tools.md) — Stage 2 tool selection & license audit
- [`PROJECT_PROGRESS.md`](PROJECT_PROGRESS.md) — Feature, test, and architectural decision tracker
