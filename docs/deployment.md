# CodeAtlas AI — Deployment Guide (Render Docker + MongoDB Atlas)

## Single-Origin Docker Topology

The multi-stage `Dockerfile` compiles all 5 `@codeatlas/*` packages, the Express 5 API (`apps/api/dist`), and the React 19 Vite SPA (`apps/web/dist`), then runs a slim non-root `node:24-slim` container where Express serves both `/api/v1/*` and static SPA assets from one origin so `__Host-sid` cookies remain first-party (`HttpOnly`, `Secure`, `SameSite=Lax`).

## Deploy to Render with Docker

### Option 1: Render Blueprint (`render.yaml`)

1. Push the repository to GitHub.
2. In the Render Dashboard, choose **New + -> Blueprint** and select `CodeAtlas-AI`.
3. Render reads `render.yaml` (`runtime: docker`, `dockerfilePath: ./Dockerfile`, `healthCheckPath: /health`).
4. Populate the secret environment variables in Render Dashboard:
   - `APP_ORIGIN` = `https://codeatlas-ai-j76j.onrender.com`
   - `MONGODB_URI` = MongoDB Atlas SRV connection string
   - `SESSION_SECRET` = Auto-generated or 32+ random bytes
   - `AI_PROVIDER` = `gemini`
   - `GEMINI_API_KEY` = Google AI Studio Gemini API key (backend-only secret)
   - `GEMINI_MODEL` = `gemini-2.5-flash`
   - `GOOGLE_CLIENT_ID` = Google OAuth 2.0 Web Client ID (served dynamically at runtime via `GET /api/v1/auth/config`)
   - `GITHUB_TOKEN` = Public read-only GitHub PAT (recommended for 5,000 req/hr)
   - Optional: `EMAIL_PROVIDER`, `EMAIL_API_KEY`, `EMAIL_FROM`
5. Apply the blueprint and verify `GET /health`, `GET /ready`, `GET /api/v1/auth/config`, and `GET /api/v1/ai/health`.

> **Important:** Never set `AI_PROVIDER=ollama` in production. The backend startup guard explicitly throws if `NODE_ENV=production` and `AI_PROVIDER=ollama`.

### Option 2: Manual Render Docker Web Service

1. Click **New + -> Web Service** and connect the GitHub repo.
2. Select **Docker** as the runtime (`Dockerfile Path: ./Dockerfile`, `Docker Context: .`).
3. Set **Health Check Path** to `/health`.
4. Add the environment variables above (`NODE_ENV=production`, `PORT=10000`, etc.).
5. Add `https://codeatlas-ai-j76j.onrender.com` to **Authorized JavaScript origins** in Google Cloud Console.
6. MongoDB indexes are synchronized automatically on API boot (`ensureAllIndexes()`).

## Local Docker Verification

```bash
# Full stack (CodeAtlas Docker container + MongoDB 7)
docker compose up --build

# Or standalone container against Atlas
docker build -t codeatlas-ai .
docker run --rm -p 10000:10000 --env-file .env codeatlas-ai
```

## Free-Tier Constraints & Production Guidance

- **Render Free (512 MB RAM, 0.1 CPU):** Sleeps after 15 idle minutes (~60s cold start), resets ephemeral disk on restart, blocks SMTP ports (resolved via HTTPS Email APIs), and runs the analysis worker in-process.
- **MongoDB Atlas Free (512 MB):** Pauses after 30 days without connections. Capacity guard rejects new jobs at 85% of `STORAGE_BUDGET_MB`.
- **Demo Warmup:** Open https://codeatlas-ai-j76j.onrender.com a couple of minutes before any live demo to wake the free-tier instance.

## Post-Deploy Smoke Test Checklist

1. `GET /health` -> `200` and `GET /ready` -> `200 { database: "connected" }`
2. `GET /api/v1/auth/config` -> `googleConfigured: true`
3. Authenticated `GET /api/v1/ai/health` -> `{ provider: "gemini", model: "gemini-2.5-flash", available: true }`
4. Submit public repository -> live SSE progress -> 14-section Report (`AI Completed`), Flowchart, Relations, and Improvements populated
5. `GET /api/v1/analyses/:id/report.pdf` -> valid `%PDF-` with all 14 sections and redacted secrets
6. Cross-user ownership check -> `404` on another user's analysis ID
