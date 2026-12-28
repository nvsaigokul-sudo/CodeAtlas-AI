# Frigga Code0 Workflow Guide — CodeAtlas AI

This document explains how the **Frigga Code0** VS Code extension can support engineering workflows across the four core subsystems of **CodeAtlas AI**, grounded in the repository's actual source files, Git commits, and automated verification suites.

> **Scope & Verification Boundary:** Every commit hash, file path, architectural flow, and test outcome cited below is independently verified from the CodeAtlas AI repository and live deployment. The Code0 feature subsections (**AI Chat**, **Feature Mapping**, **Code Graph**, **Plans & Tasks**, and **Git Tree**) describe **project-specific workflow examples** illustrating how each Code0 capability applies to the corresponding CodeAtlas AI engineering task. They do **not** claim that Code0 was historically used during those commits, nor do they attribute existing implementation results or past prompts to Code0.

---

## 1. Authentication, CSRF, and Google OAuth

**Verified CodeAtlas AI Development Work (`2b62635`, `19feb05`):** Established authenticated sessions immediately on registration, enforced `409 EMAIL_ALREADY_REGISTERED` duplicate rejection, normalized `APP_ORIGIN` / `RENDER_EXTERNAL_URL` for single-origin CSRF validation, served `googleClientId` dynamically at runtime via `GET /api/v1/auth/config`, and hardened Google Identity Services ID token + nonce verification with explicit account-link protection (`409 ACCOUNT_LINK_REQUIRED`).

_Code0-assisted workflow examples for this subsystem:_

### 1.1 AI Chat — Investigating Authentication Logic & Security Issues

- **What It Does:** Provides repository-aware conversational debugging inside VS Code to inspect control flow, edge cases, and security checks across backend middleware and route handlers.
- **Where It Is Relevant in CodeAtlas AI:** Reviewing registration session rotation, Argon2id hashing parameters, duplicate-email race handling, CSRF `Origin` allowlist normalization, and Google ID token verification (`iss`, `aud`, `exp`, `email_verified`, `nonce`) across auth routes.
- **Actual Source Files Involved:**
  - `apps/api/src/routes/authRoutes.ts`
  - `apps/api/src/auth/google.ts`
  - `apps/api/src/auth/password.ts`
  - `apps/api/src/middleware/session.ts`
  - `apps/api/src/middleware/security.ts`
  - `apps/api/src/config/env.ts`
- **How It Can Reduce Development Effort:** Pinpoints subtle auth-ordering defects—such as validating `Origin` before session rotation, ensuring guest analyses transfer before deleting the guest session, or verifying that unverified password accounts are handled differently from verified accounts during Google sign-in—without manually stepping through every middleware branch.
- **Independent Verification:**
  - Run `npx vitest run tests/integration/api.test.ts` (covers 12-scenario registration, Argon2id verification, CSRF/foreign-origin blocking, session cookie persistence, logout invalidation, and `409 ACCOUNT_LINK_REQUIRED` guards).
  - Verify live runtime config via `GET https://codeatlas-ai-j76j.onrender.com/api/v1/auth/config` (`googleConfigured: true`).

### 1.2 Feature Mapping — Tracing the Frontend-to-Backend OAuth Flow

- **What It Does:** Maps an end-to-end user-facing feature across client UI components, API client calls, backend routes, verification services, and persistence models.
- **Where It Is Relevant in CodeAtlas AI:** Tracing the Google Sign-In flow from runtime client ID discovery on initial page hydration -> Google Identity Services script initialization -> `googleNonce` binding -> `POST /api/v1/auth/google` -> `verifyGoogleIdToken()` -> MongoDB `UserModel` / `SessionModel` updates -> guest analysis migration -> workspace redirect.
- **Actual Source Files Involved:**
  - `apps/web/src/app/App.tsx` (session bootstrap & runtime `googleClientId` hydration)
  - `apps/web/src/lib/api.ts` & `apps/web/src/lib/store.ts`
  - `apps/web/src/features/auth/AuthPages.tsx` (`GoogleSignInBlock` for `/login` and `/register`)
  - `apps/api/src/routes/authRoutes.ts` (`/auth/config`, `/auth/google`, `/auth/google/link`)
  - `apps/api/src/auth/google.ts` (`OAuth2Client.verifyIdToken`)
  - `apps/api/src/models/index.ts` (`UserModel`, `SessionModel`)
- **How It Can Reduce Development Effort:** Eliminates blind spots at the React/Express boundary (such as build-time `VITE_GOOGLE_CLIENT_ID` drift inside Docker images or stale `googleNonce` props in React `useEffect` hooks) by surfacing the entire request/response chain in one map.
- **Independent Verification:**
  - Verify `GET /api/v1/auth/config`, `POST /api/v1/auth/google`, and `POST /api/v1/auth/google/link` assertions in `tests/integration/api.test.ts`.
  - Confirm `apps/web` compiles cleanly (`npm run typecheck --workspace=@codeatlas/web`) and inspect live `/login` and `/register` pages on Render.

### 1.3 Code Graph — Understanding Dependencies Between Authentication Modules

- **What It Does:** Visualizes structural imports, shared helpers, and callers across modules so developers can assess blast radius before refactoring security primitives.
- **Where It Is Relevant in CodeAtlas AI:** Understanding how `requireSession`, `getOwnerFromSession`, `requireAnalysisOwnership`, `csrfProtection`, and `getAllowedOrigins` fan out across `authRoutes.ts`, `analysisRoutes.ts`, and `improvementRoutes.ts`.
- **Actual Source Files Involved:**
  - `apps/api/src/middleware/session.ts`
  - `apps/api/src/middleware/security.ts`
  - `apps/api/src/auth/tokens.ts`
  - `apps/api/src/routes/authRoutes.ts`
  - `apps/api/src/routes/analysisRoutes.ts`
  - `apps/api/src/routes/improvementRoutes.ts`
- **How It Can Reduce Development Effort:** Makes it immediately visible which routes depend on session cookies, CSRF headers, or ownership enforcement, preventing accidental bypasses when modifying cookie names (`__Host-sid` vs `sid`) or expiry checks (`expiresAt > now`).
- **Independent Verification:**
  - Run `npm test` to confirm cross-session ownership isolation returns `404 NOT_FOUND` across all owned analysis/report/PDF/code-change routes and expired guest sessions return `401`.

---

## 2. Multi-Language Parsing and Graph Generation

**Verified CodeAtlas AI Development Work (`8f486a1`):** Added `KotlinParser` (Android/Jetpack Compose/Ktor), upgraded `TypeScriptParser` and `JavaParser`, preserved full directory and file inventories for non-AST languages in `buildRepositoryGraph()`, fixed directory `contains` hierarchy edges, and expanded `inferExecutionFlows()` across JS/TS, Java, and Kotlin without fabricating runtime execution order.

_Code0-assisted workflow examples for this subsystem:_

### 2.1 Code Graph — Exploring Parser Relationships & Graph-Building Dependencies

- **What It Does:** Maps cross-package symbol dependencies and import relationships across workspaces in a TypeScript monorepo.
- **Where It Is Relevant in CodeAtlas AI:** Navigating the strict ESLint-enforced boundary between `@codeatlas/shared`, `@codeatlas/analyzer`, `@codeatlas/graph`, and `@codeatlas/rules`—specifically how parser outputs (`ParseResult`, `ParsedSymbol`, `ParsedImport`, `ParsedCall`, `ParsedRoute`) feed into `buildRepositoryGraph()`, `aggregateGraphView()`, `computeImpact()`, and deterministic maintainability rules (`MNT-03`, `MNT-04`).
- **Actual Source Files Involved:**
  - `packages/analyzer/src/types.ts` & `packages/analyzer/src/index.ts`
  - `packages/analyzer/src/discovery.ts` & `packages/analyzer/src/detector.ts`
  - `packages/analyzer/src/parsers/typescriptParser.ts`
  - `packages/analyzer/src/parsers/javaParser.ts`
  - `packages/analyzer/src/parsers/kotlinParser.ts`
  - `packages/graph/src/graphBuilder.ts`
  - `packages/rules/src/maintainabilityRules.ts`
- **How It Can Reduce Development Effort:** Surfaces ripple effects immediately when adding new edge kinds (for example, adding `exports` edges in `graphBuilder.ts` required excluding `exports` alongside `contains` in reverse-impact traversal and `MNT-04` unused-export checks).
- **Independent Verification:**
  - Run `npm run lint` (enforces `no-restricted-imports` package boundaries) and `npx vitest run packages/analyzer/src/analyzer.test.ts packages/graph/src/graph.test.ts packages/rules/src/rules.test.ts`.

### 2.2 Feature Mapping — Tracing Repository Source to Flowchart & Relations Data

- **What It Does:** Traces data transformations across pipeline stages from raw input to stored database models and rendered frontend graphs.
- **Where It Is Relevant in CodeAtlas AI:** Following a repository from GitHub tarball extraction -> `analyzeDirectory()` -> `buildRepositoryGraph()` + `inferExecutionFlows()` -> MongoDB `FileRelationModel` & `ExecutionFlowModel` -> `GET /analyses/:id/relations` & `/flows` -> `elkjs` Web Worker layout -> React Flow rendering in `RelationsTab` and `FlowchartTab`.
- **Actual Source Files Involved:**
  - `apps/api/src/github/extractor.ts`
  - `apps/api/src/jobs/worker.ts` (Stages 1–6: `retrieve`, `discover`, `detect`, `parse`, `relate`, `flow`)
  - `packages/graph/src/graphBuilder.ts` & `packages/graph/src/flowInference.ts`
  - `apps/api/src/routes/analysisRoutes.ts` (`/relations`, `/flows`, `/nodes/:key/impact`)
  - `apps/web/src/lib/elkLayout.ts`
  - `apps/web/src/features/relations/RelationsTab.tsx`
  - `apps/web/src/features/flow/FlowchartTab.tsx`
- **How It Can Reduce Development Effort:** Pinpoints exactly where data drops out of a multi-stage pipeline (such as why non-AST Kotlin/Python files previously disappeared from the Relations graph before `inventoryFiles` and `directoryTree` were wired into `buildRepositoryGraph`).
- **Independent Verification:**
  - Run `npx vitest run packages/graph/src/graph.test.ts` (verifies zero dangling edges, Tarjan SCC cycle detection, reverse-BFS impact, Express+React flows, Spring Boot flows, and unsupported-language inventory graphs).
  - Run `npm run test:e2e` to verify Flowchart and Relations tabs render cleanly in Chrome.

### 2.3 AI Chat — Investigating Parsing & Inference Logic

- **What It Does:** Assists with analyzing AST node traversal edge cases, regex/WASM grammar queries, and symbol-resolution heuristics.
- **Where It Is Relevant in CodeAtlas AI:** Debugging `ts-morph` CommonJS `require()` / inline Express arrow handler extraction, `web-tree-sitter` Java `constructor_declaration` DI field mapping, Kotlin `@Composable` / Android Activity structural parsing, and avoiding false-positive call edges in `flowInference.ts`.
- **Actual Source Files Involved:**
  - `packages/analyzer/src/parsers/typescriptParser.ts`
  - `packages/analyzer/src/parsers/javaParser.ts`
  - `packages/analyzer/src/parsers/kotlinParser.ts`
  - `packages/graph/src/flowInference.ts`
- **How It Can Reduce Development Effort:** Speeds up diagnosing subtle AST edge cases (like distinguishing Express 4 vs Express 5 async error handling or resolving typed receiver calls such as `api.login` -> `SeatSpotApi.login`) without trial-and-error across entire repositories.
- **Independent Verification:**
  - Run `npx vitest run packages/analyzer/src/analyzer.test.ts` and `packages/rules/src/rules.test.ts` (validates positive and negative fixtures including `broken-syntax`, `large-generated`, `spring-rest`, and Express 5 `REL-02` exclusion).

---

## 3. AI Provider Architecture and Gemini Integration

**Verified CodeAtlas AI Development Work (`8f486a1`, `98a6780`, `e9e88aa`):** Built a single shared 4-stage hybrid AI pipeline (`contextBuilder`, `prompts`, `hybridEngine`, `validator`) backed by interchangeable providers (`OllamaProvider` locally, `GeminiProvider` in production, `NullProvider` fallback), resolved production Gemini failures (missing-key diagnostic surfacing, `gemini-3.8-flash` -> `gemini-2.5-flash` guard, Zod v4 JSON schema sanitization, `thinkingBudget: 0`, live `models.get` health check, startup validation, and stale `aiStatus: 'unavailable'` cache invalidation).

_Code0-assisted workflow examples for this subsystem:_

### 3.1 Feature Mapping — Tracing the Analysis Request Through Backend, Provider, and Worker

- **What It Does:** Maps asynchronous request execution across HTTP controllers, job queues, background workers, external SDK adapters, and MongoDB persistence.
- **Where It Is Relevant in CodeAtlas AI:** Tracing `POST /api/v1/analyses` -> cache eligibility check (`aiStatus === 'available'` requirement when AI is enabled) -> `AnalysisModel` queue -> `startInProcessWorker()` -> `worker.ts` Stage 8 (`buildHybridAiContext` -> `createAiProvider` -> `runHybridAiAnalysis`) -> `ReportModel` (`aiStatus`, `aiProvider`, `aiModel`, `aiErrors`, `droppedAiClaims`) -> `GET /api/v1/ai/health` and `GET /api/v1/analyses/:id/report`.
- **Actual Source Files Involved:**
  - `apps/api/src/index.ts` (startup provider validation & in-process worker launch)
  - `apps/api/src/config/env.ts` (`AI_PROVIDER`, `GEMINI_API_KEY`, `GOOGLE_API_KEY`, `GOOGLE_GEMINI_API_KEY`, `GEMINI_MODEL`)
  - `apps/api/src/routes/analysisRoutes.ts` (`/ai/health`, `/analyses` cache logic)
  - `apps/api/src/jobs/queue.ts` & `apps/api/src/jobs/worker.ts`
  - `packages/ai/src/contextBuilder.ts`, `packages/ai/src/hybridEngine.ts`, `packages/ai/src/providers.ts`
- **How It Can Reduce Development Effort:** Clarifies whether API routes and background workers share one process environment (`startInProcessWorker`) and exposes subtle state bugs such as cache reuse serving an older `aiStatus: 'unavailable'` report after `GEMINI_API_KEY` is added.
- **Independent Verification:**
  - Run `npx vitest run tests/integration/api.test.ts` (explicitly tests `/api/v1/ai/health`, missing-key `report.aiErrors` persistence, hybrid Category A + Category B recommendations, and bypassing stale `aiStatus: 'unavailable'` caches).
  - Verify live Render `GET /api/v1/ai/health` (`provider: "gemini"`, `model: "gemini-2.5-flash"`, `available: true`).

### 3.2 AI Chat — Investigating Gemini Integration & Provider Behaviour

- **What It Does:** Helps inspect SDK interfaces (`@google/genai`), structured JSON output incompatibilities, timeout/retry loops, and error-classification logic.
- **Where It Is Relevant in CodeAtlas AI:** Diagnosing why Zod v4 `z.toJSONSchema()` emits `$schema`, `default`, and `additionalProperties` keywords rejected by Gemini `responseJsonSchema`, why `gemini-2.5-flash` thinking tokens can truncate JSON responses unless `thinkingConfig: { thinkingBudget: 0 }` is set, and how to classify 401/403/404/429 errors without leaking API keys.
- **Actual Source Files Involved:**
  - `packages/ai/src/providers.ts` (`resolveGeminiModel`, `sanitizeJsonSchemaForGemini`, `classifyGeminiError`, `GeminiProvider`, `OllamaProvider`, `NullProvider`)
  - `packages/ai/src/prompts.ts`
  - `packages/ai/src/validator.ts` (`validateClaims`, `validateProposedDiffPaths`)
- **How It Can Reduce Development Effort:** Isolates SDK-level schema and retry issues rapidly and keeps `OllamaProvider` and `GeminiProvider` strictly aligned behind the shared `AiProvider` contract without duplicating analysis business logic.
- **Independent Verification:**
  - Run `npx vitest run packages/ai/src/ai.test.ts` (8/8 tests verifying claim validation, disallowed patch paths, `resolveGeminiModel`, `sanitizeJsonSchemaForGemini`, `classifyGeminiError` secret redaction, `GOOGLE_API_KEY` fallback, and production Ollama guard).
  - Verified live against `gemini-2.5-flash` on `expressjs/cors` (4/4 hybrid AI stages succeeded, 0 errors, 0 dropped claims).

### 3.3 Plans & Tasks — Organizing Provider Architecture Changes

- **What It Does:** Breaks multi-file architectural upgrades into ordered, testable implementation steps with explicit verification gates.
- **Where It Is Relevant in CodeAtlas AI:** Coordinating interdependent changes across `@codeatlas/ai` (`providers.ts`, `ai.test.ts`), `@codeatlas/api` (`env.ts`, `index.ts`, `worker.ts`, `analysisRoutes.ts`, `codeChangeService.ts`), and `apps/web` (`ReportSectionViews.tsx` 5-state AI status banners) while preserving deterministic fallback and keeping Google OAuth untouched.
- **Actual Source Files Involved:**
  - `packages/ai/src/providers.ts` & `packages/ai/src/ai.test.ts`
  - `apps/api/src/config/env.ts`, `apps/api/src/index.ts`, `apps/api/src/jobs/worker.ts`, `apps/api/src/routes/analysisRoutes.ts`, `apps/api/src/services/codeChangeService.ts`
  - `apps/web/src/features/report/ReportSectionViews.tsx`
- **How It Can Reduce Development Effort:** Prevents partial upgrades (for example, changing provider env loading in `worker.ts` while forgetting `codeChangeService.ts` or `/ai/health`) by tracking every touchpoint and verification gate in sequence.
- **Independent Verification:**
  - Run `npm run typecheck && npm run lint && npm run build && npm test` (0 errors, 33/33 tests passing).

---

## 4. Report UI and PDF Export

**Verified CodeAtlas AI Development Work (`98a6780`, `e9e88aa`):** Redesigned the Report workspace into 14 focused one-section-at-a-time views with viewport-locked independent desktop scrolling, a collapsible mobile/tablet navigation drawer, auto-collapsing `HistorySidebar`, inline line-numbered code evidence previews, 5-state AI status indicators, and full 14-section parity in server-side `pdfmake` PDF export.

_Code0-assisted workflow examples for this subsystem:_

### 4.1 Code Graph — Understanding Relationships Between Report Components

- **What It Does:** Visualizes React component hierarchies, shared store dependencies, and layout wrappers so UI refactors avoid scroll-container conflicts or broken props.
- **Where It Is Relevant in CodeAtlas AI:** Coordinating viewport height locking (`lg:h-screen lg:overflow-hidden`) in `WorkspaceLayout.tsx`, responsive collapse behavior in `HistorySidebar.tsx` + `store.ts`, URL-synced section selection in `ReportTab.tsx`, and specialized section renderers (`ExecutiveSummaryView`, `RepositoryOverviewView`, `FindingsAndEvidenceSection`, `ChartsAndMetricsSection`, `AiDiagnosticBanner`) in `ReportSectionViews.tsx`.
- **Actual Source Files Involved:**
  - `apps/web/src/features/workspace/WorkspaceLayout.tsx`
  - `apps/web/src/features/history/HistorySidebar.tsx`
  - `apps/web/src/lib/store.ts`
  - `apps/web/src/features/report/ReportTab.tsx`
  - `apps/web/src/features/report/ReportSectionViews.tsx`
  - `apps/web/src/features/report/reportTypes.ts`
  - `apps/web/src/components/shared/EvidenceDialog.tsx`
- **How It Can Reduce Development Effort:** Makes parent/child layout constraints and Zustand state couplings explicit before editing, preventing double scrollbars on desktop and avoiding sidebar overlap bugs on `768px` tablet and `390px` mobile screens.
- **Independent Verification:**
  - Run `npm run test:e2e` (`tests/e2e/core.spec.ts` asserts `overflow-y: auto` on both sidebar and `report-content-pane`, `window.scrollY === 0` after scrolling, section switching, mobile drawer, and zero horizontal overflow across `1440px`, `1280px`, `768px`, `390px`, and `360px`).
  - Run `npm run lint` (`eslint-plugin-jsx-a11y` and `react-hooks` pass with 0 warnings/errors).

### 4.2 Feature Mapping — Tracing Report Data from Analysis Results to PDF Generation

- **What It Does:** Maps how persisted analysis documents flow into both the interactive web UI and server-generated export pipelines.
- **Where It Is Relevant in CodeAtlas AI:** Ensuring structural parity between the 14 UI Report sections and `GET /api/v1/analyses/:id/report.pdf`—tracing `assembleReport()` (Sections 1–10) + `RecommendationModel` (Section 11 Engineering Improvements, Section 12 Product Feature Improvements) + `FindingModel` (Section 13 Findings & Evidence) + `charts` (Section 14 Charts & Metrics) -> `generateReportPdfBuffer()` with secret redaction and dynamic Table of Contents.
- **Actual Source Files Involved:**
  - `apps/api/src/report/assembler.ts`
  - `apps/api/src/report/pdfGenerator.ts`
  - `apps/api/src/routes/analysisRoutes.ts` (`/analyses/:id/report`, `/analyses/:id/report.pdf`, `/analyses/:id/recommendations`)
  - `apps/web/src/features/report/ReportTab.tsx` & `apps/web/src/features/report/ReportSectionViews.tsx`
- **How It Can Reduce Development Effort:** Immediately highlights data discrepancies between frontend views and backend exports (such as when `report.pdf` originally lacked Sections 11 & 12 recommendations because `RecommendationModel` was not queried in the PDF route).
- **Independent Verification:**
  - Run `npx vitest run tests/integration/api.test.ts` (asserts 10 narrative sections starting with `executive_summary`, secret redaction inside generated PDF bytes on `malicious` fixture, and `>20 KB` `%PDF-` output on hybrid AI analyses).
  - Verified live on Render (`2026-12-28`): `GET /api/v1/analyses/:id/report.pdf` returned HTTP `200`, `application/pdf`, `%PDF-`, `119,202` bytes.

### 4.3 Git Tree — Reviewing Related Changes and Commits

- **What It Does:** Displays commit history, branch topology, and file-level diffs inside VS Code to audit multi-file changes before committing or deploying.
- **Where It Is Relevant in CodeAtlas AI:** Auditing focused commits (`98a6780` for Gemini hardening + 14-section Report/PDF, `e9e88aa` for startup validation + 5-state AI status UI, `04d89eb` for assessment documentation) to confirm working Google OAuth files remain untouched, no `.env` or API keys are staged, and each commit scopes cleanly to its engineering milestone.
- **Actual Source Files Involved:**
  - Commit history on `main`: `2b62635`, `19feb05`, `8f486a1`, `98a6780`, `e9e88aa`, `04d89eb`
  - Tracked report & PDF files across `apps/api/src/report/*`, `apps/api/src/routes/analysisRoutes.ts`, `apps/web/src/features/report/*`, and `tests/e2e/core.spec.ts`
- **How It Can Reduce Development Effort:** Gives fast visual confirmation of modified file sets across the monorepo (`apps/*`, `packages/*`, `tests/*`, `docs/*`), reducing the risk of unintended regressions or accidental secret commits.
- **Independent Verification:**
  - Run `git log --stat -n 6`, `git diff --check`, and secret pattern scans prior to every push; confirm GitHub Actions CI (`.github/workflows/ci.yml`) stays green on `main`.
