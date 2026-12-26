# CodeAtlas AI — Setup & Credentials Guide

## 1. Environment Variables (`.env.example`)

Never commit `.env` or hardcode secrets. Create `.env` from `.env.example`:

| Variable                | Required            | Description                                                                      |
| ----------------------- | ------------------- | -------------------------------------------------------------------------------- |
| `NODE_ENV`              | Yes                 | `development`, `test`, or `production`                                           |
| `PORT`                  | Yes                 | Express listen port (default `4000`)                                             |
| `APP_ORIGIN`            | Yes                 | Browser origin (`http://localhost:5173` in dev, `https://<your-domain>` in prod) |
| `MONGODB_URI`           | Yes                 | MongoDB Atlas SRV connection string (`mongodb+srv://...`) or local MongoDB URI   |
| `SESSION_SECRET`        | Yes                 | Cryptographically random secret (>= 32 chars)                                    |
| `GITHUB_TOKEN`          | Recommended         | Public read-only GitHub PAT (raises rate limit from 60/hr to 5,000/hr)           |
| `GOOGLE_CLIENT_ID`      | Optional            | Google Cloud OAuth 2.0 Web Client ID (server-side verification)                  |
| `VITE_GOOGLE_CLIENT_ID` | Optional            | Same public Client ID exposed to browser for Google Identity Services button     |
| `AI_PROVIDER`           | Yes                 | `null` (deterministic only) or `gemini`                                          |
| `AI_API_KEY`            | If `gemini`         | Google AI Studio API key                                                         |
| `AI_MODEL`              | If `gemini`         | Default `gemini-3.8-flash` (verify project availability in AI Studio)            |
| `AI_MAX_RPM`            | Optional            | Request throttling limit (default `10`)                                          |
| `EMAIL_PROVIDER`        | Yes                 | `console` (dev only), `resend`, or `brevo`                                       |
| `EMAIL_API_KEY`         | If `resend`/`brevo` | HTTPS Email API key                                                              |
| `EMAIL_FROM`            | If `resend`/`brevo` | Verified sender email address                                                    |
| `STORAGE_BUDGET_MB`     | Optional            | Capacity guard ceiling in MB (default `450` for Atlas 512 MB M0)                 |
| `ENABLE_TEST_SANDBOX`   | Yes                 | Must remain `false` unless an isolated P2 sandbox host is deployed               |

## 2. MongoDB Atlas Setup (Free M0 Cluster)

1. Create a MongoDB Atlas project and free M0 cluster.
2. Create a database user scoped strictly to `readWrite` on a single database (e.g. `codeatlas`).
3. Add your development/hosting outbound IPs under **Network Access** (avoid `0.0.0.0/0` where fixed outbound IPs are available; if dynamic hosting IPs require a broader rule, document the exception and use a strong random password).
4. Copy the SRV connection string into `MONGODB_URI`.
5. Run `npm run db:indexes` to create all unique, compound, and TTL indexes.

## 3. External Services Setup

- **GitHub Token:** Create a fine-grained or classic PAT with **public read-only** access (no private repository scopes needed).
- **Google Cloud OAuth:** Create an OAuth 2.0 Web Application Client ID and add `http://localhost:5173` (dev) and your production URL to _Authorized JavaScript origins_.
- **Gemini API:** Generate an API key in Google AI Studio. Note PRD D11: free-tier data may be used by Google to improve products; use a paid tier for real public production traffic.
- **Email API (Resend or Brevo):** Verify a sending domain/address and configure `EMAIL_PROVIDER`, `EMAIL_API_KEY`, and `EMAIL_FROM`.
