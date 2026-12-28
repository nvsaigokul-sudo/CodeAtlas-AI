# CodeAtlas AI — Frigga Cloud Labs Technical Assessment Report

- **Project:** CodeAtlas AI
- **Role:** Software Developer Intern — Frigga Cloud Labs Technical Assessment
- **GitHub Repository:** https://github.com/nvsaigokul-sudo/CodeAtlas-AI
- **Live Deployment:** https://codeatlas-ai-j76j.onrender.com
- **Document Date:** 2026-12-28

---

## 1. Project Overview

CodeAtlas AI is a full-stack repository intelligence platform that analyzes public GitHub repositories at an exact pinned commit SHA without executing untrusted repository code. From one immutable analysis run, it generates four synchronized engineering workspaces—**Report** (14 structured sections + vector PDF export), **Flowchart** (statically inferred execution paths), **Relations** (interactive Directory/File/Symbol multigraph with Tarjan SCC cycles and 3-hop reverse impact analysis), and **Improvements** (evidence-backed code fixes with SHA-256-approved diff review plus repository-specific product feature proposals).

---

## 2. Problem Statement

Software engineers onboarding onto unfamiliar repositories or performing technical due diligence face two persistent challenges:

1. **Manual comprehension is slow and error-prone:** Tracing cross-file dependencies, entry points, routes, middleware chains, and coupling hotspots by hand across dozens or hundreds of files takes hours.
2. **Pure-LLM code reviewers hallucinate:** Sending ad-hoc snippets to an LLM frequently produces invented file paths, fabricated call chains, or generic boilerplate advice detached from the actual codebase.

CodeAtlas AI solves this by making **deterministic static analysis the source of truth** and constraining AI strictly to explaining, assessing, and prioritizing **verified repository evidence**.

---

## 3. Objectives

- Ingest public GitHub repositories safely at a pinned commit SHA without running `npm install`, builds, or arbitrary code.
- Extract real AST symbols, routes, imports, exports, data models, dependency cycles, and statically inferred execution flows across JavaScript, TypeScript, Java, and Kotlin (while still providing full directory/file inventory for all other languages).
- Guarantee **100% evidence traceability** from every finding and recommendation back to redacted file-line excerpts and GitHub permalinks.
- Integrate a **hybrid AI engine** (`GeminiProvider` in production on Render, `OllamaProvider` locally for zero-quota development) that produces repository-specific architecture insights, engineering improvements, and product feature recommendations while dropping unverified AI claims.
- Ship a secure, single-origin, Dockerized production application with guest access, email/password auth, Google Identity Services sign-in, persistent history, and automated verification.

---

## 4. Main Features

1. **14-Section Report Workspace & 14-Section Vector PDF Export:** Independently scrollable desktop sidebar and one-section-at-a-time reading pane, mobile/tablet navigation drawer, inline line-numbered code evidence blocks, 4 Recharts visualizations, 5-state AI status transparency, and server-side `pdfmake` PDF generation.
2. **Statically Inferred Execution Flowchart:** React Flow visualization + accessible Outline view tracing React Router UI routes, client HTTP calls, Express/Spring Boot routes, middleware, controllers, services, models, and Kotlin Android/Compose flows, permanently labelled _"Statically inferred. Not runtime verified."_
3. **Interactive Relations Multigraph:** `@xyflow/react` + off-main-thread `elkjs` Web Worker layout supporting Directory, File, and Symbol levels, Tarjan SCC circular import detection, 3-hop Reverse Impact View, node search (`Ctrl/Cmd+K`), and an accessible Table view.
4. **Dual-Category Improvements & Safe Diff Review:** Separates **Category A (Code & Engineering Improvements)**—with CodeMirror 6 side-by-side/unified diffs, SHA-256 hash-bound approval, isolated in-memory AST syntax re-check, and `.patch` export—from **Category B (Product Feature Improvements)** tailored to the analyzed repository's domain and modules.
5. **Authentication, Guest Sessions & History:** 24-hour guest sessions with full workspace access, Argon2id email/password auth, official Google Identity Services sign-in with explicit account-link protection, automatic guest-to-user analysis transfer, and searchable analysis history.

---

## 5. Technology Stack

- **Monorepo & Runtime:** Node.js 24 LTS, npm workspaces (`apps/api`, `apps/web`, `packages/{shared,analyzer,graph,rules,ai}`), TypeScript `~6.0.3` (strict).
- **Frontend (`apps/web`):** React 19, Vite 8, React Router 7, Tailwind CSS 4, Radix UI, Motion, Lucide, TanStack Query v5, Zustand v5, `@xyflow/react`, `elkjs`, Recharts, CodeMirror 6 (`@codemirror/merge`).
- **Backend (`apps/api`):** Express 5, Mongoose 9, Zod 4, Pino, Helmet, Argon2, `google-auth-library`, `pdfmake`, `tar@8`, `diff`.
- **Static Analysis & AI (`packages/*`):** `ts-morph`, `web-tree-sitter` + `@vscode/tree-sitter-wasm`, custom `KotlinParser`, `@google/genai`, local Ollama HTTP adapter, OSV.dev REST API.
- **Database & Hosting:** MongoDB Atlas (Mongoose 9), multi-stage `Dockerfile` (`node:24-slim`, non-root user), Render Docker Web Service (`render.yaml`), GitHub Actions CI (`.github/workflows/ci.yml`).

---

## 6. Architecture and Application Workflow

CodeAtlas AI deploys as a **single-origin application**: Express 5 serves `/api/v1/*` and the compiled React 19 SPA (`apps/web/dist`) from `https://codeatlas-ai-j76j.onrender.com`, keeping `__Host-sid` session cookies first-party.

**End-to-End Analysis Workflow (9 Idempotent Stages):**

1. `retrieve` — Resolves commit SHA via `api.github.com`, downloads tarball from `codeload.github.com`, and safely extracts it into an isolated per-job temporary directory.
2. `discover` — Walks the repository respecting exclusion rules, file caps, and optional `scopePath`, recording parsed/skipped/failed counts and full directory inventory.
3. `detect` — Detects languages, frameworks, package managers, test frameworks, entry points, and manifest dependencies.
4. `parse` — Parses supported files via `TypeScriptParser`, `JavaParser` (WASM), and `KotlinParser`, isolating syntax errors per file.
5. `relate` — Builds the unified multigraph (`@codeatlas/graph`), computes fan-in/fan-out, and runs Tarjan SCC cycle detection.
6. `flow` — Performs bounded DFS flow inference from detected entry points without inventing dynamic targets.
7. `rules` — Runs 16 deterministic security, reliability, maintainability, testing, and documentation rules (`@codeatlas/rules`) plus OSV.dev exact-version advisory lookup, persisting redacted evidence records.
8. `ai` — Builds bounded, prioritized repository context (`CTX-*` evidence), executes the 4-stage hybrid AI pipeline (`@codeatlas/ai`), and drops any claim failing Zod or evidence-grounding validation.
9. `assemble` — Assembles the 10 narrative report sections, charts, and dual-category recommendations in MongoDB, cleans up temporary extraction files in `finally`, and emits SSE completion.

---

## 7. Backend and Frontend Implementation

### Backend (`apps/api` & `packages/*`)

- **Clean Package Boundaries:** ESLint `no-restricted-imports` enforces that `packages/*` remain framework-agnostic (zero imports of `express` or `mongoose`).
- **Lease-Backed Job Queue:** `apps/api/src/jobs/queue.ts` and `worker.ts` claim queued analyses atomically with lease expiration, run the 9 stages in-process inside the Render web container, and publish progress events over Server-Sent Events (`GET /api/v1/analyses/:id/events`).
- **Smart Cache Invalidation:** `POST /api/v1/analyses` reuses completed analyses for identical `(repositoryId, commitSha, analyzerVersion, scopePath)` tuples, but automatically bypasses cached reports whose `aiStatus !== 'available'` whenever an AI provider is active.
- **PDF Generation:** `apps/api/src/report/pdfGenerator.ts` renders all 14 numbered report sections, dynamic Table of Contents with page numbers, inline vector SVG charts, and redacted code/finding tables.

### Frontend (`apps/web`)

- **Light-Editorial Design System:** Warm-white `#FAF9F6` canvas, crisp white `#FFFFFF` panels, `#14171A` charcoal text, restrained `#0F766E` emerald accent, and self-hosted Inter & JetBrains Mono variable fonts.
- **Route-Level Code Splitting:** `React.lazy` keeps initial landing JS at `197.65 kB` gzip (`<= 200 kB` target), loading Recharts, React Flow, ELK Web Worker, and CodeMirror 6 only when their workspace tabs are opened.
- **Independent Scrolling & Responsiveness:** `WorkspaceLayout.tsx` locks desktop viewport height on `/report` so the top bar remains fixed while the left 14-section navigation sidebar and central section pane scroll independently (`overflow-y: auto`). Below `1024px`, `HistorySidebar` auto-collapses and Report switches to a collapsible `Sections` drawer and `<select>` switcher.

---

## 8. Database Design and Data Handling

MongoDB Atlas stores all application state via Mongoose 9 schemas (`apps/api/src/models/index.ts`) configured with `strict: 'throw'` and global `mongoose.set('sanitizeFilter', true)`:

- **Identity & Access:** `UserModel`, `SessionModel` (SHA-256 hashed 256-bit tokens + TTL expiry), `VerificationTokenModel` (single-use email verification & password reset tokens).
- **Analysis Core:** `RepositoryModel` (deduplicated by `githubId`), `AnalysisModel` (owner-scoped, pinned `commitSha`, `analyzerVersion`, stages, coverage, TTL `expiresAt` for guests).
- **Derived Artifacts (100% owner-isolated via `analysisId`):** `EvidenceModel` (redacted source excerpts + SHA-256 content hashes), `FileRelationModel` (graph nodes/edges), `ExecutionFlowModel`, `FindingModel`, `ReportModel` (sections, charts, cycles, `aiStatus`, `aiProvider`, `aiModel`, `aiErrors`, `droppedAiClaims`), `RecommendationModel` (`engineering` & `product_feature`), `CodeChangeModel` (unified diff, SHA-256 `diffHash`, approval record, overlay syntax check), `AnalysisHistoryModel`, `SearchHistoryModel`, and `JobsUsageModel` (daily quotas).
- **Storage Guard:** Rejects new analyses once MongoDB usage exceeds 85% of `STORAGE_BUDGET_MB` (default `450 MB` for Atlas Free M0).

---

## 9. AI Integration and Provider Architecture

CodeAtlas AI implements **one permanent shared hybrid AI pipeline** (`packages/ai`) with interchangeable provider adapters:

- **Production (`AI_PROVIDER=gemini`):** `GeminiProvider` (`@google/genai`, default `gemini-2.5-flash`) with:
  - `resolveGeminiModel()` guarding against legacy/unsupported model tags (`gemini-3.8-flash` -> `gemini-2.5-flash`).
  - `sanitizeJsonSchemaForGemini()` stripping Zod v4 `$schema`, `default`, and `additionalProperties` keywords, plus fallback retry without `responseJsonSchema` if rejected.
  - `thinkingConfig: { thinkingBudget: 0 }` and a `2400`-token output floor so reasoning tokens never truncate structured JSON.
  - `classifyGeminiError()` categorizing `auth`, `quota`, `model_not_found`, `timeout`, and `schema` with secret redaction and fail-fast handling on 401/403/404.
  - Real zero-generation-token `models.get()` health verification exposed at `GET /api/v1/ai/health`.
- **Local Development (`AI_PROVIDER=ollama`):** `OllamaProvider` (e.g., `qwen3.5:4b`) allows full local pipeline testing without consuming Gemini quota and is **explicitly blocked at startup** when `NODE_ENV=production`.
- **UI Transparency:** `resolveAiDisplayState()` distinguishes 5 explicit states: _AI Completed_, _AI Partial_, _Credentials Missing_, _AI Failed_, and _Deterministic Only_.

---

## 10. Security Implementation

- **SSRF Prevention:** Strict `https://github.com/{owner}/{repo}` parsing (`packages/shared/src/githubUrl.ts`) blocks arbitrary hosts, ports, credentials, and loopback/file URLs; HTTP calls target only `api.github.com` and `codeload.github.com` with redirect host checks.
- **Tar-Slip & Archive Limits:** Streaming `tar@8` extraction blocks symlinks, hardlinks, absolute paths, drive letters, and `..` traversal, enforcing entry-count (10,000) and size (60 MB) limits in isolated temp directories deleted in `finally`.
- **Authentication & CSRF:** Argon2id password hashing (`19 MiB`, 2 iterations, parallelism 1), HttpOnly `SameSite=Lax` `__Host-sid` cookies, session rotation on auth transitions, constant-time `X-CSRF-Token` validation, `Origin` allowlisting, and server-side Google ID token + nonce validation with explicit account-link checks (`409 ACCOUNT_LINK_REQUIRED`).
- **Ownership Isolation:** `requireAnalysisOwnership` verifies owner identity and `expiresAt > now`, returning `404 NOT_FOUND` for unauthorized access to prevent ID enumeration.
- **Secret Redaction & Headers:** `redactSecrets` / `redactEnvContent` scrub secrets before DB persistence, AI prompts, logs, and PDFs; Helmet enforces CSP (`frame-ancestors 'none'`) and COOP (`same-origin-allow-popups` for Google GIS).
- **Dependency Hygiene:** `npm audit --omit=dev` reports **0 production vulnerabilities**; zero real secrets are committed in Git.

---

## 11. Engineering Decisions and Problem-Solving Approach

- **Deterministic Facts Before AI:** Prevents hallucinated architectures and ensures the platform stays fully useful even if an external LLM experiences an outage or quota limit.
- **Single-Origin Docker Deployment:** Eliminates third-party cookie issues, simplifies CORS/CSRF security, and fits cleanly on Render's free Docker tier.
- **Pure-WASM Java Parsing (`web-tree-sitter`):** Enables multi-language Java analysis inside a slim Node.js Docker container without installing a JDK or C++ build toolchain.
- **Off-Main-Thread ELK Layout & Graph Capping:** Keeps large repository graphs responsive by running layout inside a Web Worker and capping visible nodes/edges with Directory -> File -> Symbol drill-down.
- **Isolated In-Memory Diff Overlay:** Delivers an interactive code-improvement review loop (CodeMirror 6 + SHA-256 approval + `.patch` download) without ever risking unapproved writes to GitHub or arbitrary code execution.

---

## 12. Testing and Verification

Full details are recorded in [`docs/TESTING_REPORT.md`](TESTING_REPORT.md):

- **Vitest (`npm test`):** **6 / 6 test files passed, 33 / 33 tests passed** covering URL/SSRF validation, secret redaction, TS/Java/edge-case AST parsing, multigraph/Tarjan SCC/impact/flows, 16 static rules, AI claim validator & Gemini error classification, and full Supertest + `mongodb-memory-server` API/auth/PDF/diff integration workflows.
- **Playwright E2E (`npm run test:e2e`):** **2 / 2 specs passed** verifying landing page and redesigned 14-section Report independent scrolling, section switching, inline code evidence, mobile drawer, and zero horizontal overflow across `1440px`, `1280px`, `768px`, `390px`, and `360px`.
- **Static Quality Gates:** `npm run typecheck`, `npm run lint` (0 errors/warnings), `npm run format:check`, `npm run build`, and `npm audit --omit=dev` (0 vulnerabilities) all passed on `2026-12-28`.
- **Live Render Production Verification (`2026-12-28`):** Confirmed `/health` `200`, `/ready` `200` (`database: "connected"`), `/api/v1/auth/config` (`googleConfigured: true`), `/api/v1/ai/health` (`provider: "gemini"`, `model: "gemini-2.5-flash"`, `available: true`), live Gemini-powered `expressjs/cors` analysis (`AI Completed`, 8 engineering + 4 product feature recommendations), and `119,202`-byte 14-section PDF export.

---

## 13. Code0 Usage

Project-specific workflow examples showing how Frigga Code0 features (**AI Chat**, **Feature Mapping**, **Code Graph**, **Plans & Tasks**, and **Git Tree**) map onto CodeAtlas AI's four core engineering areas are documented in [`docs/CODE0_USAGE.md`](CODE0_USAGE.md). The document clearly separates verified CodeAtlas AI commits, source files, and test outcomes from workflow examples without claiming unrecorded historical Code0 interactions.

---

## 14. Challenges and Solutions

1. **Production Gemini Showing `AI: UNAVAILABLE`:** Diagnosed via live `/api/v1/ai/health` probing and backend tracing. Fixed missing-key diagnostic swallowing in `worker.ts`, legacy `gemini-3.8-flash` fallback, Zod v4 JSON schema meta-keyword incompatibility with Gemini, Gemini 2.5 thinking-token truncation (`thinkingBudget: 0`), passive health checks, and stale `aiStatus: 'unavailable'` cache reuse in `analysisRoutes.ts`. Verified live on Render (`available: true`, `AI Completed`).
2. **Sparse Flowchart & Relations Views on Multi-Language Repos:** Upgraded `TypeScriptParser`, `JavaParser`, added `KotlinParser`, and ensured directory/file inventory graphs populate even when AST parsers skip unsupported files.
3. **Crowded Single-Scroll Report & Mobile Overlap:** Redesigned Report into 14 focused one-at-a-time sections with independent desktop scrolling (`WorkspaceLayout` viewport lock + `overflow-y: auto` panes), added a mobile `Sections` drawer, and fixed `HistorySidebar` to auto-collapse below `1024px`.
4. **Google OAuth & CSRF on Single-Origin Render:** Served `googleClientId` dynamically via `/api/v1/auth/config` instead of relying on Docker build-time `VITE_*` args, and normalized `APP_ORIGIN` / `RENDER_EXTERNAL_URL` for strict CSRF origin matching.

---

## 15. Current Limitations

- Static analysis only—untrusted repository code is never built or executed, and unit tests in analyzed repos are not run (`ENABLE_TEST_SANDBOX=false`).
- Full AST symbol/call/flow extraction covers JavaScript, TypeScript, Java, and Kotlin; other languages receive directory/file inventory and manifest detection only.
- Dynamic imports, reflection, and runtime dependency injection cannot be resolved statically and are tracked as `unresolvedCalls`.
- Public GitHub repositories only (no private repository OAuth repo scope or automated PR creation).
- Render Free tier sleeps after 15 minutes of inactivity (~60 s cold start) and runs on 0.1 CPU / 512 MB RAM, causing uncached 4-stage Gemini analyses to take ~30–70 seconds.
- Playwright E2E tests and Vitest coverage thresholds are not yet integrated into `.github/workflows/ci.yml`.

---

## 16. Future Improvements

- Add Tree-sitter WASM parsers for Python, Go, and Rust.
- Add dedicated `KotlinParser` test fixtures, React component unit tests, and automated Playwright E2E + coverage gates in GitHub Actions CI.
- Support optional isolated ephemeral container sandboxes (`ENABLE_TEST_SANDBOX=true`) to execute unit tests on applied patches (`Tested` / `Verified` states).
- Add GitHub App integration for private repositories and opt-in draft Pull Request creation for approved patches.
- Extract the in-process analysis worker into a dedicated Render background worker service for horizontal scaling.

---

## 17. Repository and Deployment Links

- **GitHub Repository:** https://github.com/nvsaigokul-sudo/CodeAtlas-AI
- **Live Production Application:** https://codeatlas-ai-j76j.onrender.com
- **Testing Report:** [`docs/TESTING_REPORT.md`](TESTING_REPORT.md)
- **Code0 Usage Log:** [`docs/CODE0_USAGE.md`](CODE0_USAGE.md)
- **Architecture & API Docs:** [`docs/architecture.md`](architecture.md) · [`docs/api.md`](api.md) · [`docs/setup.md`](setup.md) · [`docs/deployment.md`](deployment.md) · [`docs/performance.md`](performance.md)
