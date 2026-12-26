# CodeAtlas AI — Deployment & Configuration Guide (Render + MongoDB Atlas + Google OAuth)

**Production URL:** `https://codeatlas-ai-j76j.onrender.com`  
**Hosting:** Render Docker Web Service (Oregon / US West)  
**Database:** MongoDB Atlas

---

## 1. Required & Recommended Render Environment Variables

Configure these in **Render Dashboard -> Your Service (`codeatlas-ai`) -> Environment**:

| Variable              | Required?                     | Production Value / Format                                                                             | Purpose                                                                                                                                                                                                                                                              |
| --------------------- | ----------------------------- | ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`            | **Required**                  | `production`                                                                                          | Enables `__Host-sid` `Secure` cookies, disables dev CORS and test overrides                                                                                                                                                                                          |
| `PORT`                | **Required**                  | `10000`                                                                                               | Matches `Dockerfile` `EXPOSE 10000` and Render default Docker port                                                                                                                                                                                                   |
| `APP_ORIGIN`          | **Required**                  | `https://codeatlas-ai-j76j.onrender.com`                                                              | Exact public HTTPS origin (no trailing slash) used for CSRF origin validation and verification/reset email links. _(After deploying our fix, `RENDER_EXTERNAL_URL` is also automatically accepted as fallback, and trailing slashes are normalized.)_                |
| `MONGODB_URI`         | **Required**                  | `mongodb+srv://<db-user>:<url-encoded-password>@<cluster-host>/codeatlas?retryWrites=true&w=majority` | MongoDB Atlas SRV connection string with explicit database name (`codeatlas`). Never commit or share this value.                                                                                                                                                     |
| `SESSION_SECRET`      | **Required**                  | Random 32+ character string                                                                           | Cryptographic secret validated at boot (min 16 chars)                                                                                                                                                                                                                |
| `GOOGLE_CLIENT_ID`    | **Required for Google OAuth** | `<digits>-<hash>.apps.googleusercontent.com`                                                          | Public Google OAuth 2.0 Web Client ID. _(After deploying our fix, this single runtime variable powers BOTH backend ID token verification AND the frontend Google Sign-In button via `/api/v1/auth/config` — no duplicate `VITE_GOOGLE_CLIENT_ID` build arg needed!)_ |
| `GITHUB_TOKEN`        | **Strongly Recommended**      | Fine-grained or classic read-only GitHub PAT (`public_repo` read only)                                | Raises GitHub API quota from **60/hr** (shared Render IP!) to **5,000/hr**, preventing `403/429` failures during live analyses                                                                                                                                       |
| `AI_PROVIDER`         | Optional                      | `null` (default) or `gemini`                                                                          | Use `null` for deterministic-only mode, or `gemini` when `AI_API_KEY` is configured                                                                                                                                                                                  |
| `AI_API_KEY`          | Optional                      | Gemini API key (only if `AI_PROVIDER=gemini`)                                                         | Kept strictly server-side                                                                                                                                                                                                                                            |
| `AI_MODEL`            | Optional                      | `gemini-2.5-flash` (or your active Gemini model ID)                                                   | Verify model ID is enabled for your Gemini API key if using `AI_PROVIDER=gemini`                                                                                                                                                                                     |
| `AI_MAX_RPM`          | Optional                      | `10`                                                                                                  | Client-side rate pacing for Gemini API                                                                                                                                                                                                                               |
| `EMAIL_PROVIDER`      | Optional                      | `resend`, `brevo`, or `console`                                                                       | HTTPS email delivery (Render Free blocks outbound SMTP ports 25/465/587)                                                                                                                                                                                             |
| `EMAIL_API_KEY`       | Optional                      | Resend or Brevo API key                                                                               | Required for real email verification & password-reset delivery                                                                                                                                                                                                       |
| `EMAIL_FROM`          | Optional                      | Verified sender email (e.g., `noreply@yourdomain.com`)                                                | Sender address verified in Resend/Brevo                                                                                                                                                                                                                              |
| `STORAGE_BUDGET_MB`   | Optional                      | `450`                                                                                                 | Rejects new jobs above 85% of budget to protect Atlas Free 512 MB cap                                                                                                                                                                                                |
| `ENABLE_TEST_SANDBOX` | Optional                      | `false`                                                                                               | Keep `false` (PRD D1: never run untrusted repo tests inside the API container)                                                                                                                                                                                       |

> **Security Reminder:** Never put `MONGODB_URI`, `SESSION_SECRET`, `GITHUB_TOKEN`, `AI_API_KEY`, `EMAIL_API_KEY`, or any Google Client Secret into `VITE_*` variables or client code.

---

## 2. Manual Step-by-Step: Google Cloud Console OAuth Setup

Because Google Identity Services (GIS) uses the official client-side ID Token popup flow (`accounts.google.com/gsi/client`) verified server-side via `google-auth-library`, **you do NOT need a Google Client Secret** — only a Web Application **Client ID**:

1. Open [Google Cloud Console](https://console.cloud.google.com/) and select (or create) your project.
2. Go to **APIs & Services -> OAuth consent screen** (or **Google Auth Platform -> Branding / Audience**):
   - User Type: **External**.
   - App name: `CodeAtlas AI`.
   - Authorized domains: `onrender.com`.
   - Scopes: default (`openid`, `email`, `profile`).
   - Publish status: **In production** (if left in Testing, only explicitly listed Test Users can sign in).
3. Go to **APIs & Services -> Credentials -> + Create Credentials -> OAuth client ID**:
   - Application type: **Web application**.
   - Name: `CodeAtlas AI Production`.
   - **Authorized JavaScript origins** — add BOTH:
     - `https://codeatlas-ai-j76j.onrender.com`
     - `http://localhost:5173` _(optional, for local dev)_
   - **Authorized redirect URIs** — leave empty (not required by GIS ID Token callback flow), OR add `https://codeatlas-ai-j76j.onrender.com` if Google Console prompts for one.
4. Click **Create** and copy the generated **Client ID** (`*.apps.googleusercontent.com`).
5. In **Render Dashboard -> `codeatlas-ai` -> Environment**, add:
   - Key: `GOOGLE_CLIENT_ID`
   - Value: `<your-copied-client-id>`
6. Click **Save Changes** (Render will restart the service; wait ~5 minutes if Google OAuth origin propagation just happened).

---

## 3. Manual Step-by-Step: MongoDB Atlas Verification

1. **Network Access (`Security -> Network Access`):**
   - Ensure Render Oregon outbound IP ranges are present as separate CIDR rules:
     - `74.220.48.0/24`
     - `74.220.56.0/24`
   - Confirm status is **Active** (already verified working via live `GET /ready -> 200 connected`).
   - Note: Render can occasionally add outbound IP ranges; check Render's _Connect -> Outbound_ tab if Atlas ever drops connectivity in the future.
2. **Database User (`Security -> Database Access`):**
   - Ensure the user in `MONGODB_URI` has **`readWrite`** role on the `codeatlas` database (or `readWriteAnyDatabase`).
   - If the password contains special characters (`@`, `:`, `/`, `?`, `#`, `%`), ensure it is percent-encoded in `MONGODB_URI`.
3. **Collections & TTL Indexes:**
   - Automatically verified/created on every server boot by `ensureAllIndexes()` (`apps/api/src/models/index.ts`).
   - Confirm `sessions`, `analyses`, `file_relations`, `execution_flows`, `evidence`, `findings`, `reports`, `recommendations`, `code_changes`, `auth_tokens`, and `jobs_usage` carry TTL indexes on `expiresAt`.

---

## 4. Deploying the Local Fixes to Production

> Per project instructions, local fixes have **NOT** been pushed to GitHub yet.

Once you review and approve the changes:

1. Commit and push to `origin main`:
   ```bash
   git add -A
   git commit -m "fix: resolve production CSRF origin check, runtime Google OAuth, auth UX, and npm audit warnings"
   git push origin main
   ```
2. Render (`autoDeploy: true`) will build the updated Docker image and deploy it automatically.
3. Verify in **Render Logs** after startup:
   - `Connected to MongoDB`
   - `Database indexes verified`
   - `CodeAtlas AI API listening` with `appOrigin: "https://codeatlas-ai-j76j.onrender.com"`, `googleOAuthConfigured: true`, `githubTokenConfigured: true` (if set).
4. Verify live endpoints:
   - `GET https://codeatlas-ai-j76j.onrender.com/health` -> `200 OK`
   - `GET https://codeatlas-ai-j76j.onrender.com/ready` -> `200 OK {"status":"ready","database":"connected"}`
   - `GET https://codeatlas-ai-j76j.onrender.com/api/v1/auth/config` -> `200 OK` with your `googleClientId`
   - Open `https://codeatlas-ai-j76j.onrender.com` in an incognito browser -> verify `POST /api/v1/sessions/guest` returns `201 Created`, submit `https://github.com/nvsaigokul-sudo/SeatSpot` (and a JS/TS/Java repo such as `https://github.com/expressjs/express`), and confirm all 4 workspace tabs + PDF download + Login/Signup/Google OAuth work end-to-end.

---

## 5. Free-Tier Render Limitations to Keep in Mind

- **Cold Starts (~30–50s):** Free services spin down after 15 minutes of inactivity.
- **RAM Cap (512 MB):** Large TypeScript repos (`>400` files) may consume significant memory during `ts-morph` AST parsing; `MAX_PARSED_FILES=600` and `MAX_ARCHIVE_MB=25` cap memory growth, and single-job concurrency (`isRunningJob`) prevents parallel OOM crashes.
- **Ephemeral `/tmp` Disk:** Cleared on restart; temporary extracted tarballs are deleted in `finally` blocks and jobs recover cleanly from MongoDB leases.
