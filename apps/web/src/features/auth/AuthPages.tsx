import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Eye, EyeOff, Link2, Loader2, Trash2 } from 'lucide-react';
import { apiRequest, ApiClientError, bootstrapSession, formatApiError } from '@/lib/api';
import { useWorkspaceStore } from '@/lib/store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { BrandMark } from '@/components/shared/BrandMark';

function AuthShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#FAF9F6] px-4 py-12 text-[#14171A]">
      <Link to="/" className="mb-7 flex items-center gap-2.5 text-sm font-semibold text-[#14171A]">
        <BrandMark />
        <span className="text-[15px]">CodeAtlas AI</span>
      </Link>
      <main className="w-full max-w-md rounded-[12px] border border-[#E5E3DC] bg-white p-7 shadow-[0_8px_30px_rgba(17,24,39,0.05)]">
        <h1 className="text-xl font-semibold tracking-[-0.02em] text-[#14171A]">{title}</h1>
        <p className="mt-1.5 text-xs leading-relaxed text-[#525B65]">{subtitle}</p>
        <div className="mt-6">{children}</div>
      </main>
    </div>
  );
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (cfg: {
            client_id: string;
            nonce?: string;
            callback: (resp: { credential: string }) => void;
          }) => void;
          renderButton: (el: HTMLElement, opts: Record<string, unknown>) => void;
        };
      };
    };
  }
}

let googleGsiLoadPromise: Promise<void> | null = null;

function loadGoogleGsiScript(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.google?.accounts?.id) return Promise.resolve();
  if (googleGsiLoadPromise) return googleGsiLoadPromise;

  googleGsiLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://accounts.google.com/gsi/client"]',
    );
    if (existing) {
      if (window.google?.accounts?.id) {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Failed to load Google Sign-In')), {
        once: true,
      });
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      googleGsiLoadPromise = null;
      reject(new Error('Failed to load Google Sign-In'));
    };
    document.head.appendChild(script);
  });

  return googleGsiLoadPromise;
}

function GoogleSignInBlock({
  onError,
  buttonText = 'continue_with',
  onCredential,
}: {
  onError: (msg: string) => void;
  buttonText?: 'signin_with' | 'signup_with' | 'continue_with';
  onCredential?: (credential: string) => Promise<void>;
}) {
  const clientId = useWorkspaceStore((s) => s.googleClientId);
  const sessionReady = useWorkspaceStore((s) => s.sessionReady);
  const googleNonce = useWorkspaceStore((s) => s.session?.googleNonce);
  const setSession = useWorkspaceStore((s) => s.setSession);
  const navigate = useNavigate();
  const btnRef = useRef<HTMLDivElement>(null);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [gsiLoadError, setGsiLoadError] = useState<string | null>(null);

  const onErrorRef = useRef(onError);
  const onCredentialRef = useRef(onCredential);
  useEffect(() => {
    onErrorRef.current = onError;
    onCredentialRef.current = onCredential;
  }, [onError, onCredential]);

  useEffect(() => {
    if (!clientId) return;
    let cancelled = false;

    async function setupButton() {
      let nonce = googleNonce;
      if (!nonce) {
        try {
          const activeSession = await bootstrapSession();
          if (!cancelled) setSession(activeSession);
          nonce = activeSession?.googleNonce;
        } catch {
          if (!cancelled) {
            setGsiLoadError('Unable to initialize a secure session for Google sign-in.');
          }
          return;
        }
      }
      if (!nonce || cancelled) return;

      try {
        await loadGoogleGsiScript();
        if (!cancelled) setGsiLoadError(null);
      } catch {
        if (!cancelled) {
          const msg =
            'Could not load Google Identity Services. Check your network or content blocker.';
          setGsiLoadError(msg);
          onErrorRef.current(msg);
        }
        return;
      }

      if (cancelled || !window.google?.accounts?.id || !btnRef.current) return;

      window.google.accounts.id.initialize({
        client_id: clientId!,
        ...(onCredentialRef.current ? {} : { nonce }),
        callback: async ({ credential }) => {
          setGoogleBusy(true);
          try {
            if (onCredentialRef.current) {
              await onCredentialRef.current(credential);
              return;
            }
            await apiRequest('/auth/google', {
              method: 'POST',
              body: { credential, nonce },
            });
            const updated = await bootstrapSession(true);
            setSession(updated);
            navigate('/');
          } catch (err) {
            onErrorRef.current(
              err instanceof ApiClientError ? err.message : 'Google sign-in failed.',
            );
          } finally {
            setGoogleBusy(false);
          }
        },
      });

      const availableWidth = btnRef.current.parentElement?.clientWidth ?? 360;
      const btnWidth = Math.max(240, Math.min(380, Math.floor(availableWidth)));
      btnRef.current.innerHTML = '';
      window.google.accounts.id.renderButton(btnRef.current, {
        type: 'standard',
        theme: 'outline',
        size: 'large',
        shape: 'rectangular',
        logo_alignment: 'left',
        text: buttonText,
        width: btnWidth,
      });
    }

    void setupButton();
    return () => {
      cancelled = true;
    };
  }, [clientId, googleNonce, navigate, setSession, buttonText]);

  if (!clientId) {
    if (!sessionReady) return null;
    return (
      <div className="rounded-[8px] border border-[#E5E3DC] bg-[#FAF9F6] px-3 py-2.5 text-center text-[11px] text-[#525B65]">
        Google sign-in is currently unavailable on this server (<code>GOOGLE_CLIENT_ID</code> not
        configured). Use email &amp; password above or continue as a guest.
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div ref={btnRef} className="flex min-h-[42px] justify-center" />
      {gsiLoadError && (
        <p className="text-center text-[11px] text-[#B91C1C]" role="alert">
          {gsiLoadError}
        </p>
      )}
      {googleBusy && (
        <p className="flex items-center justify-center gap-1.5 text-xs text-[#525B65]">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0F766E]" />
          <span>Verifying Google account…</span>
        </p>
      )}
    </div>
  );
}

export function LoginPage() {
  const navigate = useNavigate();
  const setSession = useWorkspaceStore((s) => s.setSession);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await apiRequest('/auth/login', {
        method: 'POST',
        body: { email: email.trim(), password, remember },
      });
      const updated = await bootstrapSession(true);
      setSession(updated);
      navigate('/');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to sign in.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell
      title="Log in to CodeAtlas AI"
      subtitle="Access your saved repository analyses and prioritized improvement plans."
    >
      <form onSubmit={onSubmit} className="space-y-4">
        <div>
          <label htmlFor="login-email" className="block text-xs font-medium text-[#14171A]">
            Email
          </label>
          <Input
            id="login-email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-1.5"
          />
        </div>

        <div>
          <div className="flex items-center justify-between">
            <label htmlFor="login-password" className="block text-xs font-medium text-[#14171A]">
              Password
            </label>
            <Link
              to="/forgot-password"
              className="text-xs font-medium text-[#0F766E] hover:underline"
            >
              Forgot password?
            </Link>
          </div>
          <div className="relative mt-1.5">
            <Input
              id="login-password"
              type={showPw ? 'text' : 'password'}
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="pr-10"
            />
            <button
              type="button"
              onClick={() => setShowPw((v) => !v)}
              aria-label={showPw ? 'Hide password' : 'Show password'}
              className="absolute right-2.5 top-2.5 text-[#707A84] hover:text-[#14171A]"
            >
              {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>

        <label className="flex items-center gap-2 text-xs text-[#525B65]">
          <input
            type="checkbox"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
            className="h-4 w-4 rounded border-[#D8D5CD] accent-[#0F766E]"
          />
          <span>Remember me for 30 days</span>
        </label>

        {error && (
          <p
            role="alert"
            className="rounded-[6px] border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#B91C1C]"
          >
            {error}
          </p>
        )}

        <Button type="submit" variant="primary" size="md" className="w-full" disabled={busy}>
          {busy ? 'Signing in…' : 'Log in'}
        </Button>

        <div className="relative py-2 text-center text-xs text-[#707A84]">
          <div className="absolute inset-0 flex items-center" aria-hidden="true">
            <div className="w-full border-t border-[#ECEAE2]" />
          </div>
          <span className="relative bg-white px-2.5">or</span>
        </div>
        <GoogleSignInBlock onError={setError} buttonText="signin_with" />

        <p className="pt-2 text-center text-xs text-[#525B65]">
          No account yet?{' '}
          <Link to="/register" className="font-medium text-[#0F766E] hover:underline">
            Sign up
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}

export function RegisterPage() {
  const navigate = useNavigate();
  const setSession = useWorkspaceStore((s) => s.setSession);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (name.trim().length < 1) {
      setError('Please enter your full name.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Enter a valid email address.');
      return;
    }
    if (password.length < 10 || password.length > 128) {
      setError('Password must be between 10 and 128 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      await apiRequest<{
        id: string;
        name: string;
        email: string;
        csrfToken: string;
      }>('/auth/register', {
        method: 'POST',
        body: { name: name.trim(), email: email.trim(), password, confirmPassword },
      });
      const updated = await bootstrapSession(true);
      setSession(updated);
      navigate('/');
    } catch (err) {
      setError(formatApiError(err, 'Registration failed. Please try again.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell
      title="Create a CodeAtlas AI account"
      subtitle="Keep searchable analysis history across sessions and manage saved improvement queues."
    >
      <form onSubmit={onSubmit} className="space-y-3.5" noValidate>
        <div>
          <label htmlFor="reg-name" className="block text-xs font-medium text-[#14171A]">
            Full name
          </label>
          <Input
            id="reg-name"
            required
            autoComplete="name"
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="mt-1.5"
          />
        </div>

        <div>
          <label htmlFor="reg-email" className="block text-xs font-medium text-[#14171A]">
            Email
          </label>
          <Input
            id="reg-email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-1.5"
          />
        </div>

        <div>
          <label htmlFor="reg-password" className="block text-xs font-medium text-[#14171A]">
            Password (10–128 characters)
          </label>
          <div className="relative mt-1.5">
            <Input
              id="reg-password"
              type={showPw ? 'text' : 'password'}
              required
              autoComplete="new-password"
              minLength={10}
              maxLength={128}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="pr-10"
            />
            <button
              type="button"
              onClick={() => setShowPw((v) => !v)}
              aria-label={showPw ? 'Hide password' : 'Show password'}
              className="absolute right-2.5 top-2.5 text-[#707A84] hover:text-[#14171A]"
            >
              {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>

        <div>
          <label htmlFor="reg-confirm" className="block text-xs font-medium text-[#14171A]">
            Confirm password
          </label>
          <Input
            id="reg-confirm"
            type={showPw ? 'text' : 'password'}
            required
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className="mt-1.5"
          />
        </div>

        {error && (
          <p
            role="alert"
            className="rounded-[6px] border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#B91C1C]"
          >
            {error}
          </p>
        )}

        <Button type="submit" variant="primary" className="w-full" disabled={busy}>
          {busy ? 'Creating account…' : 'Create account'}
        </Button>

        <div className="relative py-2 text-center text-xs text-[#707A84]">
          <div className="absolute inset-0 flex items-center" aria-hidden="true">
            <div className="w-full border-t border-[#ECEAE2]" />
          </div>
          <span className="relative bg-white px-2.5">or</span>
        </div>
        <GoogleSignInBlock onError={setError} buttonText="signup_with" />

        <p className="pt-2 text-center text-xs text-[#525B65]">
          Already have an account?{' '}
          <Link to="/login" className="font-medium text-[#0F766E] hover:underline">
            Log in
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}

export function VerifyEmailPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [status, setStatus] = useState<'verifying' | 'ok' | 'error'>(token ? 'verifying' : 'error');
  const [message, setMessage] = useState(
    token ? 'Verifying your email link…' : 'Missing verification token.',
  );

  useEffect(() => {
    if (!token) return;
    apiRequest('/auth/verify-email', { method: 'POST', body: { token } })
      .then(() => {
        setStatus('ok');
        setMessage('Your email has been verified. You can now sign in with full account limits.');
      })
      .catch((err) => {
        setStatus('error');
        setMessage(
          err instanceof ApiClientError ? err.message : 'Verification link is invalid or expired.',
        );
      });
  }, [token]);

  return (
    <AuthShell title="Email Verification" subtitle="Account verification status">
      <p
        className={`rounded-[8px] border p-3 text-xs ${
          status === 'error'
            ? 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]'
            : status === 'ok'
              ? 'border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E]'
              : 'border-[#E5E3DC] bg-[#F6F5F0] text-[#525B65]'
        }`}
      >
        {message}
      </p>
      <Button variant="primary" className="mt-4 w-full" asChild>
        <Link to="/login">Continue to Log in</Link>
      </Button>
    </AuthShell>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await apiRequest<{ message: string }>('/auth/password/forgot', {
        method: 'POST',
        body: { email: email.trim() },
      });
      setDone(res.message);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Could not send reset link. Please try again.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell
      title="Reset your password"
      subtitle="Enter your email to receive a 30-minute single-use reset link."
    >
      {done ? (
        <div className="space-y-4">
          <p className="rounded-[8px] border border-[#99F6E4] bg-[#F0FDFA] p-3 text-xs text-[#0F766E]">
            {done}
          </p>
          <Button variant="secondary" className="w-full" asChild>
            <Link to="/login">Back to Log in</Link>
          </Button>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4">
          <div>
            <label htmlFor="forgot-email" className="block text-xs font-medium text-[#14171A]">
              Email
            </label>
            <Input
              id="forgot-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1.5"
            />
          </div>
          {error && (
            <p
              role="alert"
              className="rounded-[6px] border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#B91C1C]"
            >
              {error}
            </p>
          )}
          <Button type="submit" variant="primary" className="w-full" disabled={busy}>
            {busy ? 'Sending…' : 'Send reset link'}
          </Button>
          <p className="text-center text-xs text-[#525B65]">
            Remembered your password?{' '}
            <Link to="/login" className="font-medium text-[#0F766E] hover:underline">
              Log in
            </Link>
          </p>
        </form>
      )}
    </AuthShell>
  );
}

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!token) {
      setError('Missing password reset token. Request a new link from Forgot Password.');
      return;
    }
    if (password.length < 10 || password.length > 128) {
      setError('Password must be between 10 and 128 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      await apiRequest('/auth/password/reset', {
        method: 'POST',
        body: { token, password, confirmPassword },
      });
      setDone(true);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Password reset failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell title="Choose a new password" subtitle="All existing sessions will be signed out.">
      {done ? (
        <div className="space-y-4">
          <p className="rounded-[8px] border border-[#99F6E4] bg-[#F0FDFA] p-3 text-xs text-[#0F766E]">
            Password updated successfully.
          </p>
          <Button variant="primary" className="w-full" asChild>
            <Link to="/login">Log in</Link>
          </Button>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="space-y-3.5">
          <div>
            <label htmlFor="new-pw" className="block text-xs font-medium text-[#14171A]">
              New password (10–128 chars)
            </label>
            <div className="relative mt-1.5">
              <Input
                id="new-pw"
                type={showPw ? 'text' : 'password'}
                required
                autoComplete="new-password"
                minLength={10}
                maxLength={128}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="pr-10"
              />
              <button
                type="button"
                onClick={() => setShowPw((v) => !v)}
                aria-label={showPw ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-2.5 text-[#707A84] hover:text-[#14171A]"
              >
                {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
          <div>
            <label htmlFor="confirm-pw" className="block text-xs font-medium text-[#14171A]">
              Confirm new password
            </label>
            <Input
              id="confirm-pw"
              type={showPw ? 'text' : 'password'}
              required
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="mt-1.5"
            />
          </div>
          {error && (
            <p
              role="alert"
              className="rounded-[6px] border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#B91C1C]"
            >
              {error}
            </p>
          )}
          <Button type="submit" variant="primary" className="w-full" disabled={busy}>
            {busy ? 'Updating password…' : 'Reset password'}
          </Button>
        </form>
      )}
    </AuthShell>
  );
}

export function SettingsPage() {
  const navigate = useNavigate();
  const session = useWorkspaceStore((s) => s.session);
  const sessionReady = useWorkspaceStore((s) => s.sessionReady);
  const googleClientId = useWorkspaceStore((s) => s.googleClientId);
  const setSession = useWorkspaceStore((s) => s.setSession);

  const [editedName, setEditedName] = useState<string | null>(null);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [resendMsg, setResendMsg] = useState<string | null>(null);
  const [resendBusy, setResendBusy] = useState(false);
  const [linkPassword, setLinkPassword] = useState('');
  const [linkMsg, setLinkMsg] = useState<string | null>(null);
  const [deletePassword, setDeletePassword] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!sessionReady) {
    return (
      <AuthShell title="Settings" subtitle="Loading your session…">
        <div className="flex items-center justify-center gap-2 py-4 text-xs text-[#525B65]">
          <Loader2 className="h-4 w-4 animate-spin text-[#0F766E]" />
          <span>Checking account session…</span>
        </div>
      </AuthShell>
    );
  }

  if (session?.kind !== 'user' || !session.user) {
    return (
      <AuthShell title="Settings" subtitle="Sign in to manage your account settings.">
        <Button variant="primary" className="w-full" asChild>
          <Link to="/login">Log in</Link>
        </Button>
      </AuthShell>
    );
  }

  const name = editedName ?? session.user.name;

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSaveMsg(null);
    setError(null);
    try {
      await apiRequest('/me', { method: 'PATCH', body: { name: name.trim() } });
      const updated = await bootstrapSession(true);
      setSession(updated);
      setEditedName(null);
      setSaveMsg('Profile updated.');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Update failed.');
    }
  }

  async function handleResendVerification() {
    setResendBusy(true);
    setResendMsg(null);
    setError(null);
    try {
      const res = await apiRequest<{ message: string }>('/auth/verify-email/resend', {
        method: 'POST',
      });
      setResendMsg(res.message);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Could not resend verification email.',
      );
    } finally {
      setResendBusy(false);
    }
  }

  async function handleLogout() {
    await apiRequest('/auth/logout', { method: 'POST' });
    const freshGuest = await bootstrapSession(true);
    setSession(freshGuest);
    navigate('/');
  }

  async function handleLinkGoogle(credential: string) {
    setError(null);
    setLinkMsg(null);
    if (!linkPassword) {
      setError('Enter your current password first to authorize linking Google.');
      return;
    }
    await apiRequest('/auth/google/link', {
      method: 'POST',
      body: { password: linkPassword, credential },
    });
    const updated = await bootstrapSession(true);
    setSession(updated);
    setLinkPassword('');
    setLinkMsg('Google account linked successfully.');
  }

  async function handleDeleteAccount(googleCredential?: string) {
    setError(null);
    try {
      await apiRequest('/me', {
        method: 'DELETE',
        body: googleCredential ? { googleCredential } : { password: deletePassword },
      });
      const freshGuest = await bootstrapSession(true);
      setSession(freshGuest);
      navigate('/');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Could not delete account.');
    }
  }

  return (
    <div className="min-h-screen bg-[#FAF9F6] px-4 py-10 text-[#14171A]">
      <div className="mx-auto max-w-2xl space-y-6">
        <div className="flex items-center justify-between">
          <Button variant="ghost" size="sm" asChild>
            <Link to="/">
              <ArrowLeft className="h-4 w-4" />
              <span>Back to CodeAtlas AI</span>
            </Link>
          </Button>
          <Button variant="secondary" size="sm" onClick={handleLogout}>
            Log out
          </Button>
        </div>

        <section className="rounded-[12px] border border-[#E5E3DC] bg-white p-6 shadow-[0_2px_8px_rgba(17,24,39,0.03)]">
          <h1 className="text-xl font-semibold tracking-[-0.02em]">Account Settings</h1>
          <p className="mt-1 font-mono text-xs text-[#525B65]">{session.user.email}</p>

          <form onSubmit={saveProfile} className="mt-6 space-y-4">
            <div>
              <label htmlFor="settings-name" className="block text-xs font-medium text-[#14171A]">
                Display Name
              </label>
              <Input
                id="settings-name"
                value={name}
                onChange={(e) => setEditedName(e.target.value)}
                className="mt-1.5 max-w-sm"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span className="text-[#525B65]">Email status:</span>
              {session.user.emailVerified ? (
                <span className="rounded-[5px] border border-[#99F6E4] bg-[#F0FDFA] px-2 py-0.5 font-medium text-[#0F766E]">
                  Verified
                </span>
              ) : (
                <>
                  <span className="rounded-[5px] border border-[#FDE68A] bg-[#FEFCE8] px-2 py-0.5 font-medium text-[#A16207]">
                    Unverified (guest daily limits apply)
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={resendBusy}
                    onClick={handleResendVerification}
                  >
                    {resendBusy ? 'Sending…' : 'Resend verification'}
                  </Button>
                </>
              )}
            </div>

            {resendMsg && <p className="text-xs font-medium text-[#0F766E]">{resendMsg}</p>}
            {saveMsg && <p className="text-xs font-medium text-[#0F766E]">{saveMsg}</p>}
            {error && (
              <p
                role="alert"
                className="rounded-[6px] border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#B91C1C]"
              >
                {error}
              </p>
            )}

            <Button type="submit" variant="primary" size="md">
              Save changes
            </Button>
          </form>
        </section>

        {googleClientId && session.user.hasPassword && !session.user.hasGoogle && (
          <section className="space-y-3 rounded-[12px] border border-[#E5E3DC] bg-white p-6 shadow-[0_2px_8px_rgba(17,24,39,0.03)]">
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <Link2 className="h-4 w-4 text-[#0F766E]" />
              <span>Link Google Account</span>
            </h2>
            <p className="text-xs text-[#525B65]">
              Enter your current password, then confirm with the Google account matching{' '}
              <span className="font-mono text-[#14171A]">{session.user.email}</span>.
            </p>
            <Input
              type="password"
              placeholder="Current password"
              value={linkPassword}
              onChange={(e) => setLinkPassword(e.target.value)}
              className="max-w-sm"
            />
            {linkMsg && <p className="text-xs font-medium text-[#0F766E]">{linkMsg}</p>}
            <div className="max-w-sm pt-1">
              <GoogleSignInBlock
                onError={setError}
                buttonText="continue_with"
                onCredential={handleLinkGoogle}
              />
            </div>
          </section>
        )}

        <section className="rounded-[12px] border border-[#FECACA] bg-white p-6 shadow-[0_2px_8px_rgba(17,24,39,0.03)]">
          <h2 className="flex items-center gap-2 text-base font-semibold text-[#B91C1C]">
            <Trash2 className="h-4 w-4" />
            <span>Delete Account</span>
          </h2>
          <p className="mt-1 text-xs text-[#525B65]">
            Permanently deletes your account, sessions, history, and all saved analyses. This cannot
            be undone.
          </p>

          {!confirmDelete ? (
            <Button
              variant="danger"
              size="sm"
              className="mt-4"
              onClick={() => setConfirmDelete(true)}
            >
              Delete my account
            </Button>
          ) : (
            <div className="mt-4 space-y-3">
              {session.user.hasPassword ? (
                <>
                  <Input
                    type="password"
                    placeholder="Confirm your password"
                    value={deletePassword}
                    onChange={(e) => setDeletePassword(e.target.value)}
                    className="max-w-sm"
                  />
                  <div className="flex gap-2">
                    <Button variant="danger" size="sm" onClick={() => void handleDeleteAccount()}>
                      Confirm permanent deletion
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>
                      Cancel
                    </Button>
                  </div>
                </>
              ) : (
                <div className="space-y-3">
                  <p className="text-xs text-[#525B65]">
                    Re-authenticate with your Google account to confirm permanent deletion.
                  </p>
                  <div className="max-w-sm">
                    <GoogleSignInBlock
                      onError={setError}
                      buttonText="continue_with"
                      onCredential={handleDeleteAccount}
                    />
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>
                    Cancel
                  </Button>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
