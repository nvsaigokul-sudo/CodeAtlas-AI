# CodeAtlas AI — Registration Fix Report

**Date:** 2026-12-27  
**Branch:** `main` (changes applied and verified **locally**; **NOT pushed** to GitHub pending owner approval)

---

## 1. Status Classification (Local vs. Production)

| Area                                                                                                                             | Status                                                                                       | Evidence                                                                                                                                                                                                                                                          |
| -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Live MongoDB Atlas connectivity & Argon2id user persistence                                                                      | **Verified against production MongoDB Atlas**                                                | Live probe on `https://codeatlas-ai-j76j.onrender.com`: `/ready -> 200 connected`, `/sessions/guest -> 201` with `__Host-sid` cookie, diagnostic `/auth/register` persisted user verified immediately by `/auth/login -> 200` (and diagnostic record cleaned up). |
| Complete registration -> authenticated session -> cookie -> redirect -> duplicate `409` rejection -> field-level error reporting | **Fixed locally & Verified locally** _(Deployment to Render pending owner approval to push)_ | All 12 required scenarios verified in `tests/integration/api.test.ts` (26/26 Vitest tests passing), `npm run lint` (0 errors), `npm run build` (7/7 workspaces).                                                                                                  |
| Deployed to Render (`https://codeatlas-ai-j76j.onrender.com`)                                                                    | **Not yet deployed**                                                                         | Awaiting your approval to commit and push to `origin main` (per Rule 8).                                                                                                                                                                                          |

---

## 2. Files Changed

| File                                       | Exact Changes Made                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/shared/src/errors.ts`            | Added `EMAIL_ALREADY_REGISTERED` (`409`) to `ERROR_CODES` and `ERROR_HTTP_STATUS`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `apps/api/src/routes/authRoutes.ts`        | Upgraded `POST /api/v1/auth/register` to: (1) reject duplicate emails cleanly with `409 EMAIL_ALREADY_REGISTERED` (including `E11000` race protection); (2) persist user in MongoDB `users` collection with Argon2id `passwordHash`; (3) run verification token/email creation inside a non-fatal `try/catch` with safe structured logging; (4) transfer any active guest analyses (`transferGuestAnalysesToUser`) and rotate out the old session; (5) create an authenticated `SessionModel` record (`isGuest: false`), set the secure `HttpOnly` session cookie (`__Host-sid` in production, `sid` in dev/test), and return `201 Created` with user profile + fresh `csrfToken`. |
| `apps/api/src/middleware/errorHandler.ts`  | Added safe handling for MongoDB duplicate-key errors (`code === 11000` -> `409 STATE_CONFLICT`) so race conditions never return raw `500 INTERNAL`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `apps/web/src/lib/api.ts`                  | Added `formatApiError(err, fallback)` to surface Zod `VALIDATION_FAILED` field details (e.g., invalid email, short password), real server messages (`409` duplicate email, `429` rate limit, `403` CSRF), and clear connectivity errors when `fetch()` throws `TypeError`.                                                                                                                                                                                                                                                                                                                                                                                                         |
| `apps/web/src/features/auth/AuthPages.tsx` | Updated `RegisterPage` to validate name, email format, password length (`10..128`), and confirmation match; call `POST /auth/register`; immediately hydrate authenticated state via `bootstrapSession(true)` + `setSession(updated)`; redirect to `/` as a signed-in user; and show actionable errors via `formatApiError`.                                                                                                                                                                                                                                                                                                                                                        |
| `tests/integration/api.test.ts`            | Updated existing auth flow test and added a comprehensive **12-scenario registration + MongoDB persistence integration test** verifying `UserModel`, `SessionModel`, Argon2id hashes, duplicate rejection, validation errors, CSRF enforcement, cookies, refresh persistence, login, logout, and guest sessions.                                                                                                                                                                                                                                                                                                                                                                   |

---

## 3. API Request & Response — Before vs. After

### Request (`POST /api/v1/auth/register`)

```http
POST /api/v1/auth/register HTTP/1.1
Origin: https://codeatlas-ai-j76j.onrender.com
Content-Type: application/json
X-CSRF-Token: <session-csrf-token>
Cookie: __Host-sid=<guest-session-token>

{
  "name": "Priya Nair",
  "email": "priya.engineer@example.com",
  "password": "<10-128 char password>",
  "confirmPassword": "<matching password>"
}
```

### Before Fix

- **New user:** `202 Accepted`, `Set-Cookie: (none)`, body: `{"message":"If this email is eligible, a verification link has been sent."}` — user remained unauthenticated on a dead-end screen.
- **Duplicate email:** `202 Accepted` (identical vague response; race condition `E11000` caused `500 INTERNAL`).
- **Frontend error handling:** Non-`ApiClientError` errors showed generic `"Registration failed."`, and Zod `details` were discarded.

### After Fix

- **New user (`201 Created`):**
  - `Set-Cookie: __Host-sid=<256-bit-random-token>; Path=/; Expires=<+24h>; HttpOnly; Secure; SameSite=Lax` (in production; `sid=...` in dev/test).
  - Body:
    ```json
    {
      "id": "<mongodb-objectid>",
      "name": "Priya Nair",
      "email": "priya.engineer@example.com",
      "emailVerified": false,
      "hasPassword": true,
      "hasGoogle": false,
      "csrfToken": "<rotated-session-csrf-token>",
      "transferredAnalyses": 0,
      "message": "Account created successfully."
    }
    ```
- **Duplicate email (`409 Conflict`):**
  ```json
  {
    "error": {
      "code": "EMAIL_ALREADY_REGISTERED",
      "message": "An account with this email already exists. Please log in instead.",
      "details": [],
      "requestId": "req_..."
    }
  }
  ```

---

## 4. Verification Results (All 12 Required Scenarios)

Executed via `npm run format && npm run lint && npm run build && npm test`:

- **`npm run lint`:** PASS (0 errors, 0 warnings)
- **`npm run build`:** PASS (all 7 workspaces compiled; Vite built in `1.79s`)
- **`npm test`:** PASS (**6/6 test files, 26/26 tests passed** in `10.73s`)

### 12-Scenario Checklist (Verified in `tests/integration/api.test.ts`)

| #   | Scenario                                        | Expected                                                                                                                                                   | Verified Result |
| --- | ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | New user registration                           | `201 Created`, user profile + `csrfToken`, no password in response                                                                                         | **PASS**        |
| 2   | MongoDB persistence & Argon2id hashing          | Document stored in `users` collection, trimmed name, normalized lowercase email, `$argon2id$` hash verified via `verifyPassword()`, plaintext never stored | **PASS**        |
| 3   | Duplicate email registration (case-insensitive) | `409 EMAIL_ALREADY_REGISTERED`, `countDocuments === 1`                                                                                                     | **PASS**        |
| 4   | Invalid email                                   | `400 VALIDATION_FAILED`, field detail `email`                                                                                                              | **PASS**        |
| 5   | Weak password (`<10` chars)                     | `400 VALIDATION_FAILED`, field detail `password`                                                                                                           | **PASS**        |
| 6   | Password confirmation mismatch                  | `400 VALIDATION_FAILED`, field detail `confirmPassword`                                                                                                    | **PASS**        |
| 7   | Missing & incorrect CSRF token                  | `403 CSRF_FAILED`                                                                                                                                          | **PASS**        |
| 8   | Session cookie & MongoDB session creation       | `Set-Cookie` (`HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` + `__Host-sid` in production) + `SessionModel` doc (`isGuest: false`)                         | **PASS**        |
| 9   | Authenticated session after page refresh        | `GET /api/v1/sessions/current` -> `200 kind: 'user'` + `GET /api/v1/me` -> `200`                                                                           | **PASS**        |
| 10  | Login with newly registered account             | `POST /api/v1/auth/login` -> `200`, authenticated session restored                                                                                         | **PASS**        |
| 11  | Logout invalidation                             | `POST /api/v1/auth/logout` -> `204`, `SessionModel` deleted (`0` remaining), `GET /sessions/current` -> `401`                                              | **PASS**        |
| 12  | Guest session still works                       | `POST /api/v1/sessions/guest` -> `201`, `GET /sessions/current` -> `200 kind: 'guest'`                                                                     | **PASS**        |

---

## 5. Remaining Render Environment Configuration

Production MongoDB Atlas, `APP_ORIGIN` / `RENDER_EXTERNAL_URL`, `trust proxy`, and `__Host-sid` `Secure` cookies are already verified working on `https://codeatlas-ai-j76j.onrender.com`. Optional remaining Render env vars:

- `EMAIL_PROVIDER` (`resend` or `brevo`), `EMAIL_API_KEY`, `EMAIL_FROM` — optional; if omitted, registration still succeeds cleanly and creates the authenticated session immediately (unverified users keep guest daily quotas until verified).
- `GOOGLE_CLIENT_ID` — optional for enabling Google OAuth sign-in/sign-up.
- `GITHUB_TOKEN` — recommended to avoid shared-IP 60 req/hr GitHub API limits during repository analyses.

---

## 6. Next Step

Approve pushing these verified local changes to `origin main` so Render automatically builds and deploys the updated registration + session flow to `https://codeatlas-ai-j76j.onrender.com`, after which we can run a final live verification against production MongoDB Atlas.
