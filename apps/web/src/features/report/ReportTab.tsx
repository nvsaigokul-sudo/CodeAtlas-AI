import { useMemo, useState } from 'react';
import { useOutletContext, useParams, useSearchParams, Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ChevronDown, ChevronUp, Cpu, Download, Eye, Info, Network, Search } from 'lucide-react';
import { apiRequest, ApiClientError } from '@/lib/api';
import { useWorkspaceStore } from '@/lib/store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { EvidenceOriginBadge, SeverityBadge } from '@/components/shared/EvidenceBadge';
import type { AnalysisSummary } from '@/features/workspace/WorkspaceLayout';

interface ReportPayload {
  sections: Array<{
    key: string;
    title: string;
    source: string;
    blocks: Array<{
      label: 'detected' | 'inferred' | 'ai_interpretation' | 'unknown';
      heading?: string;
      text: string;
      evidenceIds?: string[];
      items?: Array<Record<string, unknown>>;
    }>;
  }>;
  charts: {
    findingsBySeverity: Array<{ severity: string; count: number }>;
    findingsByCategory: Array<{ category: string; count: number }>;
    languageDistribution: Array<{ language: string; files: number }>;
    topComplexFunctions: Array<{ name: string; path: string; complexity: number; line: number }>;
  };
  aiStatus: 'available' | 'unavailable' | 'partial';
  aiProvider?: string;
  aiModel?: string;
  aiErrors?: string[];
  droppedAiClaims: number;
  limitations: string[];
  findings: Array<{
    id: string;
    ruleId: string;
    category: string;
    severity: string;
    status: string;
    confidence?: string;
    analysisMethod?: string;
    title: string;
    description: string;
    suggestedResolution?: string;
    lineReference?: string;
    evidenceIds: string[];
    nodeKeys: string[];
    affectedFiles: string[];
  }>;
}

const SEV_COLORS: Record<string, string> = {
  critical: '#B91C1C',
  high: '#C2410C',
  medium: '#A16207',
  low: '#1D4ED8',
};

const METHOD_LABELS: Record<string, { label: string; style: string }> = {
  deterministic_rule: {
    label: 'Deterministic rule',
    style: 'border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E]',
  },
  static_analysis: {
    label: 'Static analysis',
    style: 'border-[#BFDBFE] bg-[#EFF6FF] text-[#1D4ED8]',
  },
  ai_interpreted: {
    label: 'AI-interpreted',
    style: 'border-[#DDD6FE] bg-[#F5F3FF] text-[#6D28D9]',
  },
  unverified_hypothesis: {
    label: 'Unverified hypothesis',
    style: 'border-[#FDE68A] bg-[#FEFCE8] text-[#A16207]',
  },
};

export function ReportTab() {
  const { analysisId } = useParams<{ analysisId: string }>();
  const [searchParams] = useSearchParams();
  const focusedFinding = searchParams.get('finding');
  const openEvidence = useWorkspaceStore((s) => s.openEvidence);
  const { analysis } = useOutletContext<{ analysis: AnalysisSummary }>();

  const [expandedFindings, setExpandedFindings] = useState<Record<string, boolean>>({});
  const [findingQuery, setFindingQuery] = useState('');
  const [findingSeverity, setFindingSeverity] = useState('');
  const [findingMethod, setFindingMethod] = useState('');

  const { data, isLoading, error } = useQuery({
    queryKey: ['report', analysisId],
    enabled: Boolean(analysisId),
    queryFn: () => apiRequest<ReportPayload>(`/analyses/${analysisId}/report`),
    retry: (count, err) => err instanceof ApiClientError && err.code === 'NOT_READY' && count < 10,
    retryDelay: 2500,
  });

  const filteredFindings = useMemo(() => {
    const list = data?.findings ?? [];
    return list.filter((f) => {
      if (findingSeverity && f.severity !== findingSeverity) return false;
      if (findingMethod && (f.analysisMethod ?? 'deterministic_rule') !== findingMethod) {
        return false;
      }
      if (findingQuery.trim()) {
        const q = findingQuery.toLowerCase();
        return (
          f.title.toLowerCase().includes(q) ||
          f.description.toLowerCase().includes(q) ||
          f.ruleId.toLowerCase().includes(q) ||
          f.affectedFiles.some((fp) => fp.toLowerCase().includes(q))
        );
      }
      return true;
    });
  }, [data?.findings, findingSeverity, findingMethod, findingQuery]);

  const toggleFinding = (id: string) =>
    setExpandedFindings((prev) => ({ ...prev, [id]: !prev[id] }));

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-44 w-full" />
        <Skeleton className="h-44 w-full" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-[10px] border border-[#E5E3DC] bg-white p-6 text-sm text-[#525B65] shadow-[0_1px_2px_rgba(17,24,39,0.03)]">
        {error instanceof ApiClientError && error.code === 'NOT_READY'
          ? 'The engineering report is still being assembled. It will appear automatically once static rules and hybrid AI validation complete.'
          : 'Report data is not available for this analysis.'}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
      {/* Sticky Left Section Index */}
      <aside className="hidden lg:block">
        <div className="sticky top-28 space-y-3 rounded-[10px] border border-[#E5E3DC] bg-white p-4 shadow-[0_1px_2px_rgba(17,24,39,0.03)]">
          <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#707A84]">
            Report Sections ({data.sections.length})
          </div>
          <nav aria-label="Report table of contents" className="space-y-0.5">
            {data.sections.map((s) => (
              <a
                key={s.key}
                href={`#section-${s.key}`}
                className="block rounded-[6px] px-2.5 py-1.5 text-xs text-[#525B65] transition-colors hover:bg-[#F3F2EC] hover:text-[#14171A]"
              >
                {s.title}
              </a>
            ))}
            <a
              href="#section-charts"
              className="block rounded-[6px] px-2.5 py-1.5 text-xs text-[#525B65] transition-colors hover:bg-[#F3F2EC] hover:text-[#14171A]"
            >
              Charts &amp; Metrics
            </a>
            <a
              href="#section-findings"
              className="block rounded-[6px] px-2.5 py-1.5 text-xs text-[#525B65] transition-colors hover:bg-[#F3F2EC] hover:text-[#14171A]"
            >
              Findings ({data.findings.length})
            </a>
          </nav>

          <div className="border-t border-[#ECEAE2] pt-3">
            <Button variant="primary" size="sm" className="w-full" asChild>
              <a href={`/api/v1/analyses/${analysisId}/report.pdf`} download>
                <Download className="h-3.5 w-3.5" />
                <span>Download PDF</span>
              </a>
            </Button>
          </div>
        </div>
      </aside>

      {/* Main Engineering Document */}
      <div className="min-w-0 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[#E5E3DC] bg-white p-4 shadow-[0_1px_2px_rgba(17,24,39,0.03)]">
          <div className="flex items-start gap-2.5 text-xs text-[#525B65]">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#0F766E]" />
            <div className="space-y-1">
              <div className="font-semibold text-[#14171A]">
                Static analysis only. This is not a complete security audit. Tests were not
                executed.
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span className="inline-flex items-center gap-1 rounded border border-[#E5E3DC] bg-[#FAF9F6] px-2 py-0.5 font-mono text-[#14171A]">
                  <Cpu className="h-3 w-3 text-[#0F766E]" />
                  AI: {data.aiStatus.toUpperCase()}
                  {data.aiProvider && data.aiProvider !== 'null'
                    ? ` (${data.aiProvider} · ${data.aiModel ?? 'default'})`
                    : ''}
                </span>
                {data.droppedAiClaims > 0 && (
                  <span className="text-[#707A84]">
                    {data.droppedAiClaims} unverified AI claim(s) filtered out
                  </span>
                )}
              </div>
            </div>
          </div>
          <Button variant="primary" size="sm" className="lg:hidden" asChild>
            <a href={`/api/v1/analyses/${analysisId}/report.pdf`} download>
              <Download className="h-3.5 w-3.5" />
              <span>Download PDF</span>
            </a>
          </Button>
        </div>

        {/* 9 Detailed Engineering Report Sections */}
        {data.sections.map((section) => (
          <section
            key={section.key}
            id={`section-${section.key}`}
            className="rounded-[10px] border border-[#E5E3DC] bg-white p-5 shadow-[0_1px_2px_rgba(17,24,39,0.03)] sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ECEAE2] pb-3">
              <h2 className="text-lg font-semibold tracking-[-0.015em] text-[#14171A]">
                {section.title}
              </h2>
              <span className="rounded bg-[#F3F2EC] px-2 py-0.5 font-mono text-[10px] uppercase text-[#525B65]">
                {section.source.replace(/_/g, ' ')}
              </span>
            </div>

            <div className="mt-4 space-y-5">
              {section.blocks.map((block, idx) => (
                <div key={idx} className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {block.heading && (
                      <h3 className="text-sm font-semibold text-[#14171A]">{block.heading}</h3>
                    )}
                    <EvidenceOriginBadge label={block.label} />
                    {(block.evidenceIds ?? []).slice(0, 4).map((evId) => (
                      <button
                        key={evId}
                        type="button"
                        onClick={() => openEvidence(analysisId!, evId)}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-[5px] border border-[#E5E3DC] bg-[#FAF9F6] px-2 py-0.5 font-mono text-[11px] text-[#0F766E] transition-colors hover:border-[#0F766E] hover:bg-[#F0FDFA]"
                      >
                        <Eye className="h-3 w-3" />
                        <span>Evidence ({evId})</span>
                      </button>
                    ))}
                  </div>

                  <p className="text-sm leading-relaxed text-[#374151]">{block.text}</p>

                  {block.items && block.items.length > 0 && (
                    <div className="overflow-x-auto rounded-[8px] border border-[#E5E3DC]">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-[#E5E3DC] bg-[#F6F5F0] text-[#525B65]">
                          <tr>
                            {Object.keys(block.items[0]!).map((col) => (
                              <th key={col} className="px-3.5 py-2.5 font-semibold capitalize">
                                {col.replace(/([A-Z])/g, ' $1')}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#ECEAE2] bg-white text-[#14171A]">
                          {block.items.slice(0, 25).map((row, rIdx) => (
                            <tr key={rIdx} className="hover:bg-[#FAF9F6]">
                              {Object.values(row).map((val, cIdx) => (
                                <td key={cIdx} className="px-3.5 py-2 font-mono text-[11px]">
                                  {String(val ?? '—')}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        ))}

        {/* Charts + Accessible Data Tables */}
        <section
          id="section-charts"
          className="space-y-5 rounded-[10px] border border-[#E5E3DC] bg-white p-5 shadow-[0_1px_2px_rgba(17,24,39,0.03)] sm:p-6"
        >
          <h2 className="border-b border-[#ECEAE2] pb-3 text-lg font-semibold tracking-[-0.015em] text-[#14171A]">
            Charts &amp; Metrics
          </h2>

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            <div>
              <h3 className="mb-2 text-sm font-semibold text-[#14171A]">Findings by Severity</h3>
              <div className="h-52 w-full rounded-[8px] border border-[#E5E3DC] bg-[#FAF9F6] p-2">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.charts.findingsBySeverity}>
                    <CartesianGrid stroke="#E5E3DC" strokeDasharray="3 3" />
                    <XAxis dataKey="severity" stroke="#525B65" fontSize={11} />
                    <YAxis stroke="#525B65" fontSize={11} allowDecimals={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#FFFFFF',
                        borderColor: '#E5E3DC',
                        color: '#14171A',
                        borderRadius: 6,
                        fontSize: 12,
                      }}
                    />
                    <Bar dataKey="count" radius={[4, 4, 0, 0]}>
                      {data.charts.findingsBySeverity.map((entry) => (
                        <Cell key={entry.severity} fill={SEV_COLORS[entry.severity] ?? '#0F766E'} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <table className="mt-2.5 w-full overflow-hidden rounded-[6px] border border-[#E5E3DC] text-left text-xs">
                <thead className="border-b border-[#E5E3DC] bg-[#F6F5F0] text-[#525B65]">
                  <tr>
                    <th className="px-3 py-1.5 font-semibold">Severity</th>
                    <th className="px-3 py-1.5 font-semibold">Count</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECEAE2] bg-white">
                  {data.charts.findingsBySeverity.map((r) => (
                    <tr key={r.severity}>
                      <td className="px-3 py-1.5 uppercase text-[#525B65]">{r.severity}</td>
                      <td className="px-3 py-1.5 font-mono text-[#14171A]">{r.count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div>
              <h3 className="mb-2 text-sm font-semibold text-[#14171A]">Language Distribution</h3>
              <div className="h-52 w-full rounded-[8px] border border-[#E5E3DC] bg-[#FAF9F6] p-2">
                {data.charts.languageDistribution.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.charts.languageDistribution}>
                      <CartesianGrid stroke="#E5E3DC" strokeDasharray="3 3" />
                      <XAxis dataKey="language" stroke="#525B65" fontSize={11} />
                      <YAxis stroke="#525B65" fontSize={11} allowDecimals={false} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#FFFFFF',
                          borderColor: '#E5E3DC',
                          color: '#14171A',
                          borderRadius: 6,
                          fontSize: 12,
                        }}
                      />
                      <Bar dataKey="files" fill="#0F766E" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="flex h-full items-center justify-center text-xs text-[#707A84]">
                    No supported source languages detected.
                  </div>
                )}
              </div>
              <table className="mt-2.5 w-full overflow-hidden rounded-[6px] border border-[#E5E3DC] text-left text-xs">
                <thead className="border-b border-[#E5E3DC] bg-[#F6F5F0] text-[#525B65]">
                  <tr>
                    <th className="px-3 py-1.5 font-semibold">Language</th>
                    <th className="px-3 py-1.5 font-semibold">Files</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECEAE2] bg-white">
                  {data.charts.languageDistribution.map((r) => (
                    <tr key={r.language}>
                      <td className="px-3 py-1.5 text-[#525B65]">{r.language}</td>
                      <td className="px-3 py-1.5 font-mono text-[#14171A]">{r.files}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Expandable Evidence-Backed Detailed Findings */}
        <section
          id="section-findings"
          className="rounded-[10px] border border-[#E5E3DC] bg-white p-5 shadow-[0_1px_2px_rgba(17,24,39,0.03)] sm:p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#ECEAE2] pb-3">
            <h2 className="text-lg font-semibold tracking-[-0.015em] text-[#14171A]">
              Evidence-Backed Findings ({filteredFindings.length} / {data.findings.length})
            </h2>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#707A84]" />
                <Input
                  value={findingQuery}
                  onChange={(e) => setFindingQuery(e.target.value)}
                  placeholder="Search findings…"
                  aria-label="Search findings"
                  className="h-8 w-44 pl-8 text-xs"
                />
              </div>
              <select
                aria-label="Filter findings by severity"
                value={findingSeverity}
                onChange={(e) => setFindingSeverity(e.target.value)}
                className="h-8 rounded-[6px] border border-[#D8D5CD] bg-white px-2 text-xs text-[#14171A]"
              >
                <option value="">All severities</option>
                <option value="critical">Critical</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
              <select
                aria-label="Filter findings by method"
                value={findingMethod}
                onChange={(e) => setFindingMethod(e.target.value)}
                className="h-8 rounded-[6px] border border-[#D8D5CD] bg-white px-2 text-xs text-[#14171A]"
              >
                <option value="">All methods</option>
                <option value="deterministic_rule">Deterministic rule</option>
                <option value="ai_interpreted">AI-interpreted</option>
                <option value="unverified_hypothesis">Unverified hypothesis</option>
              </select>
            </div>
          </div>

          {filteredFindings.length === 0 ? (
            <p className="mt-4 text-xs text-[#525B65]">
              {data.findings.length === 0
                ? `No findings from the ${analysis.coverage?.rulesRun ?? 16} rules that ran. Static rules cannot guarantee the absence of defects.`
                : 'No findings match your current filters.'}
            </p>
          ) : (
            <div className="mt-4 divide-y divide-[#ECEAE2]">
              {filteredFindings.map((f) => {
                const isExpanded = Boolean(expandedFindings[f.id] || focusedFinding === f.id);
                const methodMeta =
                  METHOD_LABELS[f.analysisMethod ?? 'deterministic_rule'] ??
                  METHOD_LABELS.deterministic_rule!;
                return (
                  <article
                    key={f.id}
                    className={`py-4 first:pt-0 last:pb-0 ${
                      focusedFinding === f.id ? 'rounded-[8px] bg-[#F0FDFA] px-3' : ''
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <SeverityBadge severity={f.severity} />
                          <span className="font-mono text-xs text-[#525B65]">{f.ruleId}</span>
                          <span
                            className={`rounded-[5px] border px-1.5 py-0.5 text-[10px] font-medium ${methodMeta.style}`}
                          >
                            {methodMeta.label}
                          </span>
                          <span className="rounded-[5px] border border-[#E5E3DC] bg-[#F6F5F0] px-1.5 py-0.5 font-mono text-[10px] uppercase text-[#525B65]">
                            Confidence:{' '}
                            {f.confidence ?? (f.status === 'confirmed' ? 'high' : 'medium')}
                          </span>
                        </div>
                        <h3 className="text-sm font-semibold text-[#14171A]">{f.title}</h3>
                      </div>

                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => toggleFinding(f.id)}
                        aria-expanded={isExpanded}
                      >
                        {isExpanded ? (
                          <>
                            <ChevronUp className="h-3.5 w-3.5" />
                            <span>Hide details</span>
                          </>
                        ) : (
                          <>
                            <ChevronDown className="h-3.5 w-3.5" />
                            <span>Details</span>
                          </>
                        )}
                      </Button>
                    </div>

                    <p className="mt-1.5 text-xs leading-relaxed text-[#525B65]">{f.description}</p>

                    {isExpanded && (
                      <div className="mt-3 space-y-2 rounded-[8px] border border-[#E5E3DC] bg-[#FAF9F6] p-3 text-xs">
                        {f.affectedFiles.length > 0 && (
                          <div>
                            <span className="font-semibold text-[#14171A]">Affected files: </span>
                            <span className="font-mono text-[#525B65]">
                              {f.affectedFiles.join(', ')}
                              {f.lineReference ? ` (${f.lineReference})` : ''}
                            </span>
                          </div>
                        )}
                        {f.suggestedResolution && (
                          <div>
                            <span className="font-semibold text-[#14171A]">
                              Suggested resolution:{' '}
                            </span>
                            <span className="text-[#374151]">{f.suggestedResolution}</span>
                          </div>
                        )}
                      </div>
                    )}

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      {f.evidenceIds.map((evId) => (
                        <Button
                          key={evId}
                          variant="secondary"
                          size="sm"
                          onClick={() => openEvidence(analysisId!, evId)}
                        >
                          <Eye className="h-3.5 w-3.5 text-[#0F766E]" />
                          <span>View evidence ({evId})</span>
                        </Button>
                      ))}
                      {f.nodeKeys[0] && (
                        <Button variant="ghost" size="sm" asChild>
                          <Link
                            to={`/a/${analysisId}/relations?node=${encodeURIComponent(f.nodeKeys[0])}`}
                          >
                            <Network className="h-3.5 w-3.5" />
                            <span>Inspect in Relations</span>
                          </Link>
                        </Button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
