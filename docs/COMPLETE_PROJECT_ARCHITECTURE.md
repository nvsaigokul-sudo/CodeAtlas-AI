# CodeAtlas AI — Complete Project Architecture

## 1. System Overview

CodeAtlas AI is a TypeScript monorepo web platform for hybrid static + AI repository intelligence. It ingests public GitHub repositories at a pinned commit SHA, extracts AST symbols, dependency graphs, and statically inferred execution flows, runs deterministic security/reliability/maintainability rules, enriches findings with an evidence-grounded Hybrid AI Engine (local Qwen via Ollama in development; Gemini API on Render in production), and presents results across four linked workspace lenses:

1. **Report** — 9-section detailed engineering assessment with charts, expandable findings, clickable evidence, and vector PDF export.
2. **Flowchart** — Statically inferred execution flows (React Router, Express, Spring Boot, Android/Jetpack Compose, main/bootstrap/scheduled jobs, and static call graphs) rendered via React Flow + ELK with accessible Outline mode.
3. **Relations** — Three-level multigraph (**Directory → File → Symbol**) with full repository file inventory (including non-AST languages), Tarjan SCC cycle detection, and 3-hop reverse impact analysis.
4. **Improvements** — Two distinct tabs:
   - **Category A: Code & Engineering Improvements** (deterministic rule findings + AI engineering improvements with reviewable CodeMirror 6 diffs, SHA-256 approval binding, isolated overlay syntax verification, and `.patch` download).
   - **Category B: Product Feature Recommendations** (domain-specific new product features with 15-field technical & architectural specifications).

## 2. Monorepo Structure

```text
CodeAtlas AI/
├── apps/
│   ├── api/                 # Express 5 backend, MongoDB/Mongoose models, auth, worker, PDF generator
│   └── web/                 # React 19 + Vite + Tailwind + React Flow + CodeMirror 6 + Recharts SPA
├── packages/
│   ├── shared/              # Zod request/response schemas, error codes, GitHub URL validator, secret redaction
│   ├── analyzer/            # Repository discovery, stack detection, TS/JS (ts-morph), Java (Tree-sitter WASM), Kotlin parser
│   ├── graph/               # Multigraph builder (with full directory/file inventory), Tarjan SCC cycles, reverse impact, flow inference
│   ├── rules/               # 16 deterministic static rules (SEC, REL, MNT, TST, DOC, IMP) + OSV.dev advisory client
│   └── ai/                  # Shared AIProvider interface (OllamaProvider, GeminiProvider, NullProvider, FakeProvider), context builder, hybrid engine, evidence validator
├── tests/                   # Fixtures, integration API tests, Playwright E2E specs
├── docs/                    # Architecture, setup, deployment, and verification documentation
├── Dockerfile               # Single-origin production container serving API + built React SPA
└── render.yaml              # Render deployment blueprint (NODE_ENV=production, AI_PROVIDER=gemini)
```

## 3. Data Persistence (MongoDB / Mongoose)

All operational data is persisted in MongoDB (Atlas in production) with `strict: 'throw'` schemas and `mongoose.set('sanitizeFilter', true)`:

- `User` — Registered accounts (`email` unique, `googleSub` sparse unique, Argon2id `passwordHash`, `emailVerifiedAt`).
- `Session` — HttpOnly cookie sessions (`tokenHash`, `csrfHash`, `googleNonce`, `isGuest`, `expiresAt` TTL).
- `AuthToken` — Single-use hashed email verification and password reset tokens.
- `Repository` — Cached GitHub repository metadata (`githubId` unique).
- `Analysis` — Pinned-commit job state (`status`, `stages`, `coverage`, `detectedTech`, `manifestPaths`, `limitations`, `analyzerVersion`).
- `FileRelation` — Indexed graph nodes (`directory`, `file`, `class`, `interface`, `function`, `method`, `route`, `model`, `external`) and edges (`contains`, `imports`, `exports`, `uses`, `calls`, `extends`, `implements`, `renders`, `handles_route`, `uses_model`, `requests_api`, `depends_on`).
- `ExecutionFlow` — Statically inferred entry-point execution graphs.
- `Evidence` — Redacted source, parser, metadata, context (`CTX-*`), and advisory excerpts.
- `Finding` — Deterministic (`ruleId`) and AI-interpreted (`AI-*`) findings with `analysisMethod`, `confidence`, and `evidenceIds`.
- `Report` — 9-section structured engineering report, chart datasets, cycles, and AI provenance (`aiProvider`, `aiModel`, `aiStatus`, `droppedAiClaims`).
- `Recommendation` — Both `improvementType: 'engineering'` and `improvementType: 'product_feature'` records with workflow states (`Identified → Proposed → Approved → Implemented`), `complexity`, and `productDetails`.
- `CodeChange` — Reviewable unified diffs bound to SHA-256 `diffHash`, explicit approval metadata, and isolated overlay syntax verification results.
- `AnalysisHistory`, `SearchHistory`, `JobsUsage` — User history and daily rate/quota accounting.

## 4. Security Architecture

- **Read-only ingestion**: Public GitHub tarballs are downloaded via strict HTTPS allowlists, extracted with Tar-Slip and symlink rejection, analyzed statically, and deleted in `finally`. Untrusted code is never executed.
- **Auth & CSRF**: Argon2id password hashing, Google Identity Services ID token verification (`google-auth-library` checking signature, issuer, audience, expiry, email verification, and nonce), HttpOnly SameSite=Lax cookies (`__Host-sid` in production), per-session synchronizer CSRF tokens (`X-CSRF-Token`), and strict Origin header validation.
- **Secret Redaction**: All evidence excerpts, AI prompts, and PDF reports pass through `redactSecrets()` before persistence or outbound LLM calls.
- **Ownership Isolation**: Centralized `requireAnalysisOwnership()` enforces strict session/user ownership and returns `404 NOT_FOUND` (never `403`) for unowned or expired analyses.
