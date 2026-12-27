# Gemini AI Production Root Cause Analysis

## Executive Summary

Live diagnostic probing against `https://codeatlas-ai-j76j.onrender.com` and full backend code inspection identified **one primary production configuration root cause** plus **five latent backend code issues** that would either hide configuration failures, reject valid Gemini requests, or serve stale deterministic reports even after setting `GEMINI_API_KEY`.

---

## Primary Production Root Cause (Verified Live on Render)

Probing the authenticated health endpoint `GET /api/v1/ai/health` on the deployed Render service returned:

```json
{
  "provider": "null",
  "model": "none",
  "available": false,
  "reason": "AI_PROVIDER=gemini is configured, but GEMINI_API_KEY is missing. Set GEMINI_API_KEY in environment variables."
}
```

At the same time, `GET /api/v1/auth/config` returned:

```json
{
  "googleClientId": "709989457701-lija4almik5o0e0ak7ip3kgv6k4pirdi.apps.googleusercontent.com",
  "googleConfigured": true,
  "emailDeliveryConfigured": false
}
```

And submitting a live analysis (`expressjs/cors`) on Render recorded:

- Stage `ai`: `status: "skipped"`, `message: "AI provider disabled — continuing with deterministic static analysis"`
- Report: `aiStatus: "unavailable"`, `aiProvider: "null"`, `aiModel: "none"`, `aiErrors: []`

**Primary cause**: On Render, `AI_PROVIDER=gemini` is set, **but `GEMINI_API_KEY` is not set (or was configured under an unrecognized name such as `GOOGLE_API_KEY`)**. Consequently, `createAiProvider()` returned `NullProvider`.

---

## Secondary Backend Code Root Causes Found & Fixed

Even once `GEMINI_API_KEY` is added on Render, code inspection revealed five additional bugs in the backend Gemini integration:

1. **Swallowed Configuration Diagnostics (`apps/api/src/jobs/worker.ts`)**:
   - When `createAiProvider()` fell back to `NullProvider` due to a missing key, `worker.ts` ignored the reason string, logged `"AI provider disabled"`, and persisted `aiErrors: []`. Users saw `AI: UNAVAILABLE` with zero diagnostic explanation.

2. **Unsupported Legacy Model Fallback (`packages/ai/src/providers.ts`)**:
   - Older Render deployments carried `AI_MODEL=gemini-3.8-flash` (a non-existent Gemini model tag). If `GEMINI_MODEL` was unset, `config.geminiModel || config.model` resolved to `gemini-3.8-flash`, causing Gemini API HTTP `404 NOT_FOUND` failures on every call.

3. **Zod v4 JSON Schema Meta-Keywords Rejected by Gemini (`packages/ai/src/providers.ts`)**:
   - `z.toJSONSchema(schema)` in Zod v4 emits `$schema`, `default`, and `additionalProperties: false`. Gemini's `responseJsonSchema` supports only a subset of JSON Schema and can reject these meta-keywords with HTTP `400 INVALID_ARGUMENT`.

4. **Gemini 2.5 Thinking Token Budget Exhausting Structured JSON Output (`packages/ai/src/providers.ts`)**:
   - On `gemini-2.5-flash`, internal thinking tokens share `maxOutputTokens` unless `thinkingConfig: { thinkingBudget: 0 }` is passed. For structured JSON tasks with `maxOutputTokens: 1200–2200`, reasoning tokens could truncate the JSON response and trigger parse failures.

5. **Stale `aiStatus: 'unavailable'` Cache Reuse (`apps/api/src/routes/analysisRoutes.ts`)**:
   - `POST /api/v1/analyses` reused any prior `succeeded`/`partial` analysis matching `(repositoryId, commitSha, analyzerVersion, scopePath)` without checking `ReportModel.aiStatus`. Re-analyzing a previously tested repo (such as SeatSpot) immediately after configuring `GEMINI_API_KEY` would clone the old deterministic-only `aiStatus: 'unavailable'` report instead of invoking Gemini.

6. **Passive Health Check & Missing `GOOGLE_API_KEY` Fallback (`packages/ai/src/providers.ts`, `apps/api/src/config/env.ts`)**:
   - `GeminiProvider.checkHealth()` previously returned `{ available: true }` unconditionally without contacting the Gemini API, so invalid keys or unreachable models were never caught by `/api/v1/ai/health`.
   - Standard `GOOGLE_API_KEY` (the default environment variable name in `@google/genai`) was not read as a fallback to `GEMINI_API_KEY`.
