import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Dialog from '@radix-ui/react-dialog';
import { motion } from 'motion/react';
import {
  AlertCircle,
  CheckCircle2,
  Compass,
  FileText,
  GitBranch,
  Loader2,
  Menu,
  Network,
  RefreshCw,
  Search,
  Wrench,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { useWorkspaceStore } from '@/lib/store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { HistorySidebar } from '@/features/history/HistorySidebar';
import { EvidenceDialog } from '@/components/shared/EvidenceDialog';

export interface AnalysisSummary {
  id: string;
  repository: {
    id: string;
    owner: string;
    name: string;
    fullName: string;
    url: string;
    description: string;
    defaultBranch: string;
  } | null;
  commitSha: string;
  scopePath: string;
  status: 'queued' | 'running' | 'succeeded' | 'partial' | 'failed' | 'cancelled';
  stages: Array<{
    stage: string;
    status: string;
    done: number;
    total: number;
    message: string;
  }>;
  coverage?: {
    totalFilesDiscovered?: number;
    filesParsed?: number;
    filesSkipped?: number;
    filesFailed?: number;
    unresolvedCalls?: number;
    rulesRun?: number;
    isPartialScope?: boolean;
    scopePath?: string;
  };
  limitations?: string[];
  error?: { code: string; message: string } | null;
}

const STAGE_LABELS: Record<string, string> = {
  retrieve: 'Retrieve Archive',
  discover: 'Discover & Filter Files',
  detect: 'Detect Stack',
  parse: 'Parse AST',
  relate: 'Build Relations Graph',
  flow: 'Infer Execution Flows',
  rules: 'Run Static Rules',
  ai: 'AI Explanations & Validation',
  assemble: 'Assemble Report & Queue',
};

export function WorkspaceLayout() {
  const { analysisId } = useParams<{ analysisId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toggleSidebar = useWorkspaceStore((s) => s.toggleSidebar);
  const commandOpen = useWorkspaceStore((s) => s.commandOpen);
  const setCommandOpen = useWorkspaceStore((s) => s.setCommandOpen);
  const session = useWorkspaceStore((s) => s.session);

  const [liveStages, setLiveStages] = useState<AnalysisSummary['stages'] | null>(null);
  const [cmdQuery, setCmdQuery] = useState('');

  const {
    data: analysis,
    isLoading,
    error,
  } = useQuery({
    queryKey: ['analysis', analysisId],
    enabled: Boolean(analysisId),
    queryFn: () => apiRequest<AnalysisSummary>(`/analyses/${analysisId}`),
    refetchInterval: (q) => {
      const st = q.state.data?.status;
      return st === 'queued' || st === 'running' ? 3000 : false;
    },
  });

  // Subscribe to SSE live progress while queued or running (PRD 14.1, D6)
  const analysisStatus = analysis?.status;
  useEffect(() => {
    if (!analysisId) return;
    if (analysisStatus !== 'queued' && analysisStatus !== 'running') return;

    const es = new EventSource(`/api/v1/analyses/${analysisId}/events`, {
      withCredentials: true,
    });

    es.addEventListener('progress', (ev) => {
      try {
        const evt = JSON.parse((ev as MessageEvent).data) as {
          stage: string;
          status: string;
          done: number;
          total: number;
          message: string;
        };
        setLiveStages((prev) => {
          const base = prev ?? [];
          const exists = base.some((s) => s.stage === evt.stage);
          if (!exists) {
            return [
              ...base,
              {
                stage: evt.stage,
                status: evt.status,
                done: evt.done,
                total: evt.total,
                message: evt.message,
              },
            ];
          }
          return base.map((s) =>
            s.stage === evt.stage
              ? { ...s, status: evt.status, done: evt.done, total: evt.total, message: evt.message }
              : s,
          );
        });
      } catch {
        // Ignore malformed SSE line
      }
    });

    es.addEventListener('complete', () => {
      es.close();
      setLiveStages(null);
      void queryClient.invalidateQueries({ queryKey: ['analysis', analysisId] });
      void queryClient.invalidateQueries({ queryKey: ['report', analysisId] });
      void queryClient.invalidateQueries({ queryKey: ['relations', analysisId] });
      void queryClient.invalidateQueries({ queryKey: ['flows', analysisId] });
      void queryClient.invalidateQueries({ queryKey: ['recommendations', analysisId] });
    });

    es.onerror = () => {
      es.close();
    };

    return () => es.close();
  }, [analysisId, analysisStatus, queryClient]);

  // Ctrl/Cmd+K Command Menu shortcut (PRD Section 10 P1)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen(!commandOpen);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [commandOpen, setCommandOpen]);

  const { data: searchMatches } = useQuery({
    queryKey: ['cmd-search', analysisId, cmdQuery],
    enabled: Boolean(analysisId && commandOpen && cmdQuery.trim().length >= 1),
    queryFn: () =>
      apiRequest<{
        items: Array<{ key: string; nodeKind: string; name: string; path: string }>;
      }>(`/analyses/${analysisId}/relations/search?q=${encodeURIComponent(cmdQuery.trim())}`),
  });

  const retryMutation = useMutation({
    mutationFn: () => apiRequest(`/analyses/${analysisId}/retry`, { method: 'POST' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['analysis', analysisId] });
    },
  });

  const cancelMutation = useMutation({
    mutationFn: () => apiRequest(`/analyses/${analysisId}/cancel`, { method: 'POST' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['analysis', analysisId] });
    },
  });

  const stages = liveStages ?? analysis?.stages ?? [];
  const isRunning = analysis?.status === 'queued' || analysis?.status === 'running';
  const stageDone = (name: string) => stages.find((s) => s.stage === name)?.status === 'done';

  const tabs = [
    {
      to: 'report',
      label: 'Report',
      icon: FileText,
      ready:
        stageDone('assemble') || analysis?.status === 'succeeded' || analysis?.status === 'partial',
    },
    {
      to: 'flow',
      label: 'Flowchart',
      icon: GitBranch,
      ready:
        stageDone('flow') || analysis?.status === 'succeeded' || analysis?.status === 'partial',
    },
    {
      to: 'relations',
      label: 'Relations',
      icon: Network,
      ready:
        stageDone('relate') || analysis?.status === 'succeeded' || analysis?.status === 'partial',
    },
    {
      to: 'improvements',
      label: 'Improvements',
      icon: Wrench,
      ready:
        stageDone('assemble') || analysis?.status === 'succeeded' || analysis?.status === 'partial',
    },
  ];

  return (
    <div className="flex min-h-screen bg-[#0B1020] text-[#E7ECF5]">
      <HistorySidebar />

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Persistent Top Bar (PRD Section 9 & 10: repo, SHA, coverage always visible) */}
        <header className="sticky top-0 z-30 border-b border-[#2A344D] bg-[#121829]">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <Button
                variant="ghost"
                size="icon"
                onClick={toggleSidebar}
                aria-label="Toggle history sidebar"
                className="h-8 w-8"
              >
                <Menu className="h-4 w-4" />
              </Button>
              <Link to="/" className="flex items-center gap-1.5 text-sm font-semibold">
                <Compass className="h-4 w-4 text-[#4F8CFF]" aria-hidden="true" />
                <span className="hidden sm:inline">CodeAtlas AI</span>
              </Link>
              <span className="text-[#2A344D]">/</span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate font-semibold text-[#E7ECF5]">
                    {analysis?.repository?.fullName ?? 'Loading repository…'}
                  </span>
                  {analysis?.commitSha && (
                    <span className="rounded-[6px] border border-[#2A344D] bg-[#0B1020] px-1.5 py-0.5 font-mono text-[11px] text-[#9AA6BF]">
                      {analysis.commitSha.slice(0, 8)}
                    </span>
                  )}
                  {analysis?.coverage?.isPartialScope && (
                    <span className="rounded-[6px] border border-[#FACC15]/40 bg-[#FACC15]/10 px-1.5 py-0.5 text-[11px] font-medium text-[#FACC15]">
                      Partial repository ({analysis.coverage.scopePath})
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {analysis?.coverage && (
                <span
                  title="Parsed, skipped, and failed file counts"
                  className="hidden rounded-[6px] border border-[#2A344D] bg-[#0B1020] px-2 py-1 font-mono text-[11px] text-[#9AA6BF] lg:inline-flex"
                >
                  {analysis.coverage.filesParsed ?? 0} parsed ·{' '}
                  {analysis.coverage.filesSkipped ?? 0} skipped ·{' '}
                  {analysis.coverage.filesFailed ?? 0} failed
                </span>
              )}

              <Button
                variant="secondary"
                size="sm"
                onClick={() => setCommandOpen(true)}
                aria-label="Open command search"
              >
                <Search className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Search</span>
                <kbd className="ml-1 hidden rounded border border-[#2A344D] bg-[#0B1020] px-1 text-[10px] text-[#9AA6BF] sm:inline">
                  Ctrl K
                </kbd>
              </Button>

              {(analysis?.status === 'failed' || analysis?.status === 'partial') && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => retryMutation.mutate()}
                  disabled={retryMutation.isPending}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Retry</span>
                </Button>
              )}

              {isRunning && (
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => cancelMutation.mutate()}
                  disabled={cancelMutation.isPending}
                >
                  Cancel
                </Button>
              )}

              {session?.kind === 'user' ? (
                <Button variant="ghost" size="sm" asChild>
                  <Link to="/settings">{session.user?.name}</Link>
                </Button>
              ) : (
                <Button variant="ghost" size="sm" asChild>
                  <Link to="/login">Log in</Link>
                </Button>
              )}
            </div>
          </div>

          {/* Four Core Tabs */}
          <nav
            aria-label="Analysis views"
            className="flex items-center gap-1 overflow-x-auto border-t border-[#2A344D] px-4"
          >
            {tabs.map((tab) => {
              const Icon = tab.icon;
              return (
                <NavLink
                  key={tab.to}
                  to={`/a/${analysisId}/${tab.to}`}
                  className={({ isActive }) =>
                    `inline-flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                      isActive
                        ? 'border-[#4F8CFF] text-[#E7ECF5]'
                        : 'border-transparent text-[#9AA6BF] hover:text-[#E7ECF5]'
                    }`
                  }
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{tab.label}</span>
                  {!tab.ready && isRunning && (
                    <Loader2 className="h-3 w-3 animate-spin text-[#9AA6BF]" />
                  )}
                </NavLink>
              );
            })}
          </nav>
        </header>

        {/* Main Workspace Body */}
        <main className="min-w-0 flex-1 p-4 sm:p-6">
          {isLoading && (
            <div className="flex items-center gap-2 text-sm text-[#9AA6BF]">
              <Loader2 className="h-4 w-4 animate-spin text-[#4F8CFF]" />
              <span>Loading analysis workspace…</span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-[10px] border border-[#F87171]/40 bg-[#121829] p-5 text-sm text-[#F87171]"
            >
              <p className="font-semibold">Analysis unavailable</p>
              <p className="mt-1 text-xs text-[#9AA6BF]">
                This analysis may have expired (guest sessions expire after 24 hours) or does not
                belong to your current session.
              </p>
              <Button variant="secondary" size="sm" className="mt-3" asChild>
                <Link to="/">Analyze a new repository</Link>
              </Button>
            </div>
          )}

          {/* Real Stage Progress (D6: stage names + real counts, NO fake percentage bar) */}
          {analysis && isRunning && (
            <section
              aria-label="Live analysis progress"
              className="mb-6 rounded-[10px] border border-[#2A344D] bg-[#121829] p-5"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">Analysis in progress</h2>
                <span className="font-mono text-xs uppercase text-[#4F8CFF]">
                  {analysis.status}
                </span>
              </div>
              <ol className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {stages.map((st) => (
                  <li
                    key={st.stage}
                    className="flex items-start gap-2.5 rounded-[6px] border border-[#2A344D] bg-[#0B1020] p-2.5 text-xs"
                  >
                    {st.status === 'done' ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#2DD4BF]" />
                    ) : st.status === 'running' ? (
                      <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-[#4F8CFF]" />
                    ) : st.status === 'failed' ? (
                      <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#F87171]" />
                    ) : (
                      <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full border border-[#2A344D]" />
                    )}
                    <div className="min-w-0">
                      <div className="font-medium text-[#E7ECF5]">
                        {STAGE_LABELS[st.stage] ?? st.stage}
                      </div>
                      <div className="truncate text-[11px] text-[#9AA6BF]">
                        {st.message || st.status}
                        {st.total > 0 ? ` (${st.done}/${st.total})` : ''}
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {analysis?.status === 'failed' && (
            <div
              role="alert"
              className="mb-6 flex items-start gap-3 rounded-[10px] border border-[#F87171]/40 bg-[#121829] p-4 text-xs"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#F87171]" />
              <div>
                <div className="font-semibold text-[#F87171]">
                  Analysis failed ({analysis.error?.code ?? 'ERROR'})
                </div>
                <p className="mt-1 text-[#9AA6BF]">
                  {analysis.error?.message ?? 'An error occurred during repository analysis.'}
                </p>
              </div>
            </div>
          )}

          {analysis && (
            <motion.div
              key={analysisId}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.15 }}
            >
              <Outlet context={{ analysis }} />
            </motion.div>
          )}
        </main>
      </div>

      {/* Global Evidence Modal */}
      <EvidenceDialog />

      {/* Ctrl/Cmd+K Command Menu (PRD Section 10 P1) */}
      <Dialog.Root open={commandOpen} onOpenChange={setCommandOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70" />
          <Dialog.Content className="fixed left-1/2 top-24 z-50 w-[92vw] max-w-lg -translate-x-1/2 rounded-[10px] border border-[#2A344D] bg-[#121829] p-4 text-[#E7ECF5] shadow-xl">
            <Dialog.Title className="sr-only">Search files and symbols</Dialog.Title>
            <Dialog.Description className="sr-only">
              Search indexed files, classes, functions, and routes in this analysis.
            </Dialog.Description>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-[#9AA6BF]" />
              <Input
                value={cmdQuery}
                onChange={(e) => setCmdQuery(e.target.value)}
                placeholder="Search files, symbols, or routes…"
                className="pl-9"
              />
            </div>
            <div className="mt-3 max-h-72 overflow-y-auto divide-y divide-[#2A344D]">
              {(searchMatches?.items ?? []).map((m) => (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => {
                    setCommandOpen(false);
                    navigate(`/a/${analysisId}/relations?node=${encodeURIComponent(m.key)}`);
                  }}
                  className="flex w-full items-center justify-between gap-2 px-2 py-2 text-left text-xs hover:bg-[#1A2236]"
                >
                  <div className="min-w-0">
                    <div className="truncate font-mono text-[#E7ECF5]">{m.name}</div>
                    <div className="truncate text-[11px] text-[#9AA6BF]">{m.path}</div>
                  </div>
                  <span className="shrink-0 rounded border border-[#2A344D] px-1.5 py-0.5 text-[10px] uppercase text-[#9AA6BF]">
                    {m.nodeKind}
                  </span>
                </button>
              ))}
              {cmdQuery.trim().length > 0 && (searchMatches?.items ?? []).length === 0 && (
                <p className="py-6 text-center text-xs text-[#9AA6BF]">No matching nodes found.</p>
              )}
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
