# CodeAtlas AI — Deployment Guide (Render Docker + MongoDB Atlas)

## Single-Origin Docker Topology (PRD D9)

The multi-stage `Dockerfile` compiles all `@codeatlas/*` packages, the Express 5 API (`apps/api/dist`), and the React 19 Vite SPA (`apps/web/dist`), then runs a slim non-root `node:24-slim` container where Express serves both `/api/v1/*` and static SPA assets from one origin so `__Host-sid` cookies remain first-party (`HttpOnly`, `Secure`, `SameSite=Lax`).

## Deploy to Render with Docker

### Option 1: Render Blueprint (`render.yaml`)

1. Push the repository to GitHub.
2. In the Render Dashboard, choose **New + -> Blueprint** and select `CodeAtlas-AI`.
3. Render reads `render.yaml` (`runtime: docker`, `dockerfilePath: ./Dockerfile`, `healthCheckPath: /health`).
4. Populate the secret environment variables (`APP_ORIGIN`, `MONGODB_URI`, `GITHUB_TOKEN`, optional `AI_API_KEY`, `GOOGLE_CLIENT_ID`, `VITE_GOOGLE_CLIENT_ID`, `EMAIL_API_KEY`, `EMAIL_FROM`).
5. Apply the blueprint and verify `/health` and `/ready`.

### Option 2: Manual Render Docker Web Service

1. Click **New + -> Web Service** and connect the GitHub repo.
2. Select **Docker** as the runtime (`Dockerfile Path: ./Dockerfile`, `Docker Context: .`).
3. Set **Health Check Path** to `/health`.
4. Set environment variables (`NODE_ENV=production`, `PORT=10000`, `APP_ORIGIN=https://<service>.onrender.com`, `MONGODB_URI`, `SESSION_SECRET`, etc.).
5. Add `https://<service>.onrender.com` to **Authorized JavaScript origins** in Google Cloud Console (if using Google sign-in).
6. Run `npm run db:indexes` once against MongoDB Atlas (note: `apps/api/dist/index.js` also synchronizes indexes automatically on boot).

## Local Docker Verification

```bash
# Full stack (CodeAtlas Docker container + MongoDB 7)
docker compose up --build

# Or standalone container against Atlas
docker build -t codeatlas-ai .
docker run --rm -p 10000:10000 --env-file .env codeatlas-ai
```

## Free-Tier Constraints & Production Guidance

- **Render Free (512 MB RAM, 0.1 CPU):** Sleeps after 15 idle minutes (~60s cold start), resets ephemeral disk on restart, blocks SMTP ports (resolved by HTTPS Email API, D8), and runs the worker in-process (`worker` design allows extraction to a separate paid worker later, D7).
- **MongoDB Atlas Free (512 MB):** Pauses after 30 days without connections. Capacity guard rejects new jobs at 85% of `STORAGE_BUDGET_MB`.
- **Demo Warmup:** Open the public URL 3 minutes before any live demo and run one real repository analysis beforehand so the instance is warm.

## Post-Deploy Smoke Test Checklist

1. `GET /health` -> `200` and `GET /ready` -> `200 { database: "connected" }`
2. Guest landing submission -> live SSE progress -> Report, Flowchart, Relations, Improvements populated
3. `GET /api/v1/analyses/:id/report.pdf` -> valid PDF with TOC and redacted secrets
4. Registration -> email verification -> login -> guest analysis transferred to History
5. Google sign-in verified
6. Cross-user ownership check -> `404` on another user's analysis ID
