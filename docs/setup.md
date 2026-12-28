# CodeAtlas AI — Setup & Credentials Guide

## 1. Environment Variables (`.env.example`)

Never commit `.env` or hardcode secrets. Create `.env` from [`.env.example`](../.env.example):

| Variable              | Required            | Description                                                                                                              |
| --------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `NODE_ENV`            | Yes                 | `development`, `test`, or `production`                                                                                   |
| `PORT`                | Yes                 | Express listen port (default `4000`, `10000` in Docker/Render)                                                           |
| `APP_ORIGIN`          | Yes                 | Browser origin (`http://localhost:5173` in dev, `https://codeatlas-ai-j76j.onrender.com` in prod)                        |
| `ALLOWED_ORIGINS`     | Optional            | Comma-separated extra allowed origins for CSRF `Origin` checks                                                           |
| `MONGODB_URI`         | Yes                 | MongoDB Atlas SRV connection string (`mongodb+srv://<user>:<password>@<cluster>/codeatlas`) or local MongoDB URI         |
| `SESSION_SECRET`      | Yes                 | Cryptographically random secret (>= 16 chars; use 32+ random bytes in production)                                        |
| `GITHUB_TOKEN`        | Recommended         | Public read-only GitHub PAT (raises rate limit from 60/hr to 5,000/hr)                                                   |
| `GOOGLE_CLIENT_ID`    | Optional            | Google Cloud OAuth 2.0 Web Client ID (verified server-side and exposed safely via `GET /api/v1/auth/config`)             |
| `AI_PROVIDER`         | Yes                 | `ollama` (local dev only — forbidden in prod), `gemini` (production), or `null` (deterministic only)                     |
| `GEMINI_API_KEY`      | If `gemini`         | Google AI Studio Gemini API key (backend-only; `GOOGLE_API_KEY` and `GOOGLE_GEMINI_API_KEY` also supported as fallbacks) |
| `GEMINI_MODEL`        | If `gemini`         | Verified Gemini model ID (default `gemini-2.5-flash`)                                                                    |
| `OLLAMA_BASE_URL`     | If `ollama`         | Local Ollama endpoint (default `http://localhost:11434`; never used in production)                                       |
| `OLLAMA_MODEL`        | If `ollama`         | Installed local Ollama model tag (e.g., `qwen3.5:4b`)                                                                    |
| `AI_MAX_RPM`          | Optional            | Request throttling limit per minute (default `10`)                                                                       |
| `EMAIL_PROVIDER`      | Yes                 | `console` (dev only), `resend`, or `brevo`                                                                               |
| `EMAIL_API_KEY`       | If `resend`/`brevo` | HTTPS Email API key                                                                                                      |
| `EMAIL_FROM`          | If `resend`/`brevo` | Verified sender email address                                                                                            |
| `STORAGE_BUDGET_MB`   | Optional            | Capacity guard ceiling in MB (default `450` for Atlas 512 MB M0)                                                         |
| `ENABLE_TEST_SANDBOX` | Yes                 | Must remain `false` unless an isolated sandbox host is deployed                                                          |

## 2. MongoDB Atlas Setup (Free M0 Cluster)

1. Create a MongoDB Atlas project and free M0 cluster.
2. Create a database user scoped strictly to `readWrite` on a single database (e.g., `codeatlas`).
3. Configure **Network Access** for your local IP and Render outbound connectivity.
4. Copy the SRV connection string into `MONGODB_URI`.
5. Run `npm run db:indexes` to synchronize all unique, compound, and TTL indexes (the API also verifies indexes on startup).

## 3. External Services Setup

- **GitHub Token:** Create a fine-grained or classic PAT with **public read-only** access (no private repository scopes required).
- **Google Cloud OAuth:** Create an OAuth 2.0 Web Application Client ID and add `http://localhost:5173` (dev) and `https://codeatlas-ai-j76j.onrender.com` (prod) under _Authorized JavaScript origins_. See [`docs/GOOGLE_OAUTH_SETUP.md`](GOOGLE_OAUTH_SETUP.md).
- **Gemini API (Production):** Generate an API key in Google AI Studio and set `AI_PROVIDER=gemini`, `GEMINI_API_KEY`, and `GEMINI_MODEL=gemini-2.5-flash` in Render environment variables. Never put Gemini keys in frontend code or `VITE_*` variables.
- **Ollama + Qwen (Local Dev):** Install Ollama locally, pull a Qwen model (e.g., `ollama pull qwen3.5:4b`), and set `AI_PROVIDER=ollama` in your local `.env`. See [`docs/LOCAL_QWEN_SETUP.md`](LOCAL_QWEN_SETUP.md).
- **Email API (Resend or Brevo):** Verify a sending domain/address and configure `EMAIL_PROVIDER`, `EMAIL_API_KEY`, and `EMAIL_FROM`.
