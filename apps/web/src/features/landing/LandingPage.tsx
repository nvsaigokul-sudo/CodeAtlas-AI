import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'motion/react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  FileText,
  GitBranch,
  History,
  Lock,
  Network,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import { parseGitHubRepoUrl } from '@codeatlas/shared';
import { apiRequest, ApiClientError } from '@/lib/api';
import { useWorkspaceStore } from '@/lib/store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { BrandMark } from '@/components/shared/BrandMark';
import { ArchitectureVisual } from '@/components/landing/ArchitectureVisual';
import { ProductPreview } from '@/components/landing/ProductPreview';

const WORKFLOW_STEPS = [
  {
    step: '01',
    title: 'Retrieve & Pin Commit',
    description:
      'Validates the public GitHub URL with strict SSRF guards, pins the exact commit SHA, and safely extracts the repository archive in isolation.',
  },
  {
    step: '02',
    title: 'AST Parse & Multigraph',
    description:
      'Parses JavaScript, TypeScript, Java, and Kotlin into symbols, imports, call edges, routes, and full directory/file inventories.',
  },
  {
    step: '03',
    title: 'Hybrid Rules & Grounded AI',
    description:
      'Runs 16 deterministic security, reliability, and architecture rules plus evidence-validated hybrid AI reasoning over bounded code context.',
  },
  {
    step: '04',
    title: 'Interactive Workspace & PDF',
    description:
      'Streams real stage progress into four linked views — Report, Flowchart, Relations, and Improvements — with vector PDF export and reviewable diffs.',
  },
];

const CAPABILITIES = [
  {
    eyebrow: '01 · Hybrid Engineering Reports',
    title: 'Evidence-backed 9-section engineering reports',
    description:
      'Detailed repository assessment covering project understanding, architecture, dependencies, code quality, security, performance risks, technical debt, and AI synthesis.',
    bullets: [
      'Every claim distinguishes Deterministic, Inferred, and AI interpretation by badge',
      'Clickable file-line evidence dialog pinned to commit SHA with secrets redacted',
      'One-click vector PDF export with table of contents, tables, and charts',
    ],
    icon: FileText,
    meta: '9 sections · 16 deterministic rules · Hybrid AI · PDF export',
  },
  {
    eyebrow: '02 · Architecture Flowcharts',
    title: 'Statically inferred request & control flows',
    description:
      'Traces Express routers, React Router entry points, Spring controllers, middleware, domain services, and database operations into readable layered diagrams.',
    bullets: [
      'Permanent clarity banner separating static inference from runtime verification',
      'Node-level source locations, conditional branch labels, and confidence badges',
      'Accessible keyboard-navigable Outline mode alongside the interactive canvas',
    ],
    icon: GitBranch,
    meta: 'React Flow + ELK layout · Canvas & Outline modes',
  },
  {
    eyebrow: '03 · Dependency Relationships',
    title: 'Interactive multigraph & blast-radius analysis',
    description:
      'Inspect how directories, files, classes, and functions depend on one another before touching critical shared modules.',
    bullets: [
      'Progressive Directory → File → Symbol zoom with edge-type filtering',
      'Automatic circular dependency detection using Tarjan strongly connected components',
      '3-hop reverse Impact View showing potentially affected upstream modules',
    ],
    icon: Network,
    meta: 'Tarjan SCC cycles · 3-hop reverse impact · Graph & Table',
  },
  {
    eyebrow: '04 · Code & Product Improvements',
    title: 'Engineering remediations + repository-specific product features',
    description:
      'Separates evidence-backed code improvements (with reviewable CodeMirror 6 diffs and SHA-256 approval) from tailored new product feature recommendations.',
    bullets: [
      'Category A: prioritized engineering improvements with isolated overlay diffs & .patch download',
      'Category B: domain-specific new product features with backend, frontend, and DB plans',
      'Protected paths (.github/workflows, lockfiles, .env) strictly blocked from modification',
    ],
    icon: Wrench,
    meta: 'Code Improvements + Product Features · SHA-256 approval',
  },
];

const SUPPORTED_STACKS = [
  {
    language: 'TypeScript & TSX',
    parser: 'ts-morph (TS Compiler API)',
    frameworks: 'React, React Router, Express, Mongoose',
    depth: 'Full AST, symbols, calls, routes & flows',
  },
  {
    language: 'JavaScript & JSX',
    parser: 'ts-morph (ESM & CommonJS)',
    frameworks: 'Node.js, Express, React',
    depth: 'Full AST, symbols, calls, routes & flows',
  },
  {
    language: 'Java',
    parser: 'web-tree-sitter (WASM)',
    frameworks: 'Spring Boot, Spring MVC, JPA Repositories',
    depth: 'Full AST, classes, annotations, DI calls & routes',
  },
  {
    language: 'Kotlin',
    parser: 'Kotlin structural parser',
    frameworks: 'Android, Jetpack Compose, Spring Boot, Ktor',
    depth: 'Packages, classes, data models, Activities, Composables & call flows',
  },
  {
    language: 'Other Languages',
    parser: 'Repository inventory & manifest scanner',
    frameworks: 'Python, Go, Rust, XML, Gradle, YAML, etc.',
    depth: 'Full directory & file inventory graph plus manifest detection',
  },
];

const SECURITY_GUARANTEES = [
  'Read-only public repository ingestion — untrusted code is never executed',
  'Strict GitHub URL parsing, HTTPS-only redirect allowlist, and Tar-Slip / symlink protection',
  'Automated secret redaction before persisting excerpts, rendering PDFs, or calling optional AI',
  'HttpOnly SameSite session cookies, Argon2id password hashing, and per-session CSRF tokens',
  'Guest analyses automatically expire after 24 hours; registered accounts keep searchable history',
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

  useEffect(() => {
    if (window.innerWidth >= 1024) {
      inputRef.current?.focus({ preventScroll: true });
    }
  }, []);

  function focusAnalyzeInput() {
    const el = inputRef.current;
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => el.focus({ preventScroll: true }), 250);
  }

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
    <div className="min-h-screen bg-[#FAF9F6] text-[#14171A]">
      {/* 1. Premium Navigation Bar */}
      <header className="sticky top-0 z-40 border-b border-[#E5E3DC] bg-[#FAF9F6]/92 backdrop-blur-md">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <Link to="/" className="flex items-center gap-2.5 font-semibold tracking-tight">
            <BrandMark />
            <span className="text-[15px] font-semibold text-[#14171A]">CodeAtlas AI</span>
          </Link>

          <nav
            aria-label="Primary navigation"
            className="hidden items-center gap-7 text-[13px] font-medium text-[#525B65] md:flex"
          >
            <a href="#platform" className="transition-colors hover:text-[#14171A]">
              Platform
            </a>
            <a href="#how-it-works" className="transition-colors hover:text-[#14171A]">
              How it works
            </a>
            <a href="#capabilities" className="transition-colors hover:text-[#14171A]">
              Capabilities
            </a>
            <a href="#languages" className="transition-colors hover:text-[#14171A]">
              Languages
            </a>
          </nav>

          <nav aria-label="Account navigation" className="flex items-center gap-2">
            {session?.kind === 'user' && session.user ? (
              <Button variant="secondary" size="sm" asChild>
                <Link to="/settings">
                  <History className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
                  <span>{session.user.name}</span>
                </Link>
              </Button>
            ) : (
              <>
                <Button variant="ghost" size="sm" asChild>
                  <Link to="/login">Log in</Link>
                </Button>
                <Button variant="dark" size="sm" asChild>
                  <Link to="/register">Sign up</Link>
                </Button>
              </>
            )}
          </nav>
        </div>
      </header>

      <main>
        {/* 2. Spacious Editorial Hero Section */}
        <section className="relative border-b border-[#E5E3DC] bg-[#FAF9F6]">
          <div className="mx-auto grid w-full max-w-6xl grid-cols-1 items-center gap-12 px-4 py-14 sm:px-6 md:py-20 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:gap-14 lg:px-8">
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, ease: 'easeOut' }}
            >
              <div className="inline-flex items-center gap-2 rounded-[6px] border border-[#E5E3DC] bg-white px-2.5 py-1 text-[11px] font-medium text-[#525B65] shadow-[0_1px_2px_rgba(17,24,39,0.03)]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#0F766E]" />
                <span>Hybrid Repository Intelligence · JS, TypeScript, Java &amp; Kotlin</span>
              </div>

              <h1 className="mt-5 text-4xl font-semibold tracking-[-0.03em] text-[#14171A] sm:text-5xl sm:leading-[1.08]">
                Understand your codebase.{' '}
                <span className="text-[#0F766E]">See the bigger picture.</span>
              </h1>

              <p className="mt-5 max-w-xl text-base leading-relaxed text-[#525B65]">
                CodeAtlas AI transforms complex repositories into understandable architecture,
                dependency relationships and actionable engineering insights.
              </p>

              <div className="mt-6 flex flex-wrap items-center gap-3">
                <Button variant="primary" size="md" type="button" onClick={focusAnalyzeInput}>
                  <span>Analyse a Repository</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
                <Button variant="secondary" size="md" asChild>
                  <a href="#platform">Explore the Platform</a>
                </Button>
              </div>

              {/* Working Public GitHub Repository Analysis Form */}
              <div
                id="analyze-form"
                className="mt-8 rounded-[10px] border border-[#E5E3DC] bg-white p-4 shadow-[0_4px_18px_rgba(17,24,39,0.04)]"
              >
                <form onSubmit={handleSubmit} className="space-y-3" noValidate>
                  <label
                    htmlFor="repo-url-input"
                    className="block text-xs font-medium text-[#525B65]"
                  >
                    Analyze a public GitHub repository
                  </label>
                  <div className="flex flex-col gap-2.5 sm:flex-row">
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
                      className="h-11 flex-1 font-mono text-xs sm:text-sm"
                      disabled={submitting}
                    />
                    <Button
                      type="submit"
                      variant="dark"
                      size="lg"
                      disabled={submitting}
                      className="shrink-0"
                    >
                      <span>{submitting ? 'Starting…' : 'Analyse Repository'}</span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </div>

                  {needsScope && (
                    <div className="rounded-[8px] border border-[#E5E3DC] bg-[#FAF9F6] p-3">
                      <label
                        htmlFor="scope-path-input"
                        className="block text-xs font-medium text-[#14171A]"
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
                      className="flex items-start gap-2 rounded-[6px] border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#B91C1C]"
                    >
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{error}</span>
                    </div>
                  )}
                </form>

                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#707A84]">
                  <span className="inline-flex items-center gap-1">
                    <ShieldCheck className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
                    Read-only static analysis
                  </span>
                  <span>No account required to start</span>
                  <span>Guest analyses expire after 24 hours</span>
                </div>
              </div>
            </motion.div>

            {/* Original 3D Isometric Codebase Architecture Visual */}
            <div className="min-w-0">
              <ArchitectureVisual />
            </div>
          </div>
        </section>

        {/* 3. Actual Product Interface Preview */}
        <section id="platform" className="border-b border-[#E5E3DC] bg-white py-16 md:py-24">
          <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8">
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.2 }}
              transition={{ duration: 0.35 }}
              className="max-w-2xl"
            >
              <div className="font-mono text-xs font-medium uppercase tracking-wider text-[#0F766E]">
                The Workspace
              </div>
              <h2 className="mt-2 text-3xl font-semibold tracking-[-0.025em] text-[#14171A]">
                Four connected lenses on one pinned commit.
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-[#525B65]">
                Move seamlessly from a security finding in the Report to its upstream callers in
                Relations, its statically inferred request path in Flowchart, and a reviewable patch
                in Improvements.
              </p>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 16 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.15 }}
              transition={{ duration: 0.4 }}
              className="mt-9"
            >
              <ProductPreview />
            </motion.div>
          </div>
        </section>

        {/* 4. How CodeAtlas Works */}
        <section
          id="how-it-works"
          className="border-b border-[#E5E3DC] bg-[#FAF9F6] py-16 md:py-24"
        >
          <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
              <div className="max-w-xl">
                <div className="font-mono text-xs font-medium uppercase tracking-wider text-[#0F766E]">
                  How It Works
                </div>
                <h2 className="mt-2 text-3xl font-semibold tracking-[-0.025em] text-[#14171A]">
                  Deterministic parsing first. Grounded explanations second.
                </h2>
              </div>
              <p className="max-w-md text-sm text-[#525B65]">
                CodeAtlas never asks a language model to guess your architecture from raw text.
                Parsers and graph algorithms build structured facts before anything is summarized.
              </p>
            </div>

            <ol className="mt-12 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-4">
              {WORKFLOW_STEPS.map((item, idx) => (
                <motion.li
                  key={item.step}
                  initial={{ opacity: 0, y: 12 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.2 }}
                  transition={{ duration: 0.3, delay: idx * 0.05 }}
                  className="border-t-2 border-[#E5E3DC] pt-5"
                >
                  <div className="font-mono text-xs font-semibold text-[#0F766E]">{item.step}</div>
                  <h3 className="mt-2 text-base font-semibold text-[#14171A]">{item.title}</h3>
                  <p className="mt-2 text-xs leading-relaxed text-[#525B65]">{item.description}</p>
                </motion.li>
              ))}
            </ol>
          </div>
        </section>

        {/* 5. Core Capabilities (Editorial 2x2 Divided Grid) */}
        <section id="capabilities" className="border-b border-[#E5E3DC] bg-white py-16 md:py-24">
          <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl">
              <div className="font-mono text-xs font-medium uppercase tracking-wider text-[#0F766E]">
                Core Capabilities
              </div>
              <h2 className="mt-2 text-3xl font-semibold tracking-[-0.025em] text-[#14171A]">
                Built for real codebase comprehension, not surface-level chat.
              </h2>
            </div>

            <div className="mt-12 grid grid-cols-1 gap-px overflow-hidden rounded-[12px] border border-[#E5E3DC] bg-[#E5E3DC] md:grid-cols-2">
              {CAPABILITIES.map((cap) => {
                const Icon = cap.icon;
                return (
                  <article key={cap.title} className="flex flex-col justify-between bg-white p-7">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] font-medium uppercase tracking-wider text-[#0F766E]">
                          {cap.eyebrow}
                        </span>
                        <Icon className="h-4 w-4 text-[#707A84]" aria-hidden="true" />
                      </div>
                      <h3 className="mt-3 text-xl font-semibold tracking-[-0.02em] text-[#14171A]">
                        {cap.title}
                      </h3>
                      <p className="mt-2.5 text-sm leading-relaxed text-[#525B65]">
                        {cap.description}
                      </p>
                      <ul className="mt-5 space-y-2 text-xs text-[#525B65]">
                        {cap.bullets.map((b) => (
                          <li key={b} className="flex items-start gap-2">
                            <Check
                              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0F766E]"
                              aria-hidden="true"
                            />
                            <span>{b}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="mt-6 border-t border-[#ECEAE2] pt-3 font-mono text-[11px] text-[#707A84]">
                      {cap.meta}
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        {/* 6. Technical Capabilities & Supported Languages */}
        <section id="languages" className="border-b border-[#E5E3DC] bg-[#FAF9F6] py-16 md:py-24">
          <div className="mx-auto grid w-full max-w-6xl grid-cols-1 gap-10 px-4 sm:px-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)] lg:px-8">
            <div>
              <div className="font-mono text-xs font-medium uppercase tracking-wider text-[#0F766E]">
                Technical Specification
              </div>
              <h2 className="mt-2 text-2xl font-semibold tracking-[-0.02em] text-[#14171A] sm:text-3xl">
                Supported languages &amp; AST parsers
              </h2>
              <p className="mt-2.5 text-sm text-[#525B65]">
                Transparent parser coverage so you always know which files were parsed, skipped, or
                inventoried.
              </p>

              <div className="mt-6 overflow-hidden rounded-[10px] border border-[#E5E3DC] bg-white">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#E5E3DC] bg-[#F6F5F0] text-[#525B65]">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Language</th>
                        <th className="px-4 py-3 font-semibold">Parser Engine</th>
                        <th className="px-4 py-3 font-semibold">Framework Support</th>
                        <th className="px-4 py-3 font-semibold">Analysis Depth</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#ECEAE2] text-[#14171A]">
                      {SUPPORTED_STACKS.map((row) => (
                        <tr key={row.language}>
                          <td className="px-4 py-3 font-medium whitespace-nowrap">
                            {row.language}
                          </td>
                          <td className="px-4 py-3 font-mono text-[11px] text-[#0F766E]">
                            {row.parser}
                          </td>
                          <td className="px-4 py-3 text-[#525B65]">{row.frameworks}</td>
                          <td className="px-4 py-3 text-[#525B65]">{row.depth}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            <div className="rounded-[10px] border border-[#E5E3DC] bg-white p-6">
              <div className="flex items-center gap-2 font-mono text-xs font-medium uppercase tracking-wider text-[#0F766E]">
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Security &amp; Trust Architecture</span>
              </div>
              <h3 className="mt-2.5 text-lg font-semibold text-[#14171A]">
                Designed for untrusted repositories.
              </h3>
              <p className="mt-2 text-xs leading-relaxed text-[#525B65]">
                Public repositories are treated as untrusted input at every boundary — from archive
                extraction to evidence display.
              </p>
              <ul className="mt-5 space-y-3 text-xs leading-relaxed text-[#14171A]">
                {SECURITY_GUARANTEES.map((item) => (
                  <li key={item} className="flex items-start gap-2.5">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#0F766E]" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* 7. Final CTA Section */}
        <section className="bg-[#FAF9F6] py-16 md:py-20">
          <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col items-start justify-between gap-8 rounded-[12px] bg-[#14171A] px-7 py-10 text-white sm:px-10 md:flex-row md:items-center md:py-12">
              <div className="max-w-xl">
                <div className="font-mono text-xs uppercase tracking-wider text-[#5EEAD4]">
                  Ready to Inspect
                </div>
                <h2 className="mt-2 text-2xl font-semibold tracking-[-0.02em] sm:text-3xl">
                  Map a repository in minutes, with verifiable source proof.
                </h2>
                <p className="mt-2.5 text-sm text-[#A3ADB8]">
                  Start immediately as a guest or create an account to retain searchable analysis
                  history and saved improvement plans.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Button variant="primary" size="lg" type="button" onClick={focusAnalyzeInput}>
                  <span>Analyse a Repository</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
                {session?.kind !== 'user' && (
                  <Button
                    variant="secondary"
                    size="lg"
                    className="border-white/20 bg-white/10 text-white hover:border-white/30 hover:bg-white/15"
                    asChild
                  >
                    <Link to="/register">Create Account</Link>
                  </Button>
                )}
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* 8. Professional Footer */}
      <footer className="border-t border-[#E5E3DC] bg-white py-12">
        <div className="mx-auto grid w-full max-w-6xl grid-cols-1 gap-8 px-4 text-xs text-[#525B65] sm:px-6 md:grid-cols-4 lg:px-8">
          <div className="md:col-span-2">
            <Link to="/" className="flex items-center gap-2 font-semibold text-[#14171A]">
              <BrandMark className="h-7 w-7" />
              <span className="text-sm">CodeAtlas AI</span>
            </Link>
            <p className="mt-3 max-w-sm leading-relaxed text-[#525B65]">
              Hybrid repository intelligence for JavaScript, TypeScript, Java, and Kotlin codebases.
              Built with deterministic AST parsing, multigraph analysis, and evidence-grounded AI
              insights.
            </p>
          </div>

          <div>
            <div className="font-semibold text-[#14171A]">Platform</div>
            <ul className="mt-3 space-y-2">
              <li>
                <a href="#platform" className="hover:text-[#14171A]">
                  Workspace Preview
                </a>
              </li>
              <li>
                <a href="#how-it-works" className="hover:text-[#14171A]">
                  Analysis Pipeline
                </a>
              </li>
              <li>
                <a href="#capabilities" className="hover:text-[#14171A]">
                  Core Capabilities
                </a>
              </li>
              <li>
                <a href="#languages" className="hover:text-[#14171A]">
                  Supported Languages
                </a>
              </li>
            </ul>
          </div>

          <div>
            <div className="font-semibold text-[#14171A]">Account</div>
            <ul className="mt-3 space-y-2">
              <li>
                <Link to="/login" className="hover:text-[#14171A]">
                  Log in
                </Link>
              </li>
              <li>
                <Link to="/register" className="hover:text-[#14171A]">
                  Sign up
                </Link>
              </li>
              <li>
                <Link to="/settings" className="hover:text-[#14171A]">
                  Account Settings
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="mx-auto mt-10 flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 border-t border-[#ECEAE2] px-4 pt-6 text-[11px] text-[#707A84] sm:px-6 lg:px-8">
          <span>
            © {new Date().getFullYear()} CodeAtlas AI. Static analysis only — not a runtime audit.
          </span>
          <span>Guest analyses expire automatically after 24 hours.</span>
        </div>
      </footer>
    </div>
  );
}
