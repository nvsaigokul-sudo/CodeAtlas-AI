# CodeAtlas AI — Architecture Documentation

## 1. High-Level System Overview

CodeAtlas AI runs as a **single-origin web application**: Express 5 serves both `/api/v1/*` and the compiled React 19 SPA from `apps/web/dist`. In development, Vite proxies `/api`, `/health`, and `/ready` to Express so `HttpOnly`, `SameSite=Lax` session cookies remain strictly first-party.

```mermaid
flowchart LR
  Browser[React 19 SPA] -->|HTTPS REST + SSE| API[Express 5 API]
  API --> Auth[Session, CSRF, Ownership]
  API --> DB[(MongoDB Atlas)]
  API --> Queue[MongoDB Lease Queue]
  Queue --> Worker[In-Process Analysis Worker]
  Worker --> GH[GitHub REST & codeload]
  Worker --> Extract[Safe Tarball Extractor]
  Extract --> Parsers[ts-morph JS/TS + web-tree-sitter Java + KotlinParser]
  Parsers --> Graph[Multigraph, Tarjan SCC, Flow Inference]
  Graph --> Rules[16 Static Rules + OSV.dev]
  Rules --> AI[Shared Hybrid AI: Gemini Prod / Ollama Local + Claim Validator]
  AI --> DB
  API --> PDF[pdfmake 14-Section Vector PDF Generator]
  API --> Email[Resend / Brevo HTTPS Email API]
```

## 2. Package Boundaries (Enforced by ESLint)

Core analysis libraries under `packages/*` are strictly decoupled from web and database frameworks (`no-restricted-imports` forbids importing `express` or `mongoose` inside `packages/*`):

- **`@codeatlas/shared`:** Zod 4 schemas, HTTP error codes, strict `https://github.com/{owner}/{repo}` parser (SSRF guard), secret redactors, recommendation state machine, and stable node key constructor (`kind:path#qualifiedName(signature)`).
- **`@codeatlas/analyzer`:** File discovery with configurable exclusions & caps, framework/dependency detector, `TypeScriptParser` (`ts-morph` pinned to TypeScript 6.0.3), `JavaParser` (`web-tree-sitter` + `@vscode/tree-sitter-wasm`), and `KotlinParser` (structural parser for Android, Jetpack Compose, Spring Boot, and Ktor).
- **`@codeatlas/graph`:** Single source of truth for graph nodes and edges across Relations, Flowchart, Findings, and Recommendations; Tarjan SCC import cycle detection; reverse-BFS Impact View; directory/file/symbol aggregation with 300-node/600-edge cap; full directory/file inventory fallback for unsupported languages; DFS execution flow inference.
- **`@codeatlas/rules`:** 16 deterministic rules (`SEC-01..06`, `REL-01..03`, `MNT-01..04`, `TST-01`, `DOC-01`, `IMP-01`), OSV.dev batch advisory client, content-addressed redacted evidence store, and priority-ranked deterministic recommendation builder.
- **`@codeatlas/ai`:** Shared `AiProvider` abstraction (`GeminiProvider` for production, `OllamaProvider` strictly for local dev/testing and blocked in production, `NullProvider`, `FakeProvider` blocked in production), `contextBuilder.ts` (`CTX-*` evidence retrieval), 4-stage `hybridEngine.ts`, `<UNTRUSTED_REPOSITORY_DATA>` prompt-injection delimiters, strict claim validator, and proposed diff target validator.

## 3. Security Architecture

- **Authentication & Sessions:** Argon2id password hashing (`19 MiB`, 2 iterations, parallelism 1); 256-bit random session tokens stored as SHA-256 hashes; session rotation on login/register; Google Identity Services ID token verification (`aud`, `iss`, `exp`, `nonce`, `email_verified`) with explicit account-linking protection and runtime client ID discovery via `GET /api/v1/auth/config`.
- **CSRF & Origin Defense:** `__Host-sid` (`sid` in local HTTP dev), `HttpOnly`, `SameSite=Lax`, synchronizer `X-CSRF-Token` header verified via constant-time comparison, and strict `Origin` matching on state-changing requests.
- **Ownership Isolation:** Centralized `requireAnalysisOwnership` service enforces owner identity AND explicit `expiresAt > now` checks (because MongoDB TTL sweeps are asynchronous) and returns `404` for unauthorized IDs.
- **SSRF & Archive Safety:** User URLs are never fetched directly; owner/repo are parsed and only `api.github.com` and `codeload.github.com` are queried with redirect host verification. Streaming tarball extraction rejects symlinks, hardlinks, `..`, absolute paths, and enforces entry and byte limits inside isolated per-job temp directories deleted in `finally`.
- **Secret Redaction & NoSQL Defense:** `redactSecrets` / `redactEnvContent` run prior to evidence persistence, AI submission, logging, and PDF export. `mongoose.set('sanitizeFilter', true)` plus `strict: 'throw'` schemas and Zod `.strict()` payloads guard against NoSQL injection.
