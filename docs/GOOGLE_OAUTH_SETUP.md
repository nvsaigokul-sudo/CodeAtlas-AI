# Google OAuth (Google Identity Services) Setup Guide

> **Note:** Google OAuth (`GOOGLE_CLIENT_ID`) is strictly for user authentication and is completely separate from Gemini AI (`GEMINI_API_KEY`).

## 1. Google Cloud Console Configuration

1. Open **Google Cloud Console → APIs & Services → Credentials**.
2. Create (or select) an **OAuth 2.0 Client ID** of type **Web application**.
3. Under **Authorized JavaScript origins**, add:
   - Production: `https://codeatlas-ai-j76j.onrender.com`
   - Local development (optional): `http://localhost:5173` and `http://localhost:4000`
4. Copy the **Client ID** (`*.apps.googleusercontent.com`) and configure it as `GOOGLE_CLIENT_ID` in Render environment variables (and `.env` locally).
   - No client secret is required because CodeAtlas uses Google Identity Services (GIS) ID tokens verified cryptographically against Google's public JWKS via `google-auth-library`.

## 2. Implemented Authentication & Security Flow

1. **Runtime Discovery**: Frontend loads `googleClientId` and `googleNonce` from `GET /api/v1/sessions/current` (or `POST /api/v1/sessions/guest` and fallback `GET /api/v1/auth/config`) — eliminating build-time Docker env drift.
2. **Official GIS Button**: Both `/login` (`signin_with`) and `/register` (`signup_with`) render the official Google Identity Services button (`https://accounts.google.com/gsi/client`) bound to the server-issued session `nonce`.
   - If `GOOGLE_CLIENT_ID` is not configured on the server, the UI surfaces an explicit configuration notice rather than failing silently.
3. **Backend Verification (`apps/api/src/auth/google.ts`)**:
   - Verifies JWT cryptographic signature via `OAuth2Client.verifyIdToken()`.
   - Validates `iss` (`accounts.google.com` / `https://accounts.google.com`), `aud === GOOGLE_CLIENT_ID`, `exp > Date.now()`, `email_verified === true`, and `nonce === session.googleNonce`.
4. **Safe Account Creation & Linking (`apps/api/src/routes/authRoutes.ts`)**:
   - Matches existing user by `googleSub` first.
   - If email matches a **verified password account**, refuses silent merge and returns `409 ACCOUNT_LINK_REQUIRED`, instructing the user to log in with their password and link Google in **Account Settings** (`POST /api/v1/auth/google/link` requires current password verification + matching Google email).
   - If email matches an **unverified** password account, discards the unverified password and links Google safely.
   - Prevents duplicate records via unique MongoDB indexes on `email` and sparse unique `googleSub` plus duplicate-key error handling.
5. **Session Rotation, CSRF & Guest Migration**:
   - Transfers any active guest analyses to the authenticated user account (`transferGuestAnalysesToUser()`).
   - Deletes the prior session and issues a rotated authenticated session with an `HttpOnly`, `SameSite=Lax`, `Secure` (production `__Host-sid`) cookie and fresh `X-CSRF-Token`.
   - `POST /api/v1/auth/logout` deletes the session document in MongoDB and clears the session cookie.
