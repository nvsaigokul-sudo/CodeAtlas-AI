import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Compass, Eye, EyeOff, Trash2 } from 'lucide-react';
import { apiRequest, ApiClientError, bootstrapSession } from '@/lib/api';
import { useWorkspaceStore } from '@/lib/store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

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
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#0B1020] px-4 py-10 text-[#E7ECF5]">
      <Link to="/" className="mb-6 flex items-center gap-2 text-sm font-semibold">
        <span className="flex h-8 w-8 items-center justify-center rounded-[6px] border border-[#2A344D] bg-[#121829] text-[#4F8CFF]">
          <Compass className="h-4 w-4" aria-hidden="true" />
        </span>
        <span>CodeAtlas AI</span>
      </Link>
      <main className="w-full max-w-md rounded-[10px] border border-[#2A344D] bg-[#121829] p-6">
        <h1 className="text-xl font-semibold">{title}</h1>
        <p className="mt-1 text-xs text-[#9AA6BF]">{subtitle}</p>
        <div className="mt-5">{children}</div>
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

function GoogleSignInBlock({ onError }: { onError: (msg: string) => void }) {
  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;
  const session = useWorkspaceStore((s) => s.session);
  const setSession = useWorkspaceStore((s) => s.setSession);
  const navigate = useNavigate();
  const btnRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!clientId || !session?.googleNonce) return;
    const renderBtn = () => {
      if (!window.google?.accounts?.id || !btnRef.current) return;
      window.google.accounts.id.initialize({
        client_id: clientId,
        nonce: session.googleNonce,
        callback: async ({ credential }) => {
          try {
            await apiRequest('/auth/google', {
              method: 'POST',
              body: { credential, nonce: session.googleNonce },
            });
            const updated = await bootstrapSession(true);
            setSession(updated);
            navigate('/');
          } catch (err) {
            onError(err instanceof ApiClientError ? err.message : 'Google sign-in failed.');
          }
        },
      });
      btnRef.current.innerHTML = '';
      window.google.accounts.id.renderButton(btnRef.current, {
        theme: 'filled_black',
        size: 'large',
        width: 360,
      });
    };

    if (window.google?.accounts?.id) {
      renderBtn();
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = renderBtn;
    document.head.appendChild(script);
  }, [clientId, session?.googleNonce, navigate, onError, setSession]);

  if (!clientId) {
    return (
      <p className="rounded-[6px] border border-[#2A344D] bg-[#0B1020] px-3 py-2 text-center text-xs text-[#9AA6BF]">
        Google sign-in is ready once <code className="text-[#E7ECF5]">VITE_GOOGLE_CLIENT_ID</code>{' '}
        is configured.
      </p>
    );
  }

  return <div ref={btnRef} className="flex justify-center" />;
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
        body: { email, password, remember },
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
      subtitle="Access your saved repository analyses and improvement plans."
    >
      <form onSubmit={onSubmit} className="space-y-4">
        <div>
          <label htmlFor="login-email" className="block text-xs font-medium text-[#E7ECF5]">
            Email
          </label>
          <Input
            id="login-email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-1"
          />
        </div>

        <div>
          <div className="flex items-center justify-between">
            <label htmlFor="login-password" className="block text-xs font-medium text-[#E7ECF5]">
              Password
            </label>
            <Link to="/forgot-password" className="text-xs text-[#4F8CFF] hover:underline">
              Forgot password?
            </Link>
          </div>
          <div className="relative mt-1">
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
              className="absolute right-2.5 top-2.5 text-[#9AA6BF] hover:text-[#E7ECF5]"
            >
              {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>

        <label className="flex items-center gap-2 text-xs text-[#9AA6BF]">
          <input
            type="checkbox"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
            className="h-4 w-4 rounded border-[#2A344D] bg-[#0B1020] accent-[#4F8CFF]"
          />
          <span>Remember me for 30 days</span>
        </label>

        {error && (
          <p role="alert" className="text-xs text-[#F87171]">
            {error}
          </p>
        )}

        <Button type="submit" variant="primary" className="w-full" disabled={busy}>
          {busy ? 'Signing in…' : 'Log in'}
        </Button>

        <div className="relative py-2 text-center text-xs text-[#9AA6BF]">
          <span className="bg-[#121829] px-2">or</span>
        </div>

        <GoogleSignInBlock onError={setError} />

        <p className="pt-2 text-center text-xs text-[#9AA6BF]">
          No account yet?{' '}
          <Link to="/register" className="text-[#4F8CFF] hover:underline">
            Sign up
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}

export function RegisterPage() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [doneMsg, setDoneMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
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
      const res = await apiRequest<{ message: string }>('/auth/register', {
        method: 'POST',
        body: { name, email, password, confirmPassword },
      });
      setDoneMsg(res.message);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Registration failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell
      title="Create a CodeAtlas AI account"
      subtitle="Save your analyses across sessions and keep your improvement queue."
    >
      {doneMsg ? (
        <div className="space-y-4">
          <div className="flex items-start gap-2 rounded-[6px] border border-[#2DD4BF]/40 bg-[#2DD4BF]/10 p-3 text-xs text-[#E7ECF5]">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#2DD4BF]" />
            <span>{doneMsg}</span>
          </div>
          <Button variant="primary" className="w-full" asChild>
            <Link to="/login">Go to Log in</Link>
          </Button>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="space-y-3.5">
          <div>
            <label htmlFor="reg-name" className="block text-xs font-medium">
              Full name
            </label>
            <Input
              id="reg-name"
              required
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1"
            />
          </div>

          <div>
            <label htmlFor="reg-email" className="block text-xs font-medium">
              Email
            </label>
            <Input
              id="reg-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1"
            />
          </div>

          <div>
            <label htmlFor="reg-password" className="block text-xs font-medium">
              Password (10–128 characters)
            </label>
            <div className="relative mt-1">
              <Input
                id="reg-password"
                type={showPw ? 'text' : 'password'}
                required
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
                className="absolute right-2.5 top-2.5 text-[#9AA6BF] hover:text-[#E7ECF5]"
              >
                {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="reg-confirm" className="block text-xs font-medium">
              Confirm password
            </label>
            <Input
              id="reg-confirm"
              type={showPw ? 'text' : 'password'}
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="mt-1"
            />
          </div>

          {error && (
            <p role="alert" className="text-xs text-[#F87171]">
              {error}
            </p>
          )}

          <Button type="submit" variant="primary" className="w-full" disabled={busy}>
            {busy ? 'Creating account…' : 'Create account'}
          </Button>

          <p className="pt-2 text-center text-xs text-[#9AA6BF]">
            Already have an account?{' '}
            <Link to="/login" className="text-[#4F8CFF] hover:underline">
              Log in
            </Link>
          </p>
        </form>
      )}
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
        className={`text-sm ${status === 'error' ? 'text-[#F87171]' : status === 'ok' ? 'text-[#2DD4BF]' : 'text-[#9AA6BF]'}`}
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
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiRequest<{ message: string }>('/auth/password/forgot', {
        method: 'POST',
        body: { email },
      });
      setDone(res.message);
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
        <p className="text-sm text-[#2DD4BF]">{done}</p>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4">
          <div>
            <label htmlFor="forgot-email" className="block text-xs font-medium">
              Email
            </label>
            <Input
              id="forgot-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1"
            />
          </div>
          <Button type="submit" variant="primary" className="w-full" disabled={busy}>
            {busy ? 'Sending…' : 'Send reset link'}
          </Button>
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
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest('/auth/password/reset', {
        method: 'POST',
        body: { token, password, confirmPassword },
      });
      setDone(true);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Password reset failed.');
    }
  }

  return (
    <AuthShell title="Choose a new password" subtitle="All existing sessions will be signed out.">
      {done ? (
        <div className="space-y-4">
          <p className="text-sm text-[#2DD4BF]">Password updated successfully.</p>
          <Button variant="primary" className="w-full" asChild>
            <Link to="/login">Log in</Link>
          </Button>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="space-y-3.5">
          <div>
            <label htmlFor="new-pw" className="block text-xs font-medium">
              New password (10–128 chars)
            </label>
            <Input
              id="new-pw"
              type="password"
              required
              minLength={10}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1"
            />
          </div>
          <div>
            <label htmlFor="confirm-pw" className="block text-xs font-medium">
              Confirm new password
            </label>
            <Input
              id="confirm-pw"
              type="password"
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="mt-1"
            />
          </div>
          {error && <p className="text-xs text-[#F87171]">{error}</p>}
          <Button type="submit" variant="primary" className="w-full">
            Reset password
          </Button>
        </form>
      )}
    </AuthShell>
  );
}

export function SettingsPage() {
  const navigate = useNavigate();
  const session = useWorkspaceStore((s) => s.session);
  const setSession = useWorkspaceStore((s) => s.setSession);

  const [name, setName] = useState(session?.user?.name ?? '');
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [deletePassword, setDeletePassword] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (session?.kind !== 'user' || !session.user) {
    return (
      <AuthShell title="Settings" subtitle="Sign in to manage your account settings.">
        <Button variant="primary" className="w-full" asChild>
          <Link to="/login">Log in</Link>
        </Button>
      </AuthShell>
    );
  }

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSaveMsg(null);
    setError(null);
    try {
      await apiRequest('/me', { method: 'PATCH', body: { name } });
      const updated = await bootstrapSession(true);
      setSession(updated);
      setSaveMsg('Profile updated.');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Update failed.');
    }
  }

  async function handleLogout() {
    await apiRequest('/auth/logout', { method: 'POST' });
    const freshGuest = await bootstrapSession(true);
    setSession(freshGuest);
    navigate('/');
  }

  async function handleDeleteAccount() {
    setError(null);
    try {
      await apiRequest('/me', { method: 'DELETE', body: { password: deletePassword } });
      const freshGuest = await bootstrapSession(true);
      setSession(freshGuest);
      navigate('/');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Could not delete account.');
    }
  }

  return (
    <div className="min-h-screen bg-[#0B1020] px-4 py-8 text-[#E7ECF5]">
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

        <section className="rounded-[10px] border border-[#2A344D] bg-[#121829] p-6">
          <h1 className="text-xl font-semibold">Account Settings</h1>
          <p className="mt-1 text-xs text-[#9AA6BF]">{session.user.email}</p>

          <form onSubmit={saveProfile} className="mt-5 space-y-4">
            <div>
              <label htmlFor="settings-name" className="block text-xs font-medium">
                Display Name
              </label>
              <Input
                id="settings-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1 max-w-sm"
              />
            </div>

            <div className="flex items-center gap-3 text-xs">
              <span className="text-[#9AA6BF]">Email status:</span>
              {session.user.emailVerified ? (
                <span className="text-[#2DD4BF]">Verified</span>
              ) : (
                <>
                  <span className="text-[#FACC15]">Unverified (guest daily limits apply)</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => apiRequest('/auth/verify-email/resend', { method: 'POST' })}
                  >
                    Resend verification
                  </Button>
                </>
              )}
            </div>

            {saveMsg && <p className="text-xs text-[#2DD4BF]">{saveMsg}</p>}
            {error && <p className="text-xs text-[#F87171]">{error}</p>}

            <Button type="submit" variant="primary" size="md">
              Save changes
            </Button>
          </form>
        </section>

        <section className="rounded-[10px] border border-[#F87171]/40 bg-[#121829] p-6">
          <h2 className="flex items-center gap-2 text-base font-semibold text-[#F87171]">
            <Trash2 className="h-4 w-4" />
            <span>Delete Account</span>
          </h2>
          <p className="mt-1 text-xs text-[#9AA6BF]">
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
              <Input
                type="password"
                placeholder="Confirm your password"
                value={deletePassword}
                onChange={(e) => setDeletePassword(e.target.value)}
                className="max-w-sm"
              />
              <div className="flex gap-2">
                <Button variant="danger" size="sm" onClick={handleDeleteAccount}>
                  Confirm permanent deletion
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>
                  Cancel
                </Button>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
