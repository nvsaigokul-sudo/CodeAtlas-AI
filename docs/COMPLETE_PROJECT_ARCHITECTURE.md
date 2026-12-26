# CodeAtlas AI — Complete Project Architecture, Features & Deployment Guide

> **Verified against the actual codebase.** Where the implemented pipeline improves upon or differs from a simplified linear flow, the exact runtime behavior is shown.

---

## 1. Complete System Architecture & Corrected Data Flow

### How the Real Implementation Differs from a Simplified Linear Flow

A naive diagram shows `... -> Graph -> AI -> MongoDB -> UI`. In the **actual implemented codebase (`apps/api/src/jobs/worker.ts`)**:

1. **Progressive Persistence:** `FileRelationModel` (stage 5 `relate`) and `ExecutionFlowModel` (stage 6 `flow`) are persisted to MongoDB **before** rules and AI run, so the **Relations** and **Flowchart** tabs become usable immediately while rules and AI finish.
2. **Rules & Redaction Run Before AI:** Stage 7 (`rules`) runs all 16 deterministic rules + OSV.dev lookups and creates secret-redacted `EvidenceModel` + `FindingModel` records **before** Stage 8 (`ai`), because Gemini is only ever fed verified, redacted evidence IDs—never raw untrusted files or unverified graph data.
3. **AI Is Strictly Optional & Validated:** Stage 8 (`ai`) calls `GeminiProvider` (or skips cleanly via `NullProvider`), filters every claim through `validateClaims()`, and feeds into Stage 9 (`assemble`) which persists `ReportModel` and `RecommendationModel`.
4. **On-Demand Flows Bypass Full Re-Analysis:** PDF generation (`GET /analyses/:id/report.pdf`), raw source inspection (`GET /analyses/:id/source`), and P1 diff generation (`POST /recommendations/:id/proposals`) read stored metadata and re-fetch individual files from GitHub at the pinned `commitSha` on demand, keeping MongoDB storage well under Atlas Free's 512 MB cap.

### End-to-End Architecture Diagram (Actual Implementation)

```mermaid
flowchart TB
  subgraph Client["Browser — React 19 SPA (apps/web)"]
    UI["Landing / Auth / History / Workspace Shell"]
    Tabs["Lazy Tabs: Report | Flowchart | Relations | Improvements"]
    ELK["ELK.js Web Worker (elkLayout.ts)"]
    State["TanStack Query + Zustand Store"]
    UI --> Tabs
    Tabs <--> State
    Tabs <--> ELK
  end

  subgraph Server["Single-Origin Express 5 Container (apps/api)"]
    MW["Helmet CSP -> Cookie -> Session/Expiry -> RateLimit -> Origin & CSRF"]
    Routes["51 Endpoints: authRoutes | analysisRoutes | improvementRoutes | /health /ready"]
    Static["Static SPA Assets (apps/web/dist)"]
    SSE["SSE Stream (analysisEvents EventEmitter + DB Replay)"]
    PDF["pdfGenerator.ts (pdfmake + SVG charts)"]
    PatchSvc["codeChangeService.ts (diff + AST syntax check)"]
    Queue["MongoDB Lease Queue (queue.ts: 60s lease, 15s heartbeat)"]
    MW --> Routes
    MW --> Static
    Routes --> SSE
    Routes --> PDF
    Routes --> PatchSvc
    Routes --> Queue
  end

  subgraph Pipeline["Core Analysis Packages (packages/* — Zero Express/Mongoose)"]
    GH["RealGitHubClient (api.github.com & codeload.github.com)"]
    Ext["safeExtractTarGz (tar@8 -> isolated os.tmpdir)"]
    Disc["discovery.ts + detector.ts"]
    Parse["TypeScriptParser (ts-morph TS6) & JavaParser (web-tree-sitter WASM)"]
    Graph["graphBuilder.ts (Multigraph + Tarjan SCC) & flowInference.ts"]
    Rules["runRuleEngine (16 rules + OSV.dev + redactSecrets)"]
    AI["GeminiProvider / NullProvider + validateClaims()"]
    Asm["assembleReport()"]
    GH --> Ext --> Disc --> Parse --> Graph --> Rules --> AI --> Asm
  end

  subgraph External["External Services & Persistence"]
    Mongo[("MongoDB Atlas (15 Collections + TTL Indexes)")]
    GitHubExt["GitHub REST & codeload HTTPS"]
    OSV["OSV.dev Batch Advisory API"]
    Gemini["Google Gemini API (@google/genai)"]
    Mail["Resend / Brevo HTTPS Email API"]
    GoogleAuth["Google Identity Services JWKS"]
  end

  Client <-->|"HTTPS REST + HttpOnly Cookie + X-CSRF-Token"| MW
  SSE -.->|"Live Stage Counts (text/event-stream)"| Client
  Queue --> GH
  GH <--> GitHubExt
  Rules <-->|"Exact dep versions"| OSV
  AI <-->|"Redacted JSON + Zod Schema"| Gemini
  Routes <-->|"Verification / Reset Emails"| Mail
  Routes <-->|"ID Token Verification"| GoogleAuth
  Graph -->|"Stage 5-6: FileRelation & ExecutionFlow (500-doc batches)"| Mongo
  Rules -->|"Stage 7: Evidence & Finding"| Mongo
  Asm -->|"Stage 9: Report & Recommendation"| Mongo
  Routes <--> Mongo
  PatchSvc <-->|"Pinned file fetch"| GH
  PatchSvc <--> Mongo
```

### Subsystem Communication Explained

1. **Frontend <-> Backend:** All calls go to `/api/v1/*` on the same origin (`apps/web/src/lib/api.ts`) with `credentials: 'include'`. On first load, `bootstrapSession()` calls `GET /api/v1/sessions/current` (receiving `401` if new), then calls `POST /api/v1/sessions/guest` to receive the cookie and `csrfToken`. Every `POST`/`PATCH`/`DELETE` attaches `X-CSRF-Token`. While an analysis is running, `WorkspaceLayout.tsx` opens `EventSource('/api/v1/analyses/:id/events')` and falls back to 3-second TanStack Query polling.
2. **Backend <-> MongoDB:** `apps/api/src/index.ts` opens one Mongoose connection pool (`maxPoolSize: 20`) and calls `ensureAllIndexes()`. Every API request checks `mongoose.connection.readyState === 1` (returning `503` if disconnected). Ownership is validated centrally through `requireAnalysisOwnership()` before querying any derived collection.
3. **Backend <-> GitHub:** `RealGitHubClient` (`apps/api/src/github/client.ts`) uses native `fetch` with `redirect: 'manual'`, validating every redirect target against `api.github.com`, `codeload.github.com`, and `raw.githubusercontent.com`. Sends `Authorization: Bearer $GITHUB_TOKEN` when configured and translates `403`/`429` into `RATE_LIMITED` with `x-ratelimit-reset`/`Retry-After` guidance.
4. **Backend <-> AI Provider:** `worker.ts` calls `createAiProvider()` using `AI_PROVIDER`, `AI_API_KEY`, `AI_MODEL`, `AI_MAX_RPM`. `GeminiProvider` enforces per-minute throttling, wraps inputs in `<UNTRUSTED_REPOSITORY_DATA>`, redacts secrets, validates JSON against Zod schemas, and hands claims to `validateClaims()`.
5. **Background Processing:** `startInProcessWorker(1500)` polls MongoDB every 1.5s (and `POST /analyses` triggers immediate `setImmediate(() => claimAndRunNextJob())`). Only one job runs at a time (`isRunningJob` mutex). Expired leases (`leaseUntil <= now`) are automatically reclaimed; transient failures retry up to 3 times (`10s`, `60s`, `300s` backoff); permanent errors (`REPO_NOT_FOUND`, `REPO_TOO_LARGE`, `REPO_EMPTY`) mark `failed` immediately.
6. **Cross-Feature Data Flow:** All four workspace tabs share identical node keys (`makeNodeKey(kind, path, qualifiedName?, signature?)`) and `evidenceKey` IDs (`ev_1`, `ev_2`, ...):
   - **Report** finding -> clicks **View evidence** (`EvidenceDialog`) OR **Inspect in Relations** (`/a/:id/relations?node=...`).
   - **Flowchart** node -> clicks **Open in Relations** (`/a/:id/relations?node=...`).
   - **Improvements** recommendation -> clicks **View evidence**, **Open in Relations** (`/relations?node=...`), or **Open in Flowchart** (`/flow?node=...`).
   - **Command Menu (`Ctrl+K`)** -> searches `/relations/search?q=` and navigates to `/relations?node=...`.

---

## 2. Deep Dive: All Four Main Workspace Features

### Feature 1 — Report

| Dimension                       | Actual Implementation                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Purpose**                     | Structured 7-section static engineering dossier + downloadable vector PDF.                                                                                                                                                                                                                                                                                                                                                                             |
| **Backend Endpoints**           | `GET /api/v1/analyses/:id/report`, `GET /api/v1/analyses/:id/report.pdf` (5/hr limit), `GET /api/v1/analyses/:id/evidence/:evidenceId`                                                                                                                                                                                                                                                                                                                 |
| **Frontend Components**         | `apps/web/src/features/report/ReportTab.tsx`, `apps/web/src/components/shared/EvidenceDialog.tsx`, `EvidenceBadge.tsx`                                                                                                                                                                                                                                                                                                                                 |
| **Backend Services & Packages** | `apps/api/src/report/assembler.ts`, `pdfGenerator.ts`, `packages/rules`, `packages/ai`                                                                                                                                                                                                                                                                                                                                                                 |
| **Database Models**             | `ReportModel`, `FindingModel`, `EvidenceModel`, `AnalysisModel`, `RepositoryModel`                                                                                                                                                                                                                                                                                                                                                                     |
| **Current Functionality**       | **Fully working:** Renders all 7 mandatory sections, explicit _Not detected_ / _Insufficient evidence_ placeholders, static-analysis disclaimer, Recharts severity & language bar charts paired with accessible tables, `EvidenceOriginBadge` + `SeverityBadge`, clickable evidence modal with GitHub permalinks, ETag caching, and vector `pdfmake` PDF download with cover, TOC + page numbers, SVG charts, repeating headers, and secret redaction. |

### Feature 2 — Flowchart

| Dimension                       | Actual Implementation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Purpose**                     | Statically inferred execution traces from entry points to database models & responses.                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| **Backend Endpoints**           | `GET /api/v1/analyses/:id/flows`, `GET /api/v1/analyses/:id/flows/:flowId`                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| **Frontend Components**         | `apps/web/src/features/flow/FlowchartTab.tsx`, `apps/web/src/lib/elkLayout.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| **Backend Services & Packages** | `packages/graph/src/flowInference.ts` (`inferExecutionFlows`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| **Database Models**             | `ExecutionFlowModel`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| **Current Functionality**       | **Fully working:** Detects React Router UI routes, Express & Spring MVC HTTP routes, Java `main`, server bootstraps, and scheduled jobs. Traces up to depth 6 / 60 visible nodes (200 stored), links unique client `fetch`/`axios` calls to server routes (marking ambiguous targets `unresolved`), handles recursive cycles with `isBackEdge`, displays permanent **Statically inferred. Not runtime verified.** banner, animates SVG dashes on the selected path only, and toggles cleanly between Canvas and accessible **Outline** mode. |

### Feature 3 — Relations

| Dimension                       | Actual Implementation                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Purpose**                     | Interactive multi-level code dependency graph with cycle detection & blast-radius Impact View.                                                                                                                                                                                                                                                                                                                                                                        |
| **Backend Endpoints**           | `GET /api/v1/analyses/:id/relations`, `GET /api/v1/analyses/:id/relations/search`, `GET /api/v1/analyses/:id/nodes/:key`, `GET /api/v1/analyses/:id/nodes/:key/impact`                                                                                                                                                                                                                                                                                                |
| **Frontend Components**         | `apps/web/src/features/relations/RelationsTab.tsx`, `apps/web/src/lib/elkLayout.ts`                                                                                                                                                                                                                                                                                                                                                                                   |
| **Backend Services & Packages** | `packages/graph/src/graphBuilder.ts` (`buildRepositoryGraph`, `detectImportCycles`, `computeImpact`, `aggregateGraphView`)                                                                                                                                                                                                                                                                                                                                            |
| **Database Models**             | `FileRelationModel`, `ReportModel` (`cycles`), `FindingModel`                                                                                                                                                                                                                                                                                                                                                                                                         |
| **Current Functionality**       | **Fully working:** Defaults to Directory level with File and Symbol drill-down (capped at 300 nodes / 600 edges), edge-kind filtering, live node filtering, ELK Web Worker layout, Tarjan SCC circular import alert banner, click-to-highlight neighbors, right-hand inspector with incoming/outgoing lists, GitHub permalink, findings, reverse-BFS **Impact View (Potentially affected)** up to depth 3, and accessible **Table** view (default on <768px screens). |

### Feature 4 — Improvements & Recommendation Lifecycle

| Dimension                       | Actual Implementation                                                                                                                                                                                                                                               |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Purpose**                     | Priority-ranked remediation backlog with safe diff proposals, approval, isolated overlay check, and `.patch` export.                                                                                                                                                |
| **Backend Endpoints**           | `GET /api/v1/analyses/:id/recommendations`, `GET/PATCH /api/v1/recommendations/:id`, `POST /api/v1/recommendations/:id/proposals`, `GET /api/v1/code-changes/:id`, `POST /api/v1/code-changes/:id/{approval,apply,test-runs}`, `GET /api/v1/code-changes/:id/patch` |
| **Frontend Components**         | `apps/web/src/features/improvements/ImprovementsTab.tsx` (with CodeMirror 6 `MergeView`)                                                                                                                                                                            |
| **Backend Services & Packages** | `packages/rules/src/index.ts`, `packages/shared/src/schemas.ts` (`LEGAL_STATE_TRANSITIONS`), `packages/ai/src/validator.ts` (`validateProposedDiffPaths`), `apps/api/src/services/codeChangeService.ts`                                                             |
| **Database Models**             | `RecommendationModel`, `CodeChangeModel`, `FindingModel`                                                                                                                                                                                                            |

**Complete Recommendation Lifecycle Status:**

| Lifecycle Stage                                                                                                                                                                                                         | Actual Status                                                                                                                                 |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| **1. `Identified`** (ranked by category -> severity -> certainty -> fan-in)                                                                                                                                             | **Implemented & Tested**                                                                                                                      |
| **2. `Dismissed` / `saved` plan flag** (`PATCH /recommendations/:id`)                                                                                                                                                   | **Implemented** (tested via API contract; UI wired)                                                                                           |
| **3. `Proposed`** (`POST /recommendations/:id/proposals` — <=3 files, blocks CI/lockfiles/manifests/env, AI or deterministic diff verified via `applyPatch`, SHA-256 `diffHash`)                                        | **Implemented & Tested**                                                                                                                      |
| **4. `Approved` / `Rejected`** (`POST /code-changes/:id/approval` — requires exact matching SHA-256 `diffHash`; returns `409 DIFF_CHANGED` on mismatch)                                                                 | **Implemented & Tested**                                                                                                                      |
| **5. `Implemented`** (`POST /code-changes/:id/apply` — refuses without approval, applies in isolated memory overlay, re-parses via `TypeScriptParser`/`JavaParser`, explicitly labelled **`Implemented (not tested)`**) | **Implemented & Tested**                                                                                                                      |
| **6. `.patch` Download** (`GET /code-changes/:id/patch` — approved only, downloads `text/x-diff`; never pushes to GitHub)                                                                                               | **Implemented & Tested**                                                                                                                      |
| **7. `Tested` / `TestFailed` / `Verified` (P2 Sandbox)**                                                                                                                                                                | **Intentionally Disabled (P2):** `ENABLE_TEST_SANDBOX=false` returns `503 FEATURE_UNAVAILABLE`; UI displays _Unavailable in this deployment_. |

---

## 3. Complete Project Folder Structure

```text
CodeAtlas AI/
├── .github/workflows/ci.yml        # GitHub Actions CI: typecheck, lint, format:check, build, test
├── Dockerfile                      # Multi-stage node:24-slim production container for Render
├── .dockerignore                   # Keeps Docker build context small and secret-free
├── render.yaml                     # Render Infrastructure-as-Code Blueprint (Docker runtime)
├── docker-compose.yml              # Local production container + MongoDB 7 stack
├── .env.example                    # Complete blank environment variable template
├── .gitignore / .prettierrc        # Git ignores (blocks .env, node_modules, dist) & Prettier config
├── eslint.config.mjs               # ESLint 9 flat config + React Hooks + jsx-a11y + package boundary rules
├── package.json / package-lock.json# Root npm workspaces manifest & locked dependency graph
├── tsconfig.base.json              # Shared strict TypeScript 6.0.3 compiler configuration
├── vitest.config.ts                # Vitest unit/integration runner & V8 coverage configuration
├── playwright.config.ts            # Playwright Chromium E2E configuration
├── README.md / PROJECT_PROGRESS.md # Project overview & live progress tracker
├── apps/
│   ├── api/                        # Express 5 backend + single-origin SPA host
│   │   └── src/
│   │       ├── index.ts            # Entrypoint: env, MongoDB, indexes, 0.0.0.0:$PORT, worker start
│   │       ├── app.ts              # Express middleware pipeline, /health, /ready, /api/v1, SPA fallback
│   │       ├── config/             # env.ts (Zod validation), logger.ts (Pino redaction)
│   │       ├── models/             # index.ts (all 15 Mongoose 9 schemas, indexes, cascade delete)
│   │       ├── auth/               # password.ts (Argon2id), tokens.ts (SHA-256), google.ts (GIS)
│   │       ├── email/              # provider.ts (Resend, Brevo, dev Console outbox)
│   │       ├── middleware/         # requestId, security (Helmet), session (CSRF/ownership), rateLimit, errorHandler
│   │       ├── github/             # client.ts (SSRF-safe REST/codeload), extractor.ts (safe tar@8)
│   │       ├── jobs/               # queue.ts (MongoDB lease queue + SSE bus), worker.ts (9-stage pipeline)
│   │       ├── report/             # assembler.ts (7 sections + charts), pdfGenerator.ts (pdfmake)
│   │       ├── services/           # codeChangeService.ts (P1 diffs, SHA-256 approval, overlay syntax check)
│   │       ├── routes/             # authRoutes.ts (15), analysisRoutes.ts (17), improvementRoutes.ts (17)
│   │       └── scripts/            # createIndexes.ts (`npm run db:indexes`)
│   └── web/                        # React 19 + Vite 8 + Tailwind CSS 4 SPA
│       ├── index.html              # Dark-first HTML shell
│       ├── vite.config.ts          # Tailwind plugin, dev proxy, manual chunks
│       ├── components.json         # shadcn/ui configuration
│       └── src/
│           ├── main.tsx            # React root mount
│           ├── index.css           # Tailwind v4 @theme tokens, self-hosted fonts, reduced-motion CSS
│           ├── app/App.tsx         # Providers, session bootstrap, lazy-loaded routes
│           ├── lib/                # api.ts (CSRF client), store.ts (Zustand), elkLayout.ts (ELK worker), utils.ts
│           ├── components/         # ui/ (button, input, skeleton), shared/ (EvidenceBadge, EvidenceDialog)
│           └── features/           # landing/, auth/, history/, workspace/, report/, flow/, relations/, improvements/
├── packages/
│   ├── shared/src/                 # errors.ts, githubUrl.ts, redaction.ts, schemas.ts, shared.test.ts
│   ├── analyzer/src/               # discovery.ts, detector.ts, parsers/{typescriptParser,javaParser}.ts, analyzer.test.ts
│   ├── graph/src/                  # graphBuilder.ts (multigraph, Tarjan SCC, impact), flowInference.ts, graph.test.ts
│   ├── rules/src/                  # securityRules.ts, reliabilityRules.ts, maintainabilityRules.ts, osvClient.ts, rules.test.ts
│   └── ai/src/                     # types.ts, providers.ts, prompts.ts, validator.ts, ai.test.ts
├── tests/
│   ├── fixtures/repos/             # 7 fixture repos + expected-manifest.json files
│   ├── integration/api.test.ts     # Full Supertest + mongodb-memory-server integration suite
│   └── e2e/                        # core.spec.ts (Playwright), run-demo-server.ts (local harness)
└── docs/                           # Architecture, API, setup, deployment, performance, audit & interview docs
```

### Top 12 Files to Understand for Any Technical Interview

1. `packages/shared/src/githubUrl.ts` & `redaction.ts` — SSRF URL guard and secret redaction.
2. `packages/analyzer/src/parsers/typescriptParser.ts` — `ts-morph` JS/TS AST extraction.
3. `packages/analyzer/src/parsers/javaParser.ts` — `web-tree-sitter` WASM Java & Spring DI extraction.
4. `packages/graph/src/graphBuilder.ts` — Multigraph resolution, Tarjan SCC cycles, Impact BFS, 300-node aggregation.
5. `packages/graph/src/flowInference.ts` — DFS static execution flow reconstruction.
6. `packages/rules/src/index.ts` — 16-rule engine, 100% evidence enforcement, priority sorting.
7. `packages/ai/src/validator.ts` & `providers.ts` — Anti-hallucination claim validator & `GeminiProvider`/`NullProvider`.
8. `apps/api/src/models/index.ts` — All 15 MongoDB schemas, TTL indexes, and `deleteAnalysisCascade`.
9. `apps/api/src/middleware/session.ts` — Cookie auth, API expiry enforcement, CSRF check, `404` ownership guard.
10. `apps/api/src/jobs/queue.ts` & `worker.ts` — Lease queue, SSE bus, and 9-stage pipeline orchestration.
11. `apps/api/src/services/codeChangeService.ts` — SHA-256-bound diff approval and isolated AST syntax overlay.
12. `apps/web/src/features/workspace/WorkspaceLayout.tsx` & `apps/web/src/lib/elkLayout.ts` — SSE progress, `Ctrl+K` search, and Web Worker graph layout.

---

## 4. Deployment & Production Configuration (Render Docker + MongoDB Atlas)

### How the Docker Image Is Built (`Dockerfile`)

1. **Stage 1 (`builder` on `node:24-slim`):** Copies root + workspace `package.json` & `package-lock.json` first for layer caching, runs `npm ci`, copies `packages/` and `apps/`, accepts optional `ARG VITE_GOOGLE_CLIENT_ID`, and executes `npm run build` (compiling all 5 `@codeatlas/*` packages, `apps/api/dist`, and `apps/web/dist`).
2. **Stage 2 (`runner` on `node:24-slim`):** Installs `ca-certificates`, runs `npm ci --omit=dev && npm cache clean --force` (keeping `argon2` native glibc binary and `tree-sitter-java.wasm`), copies only `dist/` folders from `builder`, drops root privileges (`USER node`), exposes port `10000`, attaches a native Node 24 `HEALTHCHECK` calling `/health`, and starts `CMD ["node", "apps/api/dist/index.js"]`.

### Startup, Environment Loading & Ports

- On container boot, `apps/api/src/index.ts` calls `loadEnv()` (`config/env.ts`), validating all environment variables with Zod (exiting immediately with a clear message if `MONGODB_URI` or `SESSION_SECRET` is missing).
- Connects to MongoDB Atlas, runs `ensureAllIndexes()`, mounts Express 5 (serving `/api/v1/*` AND static SPA files from `apps/web/dist`), binds explicitly to **`0.0.0.0`** on `process.env.PORT` (`10000` on Render), and starts the in-process worker loop (`startInProcessWorker()`).

### MongoDB Atlas Connectivity & Outbound IP Allowlisting

- **Render Free Tier:** Render Free does **not** provide static outbound IP addresses. In MongoDB Atlas -> **Network Access**, add `0.0.0.0/0` (paired with a strong 24+ character random database user password scoped strictly to `readWrite` on the `codeatlas` database).
- **Render Paid Tier:** Render provides a fixed list of outbound static IPs in the service **Connect -> Outbound** tab; whitelist only those specific IPs in Atlas Network Access instead of `0.0.0.0/0`.
- **Database name:** Ensure `/codeatlas` is included in `MONGODB_URI` before `?retryWrites=true&w=majority`.

### Verifying & Troubleshooting a Render Deployment

1. **Verify Liveness:** `GET https://<service>.onrender.com/health` -> expects `200 {"status":"ok","service":"codeatlas-api",...}`.
2. **Verify MongoDB Connectivity:** `GET https://<service>.onrender.com/ready` -> expects `200 {"status":"ready","database":"connected"}` (`503` indicates Atlas IP block, wrong password, or paused cluster).
3. **Common Failure Signatures in Render Logs:**
   - `Invalid environment configuration: MONGODB_URI: ...` -> Missing or blank env var in Render Dashboard.
   - `MongoServerSelectionError` -> Atlas Network Access IP not whitelisted or unencoded special character (`@`, `#`, `:`) in DB password.
   - `403 CSRF_FAILED` (`Origin header does not match`) -> `APP_ORIGIN` env var does not exactly match `https://<service>.onrender.com` (check for trailing slash or `http://` vs `https://`).
   - `429 RATE_LIMITED` from GitHub -> Add a public read-only `GITHUB_TOKEN` env var.
   - Google button missing after adding `VITE_GOOGLE_CLIENT_ID` -> Trigger **Manual Deploy -> Clear build cache & deploy** so Docker re-runs `vite build` with the build arg.

### Verified Locally vs. Pending Cloud Production Verification

| Check                                                         | Local Verification                                  | Cloud Production (Render + Atlas)     |
| ------------------------------------------------------------- | --------------------------------------------------- | ------------------------------------- |
| TypeScript 6 build, ESLint, Prettier                          | **Verified (0 errors)**                             | Runs during Render Docker build       |
| 24 Unit & MongoDB Integration Tests (`mongodb-memory-server`) | **Verified (24/24 pass, 83.61% cov)**               | Pending live smoke test on Render URL |
| Docker image build (`docker build`)                           | **Not run locally** (Docker Desktop daemon stopped) | Pending Render Docker build log       |
| Live MongoDB Atlas + Live GitHub + Live Gemini + Live Email   | **Not run** (no live credentials in repo)           | Pending env vars in Render Dashboard  |
