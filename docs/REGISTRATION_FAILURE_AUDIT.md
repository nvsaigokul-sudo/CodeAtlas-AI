# CodeAtlas AI — Registration Failure Audit

**Audit Date:** 2026-12-27  
**Production URL Audited:** `https://codeatlas-ai-j76j.onrender.com`  
**Database:** MongoDB Atlas (connected via `apps/api/src/models/index.ts`, `users` and `sessions` collections)

---

## 1. End-to-End Trace of the Registration Flow

Every layer of the signup path was inspected and probed directly against production:

1. **Frontend Form (`apps/web/src/features/auth/AuthPages.tsx` -> `RegisterPage`):**
   - Collects `name`, `email`, `password`, `confirmPassword`.
   - Submits `POST /api/v1/auth/register` via `apiRequest()` (`apps/web/src/lib/api.ts`).
2. **Frontend API Client (`apps/web/src/lib/api.ts`):**
   - Ensures an active CSRF token via `bootstrapSession()` (`GET /api/v1/sessions/current` -> on `401`, calls `POST /api/v1/sessions/guest` to receive `__Host-sid` cookie + `csrfToken`).
   - Sends `POST /api/v1/auth/register` with `credentials: 'include'`, `Content-Type: application/json`, and `X-CSRF-Token`.
3. **Express Middleware (`apps/api/src/app.ts`, `apps/api/src/middleware/session.ts`):**
   - `app.set('trust proxy', 1)` (Render TLS proxy support).
   - `loadSessionMiddleware` reads `__Host-sid` (prod) / `sid` (dev/test), hashes via SHA-256, looks up `SessionModel`, and checks `expiresAt`.
   - `requireOriginCheck` verifies `Origin` against canonical `APP_ORIGIN` / `RENDER_EXTERNAL_URL`.
   - `requireCsrfToken` enforces timing-safe SHA-256 `X-CSRF-Token` comparison whenever a session cookie exists.
   - `authRateLimiter` caps 15 requests / 15 min per `ip:email`.
4. **Registration Route (`apps/api/src/routes/authRoutes.ts`):**
   - Validates payload using `RegisterSchema` (`packages/shared/src/schemas.ts`): trimmed `name` (1–80), normalized lowercase `email`, `password` (10–128), matching `confirmPassword`.
   - Checks `UserModel.findOne({ email })`, hashes password via `argon2.hash` (`argon2id`, 19 MiB, 2 iterations, parallelism 1), inserts into MongoDB `users` collection.

---

## 2. Live Production Diagnostic Results (`https://codeatlas-ai-j76j.onrender.com`)

Executed live against the currently deployed Render service on 2026-12-26T21:18Z:

| Live Probe                                                                       | HTTP Status       | Observed Headers / Response                                                                                 | Diagnosis                                                                                                                                                                                                                                                         |
| -------------------------------------------------------------------------------- | ----------------- | ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /health`                                                                    | `200 OK`          | `{"status":"ok","service":"codeatlas-api"}`                                                                 | Service live                                                                                                                                                                                                                                                      |
| `GET /ready`                                                                     | `200 OK`          | `{"status":"ready","database":"connected"}`                                                                 | **MongoDB Atlas connected**                                                                                                                                                                                                                                       |
| `GET /api/v1/auth/config`                                                        | `200 OK`          | `{"googleClientId":null,"emailDeliveryConfigured":false}`                                                   | Email provider not configured (`console` fallback)                                                                                                                                                                                                                |
| `POST /api/v1/sessions/guest` (`Origin: https://codeatlas-ai-j76j.onrender.com`) | `201 Created`     | `Set-Cookie: __Host-sid=...; Path=/; HttpOnly; Secure; SameSite=Lax` + `csrfToken`                          | Guest bootstrap & CSRF origin check **working** after `2b62635`                                                                                                                                                                                                   |
| `POST /api/v1/auth/register` (invalid payload)                                   | `400 Bad Request` | `VALIDATION_FAILED` with `details: [{field:"email",...},{field:"password",...}]`                            | Zod validation active                                                                                                                                                                                                                                             |
| `POST /api/v1/auth/register` (valid synthetic probe)                             | `202 Accepted`    | **`Set-Cookie: null`**, body: `{"message":"If this email is eligible, a verification link has been sent."}` | **User persisted to Atlas**, verified immediately via `POST /auth/login` (`200 OK`, `id: 6b302f6983c9a34ceb7b9604`, `hasPassword: true`), then probe account deleted via `DELETE /me` (`204`). **However, NO authenticated session was created on registration!** |

---

## 3. Exact Root Causes Identified

### Root Cause 1 — Why `"Registration failed."` Appeared in the Browser

In `RegisterPage` (`apps/web/src/features/auth/AuthPages.tsx`):

```ts
} catch (err) {
  setError(err instanceof ApiClientError ? err.message : 'Registration failed.');
}
```

Any non-`ApiClientError` exception collapsed directly into `"Registration failed."`. Two concrete paths triggered this:

1. **Before `2b62635` finished deploying (or in a stale pre-deploy tab):** `POST /api/v1/sessions/guest` returned `403 CSRF_FAILED`, and the older `bootstrapSession()` threw a plain `new Error('Could not initialize guest session.')` (not `ApiClientError`), which `RegisterPage` caught and rendered as `"Registration failed."`.
2. **During Render Free cold starts, network blips, or proxy 502s:** `fetch()` throws `TypeError: Failed to fetch` (not `ApiClientError`), which `RegisterPage` also rendered as `"Registration failed."` without explaining the connectivity issue.
3. **Field validation details swallowed:** When Zod returned `400 VALIDATION_FAILED` (for example, `user@domain` without a TLD passes browser `type="email"` in Chrome but fails Zod `.email()`), `RegisterPage` discarded `err.details` and showed only `"Request validation failed."`.

### Root Cause 2 — Incomplete Registration-to-Session Lifecycle in `POST /api/v1/auth/register`

Even after `2b62635` resolved the guest `403`, the existing `POST /api/v1/auth/register` route (`apps/api/src/routes/authRoutes.ts`) had four production UX and reliability flaws:

1. **No authenticated session created on signup:** Returned `202` with `Set-Cookie: null`, never created a user `SessionModel` record, never transferred guest analyses, and never logged the user in.
2. **Dead-end verification screen when email delivery is unconfigured:** With `emailDeliveryConfigured: false` in production, no verification email was ever sent, leaving newly registered users stuck on a static verification notice instead of entering the app.
3. **Silent duplicate email behavior + unhandled `E11000` race condition:** Duplicate emails returned `202` without informing the user to log in, and concurrent duplicate writes hitting MongoDB's unique `email` index (`E11000`) fell through `errorHandlerMiddleware` as `500 INTERNAL`.
4. **Email provider errors could fail registration:** `await getEmailProvider().send(...)` was not isolated in its own `try/catch`, meaning a transient email-API exception would fail the entire signup request after the user document was already written to MongoDB.

---

## 4. MongoDB Atlas Persistence Verification (Actual Production Evidence)

- **Collection:** `users` (`UserModel` in `apps/api/src/models/index.ts`, unique index `{ email: 1 }`).
- **Session Collection:** `sessions` (`SessionModel`, unique `{ tokenHash: 1 }`, TTL `{ expiresAt: 1 }`).
- **Live Atlas Verification Result:** Confirmed live against production MongoDB Atlas via diagnostic registration -> immediate `POST /api/v1/auth/login` (`200 OK`, MongoDB ObjectId `6b302f6983c9a34ceb7b9604`, Argon2id password verified by `argon2.verify`) -> cleanup of only the diagnostic record (`DELETE /api/v1/me -> 204`). Zero existing user records were modified or deleted.
