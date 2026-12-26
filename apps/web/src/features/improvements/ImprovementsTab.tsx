import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MergeView } from '@codemirror/merge';
import { EditorView } from '@codemirror/view';
import { EditorState } from '@codemirror/state';
import { javascript } from '@codemirror/lang-javascript';
import { java } from '@codemirror/lang-java';
import {
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  Eye,
  FileDiff,
  GitBranch,
  Network,
  Play,
  ShieldCheck,
  X,
} from 'lucide-react';
import { apiRequest, ApiClientError } from '@/lib/api';
import { useWorkspaceStore } from '@/lib/store';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { SeverityBadge } from '@/components/shared/EvidenceBadge';

interface RecommendationItem {
  id: string;
  title: string;
  explanation: string;
  reason: string;
  category: string;
  severity: string;
  confidence: string;
  priorityRank: number;
  evidenceIds: string[];
  affectedFiles: string[];
  affectedSymbols: string[];
  graphNodeKeys: string[];
  flowNodeIds: string[];
  expectedBenefit: string;
  implementationApproach: string;
  verificationApproach: string;
  state: string;
  saved: boolean;
}

interface CodeChangeDetail {
  id: string;
  diff: string;
  diffHash: string;
  rationale: string;
  files: Array<{ path: string; before: string; after: string }>;
  approval?: { hash: string; decision: 'approve' | 'reject'; at: string } | null;
  applyResult?: {
    appliedAt: string;
    syntaxOk: boolean;
    diagnostics: string[];
    label: string;
  } | null;
}

function SideBySideDiffViewer({
  filePath,
  before,
  after,
}: {
  filePath: string;
  before: string;
  after: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!containerRef.current) return;
    containerRef.current.innerHTML = '';
    const langExt = filePath.endsWith('.java')
      ? java()
      : javascript({ typescript: true, jsx: true });
    const darkTheme = EditorView.theme(
      {
        '&': { backgroundColor: '#0B1020', color: '#E7ECF5', fontSize: '12px' },
        '.cm-gutters': { backgroundColor: '#121829', color: '#9AA6BF', borderColor: '#2A344D' },
      },
      { dark: true },
    );
    const view = new MergeView({
      a: {
        doc: before,
        extensions: [langExt, darkTheme, EditorState.readOnly.of(true)],
      },
      b: {
        doc: after,
        extensions: [langExt, darkTheme, EditorState.readOnly.of(true)],
      },
      parent: containerRef.current,
    });
    return () => view.destroy();
  }, [filePath, before, after]);

  return (
    <div
      ref={containerRef}
      className="max-h-80 overflow-auto rounded-[6px] border border-[#2A344D]"
    />
  );
}

export function ImprovementsTab() {
  const { analysisId } = useParams<{ analysisId: string }>();
  const queryClient = useQueryClient();
  const openEvidence = useWorkspaceStore((s) => s.openEvidence);

  const [categoryFilter, setCategoryFilter] = useState('');
  const [severityFilter, setSeverityFilter] = useState('');
  const [manualSelectedId, setSelectedId] = useState<string | null>(null);
  const [diffMode, setDiffMode] = useState<'side-by-side' | 'unified'>('side-by-side');
  const [queueOpen, setQueueOpen] = useState(true);
  const [actionError, setActionError] = useState<string | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ['recommendations', analysisId, categoryFilter, severityFilter],
    enabled: Boolean(analysisId),
    queryFn: () => {
      const qs = new URLSearchParams();
      if (categoryFilter) qs.set('category', categoryFilter);
      if (severityFilter) qs.set('severity', severityFilter);
      const qStr = qs.toString();
      return apiRequest<{ items: RecommendationItem[]; rulesRun: number }>(
        `/analyses/${analysisId}/recommendations${qStr ? `?${qStr}` : ''}`,
      );
    },
    retry: (c, err) => err instanceof ApiClientError && err.code === 'NOT_READY' && c < 10,
    retryDelay: 2500,
  });

  const selectedId = manualSelectedId ?? data?.items[0]?.id ?? null;

  const { data: recDetail } = useQuery({
    queryKey: ['recommendation-detail', selectedId],
    enabled: Boolean(selectedId),
    queryFn: () =>
      apiRequest<RecommendationItem & { latestChange: CodeChangeDetail | null }>(
        `/recommendations/${selectedId}`,
      ),
  });

  const refreshAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['recommendations', analysisId] });
    void queryClient.invalidateQueries({ queryKey: ['recommendation-detail', selectedId] });
  };

  const patchRecMutation = useMutation({
    mutationFn: (payload: { id: string; body: { state?: 'Dismissed'; saved?: boolean } }) =>
      apiRequest(`/recommendations/${payload.id}`, { method: 'PATCH', body: payload.body }),
    onSuccess: refreshAll,
    onError: (err) => setActionError(err instanceof Error ? err.message : 'Action failed.'),
  });

  const proposeMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/recommendations/${id}/proposals`, { method: 'POST' }),
    onSuccess: () => {
      setActionError(null);
      refreshAll();
    },
    onError: (err) =>
      setActionError(err instanceof Error ? err.message : 'Diff generation failed.'),
  });

  const approveMutation = useMutation({
    mutationFn: (payload: { changeId: string; diffHash: string; decision: 'approve' | 'reject' }) =>
      apiRequest(`/code-changes/${payload.changeId}/approval`, {
        method: 'POST',
        body: { diffHash: payload.diffHash, decision: payload.decision },
      }),
    onSuccess: () => {
      setActionError(null);
      refreshAll();
    },
    onError: (err) =>
      setActionError(err instanceof Error ? err.message : 'Approval update failed.'),
  });

  const applyMutation = useMutation({
    mutationFn: (changeId: string) =>
      apiRequest(`/code-changes/${changeId}/apply`, { method: 'POST' }),
    onSuccess: () => {
      setActionError(null);
      refreshAll();
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : 'Overlay apply failed.'),
  });

  if (isLoading) return <Skeleton className="h-[520px] w-full" />;

  if (error || !data) {
    return (
      <div className="rounded-[10px] border border-[#2A344D] bg-[#121829] p-6 text-sm text-[#9AA6BF]">
        Recommendations are still being assembled.
      </div>
    );
  }

  const activeRec = recDetail ?? data.items.find((i) => i.id === selectedId);
  const change = recDetail?.latestChange ?? null;

  return (
    <div className="space-y-4 pb-24">
      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-[10px] border border-[#2A344D] bg-[#121829] p-3 text-xs">
        <select
          aria-label="Filter by severity"
          value={severityFilter}
          onChange={(e) => setSeverityFilter(e.target.value)}
          className="h-8 rounded-[6px] border border-[#2A344D] bg-[#0B1020] px-2 text-[#E7ECF5]"
        >
          <option value="">All severities</option>
          <option value="critical">Critical</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>

        <select
          aria-label="Filter by category"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="h-8 rounded-[6px] border border-[#2A344D] bg-[#0B1020] px-2 text-[#E7ECF5]"
        >
          <option value="">All categories</option>
          <option value="security">Security</option>
          <option value="correctness">Correctness</option>
          <option value="missing_implementation">Missing implementation</option>
          <option value="error_handling">Error handling</option>
          <option value="architecture">Architecture</option>
          <option value="maintainability">Maintainability</option>
          <option value="duplication">Duplication</option>
          <option value="testing">Testing</option>
          <option value="documentation">Documentation</option>
        </select>

        <span className="ml-auto text-[#9AA6BF]">
          Showing {data.items.length} prioritized item(s) · {data.rulesRun} static rules ran
        </span>
      </div>

      {data.items.length === 0 ? (
        <div className="rounded-[10px] border border-[#2A344D] bg-[#121829] p-6 text-sm text-[#9AA6BF]">
          No findings from the {data.rulesRun} rules that ran. Absence of static findings does not
          mean the codebase has no defects.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[340px_minmax(0,1fr)]">
          {/* Priority-Ranked List */}
          <div className="max-h-[640px] space-y-2 overflow-y-auto pr-1">
            {data.items.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSelectedId(item.id);
                  setActionError(null);
                }}
                className={`w-full rounded-[10px] border p-3.5 text-left transition-colors ${
                  selectedId === item.id
                    ? 'border-[#4F8CFF] bg-[#1A2236]'
                    : 'border-[#2A344D] bg-[#121829] hover:border-[#3b496b]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-[11px] text-[#9AA6BF]">
                      #{item.priorityRank}
                    </span>
                    <SeverityBadge severity={item.severity} />
                  </div>
                  <span className="rounded bg-[#0B1020] px-1.5 py-0.5 font-mono text-[10px] text-[#2DD4BF]">
                    {item.state}
                  </span>
                </div>
                <div className="mt-2 text-xs font-semibold text-[#E7ECF5]">{item.title}</div>
                <div className="mt-1 flex items-center justify-between text-[11px] text-[#9AA6BF]">
                  <span className="capitalize">{item.category.replace('_', ' ')}</span>
                  <span className="truncate font-mono">{item.affectedFiles[0] ?? 'repo'}</span>
                </div>
              </button>
            ))}
          </div>

          {/* Detail + Diff Proposal / Approval / Apply Workflow */}
          <div className="min-w-0 rounded-[10px] border border-[#2A344D] bg-[#121829] p-5 space-y-5">
            {!activeRec ? (
              <p className="text-xs text-[#9AA6BF]">Select a recommendation to inspect details.</p>
            ) : (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#2A344D] pb-4">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <SeverityBadge severity={activeRec.severity} />
                      <span className="rounded border border-[#2A344D] bg-[#0B1020] px-2 py-0.5 font-mono text-xs text-[#2DD4BF]">
                        State: {activeRec.state}
                      </span>
                      <span className="text-xs capitalize text-[#9AA6BF]">
                        {activeRec.category.replace('_', ' ')}
                      </span>
                    </div>
                    <h2 className="text-base font-semibold text-[#E7ECF5]">{activeRec.title}</h2>
                  </div>

                  <div className="flex items-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        patchRecMutation.mutate({
                          id: activeRec.id,
                          body: { saved: !activeRec.saved },
                        })
                      }
                    >
                      <Bookmark
                        className={`h-3.5 w-3.5 ${activeRec.saved ? 'fill-[#4F8CFF] text-[#4F8CFF]' : ''}`}
                      />
                      <span>{activeRec.saved ? 'Saved' : 'Save'}</span>
                    </Button>
                    {activeRec.state === 'Identified' && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          patchRecMutation.mutate({
                            id: activeRec.id,
                            body: { state: 'Dismissed' },
                          })
                        }
                      >
                        Dismiss
                      </Button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 text-xs sm:grid-cols-2">
                  <div>
                    <h3 className="font-semibold text-[#E7ECF5]">Explanation</h3>
                    <p className="mt-1 leading-relaxed text-[#9AA6BF]">{activeRec.explanation}</p>
                  </div>
                  <div>
                    <h3 className="font-semibold text-[#E7ECF5]">Reason & Expected Benefit</h3>
                    <p className="mt-1 leading-relaxed text-[#9AA6BF]">
                      {activeRec.reason} {activeRec.expectedBenefit}
                    </p>
                  </div>
                  <div>
                    <h3 className="font-semibold text-[#E7ECF5]">Implementation Approach</h3>
                    <p className="mt-1 leading-relaxed text-[#9AA6BF]">
                      {activeRec.implementationApproach}
                    </p>
                  </div>
                  <div>
                    <h3 className="font-semibold text-[#E7ECF5]">Verification Approach</h3>
                    <p className="mt-1 leading-relaxed text-[#9AA6BF]">
                      {activeRec.verificationApproach}
                    </p>
                  </div>
                </div>

                {/* Evidence & Cross-Links (AC-05) */}
                <div className="flex flex-wrap items-center gap-2">
                  {activeRec.evidenceIds.map((evId) => (
                    <Button
                      key={evId}
                      variant="secondary"
                      size="sm"
                      onClick={() => openEvidence(analysisId!, evId)}
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>View evidence ({evId})</span>
                    </Button>
                  ))}
                  {activeRec.graphNodeKeys[0] && (
                    <Button variant="ghost" size="sm" asChild>
                      <Link
                        to={`/a/${analysisId}/relations?node=${encodeURIComponent(activeRec.graphNodeKeys[0])}`}
                      >
                        <Network className="h-3.5 w-3.5" />
                        <span>Open in Relations</span>
                      </Link>
                    </Button>
                  )}
                  {activeRec.flowNodeIds[0] && (
                    <Button variant="ghost" size="sm" asChild>
                      <Link
                        to={`/a/${analysisId}/flow?node=${encodeURIComponent(activeRec.flowNodeIds[0])}`}
                      >
                        <GitBranch className="h-3.5 w-3.5" />
                        <span>Open in Flowchart</span>
                      </Link>
                    </Button>
                  )}
                </div>

                {actionError && (
                  <p role="alert" className="text-xs text-[#F87171]">
                    {actionError}
                  </p>
                )}

                {/* P1 Diff Proposal / Approval / Overlay Apply / Patch Download */}
                <div className="space-y-3 rounded-[10px] border border-[#2A344D] bg-[#0B1020] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold">
                      <FileDiff className="h-4 w-4 text-[#4F8CFF]" />
                      <span>Proposed Code Change (Isolated Overlay Only — Never Pushed)</span>
                    </div>
                    {(activeRec.state === 'Identified' || activeRec.state === 'Rejected') &&
                      activeRec.affectedFiles.length > 0 && (
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => proposeMutation.mutate(activeRec.id)}
                          disabled={proposeMutation.isPending}
                        >
                          {proposeMutation.isPending
                            ? 'Generating diff…'
                            : 'Generate Diff Proposal'}
                        </Button>
                      )}
                  </div>

                  {change && (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#9AA6BF]">
                        <span>{change.rationale}</span>
                        <span className="font-mono">SHA-256: {change.diffHash.slice(0, 16)}</span>
                      </div>

                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          variant={diffMode === 'side-by-side' ? 'secondary' : 'ghost'}
                          onClick={() => setDiffMode('side-by-side')}
                        >
                          Side-by-side
                        </Button>
                        <Button
                          size="sm"
                          variant={diffMode === 'unified' ? 'secondary' : 'ghost'}
                          onClick={() => setDiffMode('unified')}
                        >
                          Unified diff
                        </Button>
                      </div>

                      {diffMode === 'side-by-side' && change.files[0] ? (
                        <SideBySideDiffViewer
                          filePath={change.files[0].path}
                          before={change.files[0].before}
                          after={change.files[0].after}
                        />
                      ) : (
                        <pre className="max-h-72 overflow-auto rounded-[6px] border border-[#2A344D] bg-[#121829] p-3 font-mono text-xs text-[#E7ECF5]">
                          {change.diff}
                        </pre>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {activeRec.state === 'Proposed' && (
                          <>
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() =>
                                approveMutation.mutate({
                                  changeId: change.id,
                                  diffHash: change.diffHash,
                                  decision: 'approve',
                                })
                              }
                            >
                              <Check className="h-3.5 w-3.5" />
                              <span>Approve Diff</span>
                            </Button>
                            <Button
                              variant="danger"
                              size="sm"
                              onClick={() =>
                                approveMutation.mutate({
                                  changeId: change.id,
                                  diffHash: change.diffHash,
                                  decision: 'reject',
                                })
                              }
                            >
                              <X className="h-3.5 w-3.5" />
                              <span>Reject</span>
                            </Button>
                          </>
                        )}

                        {activeRec.state === 'Approved' && (
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => applyMutation.mutate(change.id)}
                            disabled={applyMutation.isPending}
                          >
                            <Play className="h-3.5 w-3.5" />
                            <span>Apply to Isolated Overlay & Syntax Check</span>
                          </Button>
                        )}

                        {(activeRec.state === 'Approved' || activeRec.state === 'Implemented') && (
                          <Button variant="secondary" size="sm" asChild>
                            <a href={`/api/v1/code-changes/${change.id}/patch`} download>
                              <Download className="h-3.5 w-3.5" />
                              <span>Download .patch</span>
                            </a>
                          </Button>
                        )}
                      </div>

                      {change.applyResult && (
                        <div className="rounded-[6px] border border-[#2DD4BF]/40 bg-[#2DD4BF]/10 p-2.5 text-xs text-[#E7ECF5]">
                          <strong>{change.applyResult.label}</strong> — Syntax check:{' '}
                          {change.applyResult.syntaxOk
                            ? 'Passed (0 diagnostics)'
                            : 'Has diagnostics'}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Honest P2 Sandbox Availability Status (PRD 7.5 & D1) */}
                  <div className="flex items-center gap-2 border-t border-[#2A344D] pt-2.5 text-[11px] text-[#9AA6BF]">
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#9AA6BF]" />
                    <span>
                      <strong>Tested / Verified:</strong> Unavailable in this deployment (P2
                      isolated test sandbox disabled). Download the <code>.patch</code> file to test
                      locally.
                    </span>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Pinned Improvement Queue at Bottom (PRD 7.5) */}
      <section
        aria-label="Improvement queue"
        className="fixed bottom-0 left-0 right-0 z-20 border-t border-[#2A344D] bg-[#121829] md:left-64"
      >
        <button
          type="button"
          onClick={() => setQueueOpen((v) => !v)}
          className="flex w-full items-center justify-between px-4 py-2 text-xs font-semibold text-[#E7ECF5]"
        >
          <span>
            Improvement Queue ({data.items.filter((i) => i.state !== 'Dismissed').length} active ·{' '}
            {data.items.filter((i) => i.saved).length} saved)
          </span>
          {queueOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
        </button>
        {queueOpen && (
          <div className="flex gap-2 overflow-x-auto border-t border-[#2A344D] px-4 py-2">
            {data.items.slice(0, 10).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelectedId(item.id)}
                className={`shrink-0 rounded-[6px] border px-2.5 py-1.5 text-left text-[11px] ${
                  selectedId === item.id
                    ? 'border-[#4F8CFF] bg-[#1A2236] text-[#E7ECF5]'
                    : 'border-[#2A344D] bg-[#0B1020] text-[#9AA6BF]'
                }`}
              >
                <span className="font-mono text-[#4F8CFF]">#{item.priorityRank}</span>{' '}
                <span>{item.title.slice(0, 36)}</span>{' '}
                <span className="ml-1 rounded bg-[#121829] px-1 text-[10px] text-[#2DD4BF]">
                  {item.state}
                </span>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
