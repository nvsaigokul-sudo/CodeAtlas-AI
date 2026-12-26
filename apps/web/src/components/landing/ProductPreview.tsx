import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileCode2,
  FileText,
  GitBranch,
  Network,
  Wrench,
} from 'lucide-react';

type PreviewTab = 'report' | 'flow' | 'relations' | 'improvements';

const TABS: Array<{ id: PreviewTab; label: string; icon: typeof FileText }> = [
  { id: 'report', label: 'Report', icon: FileText },
  { id: 'flow', label: 'Flowchart', icon: GitBranch },
  { id: 'relations', label: 'Relations', icon: Network },
  { id: 'improvements', label: 'Improvements', icon: Wrench },
];

export function ProductPreview() {
  const [activeTab, setActiveTab] = useState<PreviewTab>('report');

  return (
    <div className="overflow-hidden rounded-[12px] border border-[#E5E3DC] bg-white shadow-[0_18px_50px_rgba(17,24,39,0.07)]">
      {/* Window Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E3DC] bg-[#FCFBF8] px-4 py-2.5">
        <div className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full bg-[#E2DFD7]" />
          <span className="h-2.5 w-2.5 rounded-full bg-[#E2DFD7]" />
          <span className="h-2.5 w-2.5 rounded-full bg-[#E2DFD7]" />
          <span className="ml-2 rounded-[5px] border border-[#E5E3DC] bg-white px-2.5 py-0.5 font-mono text-[11px] text-[#525B65]">
            acme/billing-api · commit 8f4c2a19
          </span>
        </div>
        <span className="rounded-[5px] border border-[#E5E3DC] bg-[#F3F2EC] px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-[#525B65]">
          Illustrative Workspace Preview
        </span>
      </div>

      {/* Interactive Workspace Tab Bar */}
      <div
        role="tablist"
        aria-label="Workspace preview modes"
        className="flex items-center gap-1 overflow-x-auto border-b border-[#E5E3DC] bg-white px-4"
      >
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 border-b-2 px-3.5 py-2.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                isActive
                  ? 'border-[#0F766E] text-[#0F766E]'
                  : 'border-transparent text-[#525B65] hover:text-[#14171A]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Preview Body */}
      <div className="min-h-[310px] bg-[#FAF9F6] p-5 sm:p-6">
        {activeTab === 'report' && (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[200px_minmax(0,1fr)]">
            <div className="space-y-1.5 rounded-[8px] border border-[#E5E3DC] bg-white p-3 text-xs">
              <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#707A84]">
                Report Index
              </div>
              {[
                'Executive Summary',
                'Architecture & Stack',
                'API & Data Models',
                'Security Findings',
                'Quality & Testing',
                'Limitations & Coverage',
              ].map((item, i) => (
                <div
                  key={item}
                  className={`rounded-[5px] px-2 py-1.5 ${
                    i === 3 ? 'bg-[#F0FDFA] font-medium text-[#0F766E]' : 'text-[#525B65]'
                  }`}
                >
                  {item}
                </div>
              ))}
            </div>

            <div className="space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[#E5E3DC] bg-white p-4">
                <div>
                  <div className="text-xs font-semibold text-[#14171A]">
                    Deterministic Static Evidence Attached to Every Section
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#525B65]">
                    Facts, static inferences, and optional AI summaries are separated by badge and
                    pinned to file-line proof.
                  </div>
                </div>
                <span className="rounded-[5px] border border-[#99F6E4] bg-[#F0FDFA] px-2.5 py-1 font-mono text-[11px] font-medium text-[#0F766E]">
                  Export PDF
                </span>
              </div>

              <div className="divide-y divide-[#ECEAE2] rounded-[8px] border border-[#E5E3DC] bg-white">
                <div className="flex flex-wrap items-center justify-between gap-2 p-3.5 text-xs">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="rounded border border-[#FECACA] bg-[#FEF2F2] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#B91C1C]">
                        HIGH · SEC-03
                      </span>
                      <span className="font-semibold text-[#14171A]">
                        Permissive CORS origin combined with credentials
                      </span>
                    </div>
                    <div className="font-mono text-[11px] text-[#525B65]">
                      src/server/app.ts:44-49 · Confirmed in source
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-[5px] border border-[#E5E3DC] bg-[#FAF9F6] px-2 py-1 font-mono text-[11px] text-[#0F766E]">
                    <FileCode2 className="h-3 w-3" />
                    View evidence
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 p-3.5 text-xs">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="rounded border border-[#FDE68A] bg-[#FEFCE8] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#A16207]">
                        MEDIUM · REL-01
                      </span>
                      <span className="font-semibold text-[#14171A]">
                        Empty catch block swallows persistence errors
                      </span>
                    </div>
                    <div className="font-mono text-[11px] text-[#525B65]">
                      src/services/invoiceSync.ts:112-116 · Confirmed in source
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-[5px] border border-[#E5E3DC] bg-[#FAF9F6] px-2 py-1 font-mono text-[11px] text-[#0F766E]">
                    <FileCode2 className="h-3 w-3" />
                    View evidence
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'flow' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between rounded-[8px] border border-[#BFDBFE] bg-[#EFF6FF] px-3.5 py-2 text-xs text-[#1D4ED8]">
              <span className="font-medium">Statically inferred. Not runtime verified.</span>
              <span className="font-mono text-[11px]">POST /api/v1/invoices</span>
            </div>

            <div className="atlas-dot-grid rounded-[8px] border border-[#E5E3DC] bg-white p-5">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-5 md:items-center">
                {[
                  { tag: 'ROUTE', name: 'POST /invoices', file: 'routes/invoices.ts:21' },
                  { tag: 'MIDDLEWARE', name: 'requireSession', file: 'middleware/auth.ts:88' },
                  { tag: 'CONTROLLER', name: 'createInvoice', file: 'controllers/inv.ts:34' },
                  { tag: 'SERVICE', name: 'calculateTotals', file: 'services/billing.ts:62' },
                  { tag: 'DATABASE', name: 'Invoice.create()', file: 'models/Invoice.ts:14' },
                ].map((node, idx) => (
                  <div key={node.name} className="relative">
                    <div
                      className={`rounded-[8px] border p-3 ${
                        idx === 2
                          ? 'border-[#0F766E] bg-[#F0FDFA]'
                          : 'border-[#E5E3DC] bg-[#FAF9F6]'
                      }`}
                    >
                      <div className="font-mono text-[10px] uppercase tracking-wider text-[#0F766E]">
                        {node.tag}
                      </div>
                      <div className="mt-0.5 truncate font-mono text-xs font-semibold text-[#14171A]">
                        {node.name}
                      </div>
                      <div className="mt-1 truncate font-mono text-[10px] text-[#707A84]">
                        {node.file}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'relations' && (
          <div className="space-y-4">
            <div className="flex items-center gap-2 rounded-[8px] border border-[#FDE68A] bg-[#FEFCE8] px-3.5 py-2 text-xs text-[#A16207]">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span>
                <strong>1 circular import cycle detected (Tarjan SCC):</strong>{' '}
                <code className="font-mono">services/billing.ts ↔ services/ledger.ts</code>
              </span>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {[
                {
                  dir: 'src/routes/',
                  stats: '6 files · fan-in 1 · fan-out 9',
                  edge: 'imports → controllers/*',
                },
                {
                  dir: 'src/services/',
                  stats: '8 files · fan-in 11 · fan-out 6',
                  edge: 'uses_model → models/*',
                  highlight: true,
                },
                {
                  dir: 'src/models/',
                  stats: '5 files · fan-in 14 · fan-out 0',
                  edge: '3-hop reverse impact ready',
                },
              ].map((item) => (
                <div
                  key={item.dir}
                  className={`rounded-[8px] border p-4 ${
                    item.highlight
                      ? 'border-[#0F766E] bg-[#F0FDFA]/70'
                      : 'border-[#E5E3DC] bg-white'
                  }`}
                >
                  <div className="font-mono text-xs font-semibold text-[#14171A]">{item.dir}</div>
                  <div className="mt-1 font-mono text-[11px] text-[#525B65]">{item.stats}</div>
                  <div className="mt-3 border-t border-[#ECEAE2] pt-2 font-mono text-[11px] text-[#0F766E]">
                    {item.edge}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'improvements' && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[240px_minmax(0,1fr)]">
            <div className="space-y-2">
              <div className="rounded-[8px] border border-[#0F766E] bg-white p-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] font-semibold text-[#B91C1C]">
                    #1 · HIGH
                  </span>
                  <span className="rounded bg-[#F0FDFA] px-1.5 py-0.5 font-mono text-[10px] text-[#0F766E]">
                    Approved
                  </span>
                </div>
                <div className="mt-1.5 font-semibold text-[#14171A]">
                  Restrict CORS origin to APP_ORIGIN
                </div>
              </div>
              <div className="rounded-[8px] border border-[#E5E3DC] bg-white p-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] font-semibold text-[#A16207]">
                    #2 · MEDIUM
                  </span>
                  <span className="rounded bg-[#F3F2EC] px-1.5 py-0.5 font-mono text-[10px] text-[#525B65]">
                    Identified
                  </span>
                </div>
                <div className="mt-1.5 font-medium text-[#525B65]">
                  Log errors in empty catch block
                </div>
              </div>
            </div>

            <div className="rounded-[8px] border border-[#E5E3DC] bg-white p-4 font-mono text-xs">
              <div className="flex items-center justify-between border-b border-[#ECEAE2] pb-2 text-[11px] text-[#525B65]">
                <span>src/server/app.ts · Reviewable Diff</span>
                <span className="inline-flex items-center gap-1 text-[#0F766E]">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  SHA-256 Approved · .patch ready
                </span>
              </div>
              <pre className="mt-3 overflow-x-auto leading-relaxed">
                <span className="block text-[#707A84]">@@ -42,4 +42,4 @@</span>
                <span className="block bg-[#FEF2F2] px-2 text-[#B91C1C]">
                  - app.use(cors({'{'} origin: &apos;*&apos;, credentials: true {'}'}));
                </span>
                <span className="block bg-[#F0FDFA] px-2 text-[#0F766E]">
                  + app.use(cors({'{'} origin: process.env.APP_ORIGIN, credentials: true {'}'}));
                </span>
              </pre>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
