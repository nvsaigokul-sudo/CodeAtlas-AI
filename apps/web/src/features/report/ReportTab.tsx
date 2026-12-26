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
import { Download, Eye, Info, Network } from 'lucide-react';
import { apiRequest, ApiClientError } from '@/lib/api';
import { useWorkspaceStore } from '@/lib/store';
import { Button } from '@/components/ui/button';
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
  droppedAiClaims: number;
  limitations: string[];
  findings: Array<{
    id: string;
    ruleId: string;
    category: string;
    severity: string;
    status: string;
    title: string;
    description: string;
    evidenceIds: string[];
    nodeKeys: string[];
    affectedFiles: string[];
  }>;
}

const SEV_COLORS: Record<string, string> = {
  critical: '#F87171',
  high: '#FB923C',
  medium: '#FACC15',
  low: '#60A5FA',
};

export function ReportTab() {
  const { analysisId } = useParams<{ analysisId: string }>();
  const [searchParams] = useSearchParams();
  const focusedFinding = searchParams.get('finding');
  const openEvidence = useWorkspaceStore((s) => s.openEvidence);
  const { analysis } = useOutletContext<{ analysis: AnalysisSummary }>();

  const { data, isLoading, error } = useQuery({
    queryKey: ['report', analysisId],
    enabled: Boolean(analysisId),
    queryFn: () => apiRequest<ReportPayload>(`/analyses/${analysisId}/report`),
    retry: (count, err) => err instanceof ApiClientError && err.code === 'NOT_READY' && count < 10,
    retryDelay: 2500,
  });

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
      <div className="rounded-[10px] border border-[#2A344D] bg-[#121829] p-6 text-sm text-[#9AA6BF]">
        {error instanceof ApiClientError && error.code === 'NOT_READY'
          ? 'The engineering report is still being assembled. It will appear automatically once static rules and validation complete.'
          : 'Report data is not available for this analysis.'}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
      {/* Sticky left section index (PRD Section 9) */}
      <aside className="hidden lg:block">
        <div className="sticky top-28 space-y-3 rounded-[10px] border border-[#2A344D] bg-[#121829] p-4">
          <div className="text-xs font-semibold uppercase tracking-wider text-[#9AA6BF]">
            Report Sections
          </div>
          <nav aria-label="Report table of contents" className="space-y-1">
            {data.sections.map((s) => (
              <a
                key={s.key}
                href={`#section-${s.key}`}
                className="block rounded-[6px] px-2 py-1.5 text-xs text-[#9AA6BF] hover:bg-[#1A2236] hover:text-[#E7ECF5]"
              >
                {s.title}
              </a>
            ))}
            <a
              href="#section-charts"
              className="block rounded-[6px] px-2 py-1.5 text-xs text-[#9AA6BF] hover:bg-[#1A2236] hover:text-[#E7ECF5]"
            >
              Charts & Metrics
            </a>
            <a
              href="#section-findings"
              className="block rounded-[6px] px-2 py-1.5 text-xs text-[#9AA6BF] hover:bg-[#1A2236] hover:text-[#E7ECF5]"
            >
              Findings ({data.findings.length})
            </a>
          </nav>

          <Button variant="primary" size="sm" className="w-full" asChild>
            <a href={`/api/v1/analyses/${analysisId}/report.pdf`} download>
              <Download className="h-3.5 w-3.5" />
              <span>Download PDF</span>
            </a>
          </Button>
        </div>
      </aside>

      {/* Main Document */}
      <div className="min-w-0 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[#2A344D] bg-[#121829] p-4">
          <div className="flex items-start gap-2.5 text-xs text-[#9AA6BF]">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#4F8CFF]" />
            <div>
              <span className="font-semibold text-[#E7ECF5]">
                Static analysis only. This is not a complete security audit. Tests were not
                executed.
              </span>
              <span className="ml-2">
                AI status: <strong className="uppercase text-[#E7ECF5]">{data.aiStatus}</strong>
                {data.droppedAiClaims > 0 && ` (${data.droppedAiClaims} unverified claims dropped)`}
              </span>
            </div>
          </div>
          <Button variant="primary" size="sm" className="lg:hidden" asChild>
            <a href={`/api/v1/analyses/${analysisId}/report.pdf`} download>
              <Download className="h-3.5 w-3.5" />
              <span>Download PDF</span>
            </a>
          </Button>
        </div>

        {/* 7 Report Sections */}
        {data.sections.map((section) => (
          <section
            key={section.key}
            id={`section-${section.key}`}
            className="rounded-[10px] border border-[#2A344D] bg-[#121829] p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2A344D] pb-3">
              <h2 className="text-lg font-semibold text-[#E7ECF5]">{section.title}</h2>
              <span className="font-mono text-[11px] uppercase text-[#9AA6BF]">
                {section.source.replace(/_/g, ' ')}
              </span>
            </div>

            <div className="mt-4 space-y-4">
              {section.blocks.map((block, idx) => (
                <div key={idx} className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {block.heading && (
                      <h3 className="text-sm font-semibold text-[#E7ECF5]">{block.heading}</h3>
                    )}
                    <EvidenceOriginBadge label={block.label} />
                    {(block.evidenceIds ?? []).slice(0, 3).map((evId) => (
                      <button
                        key={evId}
                        type="button"
                        onClick={() => openEvidence(analysisId!, evId)}
                        className="inline-flex items-center gap-1 rounded-[6px] border border-[#2A344D] bg-[#0B1020] px-2 py-0.5 text-[11px] text-[#4F8CFF] hover:border-[#4F8CFF]"
                      >
                        <Eye className="h-3 w-3" />
                        <span>View evidence ({evId})</span>
                      </button>
                    ))}
                  </div>

                  <p className="text-sm leading-relaxed text-[#E7ECF5]/90">{block.text}</p>

                  {block.items && block.items.length > 0 && (
                    <div className="overflow-x-auto rounded-[6px] border border-[#2A344D]">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-[#1A2236] text-[#9AA6BF]">
                          <tr>
                            {Object.keys(block.items[0]!).map((col) => (
                              <th key={col} className="px-3 py-2 font-medium capitalize">
                                {col}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#2A344D] bg-[#0B1020]">
                          {block.items.slice(0, 20).map((row, rIdx) => (
                            <tr key={rIdx}>
                              {Object.values(row).map((val, cIdx) => (
                                <td key={cIdx} className="px-3 py-2 font-mono text-[11px]">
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

        {/* Charts + Required Accessible Data Tables (PRD 7.2) */}
        <section
          id="section-charts"
          className="rounded-[10px] border border-[#2A344D] bg-[#121829] p-5 space-y-5"
        >
          <h2 className="border-b border-[#2A344D] pb-3 text-lg font-semibold">Charts & Metrics</h2>

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            <div>
              <h3 className="mb-2 text-sm font-semibold">Findings by Severity</h3>
              <div className="h-52 w-full rounded-[6px] border border-[#2A344D] bg-[#0B1020] p-2">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.charts.findingsBySeverity}>
                    <CartesianGrid stroke="#2A344D" strokeDasharray="3 3" />
                    <XAxis dataKey="severity" stroke="#9AA6BF" fontSize={11} />
                    <YAxis stroke="#9AA6BF" fontSize={11} allowDecimals={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#121829',
                        borderColor: '#2A344D',
                        fontSize: 12,
                      }}
                    />
                    <Bar dataKey="count" radius={[4, 4, 0, 0]}>
                      {data.charts.findingsBySeverity.map((entry) => (
                        <Cell key={entry.severity} fill={SEV_COLORS[entry.severity] ?? '#4F8CFF'} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <table className="mt-2 w-full text-left text-xs border border-[#2A344D]">
                <thead className="bg-[#1A2236] text-[#9AA6BF]">
                  <tr>
                    <th className="px-2.5 py-1.5">Severity</th>
                    <th className="px-2.5 py-1.5">Count</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2A344D] bg-[#0B1020]">
                  {data.charts.findingsBySeverity.map((r) => (
                    <tr key={r.severity}>
                      <td className="px-2.5 py-1.5 uppercase">{r.severity}</td>
                      <td className="px-2.5 py-1.5 font-mono">{r.count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div>
              <h3 className="mb-2 text-sm font-semibold">Language Distribution</h3>
              <div className="h-52 w-full rounded-[6px] border border-[#2A344D] bg-[#0B1020] p-2">
                {data.charts.languageDistribution.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.charts.languageDistribution}>
                      <CartesianGrid stroke="#2A344D" strokeDasharray="3 3" />
                      <XAxis dataKey="language" stroke="#9AA6BF" fontSize={11} />
                      <YAxis stroke="#9AA6BF" fontSize={11} allowDecimals={false} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#121829',
                          borderColor: '#2A344D',
                          fontSize: 12,
                        }}
                      />
                      <Bar dataKey="files" fill="#2DD4BF" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="flex h-full items-center justify-center text-xs text-[#9AA6BF]">
                    No supported source languages detected.
                  </div>
                )}
              </div>
              <table className="mt-2 w-full text-left text-xs border border-[#2A344D]">
                <thead className="bg-[#1A2236] text-[#9AA6BF]">
                  <tr>
                    <th className="px-2.5 py-1.5">Language</th>
                    <th className="px-2.5 py-1.5">Files</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2A344D] bg-[#0B1020]">
                  {data.charts.languageDistribution.map((r) => (
                    <tr key={r.language}>
                      <td className="px-2.5 py-1.5">{r.language}</td>
                      <td className="px-2.5 py-1.5 font-mono">{r.files}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Detailed Findings with Evidence & Cross-Links */}
        <section
          id="section-findings"
          className="rounded-[10px] border border-[#2A344D] bg-[#121829] p-5"
        >
          <h2 className="border-b border-[#2A344D] pb-3 text-lg font-semibold">
            Evidence-Backed Findings ({data.findings.length})
          </h2>

          {data.findings.length === 0 ? (
            <p className="mt-4 text-xs text-[#9AA6BF]">
              No findings from the {analysis.coverage?.rulesRun ?? 16} rules that ran. Static rules
              cannot guarantee the absence of defects.
            </p>
          ) : (
            <div className="mt-4 divide-y divide-[#2A344D]">
              {data.findings.map((f) => (
                <article
                  key={f.id}
                  className={`py-4 first:pt-0 last:pb-0 ${
                    focusedFinding === f.id ? 'rounded-[6px] bg-[#1A2236] px-3' : ''
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <SeverityBadge severity={f.severity} />
                    <span className="font-mono text-xs text-[#9AA6BF]">{f.ruleId}</span>
                    <span className="rounded border border-[#2A344D] px-1.5 py-0.5 text-[11px] text-[#9AA6BF]">
                      {f.status === 'confirmed' ? 'Confirmed in source' : 'Potential risk'}
                    </span>
                  </div>
                  <h3 className="mt-1.5 text-sm font-semibold text-[#E7ECF5]">{f.title}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-[#9AA6BF]">{f.description}</p>
                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    {f.evidenceIds.map((evId) => (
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
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
