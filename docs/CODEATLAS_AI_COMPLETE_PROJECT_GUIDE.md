# CodeAtlas AI — Complete Project Knowledge Handoff & Technical Guide

> **Audit basis:** Every claim in this document was verified directly against the implemented codebase in this repository (commit `713fde1`, verified 26 December 2026). Features that are partial, backend-only, or planned for future releases are explicitly labelled as such.

---

# PART 1 — PRODUCT OVERVIEW

## 1. Plain-Language Explanation (For Non-Technical Stakeholders)

Imagine being handed a 500-page blueprint of a skyscraper you have never seen before, with no index and no map showing which pipes connect to which floors. That is what opening an unfamiliar software repository on GitHub feels like.

**CodeAtlas AI** is an automated mapmaker and technical inspector for public GitHub repositories. You paste a link to a public code project, and CodeAtlas AI downloads a snapshot of that project, reads the code structurally (without ever running it), and builds four connected views:

1. **A Technical Report** explaining what the project is, what technologies it uses, what security or reliability problems exist, and a downloadable PDF copy.
2. **A Flowchart** showing step-by-step how a user action or API request travels through the system to the database and back.
3. **A Relations Map** showing how every folder, file, and function connects to every other part—so you know what might break before changing a file.
4. **An Improvements List** ranking the most urgent problems first and letting you preview and download proposed code fixes safely without modifying the original GitHub project.

Most importantly, **every claim links back to the exact file and line of code that proves it**, so you never have to blindly trust an AI guess.

## 2. What Problem It Solves & Why Developers Need It

- **Reading unfamiliar code is slow and error-prone:** Developers onboarding to a service, reviewing a pull request, auditing an open-source dependency, or studying a framework spend hours jumping across dozens of files to trace imports, routes, middleware, controllers, services, and database models.
- **Ordinary AI summaries hallucinate:** Pasting snippets into a chat window often yields plausible-sounding claims about files, endpoints, or security checks that do not actually exist, with no way to verify coverage or missing files.
- **Hidden blast radius:** Without a dependency graph and reverse-impact view, editing a shared utility or database model risks breaking downstream callers or introducing circular imports.

## 3. Target Users

| User Group                           | Primary Goal with CodeAtlas AI                                                                                                                     |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Students & Junior Developers**     | Trace how real Express/React or Spring Boot apps route a request from UI button to database model.                                                 |
| **Engineers Joining a New Team**     | Rapidly locate entry points, map module boundaries, and inspect reverse impact before modifying unfamiliar files.                                  |
| **Project Maintainers**              | Generate a prioritized security/reliability backlog, detect circular imports and complex functions, export PDF reports, and review `.patch` diffs. |
| **Technical Reviewers & Recruiters** | Read an evidence-backed Executive Summary and architecture overview as a guest in minutes without registering.                                     |

## 4. How It Differs from Existing Tools

| Dimension              | Ordinary AI Chatbot                                      | Standard GitHub Web Viewer                              | **CodeAtlas AI (Implemented)**                                                                                                                                        |
| ---------------------- | -------------------------------------------------------- | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Code understanding** | Reads raw text chunks; easily invents paths/symbols      | Displays one file at a time; minimal cross-file tracing | Parses real ASTs (`ts-morph` for JS/TS, `web-tree-sitter` WASM for Java) to build a verified symbol & edge graph                                                      |
| **Evidence & Proof**   | Rarely cites exact lines at a pinned commit              | Manual searching required                               | Pins an exact commit SHA; every finding links to stored, secret-redacted `Evidence` with line ranges & GitHub permalinks                                              |
| **Honest coverage**    | Never tells you which files it skipped or failed to read | Shows file tree only                                    | Tracks exact counts: `filesParsed`, `filesSkipped` (by reason), `filesFailed`, and `unresolvedCalls`                                                                  |
| **AI guardrail**       | Unconstrained free-form prose                            | None                                                    | `validateClaims()` drops AI claims with missing/unknown evidence IDs, nonexistent file paths, out-of-range lines, or forbidden claims ("tests passed", "100% secure") |
| **Visual maps**        | Text-only or unverified Mermaid guesses                  | No architecture/flow graphs                             | Interactive `@xyflow/react` + `elkjs` graphs generated deterministically from AST facts (AI never creates nodes or edges)                                             |

## 5. Primary Purpose & Most Valuable Implemented Features

- **Primary Purpose:** Turn any public JS/TS/Java GitHub repository commit into a verifiable, cross-linked engineering map.
- **Highest-Value Implemented Features:**
  1. Single-origin guest-accessible analysis with zero setup friction (`/` -> paste URL -> live SSE progress -> 4 tabs + PDF).
  2. Unified node identity (`kind:path#qualifiedName(signature)`) connecting Report findings, Relations nodes, Flowchart steps, and Improvement recommendations.
  3. 16 deterministic static rules with mandatory secret redaction (`[REDACTED_SECRET]`) before persistence, AI calls, or PDF export.
  4. P1 safe code-change workflow: unified diff generation, CodeMirror 6 side-by-side comparison, SHA-256-bound approval, isolated AST syntax check, and `.patch` download without ever pushing to GitHub.

---

# PART 2 — COMPLETE USER JOURNEY (FRONTEND, BACKEND & DATABASE)

Below is the exact end-to-end flow verified in the actual source code.

### Step 1 — Opening CodeAtlas AI (`/`)

- **Frontend (`apps/web/src/app/App.tsx`, `apps/web/src/lib/api.ts`, `apps/web/src/features/landing/LandingPage.tsx`):**
  - `SessionInitializer` calls `bootstrapSession()` on mount: it executes `GET /api/v1/sessions/current`. If no cookie exists (`401`), it automatically calls `POST /api/v1/sessions/guest` to acquire an `HttpOnly` session cookie (`sid` in HTTP dev, `__Host-sid` in production HTTPS) plus a `csrfToken` and `googleNonce` stored in client memory.
  - `LandingPage` renders the dark-first hero, auto-focuses the URL input on viewports `>= 768px`, shows `Log in` / `Sign up` (or user profile link) at top right, and renders the 4 capability blocks.
- **Backend (`apps/api/src/routes/authRoutes.ts`):**
  - `POST /api/v1/sessions/guest` generates a 256-bit random token, stores only its SHA-256 `tokenHash`, `csrfHash`, `googleNonce`, `isGuest: true`, and `expiresAt = now + 24h` in the `sessions` collection, and sets the cookie.

### Step 2 — Entering & Submitting a GitHub Repository URL

- **Frontend (`LandingPage.tsx`):**
  - On submit (button click or `Enter`), client-side validation runs `parseGitHubRepoUrl(url)` from `@codeatlas/shared` before sending any network request. Invalid URLs display an inline `role="alert"` message directly under the input.
  - If valid, the frontend sends `POST /api/v1/analyses` with `{ url, scopePath? }`, `X-CSRF-Token`, and an `Idempotency-Key` header.
- **Backend (`apps/api/src/routes/analysisRoutes.ts`):**
  1. Middleware verifies DB connectivity (`readyState === 1`), loads the session (checking `expiresAt > now`), enforces rate limits, checks `Origin`, and validates `X-CSRF-Token` using `crypto.timingSafeEqual`.
  2. Zod validates `CreateAnalysisRequestSchema` (`.strict()`), re-runs `parseGitHubRepoUrl()`, and sanitizes `scopePath` via `normalizeScopePath()`.
  3. Checks `Idempotency-Key` to prevent duplicate job creation on double-click.
  4. Runs `checkStorageCapacity()` against `STORAGE_BUDGET_MB` (rejects with `503 CAPACITY_REACHED` above 85%).
  5. Enforces daily quota via atomic MongoDB counter in `jobsusages` (`3/day` for guests or unverified users, `10/day` for verified users; guests also have a per-IP daily cap).

### Step 3 — Repository Validation & Metadata Retrieval

- **Backend (`apps/api/src/github/client.ts`):**
  - `RealGitHubClient.fetchRepoMetadata()` builds HTTPS requests exclusively to `api.github.com/repos/{owner}/{repo}`, `/commits/{ref}`, and `/languages` (never fetching user-supplied URLs directly). Every HTTP redirect is validated against `ALLOWED_GITHUB_HOSTS`.
  - Rejects private or nonexistent repos identically with `404 REPO_NOT_FOUND` (no existence disclosure), empty repos with `422 REPO_EMPTY`, and oversized repos (when no `scopePath` is given) with `413 REPO_TOO_LARGE` (prompting the frontend to reveal the optional subdirectory `scopePath` input).
  - Upserts metadata into `repositories` (keyed by `githubId`).
  - **Cache Reuse (FR-05):** Checks `analyses` for an existing completed analysis with the same `{ repositoryId, commitSha, analyzerVersion, scopePath }`. If found, clones its derived documents for the new owner and returns `202 { id, status, reused: true }`.
  - Otherwise inserts a new `Analysis` document (`status: 'queued'`, 9 initialized stages, `expiresAt` set to guest expiry or `null` for signed-in users), creates an `AnalysisHistory` row if signed in, schedules immediate worker pickup via `setImmediate(() => claimAndRunNextJob())`, and responds `202 { id, status: 'queued', reused: false }`.

### Step 4 — Entering the Workspace & Live Progress (`/a/:analysisId/report`)

- **Frontend (`apps/web/src/features/workspace/WorkspaceLayout.tsx`):**
  - Navigates immediately to `/a/{id}/report`.
  - Fetches `GET /api/v1/analyses/:id` via TanStack Query (with 3-second polling fallback while `queued`/`running`) and opens an `EventSource` to `GET /api/v1/analyses/:id/events`.
  - Displays the 9 stage cards (`Retrieve Archive`, `Discover & Filter Files`, `Detect Stack`, `Parse AST`, `Build Relations Graph`, `Infer Execution Flows`, `Run Static Rules`, `AI Explanations & Validation`, `Assemble Report & Queue`) with real counts (`done/total`) and stage messages.
- **Backend (`apps/api/src/jobs/queue.ts`, `apps/api/src/jobs/worker.ts`):**
  - `claimAndRunNextJob()` atomically claims one job via `AnalysisModel.findOneAndUpdate`, sets a 60-second `leaseUntil`, and refreshes the lease every 15 seconds via a heartbeat interval.
  - `executeAnalysisJob()` executes all 9 stages: downloads the pinned commit `.tar.gz` from `codeload.github.com`, extracts safely via `safeExtractTarGz` into an isolated `os.tmpdir()` folder, runs `analyzeDirectory`, `buildRepositoryGraph`, `runRuleEngine`, optional AI generation + `validateClaims`, and `assembleReport`, persists results in 500-document batches, and deletes the temporary directory in `finally`.
  - Each stage emits SSE events through `analysisEvents` and persists stage status to MongoDB so reconnects replay the latest DB snapshot.

### Step 5 — Exploring the Four Workspace Tabs & PDF Download

- **Report (`/a/:id/report`):** Calls `GET /api/v1/analyses/:id/report`. Displays sticky section navigation, static-analysis disclaimer, 7 structured sections, Recharts bar charts + data tables, and evidence-backed findings. Clicking **View evidence** opens `EvidenceDialog` (`GET /api/v1/analyses/:id/evidence/:evidenceId`). Clicking **Download PDF** downloads `GET /api/v1/analyses/:id/report.pdf` (rate limited to 5/hour).
- **Flowchart (`/a/:id/flow`):** Calls `GET /api/v1/analyses/:id/flows` and `GET /api/v1/analyses/:id/flows/:flowId`. Renders entry-point picker, permanent _Statically inferred. Not runtime verified._ banner, `@xyflow/react` canvas laid out via `elkjs` Web Worker, accessible **Outline** toggle, and right-hand node inspector.
- **Relations (`/a/:id/relations`):** Calls `GET /api/v1/analyses/:id/relations?level=directory|file|symbol`. Displays circular dependency banner (Tarjan SCC), level/edge/search filters, `@xyflow/react` canvas or accessible **Table** view, and node side panel (`GET /api/v1/analyses/:id/nodes/:key`) with reverse **Impact View** (`GET /api/v1/analyses/:id/nodes/:key/impact?depth=3`).
- **Improvements (`/a/:id/improvements`):** Calls `GET /api/v1/analyses/:id/recommendations` and `GET /api/v1/recommendations/:id`. Displays filters, priority-ranked list, cross-links to Relations/Flowchart, CodeMirror 6 diff viewer, SHA-256 approval, overlay apply, `.patch` download, and bottom collapsible **Improvement Queue**.

### Step 6 — Signing Up, Logging In & Accessing History

- **Frontend (`apps/web/src/features/auth/AuthPages.tsx`, `HistorySidebar.tsx`):**
  - Users can register (`/register` -> `POST /api/v1/auth/register`), verify email (`/verify-email?token=...` -> `POST /api/v1/auth/verify-email`), log in (`/login` -> `POST /api/v1/auth/login`), sign in with Google (`POST /api/v1/auth/google`), or reset password (`/forgot-password`, `/reset-password`).
- **Backend (`authRoutes.ts`):**
  - On login or Google sign-in from a guest session, `transferGuestAnalysesToUser()` migrates every guest-owned `Analysis` and clears `expiresAt` across all 8 derived collections (`Analysis`, `FileRelation`, `ExecutionFlow`, `Evidence`, `Finding`, `Report`, `Recommendation`, `CodeChange`), inserts rows into `AnalysisHistory`, deletes the old guest session, and issues a rotated authenticated session cookie (30 days if Remember Me, otherwise 24 hours).
  - Returning users view, search (`GET /api/v1/history?q=...`), reopen, rename (`PATCH /api/v1/history/:analysisId`), and cascade-delete (`DELETE /api/v1/history/:analysisId`) past analyses from `HistorySidebar`.

---

# PART 3 — DEEP DIVE INTO ALL FOUR CORE FEATURES

## A. REPORT (`ReportTab.tsx`, `assembler.ts`, `pdfGenerator.ts`)

- **Purpose:** Deliver an auditable engineering dossier of one commit with zero unsubstantiated claims.
- **Internal Implementation:**
  1. **Discovery & Detection (`packages/analyzer/src/discovery.ts`, `detector.ts`):** Counts languages by file extension across all discovered files; parses `package.json`, `package-lock.json`, `yarn.lock`, `pnpm-lock.yaml`, `pom.xml`, and `build.gradle*` to detect frameworks (`Express` including major version 4 vs 5, `React`, `React Router`, `Next.js`, `Mongoose`, `Prisma`, `Fastify`, `NestJS`, `Spring Boot`, `Spring Data JPA`), package managers, test frameworks (`Vitest`, `Jest`, `Mocha`, `Playwright`, `JUnit`), and exact dependency versions.
  2. **Architecture & Codebase Metrics (`apps/api/src/report/assembler.ts`):** Summarizes detected routes, Mongoose/JPA models, middleware/controller/service files, scheduled jobs, top 15 important files ranked by `fanIn * 3 + fanOut + (entryReachable ? 5 : 0)`, top 10 complex functions by cyclomatic complexity, external package count, circular import count, duplicated blocks, possibly unused exports, and TODO/stub counts.
  3. **Security & Testing (`packages/rules/src/`):** Runs all 16 rules (`SEC-01..06`, `REL-01..03`, `MNT-01..04`, `TST-01`, `DOC-01`, `IMP-01`). Every finding is tagged `confirmed` (_Confirmed in source_) or `potential` (_Potential risk_) and MUST attach at least one `evidenceId` (findings without evidence are dropped in `runRuleEngine`).
  4. **AI Interpretation (`worker.ts`, `packages/ai`):** If `AI_PROVIDER=gemini` with a valid key, generates `executive_summary` and `final_assessment` claims strictly validated by `validateClaims()`. Otherwise sets `aiStatus: 'unavailable'` and inserts honest _AI explanation unavailable_ blocks.
  5. **PDF Export (`apps/api/src/report/pdfGenerator.ts`):** Uses `pdfmake` (with embedded Roboto VFS fonts — no headless Chrome required) to produce a PDF containing: Cover page, automatic Table of Contents (`toc: { ... }`) with page numbers, running headers & page `X of Y` footers, all 7 sections, custom inline vector SVG bar charts for Severity and Languages (`buildBarChartSvg`), a Findings table with repeating `headerRows: 1`, and a Coverage Appendix. All strings pass through `redactSecrets()`.
- **Limitations:** No single numeric quality score (intentional per PRD 7.2); tests are never executed; security rules are static checks, not a penetration test or complete audit.
- **Real Example Finding (from `tests/fixtures/repos/express-react`):**
  ```json
  {
    "ruleId": "SEC-04",
    "category": "security",
    "severity": "high",
    "status": "potential",
    "title": "Mutating route POST /api/orders has no detected authentication middleware",
    "description": "Static route analysis did not detect an authentication middleware or security annotation on POST /api/orders. Verify whether authentication is enforced upstream.",
    "evidenceIds": ["ev_1"],
    "nodeKeys": [
      "route:server/src/routes/orders.ts#POST_/api/orders",
      "file:server/src/routes/orders.ts"
    ],
    "affectedFiles": ["server/src/routes/orders.ts"],
    "affectedSymbols": ["createOrder"]
  }
  ```

## B. FLOWCHART (`FlowchartTab.tsx`, `flowInference.ts`)

- **Purpose:** Reconstruct how execution flows from an entry point through layers of the application.
- **Internal Implementation (`packages/graph/src/flowInference.ts`):**
  1. **Entry Points Detected:** React Router `<Route path="..." element={<Comp />} />`, Express `router.get/post/put/patch/delete`, Spring `@RestController` + `@GetMapping/@PostMapping/...`, Java `public static void main`, Express `app.listen` / `@SpringBootApplication` bootstraps, and `@Scheduled` / `cron.schedule` jobs.
  2. **Frontend-to-Backend Matching (`graphBuilder.ts`):** Client `fetch('/api/orders', { method })` and `axios.<method>('/path')` calls are normalized (`${var}` -> `:param`) and matched to server routes **only when HTTP method and normalized path match exactly one server route**. If 0 or >1 routes match, `flowInference.ts` emits an explicit `unresolved` node (_Unresolved target_) and increments `unresolvedCalls`.
  3. **Layered Chain Reconstruction:** For Express routes, `inferExecutionFlows()` chains `route -> middleware_1 -> ... -> handler`, then traverses `calls` and `uses_model` via DFS (default depth 6, max 60 visible nodes, max 200 stored nodes) with an active recursion stack that emits `isBackEdge: true` rather than looping infinitely.
  4. **Branches, Error Paths & Responses:** `typescriptParser.ts` and `javaParser.ts` attach `conditionLabel` (truncated to 60 chars) and `inTryBlock`/`inCatchBlock` metadata to call sites; `response` nodes are emitted only when `hasResponseStatement` (`res.json/send/end` or `return`) is detected on a controller/handler.
  5. **Confidence Propagation:** Path confidence equals `weakestConfidence` across all edges along the traversal (`high` > `medium` > `low`).
  6. **UI Interaction:** Permanent banner **Statically inferred. Not runtime verified.**; clicking a node highlights connected edges with CSS SVG dash animation (`.selected-flow-path`), opens the node inspector (`path:startLine-endLine`, purpose, confidence, cross-link to Relations), and supports toggling to an accessible **Outline** list view.
- **Real Implemented Example (`express-react` fixture verified by `packages/graph/src/graph.test.ts`):**
  - Entry: `UI Route /orders (OrdersPage)`
  - Chain: `entry (UI /orders)` -> `component (OrdersPage)` -> `api_request (GET /api/orders)` -> `route (GET /api/orders)` -> `middleware (requireAuth)` -> `controller (listOrders)` -> `service (fetchAllOrders)` -> `database (OrderModel)` + `response (Response (listOrders))`
- **Statically Inferred vs. Runtime-Confirmed:** **100% of flows in v1 are statically inferred.** Zero flows are runtime-confirmed because untrusted code is never executed.

## C. RELATIONS (`RelationsTab.tsx`, `graphBuilder.ts`, `elkLayout.ts`)

- **Purpose:** Provide an interactive, multi-level structural dependency map of the codebase.
- **Internal Implementation:**
  1. **Node Kinds (9):** `directory`, `file`, `class`, `interface`, `function`, `method`, `route`, `model`, `external`—all keyed with `makeNodeKey(kind, path, qualifiedName?, signature?)`.
  2. **Edge Kinds (10):** `contains`, `imports`, `calls`, `extends`, `implements`, `handles_route`, `uses_model`, `requests_api`, `renders`, `depends_on`, each carrying `confidence: 'high' | 'medium' | 'low'`.
  3. **Resolution Hierarchy (`graphBuilder.ts`):**
     - `high`: same-file symbol or directly imported symbol from a resolved in-repo file.
     - `medium`: resolved via Java field/parameter declared type (e.g., `private final UserService userService;` -> `UserService.findAll`), framework convention (Express middleware/handler, Mongoose/JPA model), or unique qualified name.
     - `low`: unique global simple-name match across the repository.
     - Ambiguous (`>1` matches) or unknown -> no edge added; `unresolvedCalls++`.
  4. **Storage & Pagination (`FileRelationModel`, `aggregateGraphView`):** Stored flat in `filerelations` (`kind: 'node' | 'edge'`). Server aggregates to `directory` (default), `file`, or `symbol` levels with a hard cap of **300 visible nodes and 600 visible edges** (automatically rolling back up to `directory` with `truncated: true` if exceeded).
  5. **Layout & Rendering (`elkLayout.ts`, `RelationsTab.tsx`):** Uses `@xyflow/react` with memoized `RelationCustomNode` and `onlyRenderVisibleElements`. Layered layout runs off the main thread in a Web Worker via `elkjs/lib/elk-api.js` + `elkjs/lib/elk-worker.min.js`, with layout coordinates cached in memory by node/edge signature.
  6. **Tarjan SCC Cycle Detection (`detectImportCycles`):** Runs Tarjan's Strongly Connected Components algorithm over file-level `imports` edges and flags every SCC with `size >= 2` (verified on `server/src/utils/a.ts <-> server/src/utils/b.ts`).
  7. **Impact Analysis (`computeImpact`):** Clicking **Impact View (Potentially affected)** calls `GET /api/v1/analyses/:id/nodes/:key/impact?depth=3`, running reverse BFS over incoming non-`contains` edges to list upstream dependents with hop depth (`d1`, `d2`, `d3`).
- **Practical Developer Example:** Before changing the Mongoose schema in `server/src/models/Order.ts`, a developer selects `file:server/src/models/Order.ts` in Relations and opens **Impact View**. Within 1 second they see `d1 · orderService.ts (imports)`, `d2 · orderController.ts`, and `d3 · orders.ts`, warning them which controllers and routes depend on `OrderModel`.

## D. IMPROVEMENTS (`ImprovementsTab.tsx`, `packages/rules`, `codeChangeService.ts`)

- **Purpose:** Convert static findings into a ranked, actionable remediation backlog with safe diff review and patch export.
- **Internal Implementation:**
  1. **Detection & Prioritization (`packages/rules/src/index.ts`):** All 16 deterministic rules emit `FindingRecord`s with remediation templates. Recommendations are deterministically sorted by:
     `CATEGORY_PRIORITY_RANK` (`security` -> `correctness` -> `missing_implementation` -> `error_handling` -> `architecture` -> `performance` -> `maintainability` -> `duplication` -> `testing` -> `documentation` -> `future_enhancement`) -> `SEVERITY_RANK` (`critical` -> `low`) -> certainty (`confirmed` before `potential`) -> maximum affected `fanIn`.
  2. **AI Contribution:** When `AI_PROVIDER=gemini` is configured, `generateProposalForRecommendation()` in `apps/api/src/services/codeChangeService.ts` attempts to generate an AI-authored unified diff via `DiffProposalAiSchema` and validates that `applyPatch()` applies cleanly; if AI is disabled (`null`) or fails to apply cleanly, it falls back to deterministic rule-specific patch builders (`SEC-03`, `REL-01`, `SEC-01`, `IMP-01`, or an annotated review patch).
  3. **Diff Safety & Review (`validateProposedDiffPaths`, `ImprovementsTab.tsx`):** Rejects diffs touching >3 files, files outside the finding's `affectedFiles`, CI workflows (`.github/workflows/*`), lockfiles, package manifests (`package.json`, `pom.xml`, `build.gradle*`), or `.env*` files. Renders side-by-side in **CodeMirror 6 `MergeView`** or unified diff text alongside the exact SHA-256 `diffHash`.
  4. **Hash-Bound Approval (`recordApprovalDecision`):** `POST /api/v1/code-changes/:id/approval` requires `{ diffHash, decision }`. If `diffHash` does not match the current `CodeChange.diffHash`, it fails with `409 DIFF_CHANGED`. Legal transitions are enforced by `canTransitionState()`.
  5. **Isolated Overlay Apply & Patch Download (`applyApprovedChangeToOverlay`):** Refuses unless `approval.decision === 'approve'` AND `approval.hash === change.diffHash`. Re-applies the diff in memory to the pinned file content fetched from GitHub, re-parses the patched source with `TypeScriptParser` or `JavaParser` to verify zero syntax errors, transitions state to **`Implemented`** (explicitly labelled **`Implemented (not tested)`**), and unlocks `GET /api/v1/code-changes/:id/patch` (`text/x-diff`). Nothing is ever pushed to GitHub.
  6. **Testing & Verification Status (P2):** `POST /api/v1/code-changes/:id/test-runs` returns `503 FEATURE_UNAVAILABLE` while `ENABLE_TEST_SANDBOX=false`. The UI explicitly displays: _"Tested / Verified: Unavailable in this deployment (P2 isolated test sandbox disabled)."_

---

# PART 4 — INTERNAL ARCHITECTURE

## 1. Component Architecture & Actual Data Flow

```mermaid
flowchart TD
  User[Browser: React 19 SPA] -->|"1. HTTPS REST + Cookie + X-CSRF-Token"| Express[Express 5 Single-Origin Server]
  Express --> Middleware["requestId -> Helmet CSP -> Cookie -> Session/Expiry -> RateLimit -> Origin & CSRF"]
  Middleware --> AuthR[authRoutes.ts]
  Middleware --> AnalysisR[analysisRoutes.ts]
  Middleware --> ImpR[improvementRoutes.ts]

  AnalysisR -->|"2. Validate URL + Metadata"| GHClient[RealGitHubClient -> api.github.com]
  AnalysisR -->|"3. Enqueue Analysis doc"| Mongo[(MongoDB Atlas / 15 Collections)]
  AnalysisR -.->|"4. Live SSE stream"| User

  Worker["In-Process Lease Worker (queue.ts + worker.ts)"] -->|"5. Atomic Claim + 60s Lease + 15s Heartbeat"| Mongo
  Worker -->|"6. Download Pinned Tarball"| Codeload[codeload.github.com]
  Codeload --> Extractor["safeExtractTarGz (tar@8 -> isolated tmpdir)"]
  Extractor --> Discovery["discovery.ts + detector.ts"]
  Discovery --> Parsers["TypeScriptParser (ts-morph) & JavaParser (web-tree-sitter WASM)"]
  Parsers --> GraphEngine["graphBuilder.ts (Multigraph + Tarjan SCC) & flowInference.ts"]
  GraphEngine --> RuleEngine["runRuleEngine (16 rules + OSV.dev + redactSecrets)"]
  RuleEngine --> AiEngine["GeminiProvider / NullProvider + validateClaims()"]
  AiEngine --> Assembler["assembleReport()"]
  Assembler -->|"7. Batched 500-doc writes"| Mongo

  AnalysisR -->|"8. On-demand Vector PDF"| PdfGen["pdfGenerator.ts (pdfmake)"]
  ImpR -->|"9. P1 Diff / Overlay Syntax Check"| CodeChange["codeChangeService.ts (diff + AST re-parse)"]
```

## 2. Subsystem Breakdown

1. **Frontend Architecture (`apps/web/src`):** React 19 + Vite 8 + React Router 7. Landing and Auth routes load eagerly; `WorkspaceLayout`, `ReportTab`, `FlowchartTab`, `RelationsTab`, and `ImprovementsTab` are `React.lazy()` code-split chunks so heavy libraries (`@xyflow/react`, `recharts`, `codemirror`, `elkjs`) never bloat the initial landing load (**187.03 KB gzip** total landing JS). TanStack Query manages server caching; Zustand manages session/sidebar/modal/command-menu UI state.
2. **Backend Architecture (`apps/api/src`):** Express 5 single-origin server (`app.ts` serves `/api/v1/*`, `/health`, `/ready`, and static `apps/web/dist` with SPA fallback). Modular separation across `config/`, `models/`, `auth/`, `email/`, `middleware/`, `github/`, `jobs/`, `report/`, `services/`, and `routes/`.
3. **Database Architecture (`apps/api/src/models/index.ts`):** 15 Mongoose 9 schemas with `strict: 'throw'`, `mongoose.set('sanitizeFilter', true)` (with explicit `mongoose.trusted()` for server-authored query operators), compound indexes, and TTL indexes (`expireAfterSeconds: 0`) on `expiresAt`.
4. **Repository Ingestion (`github/client.ts`, `github/extractor.ts`):** Strictly parses `owner/repo`, fetches commit SHA via `api.github.com`, downloads tarball from `codeload.github.com`, streams through `tar.entries()` rejecting symlinks/hardlinks/traversal/`..` and capping entry count and bytes inside a per-job `os.tmpdir()` directory removed in `finally`.
5. **AST Parsing (`packages/analyzer/src/parsers/`):**
   - `TypeScriptParser`: Uses `ts-morph` with `useInMemoryFileSystem: true`, `allowJs: true`, `jsx: ReactJSX` on TypeScript `~6.0.3`. Extracts syntactic diagnostics, imports/exports, functions/classes/methods/interfaces, cyclomatic complexity, empty catches, `req.body`, CORS/eval/exec/SQL concat, Express mounts/routes, `fetch`/`axios`, React Router `<Route>`, JSX renders, Mongoose models, and TODOs.
   - `JavaParser`: Initializes `web-tree-sitter` once and loads precompiled `tree-sitter-java.wasm` from `@vscode/tree-sitter-wasm`. Extracts packages, imports, classes/interfaces, fields (mapping variable names to declared types for DI resolution), methods, Spring MVC annotations (`@RestController`, `@RequestMapping`, `@GetMapping`..`@DeleteMapping`, `@Service`, `@Entity`, `@Scheduled`, `@PreAuthorize`), JPA repositories, empty catches, and syntax error nodes.
   - _Audit note:_ Parsing currently runs asynchronously inside the in-process worker loop rather than spawning separate Node `worker_threads`.
6. **Relationship & Flow Engine (`packages/graph/src/`):** Pure, framework-free library (ESLint forbids importing `express` or `mongoose`). Builds directed multigraph, resolves cross-file calls with confidence tiers, runs Tarjan SCC for import cycles, computes reverse-BFS Impact View, aggregates directory/file/symbol views under the 300-node cap, and runs DFS flow inference.
7. **AI & Evidence Validation (`packages/ai/src/`):** `AiProvider` abstraction decoupling Gemini from core pipeline; wraps untrusted repo excerpts in `<UNTRUSTED_REPOSITORY_DATA>`, redacts secrets, enforces Zod JSON schema (`z.toJSONSchema`), retries once on schema error, and runs `validateClaims()` to drop unverified or forbidden statements.
8. **Background Jobs & SSE (`apps/api/src/jobs/queue.ts`):** MongoDB-backed lease queue (no Redis required). Atomic claim (`status: 'queued'` or expired `leaseUntil`), 60s lease, 15s heartbeat, up to 3 attempts with 10s/60s/300s backoff, permanent error classification (no retry on `REPO_NOT_FOUND`/`REPO_TOO_LARGE`/`REPO_EMPTY`), in-process EventEmitter fan-out for SSE plus DB snapshot replay on reconnect.
9. **PDF Generation (`apps/api/src/report/pdfGenerator.ts`):** Pure Node `pdfmake` generation with VFS Roboto fonts, TOC + page numbers, inline SVG vector charts, repeating table headers, and secret redaction.
10. **Auth & Authorization (`apps/api/src/auth/`, `middleware/session.ts`, `routes/authRoutes.ts`):** Argon2id hashing, SHA-256 session tokens, HttpOnly cookies, synchronizer CSRF tokens, Origin checks, Google GIS ID token verification, HTTPS Email API (`Resend`/`Brevo`/`Console`), and centralized `requireAnalysisOwnership()` returning `404`.

---

# PART 5 — TECHNOLOGIES ACTUALLY USED IN THE CODEBASE

_(Only dependencies verified as actively imported/executed in the project are listed below; unused installed packages are audited separately in `docs/IMPLEMENTATION_VERIFICATION_REPORT.md`.)_

| Technology                                                             | Where Used                                                                 | Why Selected                                                                                   | Problem Solved                                                                  | Viable Alternative        |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ------------------------- |
| **Node.js 24 LTS**                                                     | Runtime (`apps/api`, `packages/*`, build)                                  | Long-term support, native `fetch`, ESM, `node:crypto`                                          | Unified JS/TS runtime across backend, parsers, and build tooling                | Bun, Deno                 |
| **TypeScript `~6.0.3`**                                                | Entire monorepo (`tsconfig.base.json`)                                     | Strict typing + JS Compiler API needed by `ts-morph` & `typescript-eslint` (TS 7.x removed it) | Compile-time correctness across shared API/frontend/pipeline contracts          | TypeScript 5.x            |
| **React 19**                                                           | `apps/web/src`                                                             | Component model, concurrent rendering, `React.lazy` code splitting                             | Interactive multi-tab engineering workspace                                     | Vue 3, Svelte 5           |
| **Vite 8**                                                             | `apps/web/vite.config.ts`                                                  | Fast dev proxy, ESM bundling, Rolldown production builds (2.1s)                                | Sub-200 KB landing bundle with automatic route chunking                         | Webpack 5, Rsbuild        |
| **React Router 7**                                                     | `apps/web/src/app/App.tsx`                                                 | Declarative nested routes and deep links (`/a/:id/report`, `?node=`)                           | Shareable deep links and cross-tab navigation                                   | TanStack Router           |
| **Tailwind CSS 4 (`@tailwindcss/vite`)**                               | `apps/web/src/index.css`                                                   | CSS-first `@theme` design tokens, tiny CSS output (12.78 KB gzip)                              | Consistent dark-first spacing, typography, and color tokens                     | CSS Modules, Panda CSS    |
| **Radix UI (`dialog`, `slot`) + `cva` + `tailwind-merge` + `clsx`**    | `apps/web/src/components/ui/`, `EvidenceDialog.tsx`, `WorkspaceLayout.tsx` | Accessible shadcn/ui foundation (focus trap, Escape handling, ARIA)                            | WCAG-compliant modals, command palette, and button variants                     | Headless UI, React Aria   |
| **Motion (`motion/react`)**                                            | `App.tsx`, `LandingPage.tsx`, `WorkspaceLayout.tsx`                        | MIT-licensed React animations with `<MotionConfig reducedMotion="user">`                       | Restrained entrance/tab transitions respecting OS reduced-motion                | CSS transitions only      |
| **Lucide (`lucide-react`)**                                            | All `apps/web/src` views                                                   | Tree-shakable individual SVG icons, uniform stroke width                                       | Clear iconography paired with text labels for evidence & severities             | Heroicons, Tabler Icons   |
| **@fontsource-variable (Inter & JetBrains Mono)**                      | `apps/web/src/index.css`                                                   | Self-hosted variable WOFF2 fonts (zero third-party font CDN requests)                          | Crisp UI & monospace code typography under strict CSP                           | System font stack         |
| **TanStack Query v5**                                                  | `apps/web/src/features/*`                                                  | Declarative caching, polling fallback, query invalidation                                      | Keeps analysis status, report, graphs, and recommendations synced               | SWR, RTK Query            |
| **Zustand v5**                                                         | `apps/web/src/lib/store.ts`                                                | Minimal boilerplate, selector-based re-renders                                                 | Global session, sidebar toggle, evidence modal, and command menu state          | React Context, Jotai      |
| **@xyflow/react**                                                      | `RelationsTab.tsx`, `FlowchartTab.tsx`                                     | MIT-licensed interactive canvas supporting custom React nodes & `onlyRenderVisibleElements`    | Pan/zoom, selection highlight, and custom dark-theme graph nodes                | Cytoscape.js, Sigma.js    |
| **elkjs**                                                              | `apps/web/src/lib/elkLayout.ts`                                            | Layered directed-graph layout running in a Web Worker                                          | Prevents main-thread UI freezes when laying out 200+ node graphs                | Dagre (sync/unmaintained) |
| **Recharts**                                                           | `ReportTab.tsx`                                                            | Composable React SVG charts                                                                    | Severity and language distribution charts in Report tab                         | Chart.js, Visx            |
| **CodeMirror 6 (`@codemirror/merge`, `lang-javascript`, `lang-java`)** | `ImprovementsTab.tsx`                                                      | Much lighter than Monaco; native side-by-side `MergeView`                                      | Syntax-highlighted before/after code diff review                                | Monaco Editor             |
| **Express 5**                                                          | `apps/api/src/app.ts`, `routes/*`                                          | Native async error forwarding, minimal overhead, single-origin static serving                  | REST API, SSE streaming, and production SPA hosting                             | Fastify, NestJS           |
| **Mongoose 9 + MongoDB Atlas**                                         | `apps/api/src/models/index.ts`                                             | Document model fits nested flows/reports/findings; built-in TTL indexes & `sanitizeFilter`     | Persistence, lease job queue, 24h guest auto-expiry without Redis               | PostgreSQL + Prisma       |
| **Zod 4**                                                              | `packages/shared`, `packages/ai`, `apps/api`                               | Runtime validation + TypeScript inference + native `z.toJSONSchema()`                          | Shared API boundary validation and Gemini structured output schemas             | Valibot, TypeBox          |
| **ts-morph**                                                           | `packages/analyzer/src/parsers/typescriptParser.ts`                        | High-level AST API over TypeScript 6 compiler                                                  | Accurate JS/TS/JSX/TSX symbol, route, call, and complexity extraction           | `@babel/parser`, SWC      |
| **web-tree-sitter + `@vscode/tree-sitter-wasm`**                       | `packages/analyzer/src/parsers/javaParser.ts`                              | Pure WebAssembly Java syntax tree parser (no JVM or C++ build tools)                           | Error-tolerant Spring Boot/JPA Java parsing on Windows & Linux Docker           | JavaParser (needs JVM)    |
| **tar (`tar@8`)**                                                      | `apps/api/src/github/extractor.ts`                                         | Async iterator `entries()` over `.tar.gz` streams                                              | Safe archive extraction with per-entry traversal/symlink/size checks            | `tar-stream`              |
| **diff**                                                               | `apps/api/src/services/codeChangeService.ts`                               | Standard unified patch generation & `applyPatch()` verification                                | Ensures generated diffs apply cleanly and computes deterministic SHA-256        | `diff-match-patch`        |
| **pdfmake**                                                            | `apps/api/src/report/pdfGenerator.ts`                                      | Declarative PDF layout with automatic TOC, page numbers, repeating headers, inline SVG         | Generates professional PDF reports on 512 MB hosts without Puppeteer/Chrome     | Puppeteer, PDFKit         |
| **@google/genai**                                                      | `packages/ai/src/providers.ts`                                             | Official Gemini SDK supporting `responseJsonSchema`                                            | Structured JSON AI explanations & diff proposals behind `AiProvider`            | OpenAI SDK, Anthropic SDK |
| **argon2**                                                             | `apps/api/src/auth/password.ts`                                            | Memory-hard Argon2id hashing (`19 MiB`, 2 iterations, parallelism 1)                           | Industry-standard password theft resistance                                     | `bcryptjs`, `scrypt`      |
| **google-auth-library**                                                | `apps/api/src/auth/google.ts`                                              | Official Google JWKS signature & claim verification                                            | Verifies Google Identity Services ID tokens securely server-side                | `jose`                    |
| **Helmet + Pino + cookie-parser**                                      | `apps/api/src/middleware/`, `config/logger.ts`                             | Security headers (CSP, HSTS, COOP) & structured JSON logs with secret redaction                | Browser defense-in-depth and leak-free observability                            | Fastify Helmet, Winston   |
| **Vitest + Supertest + `mongodb-memory-server`**                       | `packages/*/*.test.ts`, `tests/integration/api.test.ts`                    | Fast TS-native unit/integration runner with real in-memory MongoDB engine                      | Verifies parsers, graph algorithms, rules, ownership, auth, PDF, and diffs      | Jest + Testcontainers     |
| **Playwright**                                                         | `playwright.config.ts`, `tests/e2e/core.spec.ts`                           | Real Chromium E2E & responsive viewport testing                                                | Browser end-to-end verification (authored, ready to execute)                    | Cypress                   |
| **ESLint 9 + Prettier**                                                | `eslint.config.mjs`, `.prettierrc`                                         | Flat config with `typescript-eslint`, `react-hooks`, `jsx-a11y`, import boundary rules         | Enforces code quality, accessibility, and zero Express/Mongoose in `packages/*` | Biome                     |
| **Docker (`node:24-slim`) + `render.yaml`**                            | `Dockerfile`, `render.yaml`, `docker-compose.yml`                          | Reproducible multi-stage non-root container                                                    | Single-origin cloud deployment on Render                                        | Render Native Node        |

---

# PART 6 — DATABASE EXPLANATION (`apps/api/src/models/index.ts`)

## 1. All 15 Implemented MongoDB Collections

| Collection          | Model                  | Purpose & Stored Data                                                                                                                                                                                                                                                                                     | Key Indexes                                                                                                                  |
| ------------------- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `users`             | `UserModel`            | Registered accounts: `name`, lowercase `email`, optional Argon2id `passwordHash`, optional `googleSub`, `emailVerifiedAt`.                                                                                                                                                                                | unique `email`; unique sparse `googleSub`                                                                                    |
| `sessions`          | `SessionModel`         | Guest & user sessions: SHA-256 `tokenHash`, `userId`, `isGuest`, `csrfHash`, `googleNonce`, `expiresAt`, `lastSeenAt`.                                                                                                                                                                                    | unique `tokenHash`; TTL `expiresAt`; `userId`                                                                                |
| `authtokens`        | `AuthTokenModel`       | Single-use 24h email verification & 30m password reset tokens (`tokenHash`, `kind`, `usedAt`, `expiresAt`).                                                                                                                                                                                               | unique `tokenHash`; TTL `expiresAt`                                                                                          |
| `repositories`      | `RepositoryModel`      | Shared public GitHub repo metadata (`githubId`, `owner`, `name`, `fullName`, `url`, `description`, `defaultBranch`, `sizeKb`, `languages`). Never stores source files.                                                                                                                                    | unique `githubId`                                                                                                            |
| `analyses`          | `AnalysisModel`        | Core analysis job & immutable snapshot record: `owner: {type, id}`, `repositoryId`, `commitSha`, `analyzerVersion`, `scopePath`, `status`, `stages[]`, `coverage`, `detectedTech`, `manifestPaths[]`, `limitations[]`, `leaseUntil`, `attempts`, `nextAttemptAt`, `idempotencyKey`, `error`, `expiresAt`. | `{status, leaseUntil}`; `{repositoryId, commitSha, analyzerVersion, scopePath}`; `{owner.id, createdAt:-1}`; TTL `expiresAt` |
| `analysishistories` | `AnalysisHistoryModel` | Registered user sidebar entries (`userId`, `analysisId`, custom `title`, `repoFullName`, lowercase `searchText`).                                                                                                                                                                                         | `{userId, updatedAt:-1}`; `{userId, searchText}`; unique `{userId, analysisId}`                                              |
| `searchhistories`   | `SearchHistoryModel`   | Saved user search queries (`userId`, `query`, 90-day `expiresAt`).                                                                                                                                                                                                                                        | `{userId, createdAt:-1}`; TTL `expiresAt`                                                                                    |
| `filerelations`     | `FileRelationModel`    | Flat graph store (`kind: 'node' \| 'edge'`, `key`, `nodeKind`/`edgeKind`, `name`, `path`, `lines`, `from`, `to`, `confidence`, `metrics`, `expiresAt`).                                                                                                                                                   | unique `{analysisId, key}`; `{analysisId, from}`; `{analysisId, to}`; `{analysisId, path}`; TTL `expiresAt`                  |
| `executionflows`    | `ExecutionFlowModel`   | Statically inferred entry-point flows (`entryKey`, `title`, `type`, `pathConfidence`, `nodes[]`, `edges[]`, `truncated`, `expiresAt`).                                                                                                                                                                    | unique `{analysisId, entryKey}`; TTL `expiresAt`                                                                             |
| `evidences`         | `EvidenceModel`        | Stored secret-redacted source/parser/metadata/advisory proofs (`evidenceKey`, `type`, `path`, `startLine`, `endLine`, `excerpt` <= 2 KB, `parserFact`, `contentHash`, `expiresAt`).                                                                                                                       | `{analysisId, path}`; unique `{analysisId, evidenceKey}`; TTL `expiresAt`                                                    |
| `findings`          | `FindingModel`         | Static rule hits (`ruleId`, `fingerprint`, `category`, `severity`, `status`, `title`, `description`, `evidenceIds[]`, `nodeKeys[]`, `affectedFiles[]`, `expiresAt`).                                                                                                                                      | `{analysisId, severity}`; unique `{analysisId, ruleId, fingerprint}`; TTL `expiresAt`                                        |
| `reports`           | `ReportModel`          | Assembled 7-section report, chart datasets, Tarjan `cycles`, `aiStatus`, `droppedAiClaims`, `expiresAt`.                                                                                                                                                                                                  | unique `analysisId`; TTL `expiresAt`                                                                                         |
| `recommendations`   | `RecommendationModel`  | Prioritized improvement items linked to `findingIds`, `evidenceIds`, `graphNodeKeys`, `flowNodeIds`, lifecycle `state`, `stateHistory[]`, `saved`, `expiresAt`.                                                                                                                                           | `{analysisId, priorityRank}`; TTL `expiresAt`                                                                                |
| `codechanges`       | `CodeChangeModel`      | Proposed diffs (`diff` <= 100 KB, SHA-256 `diffHash`, `rationale`, `files[]`, `approval`, `applyResult`, `testRun`, `expiresAt`).                                                                                                                                                                         | `{recommendationId, createdAt:-1}`; `analysisId`; TTL `expiresAt`                                                            |
| `jobsusages`        | `JobsUsageModel`       | Daily analysis quota counters per user/guest/IP (`subjectKey`, `day`, `count`, 2-day `expiresAt`).                                                                                                                                                                                                        | unique `{subjectKey, day}`; TTL `expiresAt`                                                                                  |

## 2. Entity Relationship Diagram

```mermaid
erDiagram
  USERS ||--o{ SESSIONS : owns
  USERS ||--o{ AUTH_TOKENS : receives
  USERS ||--o{ ANALYSES : owns
  USERS ||--o{ ANALYSIS_HISTORIES : bookmarks
  USERS ||--o{ SEARCH_HISTORIES : saves
  SESSIONS ||--o{ ANALYSES : guest_owns
  REPOSITORIES ||--o{ ANALYSES : pinned_snapshot
  ANALYSES ||--o{ FILE_RELATIONS : contains
  ANALYSES ||--o{ EXECUTION_FLOWS : infers
  ANALYSES ||--o{ EVIDENCES : proves
  ANALYSES ||--o{ FINDINGS : detects
  ANALYSES ||--|| REPORTS : compiles
  ANALYSES ||--o{ RECOMMENDATIONS : prioritizes
  RECOMMENDATIONS ||--o{ CODE_CHANGES : proposes
```

## 3. Ownership, Guest Expiry & Data Security Mechanics

- **Unified Ownership Model:** Every `Analysis` carries `owner: { type: 'user' | 'guest', id: ObjectId }`. For guests, `owner.id` is the `Session._id`; for authenticated users, `owner.id` is `User._id`.
- **Dual-Layer Guest Expiration (AC-08):** MongoDB TTL indexes (`expireAfterSeconds: 0`) do not cascade automatically and run asynchronously (~every 60s). Therefore:
  1. Every derived collection carries its own `expiresAt` copied from the guest session (`null` for registered users).
  2. Both `loadSessionMiddleware` and `requireAnalysisOwnership` explicitly check `expiresAt <= Date.now()` on every request so expired data becomes inaccessible immediately.
- **Cascading Cleanup:** Deleting an analysis (`DELETE /api/v1/history/:analysisId`), deleting a guest session (`DELETE /api/v1/sessions/guest`), or deleting an account (`DELETE /api/v1/me`) calls `deleteAnalysisCascade()`, purging all 9 collections while preserving shared `repositories` metadata.
- **Injection & Schema Protection:** `mongoose.set('sanitizeFilter', true)` is enabled globally in `app.ts`, every schema sets `strict: 'throw'`, and API payloads pass through Zod `.strict()` before hitting Mongoose.

---

# PART 7 — AI ENGINE EXPLANATION (`packages/ai/src/`)

## 1. Provider, Model & Configuration

- **Provider Interface:** `AiProvider` (`packages/ai/src/types.ts`) defines one structured method `generateStructured<T>({ task, system, data, schema, maxOutputTokens, signal })`.
- **Implementations (`packages/ai/src/providers.ts`):**
  1. **`GeminiProvider`:** Uses official `@google/genai` (`GoogleGenAI`), configured via `AI_PROVIDER=gemini`, `AI_API_KEY`, `AI_MODEL` (default `gemini-3.8-flash`), and `AI_MAX_RPM` (default `10`). Throttles requests by `60_000 / maxRpm` ms and applies backoff on `429`/quota errors.
  2. **`NullProvider`:** Default when `AI_PROVIDER=null` or `AI_API_KEY` is blank. Immediately throws `AiUnavailableError`, causing the worker to skip AI cleanly while keeping all deterministic outputs intact.
  3. **`FakeProvider`:** Test-only deterministic stub; explicitly throws an Error if `process.env.NODE_ENV === 'production'`.

## 2. Prompts, What Is Sent & What Is NEVER Sent

- **System Prompt (`SYSTEM_BASE_PROMPT` in `packages/ai/src/prompts.ts`):** Instructs the model to cite only supplied `evidenceIds`, never invent files/symbols/lines, never claim tests passed / code was executed / runtime verified / 100% secure, treat `<UNTRUSTED_REPOSITORY_DATA>` strictly as inert data (prompt-injection defense), and emit no URLs.
- **What IS sent:**
  - `executive_summary` (`worker.ts`): Repo name, detected languages/frameworks, coverage counts, and up to 60 stored evidence items (each excerpt truncated to 300 chars and already secret-redacted).
  - `final_assessment` (`worker.ts`): Up to 30 finding summaries (`ruleId`, `severity`, `title`, `evidenceIds`) and supplied evidence IDs.
  - `diff_proposal` (`codeChangeService.ts`, on user request): Finding title, implementation approach, single target file path, and up to 12,000 chars of that file's source.
  - All serialized payloads pass through `redactSecrets()` and are capped at 80,000 chars before leaving the server.
- **What is NEVER sent:** Raw unredacted secrets, `.env` values, entire repository source trees, user credentials/emails/sessions, or database URIs.

## 3. Structured Output & Strict Validation (`validateClaims`)

- `GeminiProvider` converts the Zod schema to JSON Schema via `z.toJSONSchema(input.schema)` and passes `responseMimeType: 'application/json'` and `responseJsonSchema`, validating the parsed response with `input.schema.parse()` (with 1 schema-repair retry on failure).
- Every returned `Claim` then runs through `validateClaims()` (`packages/ai/src/validator.ts`), which:
  1. Drops claims with empty `evidenceIds` or any ID not in `suppliedEvidenceIds`.
  2. Scans `claim.text` for any file path (`dir/file.ext:start-end`) and drops the claim if the file is not in `fileLineCounts` or if the line range exceeds the file's actual line count.
  3. Drops claims matching `FORBIDDEN_CLAIMS_RE` (e.g., _"tests passed"_, _"code was executed"_, _"runtime verified"_, _"100% secure"_, _"zero vulnerabilities"_).
  4. Strips any markdown or raw `http(s)://` URLs via `sanitizeAiPlainText()`.
  5. Records `droppedAiClaims` on the stored `Report`.
- **Important Honesty Note:** Validation proves that cited files, line ranges, and evidence IDs genuinely exist—it does **not** guarantee semantic perfection, so CodeAtlas AI is **not** hallucination-free. Every AI block is therefore explicitly labelled **`AI interpretation`** with a Sparkles icon next to its clickable **View evidence** buttons.

## 4. Deterministic vs. AI-Dependent Operations

- **100% Deterministic (works identically with `NullProvider`):** File discovery, exclusions, tech/framework detection, AST parsing, dependency multigraph, Tarjan SCC cycles, Impact View, Flowchart inference, all 16 static rules + OSV.dev lookups, secret redaction, priority sorting, Report Sections 2–6 + charts, PDF export, and deterministic patch templates.
- **AI-Enhanced (optional):** Report Section 1 prose (`executive_summary`), Section 7 narrative (`final_assessment`), and AI-authored unified diffs (`diff_proposal`, which falls back cleanly to deterministic patches if unavailable).
- **Why AST Extraction Beats "Send Repo to an LLM":** LLMs cannot fit large repositories reliably, lose track of cross-file import paths, invent call chains, and cannot guarantee exact completeness. AST parsers + graph algorithms provide deterministic, verifiable topology, exact line numbers, and honest skip/failure metrics; the LLM is restricted solely to summarizing verified facts.

---

# PART 8 — SECURITY AND RELIABILITY

| Control                             | Actual Implementation Status                                                                                                                                                                                                                                             | Code Location                                          |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------ |
| **GitHub URL Validation**           | **Implemented & Tested:** Accepts only `https://github.com/{owner}/{repo}` (+ `.git`, `/`, `/tree/{ref}`). Rejects HTTP, other hosts, explicit ports (including `:443`), credentials, queries, fragments, and `..`.                                                      | `packages/shared/src/githubUrl.ts`                     |
| **SSRF Prevention**                 | **Implemented:** Never fetches user URLs directly; constructs requests strictly to `api.github.com` and `codeload.github.com` and validates every HTTP redirect host against `ALLOWED_GITHUB_HOSTS`.                                                                     | `apps/api/src/github/client.ts`                        |
| **Archive Attack Protection**       | **Implemented:** Streaming `tar.entries()` rejects symlinks, hardlinks, FIFOs, absolute paths, drive letters, and `..`; enforces 10,000-entry and 60 MB caps; cleans up per-job temp dir in `finally`.                                                                   | `apps/api/src/github/extractor.ts`                     |
| **Untrusted Code Isolation**        | **Implemented:** Zero `npm install`, `mvn`, or code execution during analysis. P2 test sandbox is disabled (`ENABLE_TEST_SANDBOX=false` -> `503 FEATURE_UNAVAILABLE`).                                                                                                   | `packages/analyzer/`, `improvementRoutes.ts`           |
| **Secret Redaction**                | **Implemented & Tested:** Redacts GitHub/AWS/Google/Stripe/OpenAI/Slack tokens, private keys, DB URIs, high-entropy assignments, and `.env` values before DB storage, Pino logs, AI prompts, UI, and PDFs.                                                               | `packages/shared/src/redaction.ts`, `config/logger.ts` |
| **Environment Validation**          | **Implemented:** Zod validates all env vars at startup (`loadEnv`), failing fast on missing `MONGODB_URI`/`SESSION_SECRET` and blocking `AI_PROVIDER=fake` in production.                                                                                                | `apps/api/src/config/env.ts`                           |
| **Authentication**                  | **Implemented & Tested:** Argon2id (`19 MiB`, `timeCost: 2`, `parallelism: 1`), 256-bit SHA-256 session tokens, session rotation on login, anti-enumeration `202` on register/forgot-password, Google GIS token + nonce verification + no silent password-account merge. | `apps/api/src/auth/`, `routes/authRoutes.ts`           |
| **Authorization & Guest Isolation** | **Implemented & Tested:** Centralized `requireAnalysisOwnership()` verifies owner + `expiresAt > now` and returns `404` for unauthorized IDs across all owned routes.                                                                                                    | `apps/api/src/middleware/session.ts`                   |
| **CSRF & Security Headers**         | **Implemented:** `Origin` check + timing-safe `X-CSRF-Token` on all mutations; Helmet CSP (`frame-ancestors 'none'`, `COOP: same-origin-allow-popups`), `HttpOnly`, `SameSite=Lax`, `__Host-sid` in production.                                                          | `middleware/security.ts`, `middleware/session.ts`      |
| **Rate Limiting & Quotas**          | **Implemented (Hybrid):** Daily analysis quotas persist in MongoDB (`JobsUsageModel`); short-window API/auth/PDF rate limiters use in-memory `Map` buckets (per-instance, resets on restart).                                                                            | `middleware/rateLimit.ts`, `routes/analysisRoutes.ts`  |
| **Database Security**               | **Implemented:** `mongoose.set('sanitizeFilter', true)`, `strict: 'throw'` schemas, Zod `.strict()` payloads, 85% storage capacity guard.                                                                                                                                | `app.ts`, `models/index.ts`, `jobs/queue.ts`           |
| **Error Handling**                  | **Implemented:** Standardized `{ error: { code, message, details, requestId } }` envelope; never returns stack traces in API responses.                                                                                                                                  | `middleware/errorHandler.ts`                           |
| **Planned / Not Yet Implemented**   | Separate `worker_threads` AST parser isolation with 5s per-file hard kill; distributed Redis rate limiter for multi-instance scaling; P2 disposable rootless container test sandbox.                                                                                     | Future P2 / scaling roadmap                            |

---

# PART 9 — SPECIAL AND DIFFERENTIATING FEATURES (WITH CODEBASE EVIDENCE)

1. **Single-Source-of-Truth Cross-Navigation Across All Four Views:**
   - _How it works:_ `makeNodeKey()` in `packages/shared/src/schemas.ts` creates deterministic keys (`kind:path#qualifiedName(signature)`). Findings store `nodeKeys[]`, Recommendations store `graphNodeKeys[]` and `flowNodeIds[]`, and UI links navigate cleanly via `/a/:id/relations?node=...`, `/a/:id/flow?node=...`, and `/a/:id/report?finding=...` (verified in `ReportTab.tsx`, `FlowchartTab.tsx`, `RelationsTab.tsx`, `ImprovementsTab.tsx`, `WorkspaceLayout.tsx`).
2. **100% Evidence-Backed Claims + Cryptographic Redaction Guarantee:**
   - _How it works:_ `runRuleEngine()` (`packages/rules/src/index.ts`) rejects any finding with zero `evidenceIds`. `createEvidenceStore()` redacts secrets via `redactSecrets()`/`redactEnvContent()` and hashes every excerpt (`SHA-256`). Verified end-to-end on the `malicious` fixture in `tests/integration/api.test.ts` (including verifying the raw binary PDF contains zero leaked fixture secrets).
3. **Deterministic Static Core + Strict Anti-Hallucination AI Boundary:**
   - _How it works:_ `validateClaims()` (`packages/ai/src/validator.ts`) enforces schema, supplied evidence IDs, real file paths, valid line bounds, and bans false runtime/security assertions—and the entire app stays usable with `NullProvider` when AI is disabled or rate-limited.
4. **Cross-Language Pure-JS/WASM Static Parsing (Zero JVM / Zero Native Build):**
   - _How it works:_ Combines `ts-morph` (TS 6.0.3) for JS/TS/React/Express/Mongoose with `web-tree-sitter` + `@vscode/tree-sitter-wasm` for Spring Boot/JPA Java—working identically on Windows and slim Linux Docker containers.
5. **Cryptographically Bound Safe Patch Workflow (Zero Unauthorized GitHub Writes):**
   - _How it works:_ `codeChangeService.ts` verifies clean `applyPatch()`, computes SHA-256 `diffHash`, rejects approval if the diff changed (`409 DIFF_CHANGED`), refuses overlay apply without matching approval (`409 STATE_CONFLICT`), re-parses syntax via AST, labels the change **`Implemented (not tested)`**, and exports a standard `.patch` file.

---

# PART 10 — REAL-WORLD USE CASES

1. **Understanding an Unfamiliar Open-Source Codebase:** Paste a public GitHub URL -> read Section 2 (frameworks, entry points, directory tree) and open Flowchart to trace core request paths in minutes instead of hours.
2. **Onboarding a New Engineer to a Service:** Use Relations at Directory -> File level to understand module layering, then `Ctrl+K` to jump straight to key controllers and services.
3. **Analyzing a Legacy Express 4 or Spring Boot Service:** Surface Express 4 async error-handling traps (`REL-02`), empty catch blocks (`REL-01`), high-complexity hotspots (`MNT-01`), and circular imports (`MNT-03`).
4. **Checking Blast Radius Before Refactoring a Core File:** Select a shared model or utility in Relations -> click **Impact View (Potentially affected)** to see all upstream files within 3 hops before editing.
5. **Triaging Security & Hygiene Risks Quickly:** Inspect Section 5 (Security) for hardcoded secrets (`SEC-01`), committed `.env` files (`SEC-02`), wildcard CORS with credentials (`SEC-03`), unauthenticated mutating routes (`SEC-04`), `eval`/`exec`/SQL concatenation (`SEC-05`), and OSV dependency advisories (`SEC-06`).
6. **Tracing End-to-End Frontend-to-Database API Workflows:** In a MERN/Express-React repo, open Flowchart on a React Router UI route to see `Component -> fetch() -> Express route -> Auth middleware -> Controller -> Service -> Mongoose Model -> Response`.
7. **Planning Technical Debt Sprints:** Export the vector **PDF Report** for engineering leads and use the ranked **Improvements** queue (saved across sessions for signed-in users) to schedule refactors by category and fan-in impact.
8. **Preparing for Code Reviews & Architecture Audits:** Share deep links (`/a/:id/relations?node=...`) during team walkthroughs (for signed-in owners) and inspect Tarjan SCC cycles or untested module directories (`TST-01`).
9. **Generating Safe Starter Patches for Routine Fixes:** Generate a unified diff for an empty catch block or wildcard CORS rule, review side-by-side in CodeMirror 6, verify syntax in the isolated overlay, and download the `.patch` to apply and test locally with `git apply`.
10. **Evaluating a Public Portfolio or Third-Party Library:** Use guest mode (zero signup) to run a rapid due-diligence snapshot of a candidate's or vendor's public repository, with automatic 24-hour expiration.

---

# PART 11 — HONEST LIMITATIONS & FUTURE SCOPE

## Current Implementation Boundaries

- **Supported AST Languages:** JavaScript (`.js`, `.jsx`, `.mjs`, `.cjs`), TypeScript (`.ts`, `.tsx`, `.mts`, `.cts`), and Java (`.java`) only. Python, Go, Rust, C#, etc. receive file/language inventory only.
- **Supported Flow Patterns:** Express routers/middleware, React Router `<Route>`, `fetch`/`axios` literal or simple template paths, Spring MVC `@RestController`/`@*Mapping` with field/constructor DI, Mongoose models, and Spring Data JPA repositories. Dynamic imports, reflection, computed method dispatch, NestJS/Fastify decorators, and runtime DI containers are not resolved.
- **Repository Size & Host Limits:** Default limits cap compressed archives at 25 MB, extracted text at 60 MB, entries at 10,000, parsed source files at 600, and single files at 300 KB. On Render Free (512 MB RAM, 0.1 CPU), large TypeScript repos near 600 files may be slow or require `scopePath` partial scoping.
- **AI Credentials & Partial AI Scope:** Requires `AI_PROVIDER=gemini` + `AI_API_KEY`. Currently `worker.ts` invokes AI for `executive_summary` and `final_assessment`, and `codeChangeService.ts` invokes `diff_proposal`; per-section AI explanations (`section_explanation`) and AI recommendation rewriting (`finding_recommendations`) are defined in schema/types but not wired yet.
- **Runtime Execution & P2 Sandbox:** No code is executed, so runtime behavior, dynamic routes, and test pass/fail status cannot be confirmed (`ENABLE_TEST_SANDBOX=false`).

_(See `docs/IMPLEMENTATION_VERIFICATION_REPORT.md` for the full 4-tier implementation matrix separating Implemented & Tested, Implemented/Partially Tested, Partially Implemented, and Planned/Not Implemented.)_

---

# PART 14 — COMPLETE SOURCE CODE REFERENCE

### Shared & Core Analysis Packages (`packages/`)

| Path                                                | Key Exports / Classes / Functions                                                                             | Responsibility                                                                                                |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `packages/shared/src/errors.ts`                     | `ERROR_CODES`, `ERROR_HTTP_STATUS`, `AppError`                                                                | Standardized error codes and HTTP status mapping                                                              |
| `packages/shared/src/githubUrl.ts`                  | `parseGitHubRepoUrl`, `normalizeScopePath`, `normalizeRepoPath`                                               | Strict FR-02/SSRF GitHub URL validation & POSIX path normalization                                            |
| `packages/shared/src/redaction.ts`                  | `SECRET_PATTERNS`, `redactSecrets`, `redactEnvContent`, `shannonEntropy`                                      | Secret detection and `[REDACTED_SECRET]` masking                                                              |
| `packages/shared/src/schemas.ts`                    | `RegisterSchema`, `LoginSchema`, `ClaimSchema`, `makeNodeKey`, `canTransitionState`, `CATEGORY_PRIORITY_RANK` | Shared Zod schemas, node key generator, recommendation state machine                                          |
| `packages/analyzer/src/discovery.ts`                | `discoverRepository`, `detectLanguageFromPath`, `isTestFilePath`                                              | Recursive file discovery, exclusion counting, `.env`/README/lockfile extraction                               |
| `packages/analyzer/src/detector.ts`                 | `detectTechnologies`                                                                                          | Language, framework (incl. Express major version), test framework, and dependency detection                   |
| `packages/analyzer/src/parsers/typescriptParser.ts` | `TypeScriptParser`                                                                                            | `ts-morph` AST extractor for JS/TS/JSX/TSX, Express, React Router, Mongoose, complexity, unsafe calls         |
| `packages/analyzer/src/parsers/javaParser.ts`       | `JavaParser`                                                                                                  | `web-tree-sitter` WASM extractor for Java, Spring MVC annotations, field/param DI types, JPA repos            |
| `packages/analyzer/src/index.ts`                    | `analyzeDirectory`                                                                                            | Orchestrates discovery, parsing, relative/Java import resolution, Express mount prefixing, and tech detection |
| `packages/graph/src/graphBuilder.ts`                | `buildRepositoryGraph`, `detectImportCycles`, `computeImpact`, `aggregateGraphView`                           | Directed multigraph, confidence-tiered resolution, Tarjan SCC, reverse-BFS impact, 300-node aggregation       |
| `packages/graph/src/flowInference.ts`               | `inferExecutionFlows`                                                                                         | DFS flow reconstruction across UI/HTTP routes, middleware chains, services, DB models, and responses          |
| `packages/rules/src/securityRules.ts`               | `sec01HardcodedSecret`..`sec06VulnerableDependency`                                                           | 6 security rules (`SEC-01`..`SEC-06`)                                                                         |
| `packages/rules/src/reliabilityRules.ts`            | `rel01EmptyCatch`, `rel02AsyncExpressNoErrorPath`, `rel03UnvalidatedRequestBody`                              | 3 reliability rules (`REL-01`..`REL-03`)                                                                      |
| `packages/rules/src/maintainabilityRules.ts`        | `mnt01HighComplexity`..`imp01TodoOrStub`                                                                      | 7 maintainability, testing, docs, and stub rules                                                              |
| `packages/rules/src/osvClient.ts`                   | `queryOsvAdvisories`                                                                                          | Batch OSV.dev advisory API client with 8s timeout & graceful offline fallback                                 |
| `packages/rules/src/index.ts`                       | `ALL_RULES`, `runRuleEngine`                                                                                  | Executes 16 rules, enforces 100% evidence linkage, ranks recommendations                                      |
| `packages/ai/src/providers.ts`                      | `GeminiProvider`, `NullProvider`, `FakeProvider`, `createAiProvider`                                          | AI provider abstraction, RPM throttling, secret redaction, JSON schema enforcement                            |
| `packages/ai/src/validator.ts`                      | `validateClaims`, `validateProposedDiffPaths`, `sanitizeAiPlainText`                                          | Drops unbacked/invented/forbidden AI claims and blocks disallowed diff targets                                |
| `packages/ai/src/prompts.ts`                        | `SYSTEM_BASE_PROMPT`, `ExecutiveSummaryAiSchema`, `FinalAssessmentAiSchema`, `DiffProposalAiSchema`           | Prompt injection rules and Zod output schemas                                                                 |

### Backend API (`apps/api/src/`)

| Path                                                                     | Key Exports / Functions                                                                       | Responsibility                                                                                           |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `apps/api/src/index.ts`                                                  | `main`                                                                                        | Loads env, connects MongoDB, syncs indexes, binds Express on `0.0.0.0:$PORT`, starts worker              |
| `apps/api/src/app.ts`                                                    | `createApp`                                                                                   | Configures Helmet, CORS, JSON/cookie parser, `/health`, `/ready`, `/api/v1`, static SPA serving          |
| `apps/api/src/config/env.ts`                                             | `loadEnv`, `getEnv`                                                                           | Fail-fast Zod validation of all environment variables                                                    |
| `apps/api/src/config/logger.ts`                                          | `logger`                                                                                      | Pino JSON logger with automatic secret/header redaction                                                  |
| `apps/api/src/models/index.ts`                                           | All 15 Mongoose models, `ensureAllIndexes`, `deleteAnalysisCascade`                           | Database schemas, indexes, TTLs, and cascading cleanup                                                   |
| `apps/api/src/auth/password.ts`, `tokens.ts`, `google.ts`                | `hashPassword`, `verifyPassword`, `sha256Hex`, `verifyGoogleIdToken`                          | Argon2id hashing, crypto tokens, Google ID token verification                                            |
| `apps/api/src/email/provider.ts`                                         | `getEmailProvider`, `devEmailOutbox`                                                          | Resend, Brevo, and dev Console email adapters                                                            |
| `apps/api/src/middleware/session.ts`                                     | `loadSessionMiddleware`, `requireOriginCheck`, `requireCsrfToken`, `requireAnalysisOwnership` | Cookie loading, API-level expiry check, CSRF protection, centralized `404` ownership guard               |
| `apps/api/src/middleware/security.ts`, `rateLimit.ts`, `errorHandler.ts` | `securityHeadersMiddleware`, `createRateLimiter`, `errorHandlerMiddleware`                    | CSP/HSTS/COOP headers, rate limits, sanitized error envelope                                             |
| `apps/api/src/github/client.ts`, `extractor.ts`                          | `RealGitHubClient`, `safeExtractTarGz`                                                        | SSRF-safe GitHub REST/codeload client and hardened tarball extractor                                     |
| `apps/api/src/jobs/queue.ts`, `worker.ts`                                | `claimAndRunNextJob`, `startInProcessWorker`, `executeAnalysisJob`, `analysisEvents`          | MongoDB lease queue, heartbeat, retry backoff, 9-stage pipeline, SSE event bus                           |
| `apps/api/src/report/assembler.ts`, `pdfGenerator.ts`                    | `assembleReport`, `generateReportPdfBuffer`                                                   | 7-section report assembly and `pdfmake` vector PDF export                                                |
| `apps/api/src/services/codeChangeService.ts`                             | `generateProposalForRecommendation`, `recordApprovalDecision`, `applyApprovedChangeToOverlay` | P1 unified diff generation, SHA-256 approval, isolated overlay AST syntax re-parse                       |
| `apps/api/src/routes/authRoutes.ts`                                      | `createAuthRouter`                                                                            | 15 session, auth, Google OAuth, password reset, and `/me` endpoints                                      |
| `apps/api/src/routes/analysisRoutes.ts`                                  | `createAnalysisRouter`                                                                        | 17 preview, analysis lifecycle, SSE, report, PDF, flow, relation, impact, source, and evidence endpoints |
| `apps/api/src/routes/improvementRoutes.ts`                               | `createImprovementAndHistoryRouter`                                                           | 17 recommendation, code-change, `.patch`, history, and search-history endpoints                          |

### Frontend SPA (`apps/web/src/`)

| Path                                                                     | Key Components / Utilities                                                                                | Responsibility                                                                                            |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `apps/web/src/app/App.tsx`                                               | `App`, `SessionInitializer`                                                                               | Providers (`MotionConfig`, `QueryClientProvider`), session bootstrap, lazy route tree                     |
| `apps/web/src/lib/api.ts`                                                | `bootstrapSession`, `apiRequest`, `ApiClientError`                                                        | Cookie/CSRF bootstrap and typed REST client                                                               |
| `apps/web/src/lib/store.ts`                                              | `useWorkspaceStore`                                                                                       | Zustand state for session, sidebar, command menu, active evidence modal                                   |
| `apps/web/src/lib/elkLayout.ts`                                          | `layoutGraphWithElk`                                                                                      | `elkjs` Web Worker layered layout with memoized coordinate cache                                          |
| `apps/web/src/features/landing/LandingPage.tsx`                          | `LandingPage`                                                                                             | Dark-first landing hero, URL validator, scope fallback, 4 capability blocks                               |
| `apps/web/src/features/auth/AuthPages.tsx`                               | `LoginPage`, `RegisterPage`, `VerifyEmailPage`, `ForgotPasswordPage`, `ResetPasswordPage`, `SettingsPage` | Complete authentication, Google GIS button, and profile/delete-account flows                              |
| `apps/web/src/features/history/HistorySidebar.tsx`                       | `HistorySidebar`                                                                                          | Collapsible/drawer history list with search, rename, reopen, delete, and guest CTA                        |
| `apps/web/src/features/workspace/WorkspaceLayout.tsx`                    | `WorkspaceLayout`                                                                                         | Top bar (repo/SHA/coverage), 4 tabs, live SSE stage progress, `Ctrl+K` command search                     |
| `apps/web/src/features/report/ReportTab.tsx`                             | `ReportTab`                                                                                               | Sticky TOC, 7 sections, Recharts + data tables, Evidence buttons, PDF download                            |
| `apps/web/src/features/flow/FlowchartTab.tsx`                            | `FlowchartTab`                                                                                            | Entry-point list, permanent inferred banner, `@xyflow/react` + Outline view, inspector                    |
| `apps/web/src/features/relations/RelationsTab.tsx`                       | `RelationsTab`                                                                                            | Directory/File/Symbol views, Tarjan cycle banner, `@xyflow/react` + Table view, Impact View               |
| `apps/web/src/features/improvements/ImprovementsTab.tsx`                 | `ImprovementsTab`                                                                                         | Priority list, filters, CodeMirror 6 `MergeView`, SHA-256 approval, overlay apply, `.patch`, pinned queue |
| `apps/web/src/components/shared/EvidenceDialog.tsx`, `EvidenceBadge.tsx` | `EvidenceDialog`, `EvidenceOriginBadge`, `SeverityBadge`                                                  | Redacted evidence viewer modal + label+icon certainty/severity badges                                     |

### Tests, Fixtures & Infrastructure

| Path                                                               | Responsibility                                                                                                                                  |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/{shared,analyzer,graph,rules,ai}/src/*.test.ts`          | 19 unit tests across core packages                                                                                                              |
| `tests/integration/api.test.ts`                                    | 5 end-to-end Supertest + `mongodb-memory-server` API/PDF/auth/ownership/patch tests                                                             |
| `tests/fixtures/repos/*`                                           | 7 realistic fixture repos (`express-react`, `spring-rest`, `empty`, `unsupported`, `large-generated`, `malicious`, `broken-syntax`) + manifests |
| `tests/e2e/core.spec.ts`, `tests/e2e/run-demo-server.ts`           | Playwright E2E spec and local single-origin verification harness                                                                                |
| `Dockerfile`, `.dockerignore`, `render.yaml`, `docker-compose.yml` | Multi-stage non-root Docker build and Render Blueprint                                                                                          |
