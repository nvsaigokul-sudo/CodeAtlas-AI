# CodeAtlas AI

> **Understand your codebase. See the bigger picture — with verifiable source evidence for every claim.**

CodeAtlas AI is a full-stack repository intelligence platform for public GitHub repositories. Given a public GitHub URL, it pins the repository to an exact commit SHA, extracts and parses the source tree without ever executing untrusted code, and produces four interconnected engineering views backed by deterministic static analysis and optional evidence-grounded hybrid AI.

- **Live Deployment:** https://codeatlas-ai-j76j.onrender.com
- **GitHub Repository:** https://github.com/nvsaigokul-sudo/CodeAtlas-AI
- **Assessment Submission Package:** [`docs/FRIGGA_ASSESSMENT.md`](docs/FRIGGA_ASSESSMENT.md) · [`docs/TESTING_REPORT.md`](docs/TESTING_REPORT.md) · [`docs/CODE0_USAGE.md`](docs/CODE0_USAGE.md)

---

## Problem Statement & Solution

### The Problem

Onboarding onto an unfamiliar GitHub repository typically requires hours of manual file browsing, grep searches, and guesswork. Existing AI-only code review tools frequently hallucinate file paths, invent call chains, or omit exact source evidence, while static linters alone fail to explain higher-level architecture, cross-layer execution flows, or repository-specific product opportunities.

### The CodeAtlas AI Solution

CodeAtlas AI combines **deterministic AST/graph/rule analysis** with **evidence-validated hybrid AI**:

1. **Deterministic facts first:** AST parsers (`ts-morph`, `web-tree-sitter` WASM, Kotlin structural parser), a unified multigraph builder, Tarjan SCC cycle detection, DFS flow inference, and 16 static engineering rules establish verifiable facts tied to exact file paths, line ranges, and GitHub permalinks at a pinned commit SHA.
2. **Evidence-grounded AI second:** A shared 4-stage AI pipeline (`GeminiProvider` in production, `OllamaProvider` with Qwen locally for development) interprets only retrieved repository context (`CTX-*` evidence records). Every AI claim is Zod-validated and checked against real files, line bounds, and supplied evidence IDs; unverified claims are dropped.
3. **Zero untrusted execution:** Standard analysis never installs repository dependencies, runs build scripts, or executes cloned code.

---

## Key Features

1. **14-Section Engineering Report & Vector PDF Export**
   - Independently scrollable desktop layout (navigation sidebar + one-section-at-a-time content pane) with a collapsible mobile/tablet drawer.
   - Organized into 14 distinct sections: _Executive Summary, Repository Overview, Project Understanding, Architecture Analysis, Dependency Analysis, Code Quality, Security Assessment, Performance Assessment, Technical Debt, AI Engineering Assessment, Engineering Improvements, Product Feature Improvements, Findings and Evidence_ (with inline line-numbered code evidence blocks), and _Charts and Metrics_.
   - Clear 5-state AI status display (_AI Completed_, _AI Partial_, _Credentials Missing_, _AI Failed_, _Deterministic Only_) and permanent static-analysis scope notices.
   - Server-generated vector PDF export (`GET /api/v1/analyses/:id/report.pdf`) covering all 14 numbered sections, Table of Contents with page numbers, inline SVG charts, coverage appendix, and secret redaction.

2. **Statically Inferred Execution Flowchart**
   - Infers entry-point flows across React Router routes, Express HTTP routes/middleware, Spring Boot `@RestController` endpoints, Java `main` methods, Kotlin Android/Compose activities & composables, and internal calls.
   - Displays a permanent _"Statically inferred. Not runtime verified."_ banner, interactive React Flow graph, node details, source links, and an accessible **Outline** view.

3. **Interactive Relations Multigraph**
   - Three drill-down levels: **Directory**, **File**, and **Symbol** (`@xyflow/react` + off-main-thread `elkjs` Web Worker layout, capped at 300 visible nodes / 600 edges for smooth interaction).
   - **Tarjan SCC** circular import cycle detection, **3-hop Reverse Impact View**, search, relationship filters, and an accessible **Table** mode (default on `<768px` viewports).
   - Provides full directory and file inventory even for repositories written in languages outside AST support.

4. **Dual-Category Improvements & Safe Diff Workflow**
   - **Category A — Code & Engineering Improvements:** Evidence-backed security, reliability, maintainability, and architecture fixes ranked by priority, severity, and effort, with CodeMirror 6 side-by-side/unified diff proposals (<=3 files, protected paths blocked), SHA-256-bound approval, isolated in-memory AST syntax re-check (_Implemented (not tested)_), and downloadable `.patch` files.
   - **Category B — Product Feature Improvements:** Repository-specific proposed new features clearly separated from existing capabilities, detailing problem solved, intended users, backend/frontend/database changes, and related existing modules.

5. **Guest Access, Email Auth & Google Identity Services**
   - Full guest workflow without signup (24-hour TTL expiry enforced in API middleware and MongoDB TTL indexes).
   - Email/password registration and login with Argon2id hashing, HttpOnly `SameSite=Lax` session cookies, session rotation, per-session CSRF tokens, and automatic guest-to-user analysis transfer.
   - Official Google Identity Services sign-in (`GET /api/v1/auth/config` runtime discovery + backend ID token/nonce verification + explicit account-linking guard).

---

## Technology Stack

| Layer                        | Technologies                                                                                                                                                                                                             |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Runtime & Language**       | Node.js 24 LTS, TypeScript `~6.0.3` (strict mode, npm workspaces monorepo)                                                                                                                                               |
| **Frontend**                 | React 19, Vite 8, React Router 7, Tailwind CSS 4, Radix UI primitives, Motion, Lucide, TanStack Query v5, Zustand v5                                                                                                     |
| **Visualizations & Code UI** | `@xyflow/react`, `elkjs` (Web Worker), Recharts, CodeMirror 6 (`@codemirror/merge`)                                                                                                                                      |
| **Backend**                  | Express 5, Mongoose 9, Zod 4, Pino, Helmet, Argon2, `google-auth-library`, `pdfmake`, `tar@8`                                                                                                                            |
| **Static Analysis Parsers**  | `ts-morph` (JS/TS/JSX/TSX), `web-tree-sitter` + `@vscode/tree-sitter-wasm` (Java WASM), custom Kotlin structural parser                                                                                                  |
| **AI & Advisories**          | Shared `AiProvider` architecture (`@google/genai` `GeminiProvider` with `gemini-2.5-flash` in production; `OllamaProvider` with `qwen3.5:4b` locally; `NullProvider` deterministic fallback), OSV.dev batch advisory API |
| **Database**                 | MongoDB Atlas (Mongoose 9 with `sanitizeFilter: true`, `strict: "throw"`, TTL indexes)                                                                                                                                   |
| **Testing & Quality**        | Vitest 5, Supertest, `mongodb-memory-server`, Playwright, ESLint 9 flat config (`jsx-a11y`, `react-hooks`), Prettier, GitHub Actions CI                                                                                  |
| **Deployment**               | Multi-stage `Dockerfile` (`node:24-slim`, non-root `node` user), `render.yaml` (Render Docker), `docker-compose.yml`                                                                                                     |

---

## System Architecture

CodeAtlas AI runs as a **single-origin production service**: Express 5 serves `/api/v1/*` REST/SSE routes and the compiled React 19 SPA (`apps/web/dist`) from the same origin, keeping `__Host-sid` session cookies strictly first-party. Analysis jobs run through a MongoDB lease-backed in-process worker across 9 idempotent stages (`retrieve -> discover -> detect -> parse -> relate -> flow -> rules -> ai -> assemble`), streaming live progress over SSE (`GET /api/v1/analyses/:id/events`).

```mermaid
flowchart LR
  Browser["React 19 SPA (Vite + Tailwind 4)"] -->|"HTTPS REST + SSE"| API["Express 5 API"]
  API --> Auth["Sessions, CSRF, Argon2id, Google GIS & Ownership"]
  API --> DB[("MongoDB Atlas")]
  API --> Queue["MongoDB Lease Queue"]
  Queue --> Worker["In-Process Analysis Worker"]
  Worker --> GH["GitHub REST API & codeload"]
  Worker --> Extract["Safe Tarball Extractor"]
  Extract --> Parsers["ts-morph (JS/TS) + web-tree-sitter (Java) + KotlinParser"]
  Parsers --> Graph["Multigraph, Tarjan SCC & Flow Inference"]
  Graph --> Rules["16 Deterministic Rules + OSV.dev"]
  Rules --> AI["Shared Hybrid AI (Gemini Prod / Ollama Local) + Claim Validator"]
  AI --> DB
  API --> PDF["pdfmake 14-Section Vector PDF"]
```

For full package boundaries, MongoDB schemas, and architectural decisions, see [`docs/architecture.md`](docs/architecture.md) and [`docs/COMPLETE_PROJECT_ARCHITECTURE.md`](docs/COMPLETE_PROJECT_ARCHITECTURE.md).

---

## Application Screenshots

> **Note:** Real screenshots are intentionally not fabricated or AI-generated. To include visual screenshots in this README before final submission, capture live screenshots from https://codeatlas-ai-j76j.onrender.com (or `http://localhost:5173`) and save them under `docs/screenshots/`:
>
> - `docs/screenshots/landing-page.png` — Landing page and repository URL input
> - `docs/screenshots/report-workspace.png` — 14-section Report view showing `AI Completed (gemini · gemini-2.5-flash)` and independent scrolling
> - `docs/screenshots/flowchart-view.png` — Statically inferred execution flowchart and outline panel
> - `docs/screenshots/relations-graph.png` — Directory / File / Symbol Relations graph with Reverse Impact View
> - `docs/screenshots/improvements-view.png` — Code & Engineering Improvements + Product Feature Improvements tabs

---

## Local Installation & Setup

### Prerequisites

- **Node.js 24 LTS** (`node -v` >= `24.0.0`) and **npm 11+**
- **MongoDB** (MongoDB Atlas free M0 cluster, local MongoDB instance, or `docker compose up mongo`)
- Optional for local AI development without consuming Gemini quota: **Ollama** with `qwen3.5:4b` (see [`docs/LOCAL_QWEN_SETUP.md`](docs/LOCAL_QWEN_SETUP.md))

### Setup Steps

```bash
# 1. Clone the repository
git clone https://github.com/nvsaigokul-sudo/CodeAtlas-AI.git
cd CodeAtlas-AI

# 2. Install dependencies across all npm workspaces
npm install

# 3. Create local .env from template (never commit .env)
cp .env.example .env

# 4. Configure MONGODB_URI, SESSION_SECRET, and AI_PROVIDER in .env

# 5. Synchronize MongoDB unique, compound, and TTL indexes
npm run db:indexes
```

---

## Environment Variables (`.env.example`)

All secret values are blank in [`.env.example`](.env.example). Backend credentials are read strictly server-side (`apps/api/src/config/env.ts`) and never embedded in frontend bundles.

| Variable                       | Required            | Default                             | Purpose                                                                       |
| ------------------------------ | ------------------- | ----------------------------------- | ----------------------------------------------------------------------------- |
| `NODE_ENV`                     | Yes                 | `development`                       | `development`, `test`, or `production`                                        |
| `PORT`                         | Yes                 | `4000` (`10000` Docker)             | HTTP listen port                                                              |
| `APP_ORIGIN`                   | Yes                 | `http://localhost:5173`             | Public origin for CSRF `Origin` validation and email links                    |
| `ALLOWED_ORIGINS`              | Optional            | `""`                                | Comma-separated additional allowed origins                                    |
| `MONGODB_URI`                  | Yes                 | —                                   | MongoDB Atlas SRV or local MongoDB URI                                        |
| `SESSION_SECRET`               | Yes                 | —                                   | Random secret (>= 16 chars; use 32+ bytes in production)                      |
| `GOOGLE_CLIENT_ID`             | Optional            | `""`                                | Google OAuth 2.0 Web Client ID (served to UI via `/api/v1/auth/config`)       |
| `GITHUB_TOKEN`                 | Recommended         | `""`                                | Public read-only GitHub PAT (5,000 req/hr vs 60 req/hr unauthenticated)       |
| `AI_PROVIDER`                  | Yes                 | `null` (`ollama` in `.env.example`) | `ollama` (local dev only — blocked in prod), `gemini` (prod), or `null`       |
| `GEMINI_API_KEY`               | If `gemini`         | `""`                                | Google AI Studio Gemini API key (backend-only; also accepts `GOOGLE_API_KEY`) |
| `GEMINI_MODEL`                 | If `gemini`         | `gemini-2.5-flash`                  | Verified Gemini model ID                                                      |
| `OLLAMA_BASE_URL`              | If `ollama`         | `http://localhost:11434`            | Local Ollama endpoint (never used in production)                              |
| `OLLAMA_MODEL`                 | If `ollama`         | `qwen3.5:4b`                        | Local Ollama model tag                                                        |
| `AI_MAX_RPM`                   | Optional            | `10`                                | Per-minute AI request rate throttle                                           |
| `EMAIL_PROVIDER`               | Yes                 | `console`                           | `console` (dev), `resend`, or `brevo`                                         |
| `EMAIL_API_KEY` / `EMAIL_FROM` | If `resend`/`brevo` | `""`                                | HTTPS email API credentials                                                   |
| `STORAGE_BUDGET_MB`            | Optional            | `450`                               | MongoDB capacity guard ceiling (rejects new jobs at 85%)                      |
| `ENABLE_TEST_SANDBOX`          | Yes                 | `false`                             | Keep `false` unless an isolated sandbox runner is attached                    |

---

## Running Locally

```bash
# Development mode: Express 5 API (port 4000) + Vite React 19 dev server (port 5173)
npm run dev
# Open http://localhost:5173

# Production single-origin build & run
npm run build
npm start

# Docker Compose (production container + MongoDB 7 on http://localhost:10000)
docker compose up --build
```

---

## Testing & Verified Results

Full details, file paths, fixture inventories, and test gaps are documented in [`docs/TESTING_REPORT.md`](docs/TESTING_REPORT.md).

```bash
npm run typecheck      # Strict TypeScript 6.0.3 check across all 7 workspaces
npm run lint           # ESLint 9 flat config (TS, React Hooks, jsx-a11y, package boundaries)
npm run format:check   # Prettier formatting check
npm run build          # Full packages + API + Vite SPA production bundle
npm test               # Vitest unit + Supertest/mongodb-memory-server integration suite
npm run test:e2e       # Playwright E2E suite (requires demo server: npx tsx tests/e2e/run-demo-server.ts)
```

**Latest Verified Execution (2026-12-28):**

- **Vitest (`npm test`):** **6 / 6 test files passed, 33 / 33 tests passed** (`shared`, `analyzer`, `graph`, `rules`, `ai`, and full API `integration` suites).
- **Playwright (`npm run test:e2e`):** **2 / 2 E2E tests passed** across `1440px`, `1280px`, `768px`, `390px`, and `360px` viewports (verifying independent Report scrolling, 14-section navigation, mobile drawer, and all 4 tabs).
- **Typecheck, Lint, Format & Build:** All passed with 0 errors and 0 warnings (`npm audit --omit=dev`: 0 production vulnerabilities).
- **Live Render Verification (`https://codeatlas-ai-j76j.onrender.com`):** Verified `/health`, `/ready`, `/api/v1/auth/config` (`googleConfigured: true`), `/api/v1/ai/health` (`provider: "gemini"`, `model: "gemini-2.5-flash"`, `available: true`), a live Gemini-powered `expressjs/cors` analysis (`AI Completed`, 8 engineering + 4 product feature recommendations), and a `119,202`-byte 14-section PDF download.

---

## AI Integration

CodeAtlas AI uses **one shared hybrid AI architecture** (`packages/ai`) with interchangeable provider adapters:

- **Production (Render):** `GeminiProvider` (`@google/genai`, default `gemini-2.5-flash`, Zod v4 JSON schema sanitization, `thinkingConfig: { thinkingBudget: 0 }`, zero-token `models.get` health check, secret-redacted error classification).
- **Local Development:** `OllamaProvider` (`qwen3.5:4b` via local Ollama) for quota-free testing. Strictly blocked at startup when `NODE_ENV=production`.
- **4-Stage Grounded Workflow:** (1) Repository Understanding & Architecture -> (2) Engineering Quality, Security, Performance & Debt Assessment -> (3) Evidence-Grounded Engineering Improvements -> (4) Project-Specific Product Feature Recommendations.
- **Anti-Hallucination & Prompt-Injection Guardrails:** Repository content is wrapped in `<UNTRUSTED_REPOSITORY_DATA>` delimiters; every AI output is validated against Zod schemas and verified evidence IDs/file paths/line counts. If AI fails or is unconfigured, deterministic analysis remains independently available.

See [`docs/AI_ANALYSIS_ARCHITECTURE.md`](docs/AI_ANALYSIS_ARCHITECTURE.md) and [`docs/GEMINI_AI_IMPLEMENTATION.md`](docs/GEMINI_AI_IMPLEMENTATION.md).

---

## Security Considerations

- **SSRF & Archive Safety:** Strict `https://github.com/{owner}/{repo}` parsing; requests only hit `api.github.com` and `codeload.github.com` with redirect host checks. Streaming `tar@8` extraction blocks symlinks, hardlinks, absolute paths, and `..` traversal inside isolated per-job temp directories cleaned in `finally`.
- **Authentication & CSRF:** Argon2id password hashing, SHA-256 hashed 256-bit session tokens, `__Host-sid` cookies (`HttpOnly`, `Secure`, `SameSite=Lax`), constant-time `X-CSRF-Token` verification, `Origin` allowlisting, and server-side Google ID token + nonce validation with explicit account-link checks.
- **Ownership & NoSQL Injection Defense:** Centralized `requireAnalysisOwnership` verifies owner identity and `expiresAt > now` (returning `404` to prevent enumeration). `mongoose.set('sanitizeFilter', true)` and `strict: 'throw'` schemas defend against NoSQL injection.
- **Secret Redaction:** Secrets and `.env` values are scrubbed with `[REDACTED_SECRET]` prior to MongoDB persistence, logging, AI prompts, UI display, and PDF export.

---

## Known Limitations

- **Static Analysis Only:** Repository code is never compiled or executed; tests are not run, and results are not a certified security audit.
- **AST Language Coverage:** Full AST symbol extraction, call graphs, and flow inference cover **JavaScript, TypeScript, Java, and Kotlin**. Other languages receive directory/file inventory and manifest detection only.
- **Dynamic Dispatch:** Computed imports, reflection, and runtime dependency injection cannot be resolved statically and are reported in `unresolvedCalls`.
- **Isolated Test Sandbox Disabled by Default:** With `ENABLE_TEST_SANDBOX=false`, applied diffs stop at **Implemented (not tested)** after in-memory AST syntax verification.
- **Public Repositories & Render Free Tier:** Public GitHub repositories only; Render Free (512 MB RAM, 0.1 CPU) sleeps after 15 minutes of inactivity (~60s cold start).

---

## Documentation Index

| Document                                                                 | Purpose                                                                            |
| ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| [`docs/FRIGGA_ASSESSMENT.md`](docs/FRIGGA_ASSESSMENT.md)                 | Complete Frigga Cloud Labs technical assessment report                             |
| [`docs/TESTING_REPORT.md`](docs/TESTING_REPORT.md)                       | Complete test suite inventory, commands, executed results, and coverage gaps       |
| [`docs/CODE0_USAGE.md`](docs/CODE0_USAGE.md)                             | Code0 VS Code extension development log and evidence checklist                     |
| [`docs/architecture.md`](docs/architecture.md)                           | Core system architecture, package boundaries, and security model                   |
| [`docs/api.md`](docs/api.md)                                             | Full `/api/v1` REST and SSE endpoint reference                                     |
| [`docs/setup.md`](docs/setup.md)                                         | Local setup, MongoDB Atlas, GitHub, Google OAuth, Gemini, and Ollama configuration |
| [`docs/deployment.md`](docs/deployment.md)                               | Render Docker and MongoDB Atlas production deployment guide                        |
| [`docs/performance.md`](docs/performance.md)                             | Bundle measurements, pipeline timings, and accessibility verification              |
| [`docs/AI_ANALYSIS_ARCHITECTURE.md`](docs/AI_ANALYSIS_ARCHITECTURE.md)   | Hybrid AI context builder, stages, and evidence validation design                  |
| [`docs/GEMINI_FINAL_ROOT_CAUSE.md`](docs/GEMINI_FINAL_ROOT_CAUSE.md)     | Production Gemini root-cause audit and resolution                                  |
| [`docs/GEMINI_FINAL_VERIFICATION.md`](docs/GEMINI_FINAL_VERIFICATION.md) | Verified Gemini connectivity and real-repository analysis results                  |
| [`docs/GOOGLE_OAUTH_SETUP.md`](docs/GOOGLE_OAUTH_SETUP.md)               | Google Identity Services configuration guide                                       |
| [`docs/LOCAL_QWEN_SETUP.md`](docs/LOCAL_QWEN_SETUP.md)                   | Local Ollama + Qwen development setup                                              |
