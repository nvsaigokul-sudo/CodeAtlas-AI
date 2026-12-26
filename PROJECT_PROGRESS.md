# CodeAtlas AI — Project Progress

Last updated: 2026-12-26

## Status Overview

### Completed Features

- **Stage 1 — PRD Analysis & Checklist:** Documented in `docs/decisions/stage1-analysis.md`.
- **Stage 2 — Tool Selection & License Report:** Documented in `docs/decisions/tools.md` (verified versions, licenses, TS 6.x pin per D10, WASM Java grammar via `@vscode/tree-sitter-wasm`).
- **Stage 3 — Monorepo, Toolchain & Docker:** npm workspaces (`apps/web`, `apps/api`, `packages/{shared,analyzer,graph,rules,ai}`), strict TypeScript `~6.0.3`, Tailwind CSS 4, ESLint 9 flat config, Prettier, `.env.example`, GitHub Actions CI (`.github/workflows/ci.yml`), multi-stage `Dockerfile`, `.dockerignore`, `render.yaml`, and `docker-compose.yml`.
- **Stage 4 — Dark-First Design System:** CSS tokens (`#0B1020`, `#121829`, `#1A2236`, `#2A344D`, `#E7ECF5`, `#9AA6BF`, `#4F8CFF`, `#2DD4BF`), self-hosted Inter & JetBrains Mono, WCAG AA contrast, label+icon evidence & severity badges, reduced-motion support.
- **Stage 5 — Full Backend & Core Analysis Packages:**
  - `@codeatlas/shared`: FR-02/SSRF GitHub URL validator, secret redaction, Zod schemas, error codes, recommendation state machine.
  - `@codeatlas/analyzer`: Discovery/exclusion filters, framework/dependency detector, `ts-morph` JS/TS parser, `web-tree-sitter` WASM Java parser, 7 test fixtures with manifests.
  - `@codeatlas/graph`: Multigraph builder, directory/file/symbol aggregator (300-node cap), Tarjan SCC cycle detection, reverse Impact View, DFS static flow inference.
  - `@codeatlas/rules`: All 16 deterministic rules (`SEC-01..06` incl. OSV.dev, `REL-01..03`, `MNT-01..04`, `TST-01`, `DOC-01`, `IMP-01`), redacted evidence store, priority-ranked recommendations.
  - `@codeatlas/ai`: `AiProvider`, `GeminiProvider`, `NullProvider`, `FakeProvider` (blocked in prod), prompt-injection delimiters, strict claim & diff-path validator.
  - `@codeatlas/api`: Express 5, 15 Mongoose 9 models + indexes + `sanitizeFilter`, Argon2id auth, email verification, password reset, Google GIS verification, guest sessions + 24h expiry + transfer, centralized `404` ownership service, MongoDB lease queue + SSE progress, `pdfmake` vector PDF export, P1 diff proposal + SHA-256 approval + isolated overlay syntax check + `.patch` download.
- **Stage 5 — Full Frontend (`apps/web`):** Landing page, Auth/Settings pages, collapsible History sidebar, Workspace shell + live SSE stage progress + `Ctrl/Cmd+K` command search, Report tab (7 sections, Recharts + data tables, Evidence modal, PDF download), Flowchart tab (`@xyflow/react` + `elkjs` worker + Outline view), Relations tab (Directory/File/Symbol, cycles banner, Impact View, Table view), Improvements tab (filters, cross-links, CodeMirror 6 MergeView, SHA-256 approval, overlay apply, `.patch` download, pinned queue).
- **Stage 7 — Documentation:** Detailed `README.md`, `docs/architecture.md`, `docs/api.md`, `docs/setup.md`, `docs/deployment.md`, `docs/performance.md`, and `docs/test-results/vitest-summary.txt`.

### In-Progress / Pending Items

- **Live Cloud Deployment & Smoke Verification:** Requires owner to configure Render + MongoDB Atlas + optional GitHub/Google/Gemini/Email environment variables.
- **P2 Sandbox Test Execution:** Explicitly disabled (`ENABLE_TEST_SANDBOX=false`) per PRD D1 pending owner approval and separate disposable sandbox host.

## Test Results

- **TypeScript 6.0.3 Build (`npm run build`):** Passed (7/7 workspaces, 0 errors; Landing JS = 187.03 kB gzip).
- **ESLint (`npm run lint`):** Passed (0 errors, 0 warnings).
- **Prettier (`npm run format:check`):** Passed.
- **Vitest (`npm test`):** **24 passed, 0 failed** across 6 test files (`shared`, `analyzer`, `graph`, `rules`, `ai`, `tests/integration/api.test.ts`). Saved in `docs/test-results/vitest-summary.txt`.

## Known Issues & External Requirements

- Live deployment requires setting `MONGODB_URI`, `SESSION_SECRET`, `APP_ORIGIN`, and optional `GITHUB_TOKEN`, `GOOGLE_CLIENT_ID`/`VITE_GOOGLE_CLIENT_ID`, `AI_API_KEY`, and `EMAIL_API_KEY` in Render / `.env`.
- Browser visual walkthrough was canceled by user mid-run to prioritize Docker + Render setup and GitHub push; Playwright E2E spec (`tests/e2e/core.spec.ts`) is ready to run against any deployed or local instance.

## Architectural Decisions Log

- **ADR-001 (D10):** Pin `typescript` to `~6.0.3` across all workspaces because `7.x` removes the JS Compiler API required by `ts-morph` and `typescript-eslint`.
- **ADR-002:** Use `web-tree-sitter` + `@vscode/tree-sitter-wasm` (`tree-sitter-java.wasm`) for zero-JVM, zero-native-compile Java AST parsing.
- **ADR-003:** Normalize all analyzed repository paths to POSIX forward slashes (`/`) for OS-independent node keys, evidence records, and GitHub permalinks.
- **ADR-004:** Multi-stage `node:24-slim` Docker image running as non-root `node` user on `0.0.0.0:$PORT` (default `10000`) for Render Docker single-origin deployment.
