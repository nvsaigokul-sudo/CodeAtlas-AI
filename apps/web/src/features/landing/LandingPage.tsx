import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'motion/react';
import {
  ArrowRight,
  Compass,
  FileText,
  GitBranch,
  Network,
  Wrench,
  AlertCircle,
  History,
} from 'lucide-react';
import { parseGitHubRepoUrl } from '@codeatlas/shared';
import { apiRequest, ApiClientError } from '@/lib/api';
import { useWorkspaceStore } from '@/lib/store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const CAPABILITIES = [
  {
    icon: FileText,
    title: 'Evidence-Backed Report',
    description:
      'Seven structured engineering sections with file-line proof, charts, limitations, and PDF export.',
  },
  {
    icon: GitBranch,
    title: 'Inferred Flowchart',
    description:
      'Trace routes, middleware, controllers, services, and data models with explicit static confidence.',
  },
  {
    icon: Network,
    title: 'Interactive Relations',
    description:
      'Navigate directory, file, and symbol dependencies with cycle detection and reverse impact analysis.',
  },
  {
    icon: Wrench,
    title: 'Prioritized Improvements',
    description:
      'Ranked security and reliability recommendations with reviewable diffs and downloadable patches.',
  },
];

export function LandingPage() {
  const navigate = useNavigate();
  const session = useWorkspaceStore((s) => s.session);
  const inputRef = useRef<HTMLInputElement>(null);

  const [url, setUrl] = useState('');
  const [scopePath, setScopePath] = useState('');
  const [needsScope, setNeedsScope] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [bgPaused, setBgPaused] = useState(false);

  // Focus URL input on desktop load (PRD Section 10)
  useEffect(() => {
    if (window.innerWidth >= 768) {
      inputRef.current?.focus();
    }
    const onVis = () => setBgPaused(document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    try {
      parseGitHubRepoUrl(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Enter a valid public GitHub URL.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiRequest<{ id: string; status: string; reused: boolean }>('/analyses', {
        method: 'POST',
        body: {
          url: url.trim(),
          ...(scopePath.trim() ? { scopePath: scopePath.trim() } : {}),
        },
        headers: {
          'Idempotency-Key': `${url.trim()}|${scopePath.trim()}|${Math.floor(Date.now() / 10000)}`,
        },
      });
      navigate(`/a/${res.id}/report`);
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.code === 'REPO_TOO_LARGE') {
          setNeedsScope(true);
        }
        setError(err.message);
      } else {
        setError('Could not start repository analysis. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="relative flex min-h-screen flex-col bg-[#0B1020] text-[#E7ECF5]">
      <div
        aria-hidden="true"
        data-paused={bgPaused ? 'true' : 'false'}
        className="landing-bg-layer pointer-events-none fixed inset-0 z-0"
      />

      {/* Top Navigation (FR-01: branding left, Log in / Sign up top right) */}
      <header className="relative z-10 mx-auto flex w-full max-w-6xl items-center justify-between px-4 py-5 sm:px-6">
        <Link to="/" className="flex items-center gap-2.5 font-semibold tracking-tight">
          <span className="flex h-8 w-8 items-center justify-center rounded-[6px] border border-[#2A344D] bg-[#121829] text-[#4F8CFF]">
            <Compass className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className="text-base">CodeAtlas AI</span>
        </Link>

        <nav aria-label="Account navigation" className="flex items-center gap-2">
          {session?.kind === 'user' && session.user ? (
            <>
              <Button variant="ghost" size="sm" asChild>
                <Link to="/settings">
                  <History className="h-4 w-4" aria-hidden="true" />
                  <span>{session.user.name}</span>
                </Link>
              </Button>
            </>
          ) : (
            <>
              <Button variant="ghost" size="sm" asChild>
                <Link to="/login">Log in</Link>
              </Button>
              <Button variant="secondary" size="sm" asChild>
                <Link to="/register">Sign up</Link>
              </Button>
            </>
          )}
        </nav>
      </header>

      {/* Main Hero & Four Capability Blocks (FR-01: nothing else above footer) */}
      <main className="relative z-10 mx-auto flex w-full max-w-5xl flex-1 flex-col items-center justify-center px-4 py-12 sm:px-6">
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, ease: 'easeOut' }}
          className="w-full max-w-2xl text-center"
        >
          <h1 className="text-3xl font-semibold tracking-tight text-[#E7ECF5] sm:text-5xl">
            Map any public repository with verifiable proof.
          </h1>
          <p className="mt-4 text-base text-[#9AA6BF]">
            Paste a public GitHub URL to generate an evidence-backed report, statically inferred
            execution flows, dependency relations, and prioritized improvements.
          </p>

          <form onSubmit={handleSubmit} className="mt-8 space-y-3 text-left" noValidate>
            <div className="flex flex-col gap-2.5 sm:flex-row">
              <label htmlFor="repo-url-input" className="sr-only">
                Public GitHub repository URL
              </label>
              <Input
                ref={inputRef}
                id="repo-url-input"
                type="url"
                value={url}
                onChange={(e) => {
                  setUrl(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="https://github.com/owner/repository"
                aria-invalid={Boolean(error)}
                aria-describedby={error ? 'repo-url-error' : undefined}
                className="h-11 flex-1 bg-[#121829] font-mono text-sm"
                disabled={submitting}
              />
              <Button
                type="submit"
                variant="primary"
                size="lg"
                disabled={submitting}
                className="shrink-0"
              >
                <span>{submitting ? 'Starting…' : 'Analyze Repository'}</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>

            {needsScope && (
              <div className="rounded-[10px] border border-[#2A344D] bg-[#121829] p-3">
                <label
                  htmlFor="scope-path-input"
                  className="block text-xs font-medium text-[#E7ECF5]"
                >
                  Subdirectory scope (Partial repository analysis)
                </label>
                <Input
                  id="scope-path-input"
                  value={scopePath}
                  onChange={(e) => setScopePath(e.target.value)}
                  placeholder="e.g. packages/api or src/server"
                  className="mt-1.5 h-9 font-mono text-xs"
                />
              </div>
            )}

            {error && (
              <div
                id="repo-url-error"
                role="alert"
                className="flex items-start gap-2 rounded-[6px] border border-[#F87171]/40 bg-[#F87171]/10 px-3 py-2 text-xs text-[#F87171]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}
          </form>
        </motion.div>

        <section
          aria-label="Core capabilities"
          className="mt-14 grid w-full grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          {CAPABILITIES.map((cap, idx) => {
            const Icon = cap.icon;
            return (
              <motion.div
                key={cap.title}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, delay: idx * 0.05 }}
                className="rounded-[10px] border border-[#2A344D] bg-[#121829] p-4"
              >
                <Icon className="h-5 w-5 text-[#4F8CFF]" aria-hidden="true" />
                <h2 className="mt-3 text-sm font-semibold text-[#E7ECF5]">{cap.title}</h2>
                <p className="mt-1.5 text-xs leading-relaxed text-[#9AA6BF]">{cap.description}</p>
              </motion.div>
            );
          })}
        </section>
      </main>

      <footer className="relative z-10 border-t border-[#2A344D] py-4 text-center text-xs text-[#9AA6BF]">
        Static analysis for public GitHub repositories (JavaScript, TypeScript, Java). Guest
        analyses expire after 24 hours.
      </footer>
    </div>
  );
}
