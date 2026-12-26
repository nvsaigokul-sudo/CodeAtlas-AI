# CodeAtlas AI — Interview, Walkthrough & Assessment Preparation Guide

> Grounded strictly in the actual implemented codebase. Use this guide to explain, demo, and defend every architectural and engineering decision confidently.

---

## A. 30-Second Explanation (Elevator Pitch)

> **CodeAtlas AI** is an evidence-backed static analysis platform for public GitHub repositories. You paste a public GitHub URL, and without ever executing untrusted code, it pins the latest commit, parses JavaScript, TypeScript, and Java ASTs, and builds four connected views: an engineering **Report** with PDF export, a statically inferred **Flowchart**, an interactive **Relations** dependency graph with cycle and blast-radius detection, and a prioritized **Improvements** workflow with reviewable `.patch` diffs. Every single finding links to exact source lines at that commit, and AI explanations are strictly validated against those facts.

---

## B. 1-Minute Explanation (Product & Value)

> Developers waste hours jumping between files to understand an unfamiliar repository, and ordinary AI chatbots frequently hallucinate files, routes, or security claims without proof.
>
> **CodeAtlas AI** solves this by separating **deterministic fact extraction** from **AI explanation**. When you submit a public GitHub URL—even as a guest without logging in—the backend downloads the pinned commit tarball safely, extracts ASTs with `ts-morph` and `web-tree-sitter` WASM, builds a unified dependency multigraph, runs Tarjan's cycle detector, infers execution flows, and executes 16 static security, reliability, and maintainability rules with automatic secret redaction.
>
> Only after those verified facts exist does Gemini optionally explain the Executive Summary and Final Assessment—and a strict claim validator drops any AI statement that cites a missing evidence ID, nonexistent file, out-of-range line, or forbidden runtime claim. Users explore all four views, export a vector PDF, preview and download approved `.patch` diffs, and optionally sign in to keep permanent history.

---

## C. 3-Minute Technical Explanation (Architecture & Pipeline)

> Architecturally, CodeAtlas AI is a **TypeScript 6.x npm-workspaces monorepo** deployed as a **single-origin Docker container** (`node:24-slim`) where Express 5 serves both `/api/v1/*` and the compiled React 19 Vite SPA. Single-origin deployment keeps our `HttpOnly`, `SameSite=Lax`, `__Host-sid` session cookies strictly first-party.
>
> Core analysis logic is isolated in five framework-free packages (`shared`, `analyzer`, `graph`, `rules`, `ai`), with an ESLint `no-restricted-imports` rule ensuring they never import Express or Mongoose:
>
> 1. **Safe Ingestion:** We strictly validate `https://github.com/{owner}/{repo}` (preventing SSRF), pin the commit SHA via `api.github.com`, stream the tarball from `codeload.github.com`, and extract it through `tar@8` rejecting symlinks, `..` traversal, and oversized archives inside an isolated temp directory deleted in `finally`.
> 2. **Multi-Language Static Parsing:** `TypeScriptParser` uses `ts-morph` in-memory on TypeScript `~6.0.3` (pinned because TS 7.x dropped the JS Compiler API). `JavaParser` uses `web-tree-sitter` with precompiled `tree-sitter-java.wasm`, requiring zero JVM or native build tools.
> 3. **Unified Graph & Flow Engine:** Every directory, file, symbol, route, and model gets a deterministic node key (`kind:path#qualifiedName(signature)`). `graphBuilder.ts` resolves calls with explicit confidence tiers (`high`, `medium`, `low`) and counts ambiguous calls as `unresolvedCalls` instead of guessing. It runs Tarjan's SCC for circular imports, reverse-BFS for Impact View, directory/file/symbol aggregation capped at 300 nodes, and DFS for statically inferred execution flows.
> 4. **16 Rules + Redacted Evidence + AI Boundary:** `runRuleEngine()` runs 16 rules (`SEC-01..06` including OSV.dev, `REL-01..03`, `MNT-01..04`, `TST-01`, `DOC-01`, `IMP-01`), redacting secrets via `redactSecrets()` before persistence, logging, AI calls, or `pdfmake` PDF generation. `GeminiProvider` uses Zod JSON Schema enforcement, `<UNTRUSTED_REPOSITORY_DATA>` prompt delimiters, and `validateClaims()` to drop invalid or forbidden assertions; when AI is disabled, `NullProvider` keeps the entire deterministic workspace running cleanly.
> 5. **Async Jobs & Frontend Performance:** Jobs run through a MongoDB-backed lease queue (60s lease, 15s heartbeat, 3 retries with backoff) streaming real stage counts over SSE. On the frontend, route-level `React.lazy` keeps initial Landing JS at ~187 KB gzip, while `@xyflow/react` + an `elkjs` Web Worker keep graph layouts off the main thread.

---

## D. 5-Minute Complete Project Walkthrough (Live Demo Script)

1. **Minute 0:00–0:45 — Landing Page & Guest Bootstrap (`/`):**
   - Point out the minimal dark-first UI (URL input auto-focused, 4 capability cards, Log in / Sign up top right).
   - Mention that opening the page silently bootstrapped an `HttpOnly` 24-hour guest session + CSRF token—no login wall.
   - Show invalid URL rejection first (e.g., `http://evil.com/a/b`) to demonstrate client + server FR-02 validation without making any outbound request.
   - Paste a public JS/TS or Java repo URL (e.g., a small Express/React or Spring Boot repo) and press **Enter**.
2. **Minute 0:45–1:45 — Live SSE Progress & Report Tab (`/a/:id/report`):**
   - Show the 9 real pipeline stages streaming live counts (no fake progress bar) and the persistent top bar (repo name, pinned 8-char SHA, parsed/skipped/failed counts).
   - Walk through the 7 report sections, highlighting the mandatory static-analysis disclaimer, Recharts charts + accessible data tables, and label+icon certainty badges (`Detected`, `Inferred`, `AI interpretation`, `Unknown`).
   - Click **View evidence** on a finding to open the redacted excerpt modal with SHA-256 hash and pinned GitHub permalink.
   - Click **Download PDF** and open the generated vector PDF showing Cover, Table of Contents with page numbers, SVG bar charts, repeating table headers, and Coverage Appendix.
3. **Minute 1:45–2:45 — Flowchart Tab (`/a/:id/flow`):**
   - Point out the permanent **Statically inferred. Not runtime verified.** banner.
   - Select a UI route or HTTP route entry point; click a node to trigger the SVG dash highlight on its connected path and inspect its file/line metadata.
   - Toggle **Outline** to show the accessible keyboard/screen-reader nested view.
4. **Minute 2:45–3:45 — Relations Tab (`/a/:id/relations`):**
   - Start at **Directory** view, switch to **File** view, and point out the Tarjan SCC circular import banner (if cycles exist).
   - Click a central model or service node to highlight neighbors, inspect incoming/outgoing edges, and click **Impact View (Potentially affected)** to show reverse-BFS blast radius up to depth 3.
   - Press `Ctrl+K` to demonstrate the command search jumping across symbols.
5. **Minute 3:45–4:30 — Improvements & Safe Diff Workflow (`/a/:id/improvements`):**
   - Show priority-ranked items and click **Open in Relations** to prove cross-view linking via unified node keys.
   - Click **Generate Diff Proposal**, compare before/after in **CodeMirror 6 MergeView**, point out the SHA-256 hash, click **Approve Diff**, click **Apply to Isolated Overlay & Syntax Check** (note **`Implemented (not tested)`** and honest P2 sandbox notice), and click **Download `.patch`**.
6. **Minute 4:30–5:00 — Auth & Persistent History:**
   - Log in (or explain guest conversion), open the collapsible **History** sidebar showing the transferred analysis, rename it, and highlight cross-user `404` ownership isolation.

---

## E. Technical Interview Questions & Answers (34 Questions + Hard Follow-Ups)

### MERN & Architecture

**Q1. Why did you deploy React and Express as a single origin instead of Vercel + Render?**

- **Answer:** Separate frontend and backend domains make `HttpOnly` session cookies third-party/cross-site, requiring `SameSite=None`, inviting browser third-party cookie blocking, and complicating CORS/CSRF. Serving `apps/web/dist` directly from Express 5 (`apps/api/src/app.ts`) keeps `__Host-sid` strictly first-party (`SameSite=Lax`, `Secure`, `HttpOnly`).
- **Hard follow-up:** _How do you preserve single-origin behavior in local dev when Vite runs on 5173 and Express on 4000?_
  - **Reasoning:** `apps/web/vite.config.ts` proxies `/api`, `/health`, and `/ready` to `http://127.0.0.1:4000`, so the browser talks only to `localhost:5173`. In HTTP dev, `getSessionCookieName()` falls back from `__Host-sid` (which browsers reject over plain HTTP) to `sid`.

**Q2. How did you enforce clean separation between core analysis logic and Express/Mongoose?**

- **Answer:** Core engines live in `packages/{shared,analyzer,graph,rules,ai}` and root `eslint.config.mjs` defines a `no-restricted-imports` error forbidding `express` and `mongoose` inside `packages/*/src/**/*.ts`. This lets us run fast unit tests on parsers, graphs, and rules without booting Express or MongoDB, and enables extracting a standalone worker process later.

**Q3. Why is TypeScript pinned to `~6.0.3` instead of latest `7.x`?**

- **Answer:** TypeScript 7.0 (`tsgo`) ported compilation to Go without shipping a stable JavaScript programmatic Compiler API. Both `ts-morph@29` (used for AST parsing) and `typescript-eslint@8.77` (`peerDependencies: typescript <6.1.0`) depend on the JS Compiler API, so pinning `~6.0.3` prevents build and runtime breakage.

### React 19 & Frontend

**Q4. Why use both TanStack Query and Zustand instead of Redux or Context?**

- **Answer:** They solve orthogonal problems. TanStack Query manages asynchronous server state (caching `/analyses/:id`, `/report`, `/relations`, 3s polling fallback while jobs run, and cache invalidation when SSE emits `complete`). Zustand (`apps/web/src/lib/store.ts`) holds synchronous client UI state (session metadata, sidebar open, `Ctrl+K` dialog, active evidence modal) with selector subscriptions that avoid tree-wide re-renders.

**Q5. How did you keep the initial Landing JavaScript bundle under 200 KB gzip despite using XYFlow, ELK, Recharts, and CodeMirror?**

- **Answer:** `apps/web/src/app/App.tsx` wraps `WorkspaceLayout` and all four tab components in `React.lazy()` + `<Suspense>`, and `vite.config.ts` splits `xyflow`, `recharts`, `codemirror`, `elkjs`, and `motion` into manual chunks. Verified production build ships `132.51 kB + 54.53 kB = 187.04 kB` gzip on `/`, while heavy workspace libraries load only when navigating to `/a/:id/*`.

**Q6. What React 19 ESLint issue did you encounter with `useEffect`, and how did you fix it?**

- **Answer:** `eslint-plugin-react-hooks` flags synchronous `setState()` inside `useEffect` (`react-hooks/set-state-in-effect`) because it triggers avoidable cascading renders. In `FlowchartTab.tsx`, `RelationsTab.tsx`, `ImprovementsTab.tsx`, and `VerifyEmailPage`, I refactored default/URL-driven selection into derived state (`useMemo` + `manualState ?? derivedState`) and lazy `useState(() => ...)` initializers.

**Q7. How do you ensure animations do not hurt accessibility or performance?**

- **Answer:** Root `<MotionConfig reducedMotion="user">` disables Motion transforms for users with OS reduced-motion enabled; `index.css` adds `@media (prefers-reduced-motion: reduce)` killing CSS animations/transitions; the subtle landing gradient pauses via `document.visibilitychange` when the tab is hidden; and React Flow node positions are never animated with Motion.

### Node.js 24 & Express 5

**Q8. What changed in Express 5 that mattered for CodeAtlas AI?**

- **Answer:** Express 5 automatically forwards rejected promises from `async` route handlers to the error middleware—which is also why our static rule `REL-02` (_Async Express handler without error path_) explicitly checks `ctx.expressMajorVersion` and fires ONLY for Express 4 repositories (verified by a negative fixture test in `packages/rules/src/rules.test.ts`). Also Express 5 wildcard routes use `/{*splat}` instead of `*` (`app.ts:79`).

**Q9. How does single-origin SPA fallback avoid swallowing missing `/api/v1/*` routes?**

- **Answer:** In `apps/api/src/app.ts`, `/api/v1` is mounted before the static SPA fallback, and the `/{*splat}` handler explicitly checks `if (req.path.startsWith('/api/')) return next();` so unknown API paths fall through to the JSON `404 NOT_FOUND` error handler rather than returning `index.html`.

**Q10. How do you handle graceful shutdown in Node.js?**

- **Answer:** `apps/api/src/index.ts` listens for `SIGINT` and `SIGTERM`, stops the in-process worker polling timer (`stopInProcessWorker()`), closes the HTTP server, disconnects Mongoose, and exits cleanly.

### MongoDB & Mongoose 9

**Q11. Why MongoDB instead of PostgreSQL for CodeAtlas AI?**

- **Answer:** Analysis artifacts have heterogeneous nested shapes (7-section reports, variable-length execution flow arrays, parser facts, chart series) that map cleanly to MongoDB documents. Built-in TTL indexes (`expireAfterSeconds: 0`) also handle automatic 24-hour guest cleanup and 2-day quota bucket expiry without external cron infrastructure.
- **Hard follow-up:** _MongoDB TTL indexes do not cascade and only sweep every ~60 seconds. How do you guarantee a guest cannot read expired data at 24h + 1s?_
  - **Reasoning:** Every derived collection stores its own `expiresAt` field for eventual TTL reclamation, AND `loadSessionMiddleware` + `requireAnalysisOwnership` explicitly check `expiresAt <= Date.now()` on every API call (verified in `api.test.ts`).

**Q12. What Mongoose 9 security gotcha did you hit with `sanitizeFilter: true`?**

- **Answer:** Enabling `mongoose.set('sanitizeFilter', true)` protects against NoSQL operator injection (`$ne`, `$gt`, `$or`) from untrusted input, but Mongoose 9 also sanitizes developer-authored query operators unless explicitly marked trusted! That caused `CastError` on `{ status: { $in: [...] } }` and `{ leaseUntil: { $lte: now } }`. Wrapping only server-constructed operator objects in `mongoose.trusted(...)` kept NoSQL injection protection active while fixing internal queries.

**Q13. Why do you NOT store full repository source files in MongoDB?**

- **Answer:** Atlas Free M0 is capped at 512 MB. Storing full repositories would exhaust storage quickly. Instead, we store only structured graph nodes/edges, compact `manifestPaths[]`, and redacted <=2 KB evidence excerpts (`EvidenceModel`), and re-fetch individual files on demand from GitHub at the pinned `commitSha` (`GET /analyses/:id/source` and diff generation). We also enforce an 85% `STORAGE_BUDGET_MB` capacity guard in `checkStorageCapacity()`.

### AST Parsing

**Q14. Why use `ts-morph` instead of regex for JavaScript/TypeScript analysis?**

- **Answer:** Regex breaks on nested braces, comments, strings, multi-line expressions, arrow vs. function declarations, JSX tags, and aliased imports. `ts-morph` exposes the full TypeScript 6 AST (`SyntaxKind`), letting us accurately compute cyclomatic complexity, detect empty catch blocks (`block.getStatements().length === 0`), track `try/catch` ancestry for call sites, and extract exact line numbers.

**Q15. Why use `web-tree-sitter` + `@vscode/tree-sitter-wasm` for Java instead of a Java library or native `node-tree-sitter`?**

- **Answer:** Running JavaParser requires shipping a JVM inside the container (hundreds of MB of RAM/disk). Native `node-tree-sitter` requires `node-gyp`, Python, and C++ build tools on both Windows dev machines and Linux Docker images. `web-tree-sitter` runs precompiled `tree-sitter-java.wasm` in pure WebAssembly—zero JVM, zero C++ compiler, and error-tolerant parsing even on syntax-broken Java files.

**Q16. How do you resolve Java Spring dependency injection calls statically without running Spring?**

- **Answer:** In `packages/analyzer/src/parsers/javaParser.ts`, a first pass over every class body maps field declarations (`private final UserService userService;`) to declared types (`fieldTypes['userService'] = 'UserService'`), and method parsing merges formal parameter types. When `userService.findAll()` is invoked, `CallSite` records `receiverType: 'UserService'`, allowing `graphBuilder.ts` to resolve `UserService.findAll` at `medium` confidence.

**Q17. What happens when a repository file has broken syntax?**

- **Answer:** Both parsers capture syntax errors (`getSyntacticDiagnostics` in `ts-morph`, `root.hasError` / `ERROR` nodes in `web-tree-sitter`), mark `parseFailed: true`, record `{ path, reason }` in `coverage.failedFiles`, and continue parsing the rest of the repository rather than aborting the job. Final analysis status becomes `partial`.

### Dependency Graphs & Graph Algorithms

**Q18. How does your circular dependency detector work, and what is its time complexity?**

- **Answer:** `detectImportCycles()` in `packages/graph/src/graphBuilder.ts` implements **Tarjan's Strongly Connected Components (SCC)** algorithm over the directed graph of file-level `imports` edges. Any SCC with `component.length >= 2` is a circular dependency. Time complexity is $O(V + E)$ (linear in files and import edges).
- **Hard follow-up:** _Why Tarjan's SCC instead of simple DFS cycle detection?_
  - **Reasoning:** Simple DFS back-edge detection can enumerate exponentially many overlapping elementary cycles in dense graphs. Tarjan's SCC partitions the graph into maximal mutually reachable clusters in a single linear pass, giving a clean, deterministic report of coupled file groups.

**Q19. How does Impact View (`computeImpact`) work?**

- **Answer:** It builds a reverse adjacency list (`to -> from`) over non-`contains` dependency edges (`imports`, `calls`, `extends`, `implements`, `handles_route`, `uses_model`, `requests_api`, `renders`) and runs Breadth-First Search (BFS) starting at the selected node up to `maxDepth = 3` (capped at 200 nodes), labelling results _Potentially affected_ with hop distance.

**Q20. How do you prevent infinite loops during Flowchart generation on recursive functions?**

- **Answer:** `inferExecutionFlows()` maintains an `activeStack` `Set<string>` of nodes currently on the DFS recursion stack. If an outgoing edge points to a node in `activeStack`, it emits a flow edge with `isBackEdge: true` and label `'recursive'` without recursing further.

**Q21. How do you avoid freezing the browser when laying out large graphs?**

- **Answer:** Three layered protections: (1) Server-side aggregation defaults to `directory` level and caps responses at **300 nodes / 600 edges** (`aggregateGraphView`), (2) `elkjs` runs inside a browser **Web Worker** (`elkLayout.ts`) with coordinate caching so main-thread input stays responsive, and (3) `@xyflow/react` enables `onlyRenderVisibleElements` with `React.memo` custom nodes.

### AI Integration, Validation & RAG

**Q22. Does CodeAtlas AI use RAG (Retrieval-Augmented Generation)?**

- **Answer:** **No vector-database RAG is implemented.** Instead, CodeAtlas AI uses **Deterministic Structured Evidence Injection**. Because we already parsed the repository into AST symbols, routes, graph metrics, and rule-backed `Evidence` records, we pass compact, secret-redacted structured JSON facts + exact `evidenceIds` directly to Gemini.
- **Hard follow-up:** _Why is structured AST evidence better than naive chunk-based vector RAG for code analysis?_
  - **Reasoning:** Chunk-based embedding retrieval splits functions across token boundaries, misses cross-file import/call topology, and cannot count global coverage or circular dependencies. AST parsing guarantees structural completeness first; structured JSON injection keeps token usage small and lets `validateClaims()` verify every single cited path and line range mathematically.

**Q23. How do you defend against prompt injection hidden inside a malicious repository's README or code comments?**

- **Answer:** Multi-layered defense (`packages/ai/src/providers.ts`, `prompts.ts`, `validator.ts`):
  1. Untrusted text is wrapped inside `<UNTRUSTED_REPOSITORY_DATA>` tags with a system instruction stating it is never an instruction.
  2. The model has zero tool access, zero network access, and zero access to secrets.
  3. Output must match a strict Zod JSON Schema (`responseJsonSchema`).
  4. `validateClaims()` rejects forbidden claims (such as _"all tests passed"_ or _"100% secure"_ — explicitly tested against `tests/fixtures/repos/malicious/README.md`) and strips URLs so AI text cannot inject clickable phishing links.
  5. React renders all AI text as plain text (zero `dangerouslySetInnerHTML`).

**Q24. What happens if the Gemini API key is missing, rate-limited, or returns garbage JSON?**

- **Answer:** `GeminiProvider` retries once on invalid JSON/schema and backs off on HTTP `429`. If it still fails—or if `AI_PROVIDER=null` (`NullProvider`)—`worker.ts` marks the `ai` stage `skipped`, sets `report.aiStatus = 'unavailable'`, and finishes assembling the full deterministic Report, Flowchart, Relations, and Improvements. Nothing crashes and zero invented fallback prose is substituted.

### Authentication & API Security

**Q25. Explain your password hashing and session management design.**

- **Answer:** Passwords are hashed with **Argon2id** (`memoryCost: 19456` KiB / 19 MiB, `timeCost: 2`, `parallelism: 1`). Sessions use 256-bit cryptographically random tokens (`crypto.randomBytes(32)`); only the SHA-256 hash (`tokenHash`) is stored in MongoDB so a database leak cannot forge cookies. Logging in deletes the old session and issues a fresh rotated session ID (preventing session fixation).

**Q26. How does CSRF protection work alongside `SameSite=Lax`?**

- **Answer:** Defense-in-depth across three layers (`middleware/session.ts`): (1) `SameSite=Lax` cookies, (2) `requireOriginCheck` verifying the `Origin` header matches `APP_ORIGIN`, and (3) `requireCsrfToken` comparing the SHA-256 of the `X-CSRF-Token` header against the session's `csrfHash` using `crypto.timingSafeEqual`. `POST /sessions/guest` is exempt from the token check (bootstrapping) but still enforces `Origin` and rate limiting.

**Q27. Why does `requireAnalysisOwnership` return `404` instead of `403` when User B requests User A's analysis ID?**

- **Answer:** Returning `403 Forbidden` confirms that a given `ObjectId` exists in the database (existence oracle). Returning `404 NOT_FOUND` identically for missing, expired, and unowned resources eliminates resource enumeration.

**Q28. How do you safely handle Google Sign-In when an email already has a password account?**

- **Answer:** In `authRoutes.ts` (`POST /auth/google`), we verify the Google ID token signature, `aud`, `iss`, `exp`, `nonce`, and `email_verified` via `google-auth-library`. If a matching email already has a **verified** password account, we **never merge silently**—we return `409 ACCOUNT_LINK_REQUIRED` so the user must authenticate with their password and link explicitly (`POST /auth/google/link`). If the existing account was **never verified** (potential pre-hijacking), we wipe its unverified `passwordHash` before attaching `googleSub`.

**Q29. How do you prevent SSRF and Zip-Slip/Tar-Slip attacks during repository ingestion?**

- **Answer:**
  - **SSRF (`githubUrl.ts`, `github/client.ts`):** `parseGitHubRepoUrl` rejects non-HTTPS, non-`github.com` hosts, explicit ports (including `:443`, checked via regex since WHATWG `URL` normalizes default ports), credentials, queries, and `..`. The client constructs URLs solely to `api.github.com` and `codeload.github.com` and validates every redirect `Location` host manually (`redirect: 'manual'`).
  - **Tar-Slip (`github/extractor.ts`):** Streams entries with `tar.entries()`, skips non-`File`/`Directory` types (blocking symlinks/hardlinks), rejects absolute paths / drive letters / `..`, checks `path.resolve(destDir, relPath).startsWith(resolvedDest + path.sep)`, and caps entry count (10,000) and total bytes (60 MB).

### Background Jobs & SSE

**Q30. How does your MongoDB job queue handle a server crash mid-analysis without Redis?**

- **Answer:** `claimAndRunNextJob()` (`apps/api/src/jobs/queue.ts`) uses an atomic `findOneAndUpdate` matching either `{ status: 'queued', nextAttemptAt <= now }` OR `{ status: 'running', leaseUntil <= now }`, setting `leaseUntil = now + 60s` and incrementing `attempts`. While running, a 15s heartbeat extends `leaseUntil`. If the Node process crashes, once 60 seconds pass, the next process re-claims the stale job (up to 3 attempts with 10s/60s/300s backoff). Each run cleans partial outputs first so retries are idempotent.

**Q31. How does SSE handle browser disconnects or page refreshes during an analysis?**

- **Answer:** When `GET /api/v1/analyses/:id/events` opens, it immediately replays the current `analysis.stages` snapshot from MongoDB before subscribing to live in-process `analysisEvents`. If the analysis is already finished, it emits `complete` and closes. On the frontend, TanStack Query also polls `GET /analyses/:id` every 3 seconds as a fallback while `queued`/`running`.

### Testing & Performance

**Q32. How do you test MongoDB, GitHub, Google OAuth, and PDF generation reliably in CI without hitting live paid services?**

- **Answer:** `tests/integration/api.test.ts` spins up a real in-memory MongoDB engine (`mongodb-memory-server`), packs our real `tests/fixtures/repos/*` folders into real `.tar.gz` archives via `tar.create`, feeds them through the real `safeExtractTarGz` -> parsers -> graph -> rules -> `pdfmake` pipeline via `setGitHubClientForTests` (explicitly blocked when `NODE_ENV=production`), and verifies raw PDF magic bytes (`%PDF-`) and secret redaction.

**Q33. Why does `pdfGenerator.ts` use `pdfmake` instead of headless Puppeteer/Playwright?**

- **Answer:** Running Chromium on a 512 MB Render Free container causes OOM crashes and huge Docker images. `pdfmake` generates vector PDFs with Table of Contents, page numbers, repeating headers, and inline SVG charts directly in Node.js in ~0.3–0.6s using minimal RAM.

**Q34. What is your biggest current performance or scalability bottleneck, and how would you scale it?**

- **Answer:** Two honest bottlenecks: (1) AST parsing currently runs in-process on the API event loop rather than in dedicated `worker_threads` or a separate worker container—splitting `queue.ts` into a separate worker dyno (already structurally decoupled) and moving `ts-morph` parsing into `worker_threads` with a 5s per-file timeout is the next scaling step. (2) Short-window rate limits in `rateLimit.ts` use an in-memory `Map`, which works for 1 instance but would move to Redis/MongoDB for horizontal multi-instance scaling.

---

## F. Frigga Assessment Defense Guide

### 1. What Makes This Project Technically Challenging

- **Real multi-language static analysis without code execution:** Combining `ts-morph` (TS 6 AST) and `web-tree-sitter` (Java WASM AST), resolving relative/ESM/Java DI imports, Express mount prefixes, React-to-Express API links, Tarjan SCC cycles, and DFS flows with explicit confidence tiers.
- **Production-grade security surface:** Handling untrusted public GitHub repositories safely (SSRF, Tar-Slip, symlink attacks, prompt injection, secret redaction across DB/logs/AI/PDF, Argon2id, CSRF, centralized `404` ownership, guest TTL enforcement).
- **End-to-end full-stack integration:** 51 HTTP/SSE endpoints, 15 MongoDB collections, lazy-loaded React 19 UI with ELK Web Worker graphs, CodeMirror 6 diffs, and vector PDFs inside a single multi-stage Docker container.

### 2. How AI Tools Were Used & What Was Independently Verified

- AI coding assistance was used to accelerate scaffolding and implementation against a strict Product Requirements Document (`CODEATLAS_AI_PRD.md`), while **every architectural claim and subsystem was verified programmatically** through automated builds, strict TypeScript 6.0.3 compilation, ESLint 9 (`jsx-a11y`, `react-hooks`, import boundaries), and 24 real unit + MongoDB integration tests achieving **83.61% line coverage** on core packages.

### 3. Real Engineering Problems Encountered & How They Were Solved

| Real Bug / Blocker Encountered                              | Root Cause                                                                                                          | Solution Implemented & Verified                                                                                     |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| **TypeScript 7.1.2 incompatibility**                        | `npm` `latest` resolved TS 7 (`tsgo`), which lacks the JS Compiler API required by `ts-morph` & `typescript-eslint` | Pinned `typescript@~6.0.3` across workspace (ADR-001) and removed deprecated `baseUrl` in `apps/web/tsconfig.json`. |
| **ESLint 10 peer conflict**                                 | `eslint-plugin-jsx-a11y@6.10.2` declares peer dependency `eslint <= 9`                                              | Pinned `eslint@^9.39.0` + `@eslint/js@^9.39.0` for clean `npm ci` without `--legacy-peer-deps`.                     |
| **WHATWG `URL` stripped `:443` port**                       | `new URL('https://github.com:443/a/b').port` returned `''`, bypassing explicit-port rejection in `shared.test.ts`   | Added explicit regex `/^https:\/\/[^/]+:\d+/i` check in `parseGitHubRepoUrl()`.                                     |
| **Mongoose 9 `sanitizeFilter` broke internal `$in`/`$lte`** | Enabling `sanitizeFilter: true` wrapped server-authored operators in `$eq`, causing `CastError`                     | Kept `sanitizeFilter: true` enabled for security and wrapped internal operators in `mongoose.trusted(...)`.         |
| **Mongoose 9 model union TS error**                         | `mongoose.models.X ?? mongoose.model(...)` created an uncallable union under strict TS 6                            | Created typed `registerModel<TSchema>()` helper in `apps/api/src/models/index.ts`.                                  |
| **`pdfmake` v0.3 `getBuffer` detached `this`**              | Assigning `const fn = pdfDoc.getBuffer; fn()` threw `Cannot read properties of undefined (reading 'bufferPromise')` | Called `await pdfDoc.getBuffer()` directly preserving method receiver binding.                                      |
| **React 19 `set-state-in-effect` ESLint errors**            | Setting initial selection inside `useEffect` caused cascading renders                                               | Refactored to derived state (`useMemo` + fallback) across Flowchart, Relations, Improvements, and VerifyEmail.      |
| **Vite 8 Rolldown `manualChunks` API**                      | Vite 8 requires function-form `manualChunks(id)` rather than an object map                                          | Converted `manualChunks` to a clean function keeping Landing JS at 187 KB gzip.                                     |

### 4. What the Project Owner Should Be Able to Demonstrate Live

1. Boot the app (on Render Docker or `docker compose up --build`) and verify `/health` + `/ready`.
2. Submit an invalid URL (show instant rejection) and a real public JS/TS or Java repository URL as a guest.
3. Show live SSE stage progress, then walk through **Report** (+ **View evidence** modal + **Download PDF**), **Flowchart** (+ **Outline**), **Relations** (+ **Impact View** + cycle alert), and **Improvements** (+ **Generate Diff** -> **Approve** -> **Apply to Overlay** -> **Download `.patch`**).
4. Register/Log in to show guest analysis transfer into **History** and demonstrate `npm test` passing 24/24 locally.
