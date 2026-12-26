# CodeAtlas AI — Personal Learning & Technical Interview Guide

> Every explanation starts in **plain, simple language** and immediately connects to the **exact technical terminology and source files** in your repository so you can understand and defend CodeAtlas AI effortlessly.

---

## 1. Complete Technology Stack Summary

- **Frontend (`apps/web`):** React `19.3.1`, TypeScript `6.0.3`, Vite `8.4.6`, React Router `7.18.8`, Tailwind CSS `4.3.5`, Radix UI (`dialog`, `slot`) shadcn pattern, Lucide `1.96.0`, Motion `15.0.3`, TanStack Query `5.108.10`, Zustand `5.1.1`, `@xyflow/react` `13.1.0`, `elkjs` `0.12.2` (Web Worker), Recharts `3.11.3`, CodeMirror 6 (`@codemirror/merge` `6.13.0`), self-hosted Inter & JetBrains Mono.
- **Backend (`apps/api`):** Node.js `v24.17.0`, TypeScript `6.0.3`, Express `5.3.0`, Mongoose `9.13.6`, Zod `4.6.7`, Argon2 `0.45.3`, `google-auth-library` `11.4.1`, Helmet `9.0.0`, Pino `10.4.0`, `cookie-parser` `1.4.7`, `tar` `8.2.1`, `diff` `10.0.1`, `pdfmake` `0.3.16`.
- **Core Analysis Packages (`packages/*`):** `ts-morph` `29.1.1` (JS/TS AST), `web-tree-sitter` `0.27.3` + `@vscode/tree-sitter-wasm` `0.3.1` (Java WASM AST), `@google/genai` `3.12.0` (Gemini behind `AiProvider`), custom Tarjan SCC / BFS / DFS graph & flow engine, 16 static rules + OSV.dev REST client.
- **Database & Cloud:** MongoDB Atlas (15 collections + TTL indexes), Multi-stage `node:24-slim` Docker image deployed on Render (`render.yaml`), GitHub Actions CI.
- **Testing & Quality:** Vitest `5.1.2`, `@vitest/coverage-v8`, Supertest `7.3.2`, `mongodb-memory-server` `12.1.0`, Playwright `1.66.1`, ESLint `9.39.5`, Prettier `3.10.3`.

---

## 2. Timed Project Explanations

### 30-Second Introduction

> **CodeAtlas AI** is a web application that turns any public GitHub repository into a verifiable engineering map without running a single line of its code. You paste a GitHub link, and it parses JavaScript, TypeScript, and Java code structurally to generate four linked views: an evidence-backed **Report** with PDF export, a statically inferred **Flowchart**, an interactive **Relations** dependency graph with cycle and impact detection, and a prioritized **Improvements** list with reviewable `.patch` diffs. Every finding points to exact files and lines at a pinned commit, and AI explanations are strictly validated against those facts.

### 1-Minute Project Explanation

> Understanding a new codebase manually takes hours of jumping through files, while ordinary AI chatbots often hallucinate file paths, routes, or security verdicts with no proof.
>
> **CodeAtlas AI** solves this with a strict separation of duties: **deterministic parsers and static rules establish facts, and AI only explains those cited facts.** Anyone—even as a guest without logging in—can paste a public GitHub URL. Our backend pins the latest commit SHA, safely extracts the tarball, parses ASTs using `ts-morph` and `web-tree-sitter` WASM, builds a dependency multigraph with Tarjan cycle detection, infers request-to-database flowcharts, and runs 16 security and reliability rules with automatic secret redaction. Users inspect all four connected views, export a vector PDF, review side-by-side CodeMirror 6 diffs, download `.patch` files, and optionally sign in to keep permanent history.

### 3-Minute Technical Explanation

> CodeAtlas AI is built as a **TypeScript 6.0.3 npm-workspaces monorepo** packaged into a **single-origin multi-stage Docker container** (`node:24-slim`) deployed on Render with MongoDB Atlas. Express 5 serves both `/api/v1/*` and the Vite-built React 19 SPA from one origin so our `HttpOnly`, `SameSite=Lax`, `__Host-sid` session cookies remain first-party.
>
> To keep business logic testable and decoupled, all static analysis sits in five framework-free packages (`shared`, `analyzer`, `graph`, `rules`, `ai`) guarded by an ESLint `no-restricted-imports` rule forbidding `express` and `mongoose`.
>
> When a user submits a URL, `parseGitHubRepoUrl` enforces strict `https://github.com/{owner}/{repo}` rules (preventing SSRF), fetches metadata via `api.github.com`, checks FR-05 SHA cache reuse, and queues an `Analysis` document in MongoDB. An in-process lease worker (`queue.ts`—60s lease, 15s heartbeat, 3 retries) streams the pinned commit tarball from `codeload.github.com`, extracts it via `tar@8` blocking symlinks and `..` traversal, and runs `TypeScriptParser` (`ts-morph`) and `JavaParser` (`web-tree-sitter` WASM).
>
> `graphBuilder.ts` creates unified node keys (`kind:path#qualifiedName(signature)`), resolves calls with confidence levels (`high`/`medium`/`low`), counts ambiguous calls as `unresolvedCalls`, detects circular imports via Tarjan SCC, computes 3-hop reverse-BFS Impact View, and caps visible graphs at 300 nodes. `flowInference.ts` traces entry points via DFS with recursion back-edges. `runRuleEngine()` runs 16 rules + OSV.dev advisories, redacting secrets before persistence, AI calls, or `pdfmake` PDF generation. Finally, `GeminiProvider` (or `NullProvider` when no AI key is set) produces Zod-schema-enforced prose filtered by `validateClaims()`, streaming real stage counts to React over Server-Sent Events.

### 5-Minute Architecture Explanation

> Let's trace a request end to end across all five layers:
>
> 1. **Browser Layer (`apps/web`):** On mount, `App.tsx` bootstraps a guest session (`GET /sessions/current` -> `POST /sessions/guest`) and stores the synchronizer `csrfToken` in memory. Heavy tabs (`Report`, `Flowchart`, `Relations`, `Improvements`) are `React.lazy()` code-split so the Landing page loads only `187 KB` gzip of JS. TanStack Query caches API reads while Zustand tracks UI state (`sidebarOpen`, `Ctrl+K` command dialog, `EvidenceDialog`).
> 2. **Security & API Layer (`apps/api`):** Every request passes through `requestId`, Helmet CSP (`COOP: same-origin-allow-popups` for Google Sign-In), `cookie-parser`, `loadSessionMiddleware` (enforcing `expiresAt > now`), rate limiting, `Origin` check, and constant-time `X-CSRF-Token` validation. Every resource route calls one centralized `requireAnalysisOwnership()` helper that returns `404` for unowned or expired IDs.
> 3. **Async Pipeline & Ingestion (`jobs/queue.ts`, `worker.ts`, `github/`):** `POST /analyses` creates a `queued` record and immediately nudges `claimAndRunNextJob()`, which claims the job atomically in MongoDB. Nine idempotent stages run sequentially (`retrieve` -> `discover` -> `detect` -> `parse` -> `relate` -> `flow` -> `rules` -> `ai` -> `assemble`), writing relations, flows, evidence, findings, report, and recommendations in 500-document batches and broadcasting live `done/total` progress over SSE (`GET /analyses/:id/events`). Temporary extracted files are always deleted in `finally`.
> 4. **AI & Code-Change Safety (`packages/ai`, `codeChangeService.ts`):** AI input is redacted, truncated, and wrapped in `<UNTRUSTED_REPOSITORY_DATA>`. `validateClaims()` drops any claim referencing missing evidence IDs, nonexistent files, out-of-range lines, or forbidden runtime/security claims. For Improvements, `codeChangeService.ts` fetches only the pinned target file from GitHub, verifies clean `applyPatch()`, computes a SHA-256 `diffHash`, requires matching-hash approval, re-parses syntax in an isolated memory overlay (`Implemented (not tested)`), and exports a `.patch` file without ever pushing to GitHub.
> 5. **Persistence & Cloud (`models/index.ts`, `Dockerfile`, `render.yaml`):** 15 Mongoose 9 collections use `strict: 'throw'`, `sanitizeFilter: true` (with `mongoose.trusted()`), compound indexes, and TTL indexes for 24h guest expiry. A multi-stage `node:24-slim` Docker container runs non-root on `0.0.0.0:$PORT` with `/health` and `/ready` probes for Render + MongoDB Atlas.

---

## 3. Subsystem Guides (Simple Language First -> Technical Terms)

### Frontend (`apps/web`)

- **Simple:** The website the user sees and clicks. It stays fast on the home page by only downloading heavy graph, chart, and code-comparison tools when the user actually opens an analysis.
- **Technical:** React 19 SPA bundled by Vite 8 + Tailwind CSS 4 (`@theme` tokens). Route-level `React.lazy` splits `@xyflow/react`, `recharts`, `@codemirror/merge`, and `elkjs`. TanStack Query handles API caching and polling fallback; Zustand handles UI state; `@xyflow/react` + an `elkjs` Web Worker render graphs off the main thread; `<MotionConfig reducedMotion="user">` enforces accessibility.

### Backend (`apps/api`)

- **Simple:** The single server that both delivers the website files and does all the heavy work—checking logins, downloading GitHub snapshots, analyzing code, generating PDFs, and protecting user data.
- **Technical:** Express 5 single-origin server on Node.js 24 LTS with 51 HTTP/SSE endpoints (`authRoutes.ts`, `analysisRoutes.ts`, `improvementRoutes.ts`, `/health`, `/ready`). Uses Helmet CSP, Argon2id (`argon2`), Google GIS verification (`google-auth-library`), Zod 4 `.strict()` schemas, Pino JSON logging with redaction, `tar@8` safe extraction, `diff`, and `pdfmake`.

### Database (MongoDB + Mongoose 9)

- **Simple:** A cloud filing cabinet (MongoDB Atlas) with 15 organized drawers. Guest drawers have a 24-hour self-destruct timer; signed-in user drawers stay until deleted. Raw repository files are never stored—only compact facts and short redacted quotes.
- **Technical:** 15 Mongoose 9 schemas (`strict: 'throw'`, `sanitizeFilter: true`), compound unique indexes, `expireAfterSeconds: 0` TTL indexes on `expiresAt` across every derived collection, plus synchronous API-level `expiresAt` checks and 500-doc `insertMany` batching.

### AI Integration (`packages/ai`)

- **Simple:** An optional technical writer who is only allowed to summarize facts we already proved—and an automatic fact-checker throws away any sentence where the writer invents a file, guesses a line number, or claims the code is 100% secure.
- **Technical:** `AiProvider` interface implemented by `GeminiProvider` (`@google/genai` with `responseJsonSchema: z.toJSONSchema(schema)`), `NullProvider`, and test-only `FakeProvider`. Uses `<UNTRUSTED_REPOSITORY_DATA>` prompt-injection delimiters, `redactSecrets()`, RPM throttling, and `validateClaims()` (`packages/ai/src/validator.ts`).

### Static Analysis (`packages/analyzer`, `packages/graph`, `packages/rules`)

- **Simple:** Instead of guessing from text or running risky code, CodeAtlas reads JS, TS, and Java files like a compiler does, maps every connection between files and functions, checks for loops and security red flags, and counts everything it skipped or could not resolve.
- **Technical:** `ts-morph` (TypeScript 6 AST) + `web-tree-sitter` (`tree-sitter-java.wasm`) extract symbols, imports, routes, models, complexity, and call sites -> `graphBuilder.ts` builds a confidence-tagged directed multigraph, Tarjan SCC cycles, and reverse-BFS impact -> `flowInference.ts` runs DFS flow tracing -> `runRuleEngine()` runs 16 rules + OSV.dev batch advisories.

### Deployment (Docker + Render + Atlas)

- **Simple:** The entire app (website + backend) is packed into one locked, lightweight shipping container (`Dockerfile`) that Render builds directly from GitHub and connects to MongoDB Atlas using environment variables.
- **Technical:** Two-stage `node:24-slim` build (`builder` runs `npm ci && npm run build`; `runner` runs `npm ci --omit=dev`, copies only `dist/`, runs as `USER node`, exposes `10000`, binds `0.0.0.0:$PORT`, health-checks `/health`). Configured declaratively in `render.yaml`.

---

## 4. Top 40 Technical Interview Questions & Answers

1. **Q: How does CodeAtlas AI ensure a repository's code is never executed?**
   - **A:** Ingestion only downloads and extracts files via `tar@8`, and analysis invokes pure AST parsers (`ts-morph` in-memory and `web-tree-sitter` WASM). Zero `npm install`, build scripts, or test runners run. P2 sandbox execution is gated off by `ENABLE_TEST_SANDBOX=false` (`503 FEATURE_UNAVAILABLE`).

2. **Q: Explain the exact lifecycle of `POST /api/v1/analyses`.**
   - **A:** Validates session/CSRF/Origin -> Zod + `parseGitHubRepoUrl` -> checks `Idempotency-Key` -> checks 85% DB capacity guard -> increments daily `JobsUsageModel` quota -> fetches GitHub metadata + pinned SHA -> checks FR-05 SHA cache (cloning if hit) -> inserts `Analysis` (`status: 'queued'`) + `AnalysisHistory` -> triggers `claimAndRunNextJob()` -> returns `202`.

3. **Q: How does FR-05 analysis caching work safely across different users?**
   - **A:** `analysisRoutes.ts` searches `AnalysisModel` for matching `{ repositoryId, commitSha, analyzerVersion, scopePath, status: $in ['succeeded', 'partial'] }`. On a hit, `cloneCachedAnalysis()` creates a fresh `Analysis` owned by the new requester with its own `expiresAt` and clones derived documents so User A deleting their history never breaks User B.

4. **Q: What is the unified node key format and why is it important?**
   - **A:** `makeNodeKey()` produces `kind:path#qualifiedName(signature)` (e.g., `function:server/src/controllers/orderController.ts#listOrders(req,res)`). Using one canonical key across Relations, Flowchart, Findings, and Recommendations enables exact `?node=` deep-link cross-navigation across all four tabs.

5. **Q: How are Express router mounts like `app.use('/api/orders', orderRouter)` resolved?**
   - **A:** `TypeScriptParser` records `expressRouterMounts` (`{ prefix: '/api/orders', routerName: 'orderRouter' }`) and each route's `routerVar`. In `packages/analyzer/src/index.ts`, after resolving imports across files, it maps `importedFile#routerName -> prefix` and prepends `/api/orders` to `orderRouter.get('/')` -> `GET /api/orders`.

6. **Q: How does CodeAtlas connect a React `fetch('/api/orders')` call to an Express route?**
   - **A:** `TypeScriptParser` detects `fetch`/`axios` calls, normalizes `${var}` template segments to `:param`, and extracts HTTP method. In `graphBuilder.ts`, it looks up `METHOD /normalized/path` in `routeNodeKeyMap` and adds a `requests_api` edge **only when exactly one server route matches**; otherwise it emits an `unresolved` flow node and increments `unresolvedCalls`.

7. **Q: How does `JavaParser` resolve Spring Boot `@RestController` routes and DI service calls?**
   - **A:** It walks Tree-sitter `class_declaration` modifiers for `@RestController` and `@RequestMapping` base paths, then combines method `@GetMapping/@PostMapping/...` annotations. A first pass over `field_declaration` maps field names to declared types (`userService -> UserService`) so `userService.findAll()` resolves to `UserService.findAll` at `medium` confidence.

8. **Q: How is cyclomatic complexity calculated in `TypeScriptParser` and `JavaParser`?**
   - **A:** Starts at `1` per function/method and increments for every branching AST node (`if`, `for`, `for..in`, `for..of`, `while`, `do`, `case`, `catch`, ternary `?:`, and logical `&&`, `||`, `??`). Rule `MNT-01` flags any non-test function exceeding `15`.

9. **Q: Why does rule `REL-02` check the Express major version?**
   - **A:** In Express 4, rejected promises inside `async` route handlers are not caught automatically and can hang requests or crash Node; Express 5 forwards them natively to error middleware. `detector.ts` extracts `expressMajorVersion`, and `rel02AsyncExpressNoErrorPath` skips Express 5+ projects (verified by a negative unit test).

10. **Q: How does `detectImportCycles()` work?**
    - **A:** Implements Tarjan's Strongly Connected Components (SCC) algorithm in $O(V + E)$ over file-level `imports` edges (`graphBuilder.ts`). Any SCC with 2+ files is reported as a circular dependency cycle (`MNT-03`) and surfaced in Relations and Report.

11. **Q: How does reverse Impact View (`computeImpact`) work?**
    - **A:** Builds a reverse adjacency map (`to -> from`) over non-`contains` edges and runs Breadth-First Search from the selected node up to `depth = 3` (max 200 nodes), labelling upstream dependents _Potentially affected_ with hop depth.

12. **Q: How does Flowchart prevent infinite loops on recursive functions?**
    - **A:** `inferExecutionFlows()` tracks `activeStack` (current DFS call stack). Encountering an ancestor emits a flow edge with `isBackEdge: true` (`label: 'recursive'`) instead of recursing infinitely.

13. **Q: How is path confidence computed in Flowchart?**
    - **A:** `weakestConfidence(a, b)` propagates the minimum edge confidence (`high` > `medium` > `low`) along each path—a chain is never more confident than its weakest link.

14. **Q: How do you guarantee a graph with thousands of symbols doesn't freeze the UI?**
    - **A:** Server-side `aggregateGraphView()` defaults to `directory` level and enforces a strict 300-node / 600-edge cap (auto-rolling up to directory view with `truncated: true`). On the client, `elkLayout.ts` runs ELK inside a Web Worker with memoized coordinate caching, and `@xyflow/react` enables `onlyRenderVisibleElements`.

15. **Q: How does the 16-rule engine guarantee zero unbacked findings?**
    - **A:** In `packages/rules/src/index.ts`, `runRuleEngine()` checks `if (f.evidenceIds.length === 0) continue;` and deduplicates by SHA-256 `fingerprint`. Every evidence item is created via `createEvidenceStore().addEvidence()`, which redacts secrets and hashes content.

16. **Q: How does `MNT-02` detect duplicated code blocks?**
    - **A:** `maintainabilityRules.ts` strips line comments, tokenizes identifiers/numbers/operators into a normalized stream, hashes sliding 30-token windows with SHA-1 (step 10), and flags matching windows across distinct locations/files.

17. **Q: Why is `MNT-04` explicitly worded "Possibly unused export" instead of "Unused export"?**
    - **A:** Static analysis cannot see dynamic `import()`, reflection, dependency injection, or external npm package consumers. Calling an export "unused" would be dishonest; calling it "Possibly unused" accurately reflects static uncertainty.

18. **Q: How does secret redaction work across the entire pipeline?**
    - **A:** `packages/shared/src/redaction.ts` defines regex patterns for GitHub PATs, AWS keys, Google API keys, Stripe/OpenAI/Slack tokens, PEM private keys, DB URIs with credentials, and high-entropy (`shannonEntropy >= 3.0`) assignments, plus `redactEnvContent()` for `.env` files. It runs in `createEvidenceStore()`, `GeminiProvider`, `GET /source`, Pino `redact` config, and `pdfGenerator.ts`.

19. **Q: How does `validateClaims()` reduce AI hallucinations?**
    - **A:** Rejects any claim failing `ClaimSchema`, having empty/unknown `evidenceIds`, referencing a file path not in `fileLineCounts`, citing line numbers outside `[1, maxLines]`, or matching `FORBIDDEN_CLAIMS_RE` (_tests passed_, _runtime verified_, _100% secure_), and strips all URLs.

20. **Q: How do you handle prompt injection inside a repository's README or comments?**
    - **A:** Repository data is serialized inside `<UNTRUSTED_REPOSITORY_DATA>` tags, `SYSTEM_BASE_PROMPT` forbids treating it as instructions, Gemini has zero tools/network/secrets, responses must satisfy `responseJsonSchema`, `validateClaims()` blocks forbidden assertions, and React renders plain text only.

21. **Q: How does the app behave when `AI_PROVIDER=null` or Gemini fails?**
    - **A:** `NullProvider` throws `AiUnavailableError`, `worker.ts` marks the `ai` stage `skipped` and `report.aiStatus = 'unavailable'`, and completes all deterministic views cleanly without fabricating placeholder AI text.

22. **Q: How does the P1 diff approval prevent a "bait-and-switch" attack where a diff changes after review?**
    - **A:** `codeChangeService.ts` computes SHA-256 `diffHash` over the unified diff. `POST /code-changes/:id/approval` requires the client to send back that exact `diffHash`; any mismatch returns `409 DIFF_CHANGED`. `applyApprovedChangeToOverlay` verifies `approval.hash === change.diffHash` before applying.

23. **Q: Which files are blocked from ever being modified by proposed diffs?**
    - **A:** `validateProposedDiffPaths()` (`packages/ai/src/validator.ts`) rejects >3 files, any file outside the finding's `affectedFiles`, `.github/workflows/*`, `package-lock.json`, `yarn.lock`, `pnpm-lock.yaml`, `package.json`, `pom.xml`, `build.gradle*`, and `.env*`.

24. **Q: What happens when a user clicks "Apply to Isolated Overlay & Syntax Check"?**
    - **A:** Re-applies the approved diff in memory against the pinned file content, runs `TypeScriptParser` or `JavaParser` to check syntax diagnostics, stores `applyResult` with `label: 'Implemented (not tested)'`, transitions recommendation state to `Implemented`, and never pushes to GitHub.

25. **Q: How does your MongoDB lease job queue recover if the Render container crashes mid-analysis?**
    - **A:** `claimAndRunNextJob()` sets `leaseUntil = now + 60s` and refreshes it every 15s. If the process crashes, the lease expires after 60s and the next container's query (`status: 'running', leaseUntil <= now`) reclaims and retries the job (up to 3 attempts with 10s/60s/300s backoff).

26. **Q: Why does `worker.ts` delete partial outputs at the start of `executeAnalysisJob()`?**
    - **A:** To make job retries idempotent—if a previous attempt crashed halfway through Stage 5 (`relate`), clearing partial relations/flows/evidence/findings before retrying prevents duplicate key collisions.

27. **Q: How does SSE progress work on browser reconnect?**
    - **A:** `GET /analyses/:id/events` immediately replays the current `analysis.stages` array from MongoDB, ends with `complete` if already finished, or subscribes to `analysisEvents` with a 15s `: keepalive` comment heartbeat and cleans up listeners on `req.on('close')`.

28. **Q: How does authentication prevent session fixation and token theft?**
    - **A:** Login deletes the previous session and issues a new 256-bit random session ID (rotation). Only its SHA-256 `tokenHash` is stored in MongoDB, and cookies are `HttpOnly`, `SameSite=Lax`, and `Secure` (`__Host-sid`) in production.

29. **Q: How does guest-to-user conversion (`AU-07`) work on login?**
    - **A:** `transferGuestAnalysesToUser()` in `authRoutes.ts` updates `owner` to `{ type: 'user', id: userId }` and clears `expiresAt: null` across all 8 analysis-derived collections, creates `AnalysisHistory` rows, and deletes the guest session.

30. **Q: Why do `POST /auth/register` and `POST /auth/password/forgot` always return `202` with identical messages?**
    - **A:** To prevent account enumeration—an attacker cannot probe which emails are registered by observing `409` vs `201` or `404` vs `200` responses.

31. **Q: How does `requireAnalysisOwnership()` enforce both authorization and guest expiration?**
    - **A:** It loads the `Analysis`, immediately rejects if `analysis.expiresAt <= Date.now()` (closing the ~60s MongoDB TTL sweep window), compares `owner.type` + `owner.id` against the session, and throws `404 NOT_FOUND` on any mismatch.

32. **Q: How does `POST /auth/google` prevent account takeover of existing password accounts?**
    - **A:** If a Google login matches an email with a **verified** password account, it returns `409 ACCOUNT_LINK_REQUIRED` instead of merging silently. If the existing password account was **unverified**, it clears the unverified `passwordHash` before linking `googleSub`.

33. **Q: How does `safeExtractTarGz` block Tar-Slip and Symlink attacks?**
    - **A:** Iterates `tar.entries()` rejecting any entry whose `type` is not `File` or `Directory` (blocks symlinks/hardlinks), rejecting leading `/`, `\0`, Windows drive letters, or `..` segments, verifying `path.resolve(destDir, relPath).startsWith(resolvedDest + path.sep)`, and capping entries (10,000) and total bytes (60 MB).

34. **Q: Why did `parseGitHubRepoUrl` need a regex check in addition to `new URL().port`?**
    - **A:** WHATWG `URL` normalizes default scheme ports (`https://github.com:443/a/b` -> `parsed.port === ''`). Checking `/^https:\/\/[^/]+:\d+/i.test(trimmed)` caught explicit `:443` ports in unit tests.

35. **Q: How does `Mongoose 9` `sanitizeFilter: true` interact with internal server queries?**
    - **A:** `sanitizeFilter` wraps plain `{ $in: ... }` / `{ $lte: ... }` objects in `$eq` to block NoSQL injection. Internal server-constructed operators must be explicitly wrapped in `mongoose.trusted(...)` while user inputs remain strictly Zod-validated primitives.

36. **Q: How does `pdfGenerator.ts` generate charts and a Table of Contents without Chromium?**
    - **A:** Uses `pdfmake` with embedded VFS Roboto fonts, declarative `{ toc: { ... } }` paired with `tocItem: true` headings for automatic page numbers, `headerRows: 1` for repeating table headers, and `buildBarChartSvg()` to embed crisp inline vector `<svg>` charts via `svg-to-pdfkit`.

37. **Q: How does `checkStorageCapacity()` protect MongoDB Atlas Free's 512 MB limit?**
    - **A:** Calls `mongoose.connection.db.stats()` and compares `storageSize` against `85%` of `STORAGE_BUDGET_MB` (default `450 MB`), rejecting new jobs with `503 CAPACITY_REACHED` before Atlas locks writes.

38. **Q: Why does `apps/web/src/index.css` import `@fontsource-variable/*` instead of Google Fonts CDN?**
    - **A:** Self-hosted WOFF2 fonts eliminate third-party network latency, prevent privacy leakage to external CDNs, and work cleanly under our strict Helmet CSP (`fontSrc: ["'self'", 'data:']`).

39. **Q: How are Recharts and React Flow made accessible for keyboard and screen-reader users?**
    - **A:** Every Recharts chart in `ReportTab.tsx` is paired with a semantic HTML `<table>`; `RelationsTab.tsx` offers a full **Table** view (default on <768px); `FlowchartTab.tsx` offers a nested **Outline** view; and all certainty/severity indicators use both icon and text label.

40. **Q: How do you ensure `FakeProvider` or test GitHub/Google overrides can never be triggered in production?**
    - **A:** `FakeProvider`, `setGitHubClientForTests`, `setGoogleVerifierForTests`, `setWorkerTestOverrides`, and `loadEnv()` (`AI_PROVIDER=fake`) all throw an immediate Error whenever `process.env.NODE_ENV === 'production'`.

---

## 5. 15 Questions on "Why Did You Select This Technology?"

1. **Q: Why TypeScript `6.0.3` instead of `7.1.2`?**
   - **A:** TS 7 (`tsgo`) removed the JS programmatic Compiler API needed by `ts-morph@29` and `typescript-eslint@8.77` (`<6.1.0` peer range).
2. **Q: Why `ts-morph` instead of Babel or Tree-sitter for JS/TS?**
   - **A:** `ts-morph` sits directly on TypeScript's own parser, giving first-class TS 6 syntax diagnostics, JSX/TSX handling, and ergonomic high-level helpers (`getFunctions()`, `getImportDeclarations()`, `forEachDescendant`) with minimal boilerplate.
3. **Q: Why `web-tree-sitter` + `@vscode/tree-sitter-wasm` for Java instead of JavaParser or native `node-tree-sitter`?**
   - **A:** Zero JVM memory overhead (critical on 512 MB Render containers) and zero native C++ `node-gyp` build issues across Windows and Linux Docker.
4. **Q: Why Express 5 instead of Fastify or NestJS?**
   - **A:** Small footprint, native async error forwarding in v5, trivial single-origin static SPA serving, and zero DI boilerplate on top of our already modular `packages/*` architecture.
5. **Q: Why MongoDB + Mongoose instead of PostgreSQL?**
   - **A:** Heterogeneous nested analysis documents (reports, flow arrays, parser facts), built-in TTL indexes for 24h guest auto-expiry, and atomic `findOneAndUpdate` for a Redis-free job queue.
6. **Q: Why stateful MongoDB sessions instead of stateless JWTs?**
   - **A:** Instant server-side revocation on logout, password reset (`SessionModel.deleteMany({ userId })`), and account deletion, plus seamless guest-session identity tracking without JWT blocklists.
7. **Q: Why Argon2id (`argon2`) instead of `bcrypt`?**
   - **A:** Argon2id is memory-hard (configured to 19 MiB), resisting GPU/ASIC cracking far better than bcrypt and avoiding bcrypt's 72-byte password truncation limit.
8. **Q: Why `@xyflow/react` + `elkjs` instead of Cytoscape.js or D3?**
   - **A:** Custom interactive React node cards are effortless in React Flow, ELK runs cleanly in a Web Worker for layered DAGs, and our 300-node cap keeps DOM rendering smooth.
9. **Q: Why CodeMirror 6 (`@codemirror/merge`) instead of Monaco Editor?**
   - **A:** CodeMirror 6 is significantly smaller (~155 KB gzip lazy chunk vs. multi-MB Monaco workers) and ships an official read-only `MergeView` with JS/TS/Java syntax support.
10. **Q: Why `pdfmake` instead of Puppeteer / Playwright PDF rendering?**
    - **A:** Headless Chromium consumes hundreds of MB of RAM and breaks on 512 MB free containers; `pdfmake` generates vector PDFs with TOC, page numbers, repeating headers, and SVG charts in pure Node.js.
11. **Q: Why TanStack Query + Zustand instead of Redux Toolkit?**
    - **A:** TanStack Query eliminates manual loading/caching/polling boilerplate for server state; Zustand manages tiny UI flags in ~20 lines with zero Provider/reducer ceremony.
12. **Q: Why Tailwind CSS 4 + selective Radix primitives instead of MUI or Ant Design?**
    - **A:** Complete control over our restrained dark-first design tokens (`#0B1020`, `#121829`, `#4F8CFF`), WCAG contrast compliance, minimal CSS (`12.78 KB` gzip), and zero third-party visual bloat.
13. **Q: Why Motion instead of GSAP, Lenis, Rive, or Spline?**
    - **A:** MIT license, React-native `<MotionConfig reducedMotion="user">`, no wheel-scroll conflict with React Flow canvas zoom (Lenis), and no heavy 3D/runtime payloads (Spline/Rive).
14. **Q: Why Resend/Brevo HTTPS Email APIs instead of Nodemailer SMTP?**
    - **A:** Render Free blocks outbound SMTP ports (25/465/587); HTTPS REST APIs work reliably over port 443.
15. **Q: Why SSE instead of WebSockets for analysis progress?**
    - **A:** Progress updates are strictly one-way (server -> client). SSE runs over standard HTTP, auto-reconnects, requires zero extra socket library, and works smoothly behind Render's HTTP proxy.

---

## 6. 10 Challenging Questions About Limitations & Trade-Offs

1. **Q: Your AST parser runs inside the Express process instead of `worker_threads`—won't a 600-file TypeScript repo block HTTP requests?**
   - **A:** Yes—that is a real, audited trade-off today (`PROJECT_IMPLEMENTATION_AUDIT.md`). For v1 on a single 0.1 CPU Render Free instance, `ts-morph` runs in-process with `isRunningJob` limiting concurrency to 1. The next production hardening step is moving `analyzeDirectory()` into a Node `worker_threads` worker with a 5s per-file abort watchdog, and on paid infrastructure running `queue.ts` in a dedicated Render Background Worker service (already decoupled by MongoDB).

2. **Q: Your short-window rate limiter uses an in-memory `Map`—what breaks if you scale to 3 containers?**
   - **A:** Each container would track its own 15-minute window, multiplying effective burst allowance by 3x (and resetting on restart). Daily analysis quotas already persist in MongoDB (`JobsUsageModel`), and moving `rateLimit.ts` to Redis or MongoDB TTL counters is a straightforward 1-file swap when scaling horizontally.

3. **Q: What can your static call resolver NOT resolve?**
   - **A:** Dynamic `import(variable)`, computed property calls (`obj[fn]()`), JS `Proxy`/reflection, NestJS/Spring runtime DI with multiple bean implementations of one interface, and `eval()`. Rather than guessing and polluting the graph with false edges, `graphBuilder.ts` drops ambiguous calls and honestly displays `unresolvedCalls`.

4. **Q: Why not execute repository tests right inside the API container?**
   - **A:** Running `npm test` or `mvn test` on an untrusted public GitHub repo inside the API container is an immediate Remote Code Execution (RCE) vulnerability—malicious `postinstall` or test scripts could read `MONGODB_URI`, `SESSION_SECRET`, and `AI_API_KEY`. Real test execution requires a separate disposable rootless sandbox host with zero secrets and network off during tests (PRD P2).

5. **Q: Does `validateClaims()` guarantee zero AI hallucinations?**
   - **A:** No—and we never claim it does. `validateClaims()` guarantees **referential integrity** (evidence IDs exist, cited files exist, line ranges are in bounds, forbidden runtime/security claims are rejected). A model can still misinterpret valid evidence semantically, which is why AI output is always labelled **`AI interpretation`** alongside clickable **View evidence** buttons.

6. **Q: Why did you install `yauzl` and 6 `@radix-ui/*` packages that aren't imported yet?**
   - **A:** During initial workspace scaffolding we included standard archive and Radix primitives; GitHub's archive download ended up using `.tar.gz` via `tar@8` and filters used accessible native `<select>` + React Router `<NavLink>`. Vite tree-shakes unused frontend packages out of production bundles, and removing unused manifests is logged as a clean follow-up in our audit report.

7. **Q: Why didn't you test `osvClient.ts` and `GeminiProvider` in `npm test`?**
   - **A:** Automated CI tests must be deterministic and work without paid API keys or flaky external networks, so `osvLookup` and `AiProvider` were isolated behind injectable interfaces (`NullProvider` / stubbed OSV). Adding mocked-`fetch` unit tests for `queryOsvAdvisories` and `GeminiProvider` retry/429 paths is an easy coverage win.

8. **Q: What happens on Render Free when the instance sleeps after 15 idle minutes while a job is queued?**
   - **A:** Render Free spins down idle instances and wipes ephemeral disk (`/tmp`). Because job state lives in MongoDB (`AnalysisModel`), when the instance wakes up, `startInProcessWorker()` immediately picks up any `queued` job or any `running` job whose 60s `leaseUntil` expired, re-downloads the pinned tarball, cleans partial docs, and completes cleanly.

9. **Q: Why cap visible graphs at 300 nodes instead of rendering 5,000 nodes with WebGL?**
   - **A:** A 5,000-node hairball is unreadable to a human developer even at 60 fps. Progressive disclosure (`Directory` -> `File` -> `Symbol`), search (`Ctrl+K`), Tarjan cycle banners, and 3-hop Impact View answer real engineering questions faster while keeping rich, accessible React nodes responsive.

10. **Q: You haven't run Playwright E2E or `docker build` locally yet—how confident are you in production readiness?**
    - **A:** Every TypeScript package, API route, Mongoose model, PDF generator, and Vite production bundle is verified by `npm run build` + `npm run lint` + 24/24 Vitest/Supertest/MongoDB tests (83.61% line coverage). Before calling production "verified," we explicitly document in `PROJECT_IMPLEMENTATION_AUDIT.md` that we must run the Docker build on Render (or local Docker Desktop), verify `/health` + `/ready` against Atlas, and run `tests/e2e/core.spec.ts` against the live URL.
