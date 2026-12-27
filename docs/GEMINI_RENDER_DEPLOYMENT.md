# Production Deployment Guide — Gemini on Render

## 1. Architecture Separation (Local vs. Production)

- **Local Development**: `AI_PROVIDER=ollama` (`OLLAMA_BASE_URL`, `OLLAMA_MODEL=qwen3.5:4b`).
- **Production on Render**: `AI_PROVIDER=gemini` (`GEMINI_API_KEY`, `GEMINI_MODEL=gemini-2.5-flash`).
- Both environments execute the **exact same** `buildHybridAiContext`, `runHybridAiAnalysis`, Zod schemas, evidence validator, 9-section report assembler, and Improvements queue.
- When `NODE_ENV=production`:
  - `AI_PROVIDER=ollama` and `AI_PROVIDER=fake` are rejected at boot.
  - No Ollama binary, local weights, or `localhost:11434` connections exist in the Docker image or runtime.
  - If `GEMINI_API_KEY` is missing, the backend reports an explicit unconfigured status while keeping deterministic static analysis fully operational.

## 2. Required Render Environment Variables

Configure these in **Render Dashboard → Service (`codeatlas-ai`) → Environment**. Never commit real secrets to Git or place secret values in documentation.

| Variable              | Value / Source                                                           | Required                 |
| --------------------- | ------------------------------------------------------------------------ | ------------------------ |
| `NODE_ENV`            | `production`                                                             | Yes                      |
| `PORT`                | `10000`                                                                  | Yes                      |
| `APP_ORIGIN`          | `https://codeatlas-ai-j76j.onrender.com`                                 | Yes                      |
| `MONGODB_URI`         | Existing MongoDB Atlas URI (secret)                                      | Yes                      |
| `SESSION_SECRET`      | Existing 32+ char random secret (do not overwrite if active)             | Yes                      |
| `AI_PROVIDER`         | `gemini`                                                                 | Yes                      |
| `GEMINI_API_KEY`      | Google AI Studio / Gemini API key (Render secret)                        | Yes                      |
| `GEMINI_MODEL`        | `gemini-2.5-flash`                                                       | Yes                      |
| `AI_MAX_RPM`          | `10`                                                                     | Recommended              |
| `GOOGLE_CLIENT_ID`    | Google OAuth 2.0 Web Client ID (separate from Gemini)                    | Yes (for Google Sign-In) |
| `GITHUB_TOKEN`        | Optional read-only GitHub PAT (raises API limit from 60 to 5,000 req/hr) | Optional                 |
| `EMAIL_PROVIDER`      | `resend` or `brevo` (or `console` if email disabled)                     | Optional                 |
| `EMAIL_API_KEY`       | Transactional email API key (secret)                                     | If email enabled         |
| `EMAIL_FROM`          | Verified sender address                                                  | If email enabled         |
| `STORAGE_BUDGET_MB`   | `450`                                                                    | Recommended              |
| `ENABLE_TEST_SANDBOX` | `false`                                                                  | Yes                      |

## 3. Secret Hygiene Verification

- `GEMINI_API_KEY` is read strictly on the backend in `apps/api/src/config/env.ts` and passed to `GeminiProvider` in `packages/ai/src/providers.ts`.
- It is **never** prefixed with `VITE_`, never bundled into `apps/web/dist`, never returned by `/api/v1/auth/config` or `/api/v1/ai/health`, and never logged.

## 4. Pre-Deployment Verification Checklist

1. Confirm `render.yaml` has `AI_PROVIDER=gemini` and `GEMINI_MODEL=gemini-2.5-flash`.
2. Confirm `npm run build`, `npm run typecheck`, `npm run lint`, and `npm test` all pass cleanly.
3. Confirm `GOOGLE_CLIENT_ID` authorized JavaScript origin includes `https://codeatlas-ai-j76j.onrender.com` (see `docs/GOOGLE_OAUTH_SETUP.md`).
4. Deploy only after explicit approval, then verify `/health`, `/ready`, `/api/v1/auth/config`, Google sign-in, and a live repository analysis on `https://codeatlas-ai-j76j.onrender.com`.
