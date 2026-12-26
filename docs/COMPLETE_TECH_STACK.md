# CodeAtlas AI — Complete Technology Stack & Dependency Audit

> **Audit Scope:** Every version listed below is the **exact installed version** verified from `node_modules/<package>/package.json` (and host binaries `node v24.17.0`, `npm 11.13.0`, `Docker 29.7.2`) as of 26 December 2026. Packages installed in `package.json` that are not currently imported in source code are explicitly flagged as **Installed — Unused** rather than misrepresented as active features.

---

## 1. Complete Technology Stack (Categories A–I)

### A. Frontend (`apps/web`)

| Subcategory                         | Technology                                                                                                                          | Installed Version                                 | Where Used                                                       | Why Used & Functionality Provided                                                                                                                                                                                 | Interacts With                                                             | Source / Config Files                                                                            |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| **Core Framework**                  | React & React DOM                                                                                                                   | `19.3.1`                                          | Entire SPA UI                                                    | Component rendering, concurrent transitions, `React.lazy` code splitting, `React.memo` graph nodes                                                                                                                | React Router, TanStack Query, Zustand, XYFlow, Motion                      | `apps/web/src/main.tsx`, `apps/web/src/app/App.tsx`                                              |
| **Language**                        | TypeScript                                                                                                                          | `6.0.3`                                           | All `.ts`/`.tsx` files                                           | Strict type safety (`strict: true`, `noUncheckedIndexedAccess: true`) shared with `@codeatlas/shared`                                                                                                             | Vite, ESLint, `@codeatlas/shared`                                          | `apps/web/tsconfig.json`, `tsconfig.base.json`                                                   |
| **Build Tool & Dev Server**         | Vite + `@vitejs/plugin-react`                                                                                                       | `8.4.6` / `5.2.0`                                 | Frontend build & dev server                                      | Rolldown-powered builds (2.08s), route/vendor manual chunking, dev proxy (`/api`, `/health`, `/ready` -> `:4000`)                                                                                                 | Express API (dev proxy), Tailwind Vite plugin, `elkjs` worker URL bundling | `apps/web/vite.config.ts`, `apps/web/index.html`                                                 |
| **Styling & CSS**                   | Tailwind CSS + `@tailwindcss/vite`                                                                                                  | `4.3.5` / `4.3.5`                                 | `index.css` & all TSX views                                      | CSS-first `@theme` design tokens (`#0B1020`, `#121829`, `#4F8CFF`, `#2DD4BF`, severity colors), responsive utilities (360/768/1440px), tiny CSS bundle (`12.78 kB` gzip)                                          | Vite, `tailwind-merge`, `clsx`, `cva`                                      | `apps/web/src/index.css`, `apps/web/vite.config.ts`                                              |
| **Typography**                      | `@fontsource-variable/inter` & `@fontsource-variable/jetbrains-mono`                                                                | `6.0.0` / `6.0.0`                                 | `apps/web/src/index.css`                                         | Self-hosted variable WOFF2 fonts (UI sans + code mono); zero external font CDN calls under strict CSP                                                                                                             | Vite asset pipeline, Helmet CSP                                            | `apps/web/src/index.css`                                                                         |
| **UI Component Primitives**         | shadcn/ui pattern + `@radix-ui/react-dialog`, `@radix-ui/react-slot`, `class-variance-authority`, `clsx`, `tailwind-merge`          | `1.3.7` / `1.5.5` / `0.7.1` / `2.1.1` / `3.7.3`   | `components/ui/`, `EvidenceDialog.tsx`, `WorkspaceLayout.tsx`    | Accessible modals (focus trap, Escape close, ARIA title/description) for Evidence viewer and `Ctrl+K` command menu; polymorphic `Button` variants (`primary`, `secondary`, `ghost`, `danger`)                     | Tailwind CSS, React Router (`asChild`)                                     | `apps/web/components.json`, `apps/web/src/components/ui/button.tsx`, `apps/web/src/lib/utils.ts` |
| **Icons**                           | Lucide (`lucide-react`)                                                                                                             | `1.96.0`                                          | All pages & tabs                                                 | Tree-shakable inline SVG icons paired with text labels (`Detected`, `Inferred`, `AI interpretation`, `Unknown`, severity badges) so meaning never relies on color alone                                           | React components                                                           | `apps/web/src/components/shared/EvidenceBadge.tsx`                                               |
| **Animations & Transitions**        | Motion (`motion/react`) + CSS `@keyframes`                                                                                          | `15.0.3`                                          | `App.tsx`, `LandingPage.tsx`, `WorkspaceLayout.tsx`, `index.css` | Restrained landing entrance (`opacity` + `8px` translate, 300ms), tab fade (150ms), `<MotionConfig reducedMotion="user">`, CSS background drift paused on hidden tab, selected-path SVG dash animation            | OS `prefers-reduced-motion`, React Flow edge classes                       | `apps/web/src/app/App.tsx`, `apps/web/src/index.css`                                             |
| **Routing & Deep Links**            | React Router DOM                                                                                                                    | `7.18.8`                                          | `App.tsx` & all views                                            | Nested SPA routes (`/`, `/login`, `/register`, `/verify-email`, `/forgot-password`, `/reset-password`, `/settings`, `/a/:analysisId/{report,flow,relations,improvements}`) + `?node=` and `?finding=` cross-links | `WorkspaceLayout` (`Outlet`), Express SPA fallback                         | `apps/web/src/app/App.tsx`, `apps/web/src/features/workspace/WorkspaceLayout.tsx`                |
| **Server State & Caching**          | TanStack Query (`@tanstack/react-query`)                                                                                            | `5.108.10`                                        | All workspace features & History                                 | Caches analysis/report/flow/relation/recommendation queries (60s `staleTime`), 3s polling fallback while jobs run, retry on `NOT_READY`, cache invalidation on SSE `complete` & mutations                         | `apiRequest()`, SSE in `WorkspaceLayout`                                   | `apps/web/src/app/App.tsx`, `apps/web/src/features/*`                                            |
| **Client UI State**                 | Zustand                                                                                                                             | `5.1.1`                                           | Global workspace store                                           | Lightweight selector store for `session`, `sidebarOpen`, `commandOpen` (`Ctrl+K`), and `activeEvidence` dialog without global re-renders                                                                          | `App.tsx`, `HistorySidebar`, `EvidenceDialog`, `WorkspaceLayout`           | `apps/web/src/lib/store.ts`                                                                      |
| **API Communication**               | Native `fetch` + `EventSource` wrapper                                                                                              | Browser standard                                  | `apps/web/src/lib/api.ts`, `WorkspaceLayout.tsx`                 | Cookie-authenticated (`credentials: 'include'`) REST client with automatic CSRF/guest bootstrap (`GET /sessions/current` -> `POST /sessions/guest`) and live SSE subscription                                     | Express `/api/v1/*`, CSRF middleware                                       | `apps/web/src/lib/api.ts`                                                                        |
| **Forms & Validation**              | Controlled React forms + `@codeatlas/shared` `parseGitHubRepoUrl` + HTML5 constraints                                               | Workspace package                                 | `LandingPage.tsx`, `AuthPages.tsx`                               | Instant client-side GitHub URL rejection, password length (10–128) & match checks, inline `role="alert"` messages                                                                                                 | `@codeatlas/shared`, Express Zod validation                                | `apps/web/src/features/landing/LandingPage.tsx`, `apps/web/src/features/auth/AuthPages.tsx`      |
| **Graph & Flowchart Visualization** | `@xyflow/react` + `elkjs` (Web Worker)                                                                                              | `13.1.0` / `0.12.2`                               | `RelationsTab.tsx`, `FlowchartTab.tsx`, `elkLayout.ts`           | Interactive zoom/pan canvas, memoized dark-theme custom nodes, `onlyRenderVisibleElements`, off-main-thread ELK layered layout with coordinate cache                                                              | `/analyses/:id/relations`, `/analyses/:id/flows/:flowId`                   | `apps/web/src/lib/elkLayout.ts`, `RelationsTab.tsx`, `FlowchartTab.tsx`                          |
| **Code & Diff Viewer**              | CodeMirror 6 (`@codemirror/merge`, `@codemirror/view`, `@codemirror/state`, `@codemirror/lang-javascript`, `@codemirror/lang-java`) | `6.13.0` / `6.44.5` / `6.7.6` / `6.2.5` / `6.0.3` | `ImprovementsTab.tsx`                                            | Lightweight syntax-highlighted side-by-side `MergeView` (read-only dark theme) for inspecting proposed before/after diffs                                                                                         | `/recommendations/:id`, `/code-changes/:id`                                | `apps/web/src/features/improvements/ImprovementsTab.tsx`                                         |
| **Charts & Data Visualization**     | Recharts                                                                                                                            | `3.11.3`                                          | `ReportTab.tsx`                                                  | Responsive SVG bar charts for Findings by Severity and Language Distribution, each paired with an accessible HTML data table                                                                                      | `/analyses/:id/report`                                                     | `apps/web/src/features/report/ReportTab.tsx`                                                     |
| **PDF Download**                    | Native anchor download (`GET /api/v1/analyses/:id/report.pdf`)                                                                      | Browser standard                                  | `ReportTab.tsx`                                                  | Streams server-generated `pdfmake` PDF (no heavy client PDF preview bundle needed)                                                                                                                                | Express `pdfGenerator.ts`                                                  | `apps/web/src/features/report/ReportTab.tsx`                                                     |
| **Authentication UI**               | Custom forms + Google Identity Services (`gsi/client` script)                                                                       | External GIS script                               | `AuthPages.tsx`                                                  | Email/password login/register/verify/forgot/reset/settings + official Google Sign-In button when `VITE_GOOGLE_CLIENT_ID` is set                                                                                   | `authRoutes.ts`, `google.ts`, Helmet CSP                                   | `apps/web/src/features/auth/AuthPages.tsx`                                                       |
| **Responsive & Performance**        | Tailwind breakpoints (`sm`/`md`/`lg`/`xl`) + `React.lazy` + `manualChunks`                                                          | Built-in                                          | `App.tsx`, `vite.config.ts`, all views                           | Mobile <768px defaults Relations to Table and Flowchart to Outline; collapsible drawer sidebar; Landing JS kept at **187.04 kB gzip**                                                                             | Vite bundler                                                               | `apps/web/src/app/App.tsx`, `apps/web/vite.config.ts`                                            |

---

### B. Backend (`apps/api`)

| Subcategory                   | Technology                                                        | Installed Version   | Where Used                                             | Why Used & Functionality Provided                                                                                                                                                                      | Interacts With                                                      | Source / Config Files                                                            |
| ----------------------------- | ----------------------------------------------------------------- | ------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| **Runtime**                   | Node.js LTS (ESM)                                                 | `v24.17.0`          | API server, worker, CLI scripts                        | Native `fetch`, `node:crypto`, `node:stream`, ESM (`"type": "module"`), stable LTS                                                                                                                     | Express, Mongoose, `ts-morph`, `web-tree-sitter`                    | `package.json`, `Dockerfile`                                                     |
| **Language**                  | TypeScript                                                        | `6.0.3`             | `apps/api/src`, `packages/*`                           | Strict end-to-end typing; pinned `<6.1.0` for `ts-morph` & `typescript-eslint`                                                                                                                         | `tsconfig.base.json`, `tsx`                                         | `apps/api/tsconfig.json`                                                         |
| **Server Framework**          | Express                                                           | `5.3.0`             | `app.ts`, `index.ts`, `routes/*`                       | REST API (`/api/v1/*`), SSE streaming, native async error forwarding, static SPA serving (`apps/web/dist`)                                                                                             | Helmet, cookie-parser, routers, errorHandler                        | `apps/api/src/app.ts`, `apps/api/src/index.ts`                                   |
| **Security Headers**          | Helmet                                                            | `9.0.0`             | `middleware/security.ts`                               | Sets strict CSP (self + Google GIS), HSTS, `frame-ancestors 'none'`, `Referrer-Policy`, `COOP: same-origin-allow-popups`                                                                               | Express app, browser security                                       | `apps/api/src/middleware/security.ts`                                            |
| **Cookie Parsing**            | `cookie-parser`                                                   | `1.4.7`             | `app.ts`, `middleware/session.ts`                      | Parses `__Host-sid` (prod) / `sid` (dev HTTP) `HttpOnly` session cookies                                                                                                                               | `loadSessionMiddleware`                                             | `apps/api/src/app.ts`, `apps/api/src/middleware/session.ts`                      |
| **Password Hashing**          | `argon2`                                                          | `0.45.3`            | `auth/password.ts`                                     | Memory-hard Argon2id (`19456` KiB, 2 iterations, parallelism 1)                                                                                                                                        | `authRoutes.ts`, `UserModel`                                        | `apps/api/src/auth/password.ts`                                                  |
| **Session & CSRF Tokens**     | Node `node:crypto`                                                | Built-in            | `auth/tokens.ts`, `middleware/session.ts`              | 256-bit random tokens, SHA-256 hashing (no raw tokens stored in DB), constant-time `timingSafeEqual` CSRF check. _(Note: Stateful MongoDB sessions are used—**no JWTs** are issued for app sessions.)_ | `SessionModel`, `AuthTokenModel`                                    | `apps/api/src/auth/tokens.ts`, `apps/api/src/middleware/session.ts`              |
| **Google OAuth**              | `google-auth-library`                                             | `11.4.1`            | `auth/google.ts`                                       | Server-side Google Identity Services ID token verification (`signature`, `aud`, `iss`, `exp`, `nonce`, `email_verified`)                                                                               | `authRoutes.ts` (`/auth/google`, `/auth/google/link`, `DELETE /me`) | `apps/api/src/auth/google.ts`                                                    |
| **Input & Env Validation**    | Zod + `dotenv`                                                    | `4.6.7` / `16.6.1`  | `config/env.ts`, `routes/*`, `packages/shared`         | Fail-fast startup env validation and `.strict()` API request body validation                                                                                                                           | Express routes, `errorHandlerMiddleware`                            | `apps/api/src/config/env.ts`, `packages/shared/src/schemas.ts`                   |
| **Logging**                   | Pino                                                              | `10.4.0`            | `config/logger.ts`                                     | Structured JSON logging with automatic redaction of cookies, auth headers, CSRF headers, passwords, tokens, and secrets                                                                                | API startup, error handler, job queue                               | `apps/api/src/config/logger.ts`                                                  |
| **Rate Limiting & Quotas**    | Custom sliding-window `Map` middleware + MongoDB `JobsUsageModel` | Custom + Mongoose   | `middleware/rateLimit.ts`, `routes/analysisRoutes.ts`  | 15-min API/auth and 1-hr PDF in-memory limiters; persistent daily analysis quotas in MongoDB (`3/day` guest/unverified, `10/day` verified)                                                             | Express routers, `JobsUsageModel`                                   | `apps/api/src/middleware/rateLimit.ts`, `apps/api/src/routes/analysisRoutes.ts`  |
| **Background Jobs & SSE**     | MongoDB lease queue + Node `EventEmitter`                         | Built-in + Mongoose | `jobs/queue.ts`, `jobs/worker.ts`, `analysisRoutes.ts` | Atomic `findOneAndUpdate` job claiming, 60s lease, 15s heartbeat, 3 retries with 10s/60s/300s backoff, SSE stage streaming + DB snapshot replay                                                        | `AnalysisModel`, `@codeatlas/*` pipeline, frontend `EventSource`    | `apps/api/src/jobs/queue.ts`, `apps/api/src/jobs/worker.ts`                      |
| **Archive & Diff Processing** | `tar` + `diff`                                                    | `8.2.1` / `10.0.1`  | `github/extractor.ts`, `services/codeChangeService.ts` | Streaming `.tar.gz` extraction with anti-traversal/symlink/size guards; unified diff generation (`createTwoFilesPatch`) and clean-apply verification (`applyPatch`)                                    | `worker.ts`, `improvementRoutes.ts`                                 | `apps/api/src/github/extractor.ts`, `apps/api/src/services/codeChangeService.ts` |
| **PDF Generation**            | `pdfmake`                                                         | `0.3.16`            | `report/pdfGenerator.ts`                               | Server-side vector PDF with Cover, TOC + page numbers, headers/footers, repeating table headers, inline SVG charts, redacted secrets (no headless browser)                                             | `analysisRoutes.ts` (`/analyses/:id/report.pdf`)                    | `apps/api/src/report/pdfGenerator.ts`                                            |
| **Email Delivery**            | Native `fetch` HTTPS adapters (Resend / Brevo / Dev Console)      | Built-in            | `email/provider.ts`                                    | Sends email verification (24h) and password reset (30m) links over HTTPS (works on Render Free where SMTP is blocked)                                                                                  | `authRoutes.ts`                                                     | `apps/api/src/email/provider.ts`                                                 |

---

### C. Database (`MongoDB` + `Mongoose 9.13.6`)

- **Database Technology:** MongoDB (MongoDB Atlas in production/cloud; `mongodb-memory-server@12.1.0` in automated tests; `mongo:7` in local `docker-compose.yml`).
- **ODM:** `mongoose@9.13.6` with `strict: 'throw'` on every schema, `mongoose.set('sanitizeFilter', true)` globally in `app.ts` (with `mongoose.trusted(...)` around server-authored `$in`/`$lte`/`$gt`/`$ne`/`$or` operators), `maxPoolSize: 20`, and `serverSelectionTimeoutMS: 10_000`.
- **All 15 Collections (`apps/api/src/models/index.ts`):** `users`, `sessions`, `authtokens`, `repositories`, `analyses`, `analysishistories`, `searchhistories`, `filerelations`, `executionflows`, `evidences`, `findings`, `reports`, `recommendations`, `codechanges`, `jobsusages`.
- **Connection & Index Sync:** `apps/api/src/index.ts` connects via `process.env.MONGODB_URI` (validated by Zod in `config/env.ts`) and calls `ensureAllIndexes()` on startup (also runnable standalone via `npm run db:indexes` -> `apps/api/src/scripts/createIndexes.ts`).
- **Guest Expiry & Ownership:** Every analysis-derived document stores `analysisId` and `expiresAt` (`Date` = session expiry for guests, `null` for signed-in users). MongoDB TTL indexes (`expireAfterSeconds: 0`) reclaim expired records asynchronously, while `loadSessionMiddleware` and `requireAnalysisOwnership` enforce `expiresAt > Date.now()` synchronously on every request.
- **CRUD & Batching:** Worker writes graph relations, flows, evidence, findings, and recommendations in 500-document `insertMany` batches (`insertInBatches`). Deletions (`DELETE /history/:id`, `DELETE /sessions/guest`, `DELETE /me`) call `deleteAnalysisCascade()` to remove all derived collections while leaving shared `repositories` metadata intact.

---

### D. AI Integration (`packages/ai`)

- **SDK & Config:** `@google/genai@3.12.0` (`GoogleGenAI`) behind the `AiProvider` interface (`packages/ai/src/types.ts`). Configured via `AI_PROVIDER` (`gemini` | `null` | `fake` [blocked in prod]), `AI_API_KEY`, `AI_MODEL` (default `gemini-3.8-flash`), and `AI_MAX_RPM` (default `10`).
- **Active Call Sites:**
  1. `apps/api/src/jobs/worker.ts`: Calls `executive_summary` (`ExecutiveSummaryAiSchema`) and `final_assessment` (`FinalAssessmentAiSchema`).
  2. `apps/api/src/services/codeChangeService.ts`: Calls `diff_proposal` (`DiffProposalAiSchema`) on user request, falling back to deterministic patch builders if AI is off or its diff fails `applyPatch()`.
- **Grounding & Anti-Hallucination (`packages/ai/src/validator.ts`, `prompts.ts`):**
  - Wraps all input JSON in `<UNTRUSTED_REPOSITORY_DATA>` tags, redacts secrets via `redactSecrets()`, and caps input at 80,000 chars.
  - Converts Zod schemas via `z.toJSONSchema()` for Gemini `responseJsonSchema` + parses with Zod (1 repair retry).
  - `validateClaims()` drops any claim with empty/unknown `evidenceIds`, nonexistent file paths, out-of-range line numbers, or forbidden runtime/security claims, strips URLs, and records `droppedAiClaims`.
- **Operation Without an AI Key:** Fully operational with `AI_PROVIDER=null` (`NullProvider`). Report Sections 2–6, charts, Flowchart, Relations, all 16 rules, deterministic recommendations, deterministic diffs, and PDF export all run 100% deterministically, while AI sections honestly display _AI explanation unavailable_.

---

### E. Code Intelligence & Static Analysis (`packages/analyzer`, `packages/graph`, `packages/rules`)

- **GitHub Ingestion (`apps/api/src/github/client.ts`, `extractor.ts`):** Strict URL validation -> `api.github.com` metadata + pinned commit SHA -> `codeload.github.com` `.tar.gz` download (25 MB default cap) -> safe streaming extraction via `tar@8` into `os.tmpdir()` (cleaned up in `finally`).
- **Supported AST Languages:**
  - **JavaScript & TypeScript** (`.js`, `.jsx`, `.mjs`, `.cjs`, `.ts`, `.tsx`, `.mts`, `.cts`) via `ts-morph@29.1.1` on TypeScript `6.0.3`.
  - **Java** (`.java`) via `web-tree-sitter@0.27.3` + `@vscode/tree-sitter-wasm@0.3.1` (`tree-sitter-java.wasm`).
  - Other languages receive file/language inventory counts only.
- **Extractions:** Discovery exclusions (`.git`, `node_modules`, `dist`, `build`, `target`, minified, sourcemaps, binaries, generated markers, symlinks, files >300 KB, cap 600 files), frameworks & exact dependencies (`package.json`, `package-lock.json`, `pom.xml`, `build.gradle*`), classes/interfaces/functions/methods/models, relative & Java imports, Express mounts/routes, React Router `<Route>`, Spring `@RestController`/`@*Mapping`, `fetch`/`axios`, Mongoose/JPA ops, cyclomatic complexity, empty catches, `eval`/`exec`/SQL concat, wildcard CORS, and TODO/FIXME/stubs.
- **Fact vs. Inference Distinction:** Direct source/AST hits are labelled `Detected` (`confirmed`); static call/flow resolutions carry `confidence: 'high' | 'medium' | 'low'` and are labelled `Inferred` (Flows carry a permanent _Statically inferred. Not runtime verified._ banner); model prose is labelled `AI interpretation`; missing/ambiguous data is labelled `Unknown` or counted in `unresolvedCalls`.

---

### F. Graphs & Visualizations (`@xyflow/react`, `elkjs`, `Recharts`)

- **`@xyflow/react@13.1.0`:** Renders both `RelationsTab` (with memoized `RelationCustomNode`) and `FlowchartTab` (with memoized `FlowCustomNode`), supporting zoom, pan, `Controls`, `Background`, `fitView`, `onlyRenderVisibleElements`, node selection, and neighbor/path edge highlighting.
- **`elkjs@0.12.2`:** Loaded via lean `elkjs/lib/elk-api.js` delegating layered graph computation to `elkjs/lib/elk-worker.min.js` inside a browser Web Worker (`apps/web/src/lib/elkLayout.ts`), with in-memory coordinate caching and a deterministic grid fallback.
- **Server Cap & Node-to-Evidence Connection:** `aggregateGraphView()` caps graph payloads at 300 nodes / 600 edges. Clicking any node loads `GET /api/v1/analyses/:id/nodes/:key`, displaying incoming/outgoing edges, related findings, reverse **Impact View** (`/impact?depth=3`), and a direct pinned-SHA **View on GitHub** permalink (`#Lstart-Lend`).

---

### G. Authentication & User Management (`apps/api/src/auth/`, `routes/authRoutes.ts`, `middleware/session.ts`)

- **Flows Implemented:** Guest bootstrap (`POST /sessions/guest`), guest deletion (`DELETE /sessions/guest`), registration with anti-enumeration `202` (`POST /auth/register`), 24h single-use email verification (`POST /auth/verify-email`, `/resend`), Argon2id login with Remember Me 30d/24h & session rotation (`POST /auth/login`), logout (`POST /auth/logout`), Google GIS OAuth with account-link conflict protection (`POST /auth/google`, `/auth/google/link`), 30m password reset revoking all sessions (`POST /auth/password/forgot`, `/reset`), profile read/rename/verified cascade delete (`GET/PATCH/DELETE /me`), guest-to-user analysis transfer (`transferGuestAnalysesToUser`), and user history CRUD (`/history`).
- **Route Protection:** `requireSession` (guest or user), `requireUser` (authenticated user only), and `requireAnalysisOwnership` (centralized owner + `expiresAt` check returning `404` for unauthorized IDs).

---

### H. DevOps & Deployment

- **Monorepo:** npm workspaces (`packages/*`, `apps/*`) with TypeScript composite project references (`tsconfig.base.json`) and committed `package-lock.json`.
- **Docker:** Multi-stage `Dockerfile` (`node:24-slim` builder -> non-root `USER node` runner on `0.0.0.0:$PORT`, default `10000`, native Node `HEALTHCHECK` on `/health`), `.dockerignore`, and local `docker-compose.yml` (`mongo:7` + `codeatlas`).
- **Render:** `render.yaml` Blueprint (`runtime: docker`, `dockerfilePath: ./Dockerfile`, `healthCheckPath: /health`, `autoDeploy: true`).
- **CI/CD:** `.github/workflows/ci.yml` runs on push/PR to `main` on `ubuntu-latest` Node 24 (`npm ci`, `typecheck`, `lint`, `format:check`, `build`, `test`).

---

### I. Testing & Code Quality

- **Unit & Integration Tests:** `vitest@5.1.2` + `@vitest/coverage-v8@5.1.2` + `supertest@7.3.2` + `mongodb-memory-server@12.1.0` — **24/24 tests passing**, **83.61% line coverage** across `analyzer`, `graph`, `rules`, `ai`.
- **End-to-End Tests:** `@playwright/test@1.66.1` configured (`playwright.config.ts`, `tests/e2e/core.spec.ts`, `tests/e2e/run-demo-server.ts`) — authored, **not yet executed**.
- **Frontend Component Tests:** `@testing-library/react@16.3.3`, `@testing-library/jest-dom@6.9.1`, `jsdom@26.1.0` are installed in `apps/web/package.json` — **0 `.test.tsx` files written yet**.
- **Accessibility:** Static lint via `eslint-plugin-jsx-a11y@6.10.2` (0 errors); runtime `@axe-core/playwright` not yet installed/executed.
- **Linting & Formatting:** `eslint@9.39.5` flat config (`eslint.config.mjs`) + `typescript-eslint@8.77.0` + `eslint-plugin-react-hooks@7.1.1` + `eslint-config-prettier@10.2.0` + `prettier@3.10.3`.

---

## 4. Complete Dependency Inventory (Verified Across All 8 `package.json` Files)

### 4.1 Frontend Runtime Dependencies (`apps/web/package.json`)

| Package                               |  Installed | Status                     | Exact Role in Project                                                                                 |
| ------------------------------------- | ---------: | -------------------------- | ----------------------------------------------------------------------------------------------------- |
| `react`                               |   `19.3.1` | **Used**                   | Core UI framework across all SPA views                                                                |
| `react-dom`                           |   `19.3.1` | **Used**                   | DOM root mount (`apps/web/src/main.tsx`)                                                              |
| `react-router-dom`                    |   `7.18.8` | **Used**                   | Client-side routing, `NavLink`, `Outlet`, `useSearchParams`                                           |
| `@tanstack/react-query`               | `5.108.10` | **Used**                   | Server data fetching, caching, polling, mutations                                                     |
| `zustand`                             |    `5.1.1` | **Used**                   | Client workspace state store (`apps/web/src/lib/store.ts`)                                            |
| `motion`                              |   `15.0.3` | **Used**                   | `MotionConfig` (`reducedMotion="user"`) and subtle entrance/tab animations                            |
| `lucide-react`                        |   `1.96.0` | **Used**                   | All UI, evidence, and severity icons                                                                  |
| `@xyflow/react`                       |   `13.1.0` | **Used**                   | Interactive Relations and Flowchart canvas                                                            |
| `elkjs`                               |   `0.12.2` | **Used**                   | Web Worker layered graph layout (`apps/web/src/lib/elkLayout.ts`)                                     |
| `recharts`                            |   `3.11.3` | **Used**                   | Report severity and language bar charts (`ReportTab.tsx`)                                             |
| `@codemirror/merge`                   |   `6.13.0` | **Used**                   | Side-by-side `MergeView` diff viewer (`ImprovementsTab.tsx`)                                          |
| `@codemirror/view`                    |   `6.44.5` | **Used**                   | CodeMirror dark theme styling (`ImprovementsTab.tsx`)                                                 |
| `@codemirror/state`                   |    `6.7.6` | **Used**                   | `EditorState.readOnly` extension (`ImprovementsTab.tsx`)                                              |
| `@codemirror/lang-javascript`         |    `6.2.5` | **Used**                   | JS/TS/JSX syntax highlighting in diff viewer                                                          |
| `@codemirror/lang-java`               |    `6.0.3` | **Used**                   | Java syntax highlighting in diff viewer                                                               |
| `codemirror`                          |    `6.0.2` | **Bundler chunk ref only** | Referenced in `vite.config.ts` `manualChunks`; TSX imports granular `@codemirror/*` packages directly |
| `@fontsource-variable/inter`          |    `6.0.0` | **Used**                   | Self-hosted Inter variable font (`index.css`)                                                         |
| `@fontsource-variable/jetbrains-mono` |    `6.0.0` | **Used**                   | Self-hosted JetBrains Mono variable font (`index.css`)                                                |
| `@radix-ui/react-dialog`              |    `1.3.7` | **Used**                   | Evidence modal (`EvidenceDialog.tsx`) and `Ctrl+K` command dialog (`WorkspaceLayout.tsx`)             |
| `@radix-ui/react-slot`                |    `1.5.5` | **Used**                   | `asChild` composition in `Button` (`components/ui/button.tsx`)                                        |
| `class-variance-authority`            |    `0.7.1` | **Used**                   | Typed `buttonVariants` (`components/ui/button.tsx`)                                                   |
| `clsx`                                |    `2.1.1` | **Used**                   | Conditional class joining (`lib/utils.ts`)                                                            |
| `tailwind-merge`                      |    `3.7.3` | **Used**                   | Tailwind class deduplication (`lib/utils.ts`)                                                         |
| `@radix-ui/react-dropdown-menu`       |    `2.3.2` | **Installed — Unused**     | 0 imports in `apps/web/src` (tree-shaken out of bundle)                                               |
| `@radix-ui/react-scroll-area`         |    `1.4.6` | **Installed — Unused**     | 0 imports in `apps/web/src`                                                                           |
| `@radix-ui/react-select`              |    `2.5.2` | **Installed — Unused**     | 0 imports (filters currently use accessible native `<select>`)                                        |
| `@radix-ui/react-separator`           |    `1.2.5` | **Installed — Unused**     | 0 imports                                                                                             |
| `@radix-ui/react-tabs`                |    `1.2.7` | **Installed — Unused**     | 0 imports (workspace tabs use React Router `<NavLink>`)                                               |
| `@radix-ui/react-tooltip`             |    `1.5.2` | **Installed — Unused**     | 0 imports                                                                                             |

### 4.2 Backend Runtime Dependencies (`apps/api/package.json`)

| Package               | Installed | Status                 | Exact Role in Project                                                                   |
| --------------------- | --------: | ---------------------- | --------------------------------------------------------------------------------------- |
| `express`             |   `5.3.0` | **Used**               | HTTP REST/SSE server and single-origin static SPA host                                  |
| `mongoose`            |  `9.13.6` | **Used**               | MongoDB ODM for all 15 schemas, indexes, TTLs, and `sanitizeFilter`                     |
| `zod`                 |   `4.6.7` | **Used**               | Env validation (`config/env.ts`) and error handling (`errorHandler.ts`)                 |
| `argon2`              |  `0.45.3` | **Used**               | Argon2id password hashing and verification (`auth/password.ts`)                         |
| `google-auth-library` |  `11.4.1` | **Used**               | Google Identity Services ID token verification (`auth/google.ts`)                       |
| `helmet`              |   `9.0.0` | **Used**               | CSP, HSTS, frame-ancestors, COOP headers (`middleware/security.ts`)                     |
| `pino`                |  `10.4.0` | **Used**               | Structured JSON logging with secret redaction (`config/logger.ts`)                      |
| `cookie-parser`       |   `1.4.7` | **Used**               | Parses session cookies (`app.ts`)                                                       |
| `dotenv`              |  `16.6.1` | **Used**               | Loads `.env` in local development (`config/env.ts`)                                     |
| `pdfmake`             |  `0.3.16` | **Used**               | Server-side vector PDF report generation (`report/pdfGenerator.ts`)                     |
| `tar`                 |   `8.2.1` | **Used**               | Safe streaming `.tar.gz` extraction (`github/extractor.ts`) + fixture tarballs in tests |
| `diff`                |  `10.0.1` | **Used**               | Unified patch generation & clean-apply check (`services/codeChangeService.ts`)          |
| `yauzl`               |   `3.4.0` | **Installed — Unused** | 0 imports (GitHub archive endpoint streams `.tar.gz` via `tar`, not `.zip`)             |

### 4.3 Shared & Core Package Dependencies (`packages/*/package.json`)

| Workspace             | Package                                                   | Installed | Status   | Exact Role                                                                 |
| --------------------- | --------------------------------------------------------- | --------: | -------- | -------------------------------------------------------------------------- |
| `@codeatlas/shared`   | `zod`                                                     |   `4.6.7` | **Used** | Shared API/domain schemas & `ClaimSchema`                                  |
| `@codeatlas/analyzer` | `ts-morph`                                                |  `29.1.1` | **Used** | JS/TS/JSX/TSX AST parsing (`typescriptParser.ts`)                          |
| `@codeatlas/analyzer` | `web-tree-sitter`                                         |  `0.27.3` | **Used** | WebAssembly Tree-sitter runtime (`javaParser.ts`)                          |
| `@codeatlas/analyzer` | `@vscode/tree-sitter-wasm`                                |   `0.3.1` | **Used** | Prebuilt `tree-sitter-java.wasm` grammar (`javaParser.ts`)                 |
| `@codeatlas/graph`    | _(internal `@codeatlas/shared` only)_                     |         — | **Used** | Zero external runtime dependencies                                         |
| `@codeatlas/rules`    | _(internal `@codeatlas/shared`, `@codeatlas/graph` only)_ |         — | **Used** | Zero external runtime dependencies (uses Node built-in `fetch` + `crypto`) |
| `@codeatlas/ai`       | `@google/genai`                                           |  `3.12.0` | **Used** | Gemini structured JSON output provider (`providers.ts`)                    |
| `@codeatlas/ai`       | `zod`                                                     |   `4.6.7` | **Used** | JSON Schema generation (`z.toJSONSchema`) & response validation            |

### 4.4 Development & Code Quality Dependencies

| Package                                                                                       |                                         Installed | Workspace  | Status                 | Role                                                                |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------: | ---------- | ---------------------- | ------------------------------------------------------------------- |
| `typescript`                                                                                  |                                           `6.0.3` | root       | **Used**               | Strict TS compiler across all workspaces (pinned `~6.0.3`)          |
| `eslint`                                                                                      |                                          `9.39.5` | root       | **Used**               | Flat-config linter (`npm run lint`)                                 |
| `@eslint/js`                                                                                  |                                          `9.39.5` | root       | **Used**               | Core JS recommended lint rules (`eslint.config.mjs`)                |
| `typescript-eslint`                                                                           |                                          `8.77.0` | root       | **Used**               | TypeScript lint rules (`eslint.config.mjs`)                         |
| `eslint-plugin-react-hooks`                                                                   |                                           `7.1.1` | root       | **Used**               | React 19 hooks rules (`eslint.config.mjs`)                          |
| `eslint-plugin-jsx-a11y`                                                                      |                                          `6.10.2` | root       | **Used**               | JSX accessibility rules (`eslint.config.mjs`)                       |
| `eslint-config-prettier`                                                                      |                                          `10.2.0` | root       | **Used**               | Disables ESLint rules conflicting with Prettier                     |
| `globals`                                                                                     |                                          `16.5.0` | root       | **Used**               | Node & browser global definitions for ESLint                        |
| `prettier`                                                                                    |                                          `3.10.3` | root       | **Used**               | Deterministic code formatting (`npm run format`)                    |
| `tsx`                                                                                         |                                         `4.23.16` | root       | **Used**               | TS watch dev runner (`dev:api`), `db:indexes`, `run-demo-server.ts` |
| `concurrently`                                                                                |                                           `9.2.5` | root       | **Used**               | Runs `dev:api` and `dev:web` together in `npm run dev`              |
| `@types/node`                                                                                 |                                         `24.19.5` | root       | **Used**               | Node 24 TypeScript ambient types (`tsconfig.base.json`)             |
| `@types/react` / `@types/react-dom`                                                           |                               `19.3.4` / `19.3.0` | `apps/web` | **Used**               | React 19 TypeScript definitions                                     |
| `@types/express`, `@types/cookie-parser`, `@types/diff`, `@types/pdfmake`, `@types/supertest` | `5.0.6` / `1.4.10` / `7.0.2` / `0.2.13` / `6.0.3` | `apps/api` | **Used**               | Backend TypeScript definitions                                      |
| `@types/yauzl`                                                                                |                                          `2.10.3` | `apps/api` | **Installed — Unused** | Matches unused `yauzl` package                                      |

### 4.5 Testing Dependencies

| Package                     | Installed | Workspace  | Status                       | Role                                                                     |
| --------------------------- | --------: | ---------- | ---------------------------- | ------------------------------------------------------------------------ |
| `vitest`                    |   `5.1.2` | root       | **Used**                     | Unit & integration test runner (24 tests passing)                        |
| `@vitest/coverage-v8`       |   `5.1.2` | root       | **Used**                     | V8 code coverage (`npx vitest run --coverage`)                           |
| `supertest`                 |   `7.3.2` | root       | **Used**                     | HTTP assertions against Express app (`tests/integration/api.test.ts`)    |
| `mongodb-memory-server`     |  `12.1.0` | root       | **Used**                     | Ephemeral real MongoDB server for integration tests & local demo harness |
| `@playwright/test`          |  `1.66.1` | root       | **Configured — Not Yet Run** | E2E config & spec (`playwright.config.ts`, `tests/e2e/core.spec.ts`)     |
| `@testing-library/react`    |  `16.3.3` | `apps/web` | **Installed — Unused**       | No React component `.test.tsx` files yet                                 |
| `@testing-library/jest-dom` |   `6.9.1` | `apps/web` | **Installed — Unused**       | No React component `.test.tsx` files yet                                 |
| `jsdom`                     |  `26.1.0` | `apps/web` | **Installed — Unused**       | No jsdom Vitest suite configured yet                                     |

### 4.6 Build & Deployment Dependencies

| Package / Tool                      |    Installed | Workspace         | Status                            | Role                                           |
| ----------------------------------- | -----------: | ----------------- | --------------------------------- | ---------------------------------------------- |
| `vite`                              |      `8.4.6` | `apps/web`        | **Used**                          | Production SPA bundler & dev proxy             |
| `@vitejs/plugin-react`              |      `5.2.0` | `apps/web`        | **Used**                          | React JSX/Fast Refresh transform               |
| `tailwindcss` + `@tailwindcss/vite` |      `4.3.5` | `apps/web`        | **Used**                          | Compile-time CSS generation                    |
| Docker (`node:24-slim`)             | CLI `29.7.2` | root `Dockerfile` | **Configured — Local daemon off** | Multi-stage single-origin container for Render |

---

## 7. Technology Selection — Why Did We Use These?

### Core Architectural Comparisons

#### 1. React 19 vs. Angular

- **What React is:** A composable UI library with a massive visualization ecosystem (`@xyflow/react`, `recharts`, `motion`, Radix UI).
- **Why React won for CodeAtlas AI:** Our hardest UI requirements are interactive custom-node graphs (`@xyflow/react`), syntax-highlighted diffs (`CodeMirror 6`), and sub-200 KB landing bundles (`React.lazy` + Vite). Angular ships a heavier framework runtime and lacks a first-class equivalent to React Flow's custom JSX node ecosystem. React + Vite produced an `187 kB` gzip landing bundle with zero boilerplate.

#### 2. Node.js 24 + Express 5 vs. Java Spring Boot

- **What Node.js/Express is:** Event-driven JavaScript/TypeScript server runtime with minimal memory footprint.
- **Why Node.js won:**
  1. **Native TypeScript AST parsing:** `ts-morph` wraps the official TypeScript 6 compiler in JS/TS—running it from Spring Boot would require shelling out to a separate Node sidecar.
  2. **Shared Zod schemas & types:** `@codeatlas/shared` validates identical schemas in both `apps/web` and `apps/api`.
  3. **512 MB Render Free RAM budget:** Node.js + Express 5 + `web-tree-sitter` WASM fits comfortably inside 512 MB RAM, whereas a Spring Boot JVM plus a Node sidecar would rapidly OOM.

#### 3. MongoDB + Mongoose vs. PostgreSQL + Prisma

- **What MongoDB is:** Document database with flexible nested structures and native TTL expiration indexes.
- **Why MongoDB won:** CodeAtlas stores deeply nested, variable-shape analysis artifacts (7-section reports with heterogeneous blocks, execution flow arrays up to 200 nodes, parser fact bags). MongoDB also provides built-in **TTL indexes** (`expireAfterSeconds: 0`) for 24-hour guest data expiry and 2-day quota counters, plus atomic `findOneAndUpdate` for our Redis-free lease job queue. PostgreSQL would require heavy JSONB columns + an external cron/worker to purge expired guest data.

#### 4. `@xyflow/react` + `elkjs` vs. Cytoscape.js / Sigma.js / D3

- **What React Flow + ELK is:** A React-native interactive node-graph canvas paired with Eclipse Layout Kernel's layered layout algorithm running in a Web Worker.
- **Why it won:** CodeAtlas nodes display structured metadata (monospace name, kind badge, fan-in/fan-out, file:line, confidence borders) that are trivial to author as memoized React components (`RelationCustomNode`, `FlowCustomNode`). Cytoscape.js and Sigma.js scale to 10,000+ raw dots via WebGL, but make rich accessible UI cards much harder—and our server-side 300-node aggregation cap eliminates the raw-scale bottleneck while ELK in a Web Worker keeps the main thread smooth.

#### 5. AST Parsing (`ts-morph` + `web-tree-sitter`) vs. Regex-Based Code Analysis

- **What AST parsing is:** Converting source text into a syntactic tree of real language grammar nodes (imports, functions, catch blocks, annotations, call expressions).
- **Why AST won:** Regex fails catastrophically on nested braces, multi-line declarations, commented-out code, string literals containing fake syntax, and scope boundaries (for example, determining whether a call sits inside a `try` or `catch` block or whether a `catch` block has zero statements). AST parsing delivers exact line numbers, reliable cyclomatic complexity, and real Java field-type DI resolution.

#### 6. Gemini (`@google/genai`) behind `AiProvider` vs. OpenAI / Anthropic Direct Coupling

- **What `AiProvider` is:** A single structured-output interface (`generateStructured<T>`) with `GeminiProvider`, `NullProvider`, and test-only `FakeProvider`.
- **Why this design won:** Gemini Flash (`gemini-3.8-flash`) offers native `responseJsonSchema` (direct `z.toJSONSchema(zodSchema)` enforcement) and a free development tier in Google AI Studio. Wrapping it behind `AiProvider` guarantees zero vendor lock-in: swapping in OpenAI or Anthropic later requires adding one adapter class in `packages/ai/src/providers.ts` without touching `worker.ts`, `validator.ts`, or any route—and `NullProvider` keeps the entire product functional with no API key at all.

#### 7. Multi-Stage Docker vs. Deploying Without Containers on Render

- **What Docker provides:** An immutable, reproducible Linux `node:24-slim` image built identically in CI, locally (`docker compose`), and on Render.
- **Why Docker won:** CodeAtlas combines a 7-workspace TypeScript 6 monorepo, native `argon2` binaries (glibc-dependent), precompiled `tree-sitter-java.wasm`, and single-origin Vite asset serving. Docker eliminates "works on Windows, fails on Render" drift, guarantees exact Node 24 + glibc compatibility for `argon2`, drops root privileges (`USER node`), embeds a native `HEALTHCHECK`, and trims devDependencies from the runtime image.
