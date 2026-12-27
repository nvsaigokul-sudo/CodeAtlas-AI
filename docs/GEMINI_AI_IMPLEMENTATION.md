# Gemini AI Implementation & Shared Provider Architecture

## Shared Hybrid AI Pipeline

CodeAtlas AI maintains **one permanent AI analysis pipeline** (`packages/ai/src/contextBuilder.ts`, `packages/ai/src/prompts.ts`, `packages/ai/src/hybridEngine.ts`, `packages/ai/src/validator.ts`) shared across all providers:

- **Local Development**: `AI_PROVIDER=ollama` (`OllamaProvider`, default `http://localhost:11434`, verified installed Qwen model such as `qwen3.5:4b`). Strictly forbidden when `NODE_ENV=production`.
- **Production (Render)**: `AI_PROVIDER=gemini` (`GeminiProvider`, default verified model `gemini-2.5-flash`). Never requires Ollama or local weights.
- **Deterministic Only**: `AI_PROVIDER=null` (`NullProvider`).

Only the provider adapter (`AiProvider.generateStructured` and `AiProvider.checkHealth`) changes between environments. Context preparation, prompt templates, Zod output schemas, evidence validation, report assembly, and Category A / Category B recommendation generation are 100% shared.

---

## Backend Changes Implemented

### 1. Hardened `GeminiProvider` & Factory (`packages/ai/src/providers.ts`)

- **Verified Model Resolution (`resolveGeminiModel`)**:
  - Defaults to `gemini-2.5-flash`.
  - Automatically replaces unsupported/legacy model names (`gemini-3.8-flash`, `gemini-pro`, `gemini-1.0-pro`, `gemini-1.5-pro-001`, `gemini-1.5-flash-001`) and strips accidental surrounding quotes/whitespace.
- **Credential Loading (`createAiProvider`)**:
  - Reads exclusively from backend environment variables in priority order: `GEMINI_API_KEY` -> `GOOGLE_API_KEY` -> `AI_API_KEY`, trimming accidental quotes/whitespace.
  - Never touches frontend bundles, browser requests, API responses, or logs.
  - When `AI_PROVIDER=gemini` is selected without any key, returns `NullProvider` with an explicit `unavailableReason` string explaining the exact missing variable.
- **Gemini-Compatible Structured Output (`sanitizeJsonSchemaForGemini`)**:
  - Recursively strips Zod v4 `$schema`, `default`, and `additionalProperties` keywords before passing `responseJsonSchema` to `@google/genai`.
  - Sets `thinkingConfig: { thinkingBudget: 0 }` on `gemini-2.5-*` models and enforces a minimum `maxOutputTokens` floor of `2400` so reasoning tokens never truncate structured JSON.
  - Includes a safe schema-fallback retry: if Gemini rejects `responseJsonSchema` with HTTP 400, retries once with `responseMimeType: 'application/json'` + compact schema guidance + strict Zod validation.
- **Error Classification & Secret Redaction (`classifyGeminiError`)**:
  - Classifies errors into `auth`, `quota`, `model_not_found`, `timeout`, `schema`, and `unknown`.
  - Fails fast (zero wasted retries) on `auth` (401/403/`API_KEY_INVALID`) and `model_not_found` (404).
  - Applies backoff retry on `quota` (429/`RESOURCE_EXHAUSTED`) and transient errors.
  - Redacts secrets via `redactSecrets()` before formatting any error message.
- **Real Credential & Model Health Check (`GeminiProvider.checkHealth`)**:
  - Calls `this.client.models.get({ model: this.modelName })` with an 8-second timeout (consumes zero generation tokens) to verify both API key validity and model availability.

### 2. Environment Configuration (`apps/api/src/config/env.ts`)

- Added optional backend-only `GOOGLE_API_KEY` support alongside `GEMINI_API_KEY` and `AI_API_KEY`.
- Preserved `NODE_ENV === 'production' && AI_PROVIDER === 'ollama'` startup guard.

### 3. Worker Diagnostics & Cache Invalidation (`apps/api/src/jobs/worker.ts`, `apps/api/src/routes/analysisRoutes.ts`, `apps/api/src/services/codeChangeService.ts`)

- `worker.ts`: When `provider.name === 'null'` has an `unavailableReason`, persists it in `ReportModel.aiErrors`, writes it to the `ai` stage progress message, and logs a safe structured warning (without secrets) instead of swallowing it as `"AI provider disabled"`.
- `analysisRoutes.ts`:
  - `GET /api/v1/ai/health` returns `configuredProvider`, `provider`, `model`, `available`, `checkedAt`, and safe `reason` (authenticated users only in production; never exposes API keys).
  - `POST /api/v1/analyses` bypasses cached analyses whose `ReportModel.aiStatus !== 'available'` whenever `env.AI_PROVIDER !== 'null'`, ensuring newly configured Gemini runs immediately instead of cloning stale `aiStatus: 'unavailable'` reports.
- `codeChangeService.ts`: Passes `googleApiKey` consistently to `createAiProvider(...)`.

### 4. Report API, 14-Section PDF Export & Redesigned 14-Section UI (`apps/api/src/report/assembler.ts`, `apps/api/src/report/pdfGenerator.ts`, `apps/web/src/features/report/`)

- Added Section 1 (`executive_summary`) to `assembleReport()`, expanding the structured narrative `sections` array to 10 core sections (`1. Executive Summary` through `10. AI Engineering Assessment`), paired with `/recommendations` (`11. Engineering Improvements` and `12. Product Feature Improvements`), `findings` (`13. Findings and Evidence`), and `charts` (`14. Charts and Metrics`).
- Updated `GET /api/v1/analyses/:id/report.pdf` and `pdfGenerator.ts` so the exported PDF renders **all 14 numbered sections in identical 1–14 order** (including Category A Engineering Improvements, Category B Product Feature Improvements, Findings and Evidence, and vector SVG Charts and Metrics) plus the Coverage & Limitations Appendix.
- Redesigned `ReportTab.tsx` (with `reportTypes.ts`, `ReportSectionViews.tsx`, and viewport-locked `WorkspaceLayout.tsx`) into a 14-section workspace with independent scrolling for the navigation sidebar and content pane, mobile/tablet drawer navigation, inline code evidence viewer, separate Engineering & Product Feature views, and clear AI diagnostic banners whenever AI is unavailable or partial.

---

## Required Render Environment Variables

Configure these in the Render Dashboard (**Environment** tab) without committing secrets to Git:

| Variable         | Value                             | Notes                                       |
| ---------------- | --------------------------------- | ------------------------------------------- |
| `AI_PROVIDER`    | `gemini`                          | Enables `GeminiProvider` in production      |
| `GEMINI_API_KEY` | `<your Google AI Studio API key>` | Backend-only Render secret (never `VITE_*`) |
| `GEMINI_MODEL`   | `gemini-2.5-flash`                | Verified supported Gemini model             |

Preserve existing working variables:

- `NODE_ENV=production`
- `APP_ORIGIN=https://codeatlas-ai-j76j.onrender.com`
- `GOOGLE_CLIENT_ID=<existing working Google OAuth Web Client ID>`
- `MONGODB_URI=<existing Atlas URI>`
- `SESSION_SECRET=<existing secret>`
- Remove or update any legacy `AI_MODEL=gemini-3.8-flash` variable if present (the backend also auto-falls back to `gemini-2.5-flash`).
