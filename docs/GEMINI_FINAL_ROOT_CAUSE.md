# CodeAtlas AI — Final Gemini Provider Root-Cause Analysis

**Audit Date**: 2026-12-27  
**Deployed Production Commit Verified**: `98a6780a3b169ed82404a5177cc4892676a918da` (`https://codeatlas-ai-j76j.onrender.com`)

---

## 1. Execution Path Trace

```text
Render Environment Variables
  -> apps/api/src/config/env.ts (loadEnv / getEnv)
  -> apps/api/src/index.ts (single Node web process + in-process startInProcessWorker)
  -> packages/ai/src/providers.ts (createAiProvider)
  -> apps/api/src/jobs/worker.ts (runHybridAiAnalysis)
  -> packages/ai/src/providers.ts (GeminiProvider.generateStructured -> @google/genai)
  -> MongoDB ReportModel (aiStatus, aiProvider, aiModel, aiErrors, sections)
  -> GET /api/v1/analyses/:id/report
  -> apps/web/src/features/report/ReportTab.tsx & ReportSectionViews.tsx
```

### Verification of Each Investigation Question

1. **Is `AI_PROVIDER` actually `"gemini"` in the deployed API process?**  
   **Yes.** Live probe of `GET /api/v1/ai/health` at `2026-12-27T12:46:15.430Z` returned `"configuredProvider": "gemini"`.
2. **Does the worker process receive the same environment configuration?**  
   **Yes.** `render.yaml` defines a single `type: web` service (`codeatlas-ai`), and `apps/api/src/index.ts` starts the worker in-process via `startInProcessWorker()`. Both API routes and the analysis worker call the same `getEnv()` and `createAiProvider()`.
3. **Is `GEMINI_API_KEY` available to the worker at runtime on Render?**  
   **No — this is the FIRST failing point in production.** Live `GET /api/v1/ai/health` returned:
   ```json
   {
     "configuredProvider": "gemini",
     "provider": "null",
     "model": "none",
     "available": false,
     "reason": "AI_PROVIDER=gemini is configured, but GEMINI_API_KEY is missing. Set GEMINI_API_KEY (or GOOGLE_API_KEY) in Render environment variables."
   }
   ```
   None of `GEMINI_API_KEY`, `GOOGLE_API_KEY`, or `AI_API_KEY` was present in the running Render container.
4. **Is `createAiProvider()` returning `NullProvider`?**  
   **Yes, exclusively because `GEMINI_API_KEY` was empty in Render's runtime environment.** When `GEMINI_API_KEY` is provided in the process environment, `createAiProvider()` immediately selects `GeminiProvider` (`gemini-2.5-flash`) in both `/api/v1/ai/health` and the background worker.
5. **Is another environment variable overriding `AI_PROVIDER`?**  
   **No.** `configuredProvider` was `"gemini"`.
6. **Is there a separate Render worker/background service with missing environment variables?**  
   **No.** There is only one Render web service (`render.yaml`), running the worker in-process.
7. **Why did the production screenshot specifically display `AI provider (null/none) was not active for this run`?**  
   Two contributing factors:
   - First, because `GEMINI_API_KEY` was not yet saved/active in Render's container, any new run fell back to `NullProvider`.
   - Second, opening an **already-saved historical report URL** created prior to configuring Gemini displays that immutable historical snapshot (`aiProvider: "null"`, `aiModel: "none"`, `aiErrors: []`). Existing reports are never mutated retroactively; a **new analysis** must be started after saving `GEMINI_API_KEY` in Render.
8. **Is the deployed Render commit actually the commit containing the Gemini fixes?**  
   **Yes.** Verified live bundle `index-BfWiCehM.js` and `/api/v1/ai/health` returning the new `configuredProvider` field from commit `98a6780`.
9. **Is the provider initialized once at startup with stale configuration?**  
   **No.** Both `worker.ts` and `analysisRoutes.ts` resolve `createAiProvider()` from `getEnv()`. However, Render only injects newly added environment variables after saving changes and restarting/redeploying the service.
10. **Is the user's Gemini API key compatible with `@google/genai` and `gemini-2.5-flash`?**  
    **Yes — confirmed end-to-end.** Passing the provided key via backend `process.env.GEMINI_API_KEY` succeeded on the first call (`GEMINI_OK`), passed `GET /api/v1/ai/health` (`available: true`), and completed all **4/4** hybrid AI analysis stages on a real public GitHub repository (`expressjs/cors`) with `0` errors and `0` dropped claims.

---

## 2. Permanent Hardening Applied

1. **`apps/api/src/config/env.ts`**:
   - Normalized `AI_PROVIDER` with `.trim().toLowerCase()` before enum validation so uppercase/whitespace values in Render (e.g., `Gemini` or `gemini `) never fail or misconfigure.
   - Added `GOOGLE_GEMINI_API_KEY` as an additional fallback alongside `GEMINI_API_KEY`, `GOOGLE_API_KEY`, and `AI_API_KEY`.
2. **`apps/api/src/index.ts`**:
   - Validates `createAiProvider(...)` explicitly at server startup and logs safe non-secret diagnostics (`configuredAiProvider`, `activeAiProvider`, `activeAiModel`, `geminiApiKeyConfigured` boolean), emitting a `logger.error` if `AI_PROVIDER=gemini` is missing credentials.
3. **`apps/web/src/features/report/ReportSectionViews.tsx` & `ReportTab.tsx`**:
   - Implemented explicit 5-state AI status classification (`resolveAiDisplayState`):
     1. **AI Completed** (`gemini · gemini-2.5-flash`) — shown only when generation actually succeeded (`aiStatus === 'available'`).
     2. **AI Partially Completed** — some stages completed, others failed.
     3. **Gemini Credentials Missing** — `GEMINI_API_KEY` missing in server env, with guidance to set it in Render and start a fresh analysis.
     4. **AI Request Failed** — provider configured, runtime request failed (shows sanitized auth/quota/model/timeout reason).
     5. **Deterministic-Only Analysis** — static snapshot without active AI, noting that saved snapshots are immutable and a new analysis is required after enabling Gemini.
