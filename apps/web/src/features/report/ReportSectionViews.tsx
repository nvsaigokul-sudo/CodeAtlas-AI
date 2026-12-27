import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Code2,
  Cpu,
  ExternalLink,
  Eye,
  GitBranch,
  Layers,
  Network,
  Search,
  ShieldAlert,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { EvidenceOriginBadge, SeverityBadge } from '@/components/shared/EvidenceBadge';
import type { AnalysisSummary } from '@/features/workspace/WorkspaceLayout';
import {
  COMPLEXITY_BADGE,
  METHOD_LABELS,
  SEV_COLORS,
  type ReportBlock,
  type ReportFinding,
  type ReportPayload,
  type ReportRecommendationItem,
  type ReportSectionData,
  type ReportSectionId,
} from './reportTypes';

interface EvidenceSnippetPayload {
  id: string;
  type: string;
  path: string;
  startLine: number;
  endLine: number;
  excerpt: string;
  permalink: string | null;
}

function InlineEvidenceCodeBlock({
  analysisId,
  evidenceId,
  onOpenModal,
}: {
  analysisId: string;
  evidenceId: string;
  onOpenModal: (analysisId: string, evidenceId: string) => void;
}) {
  const { data, isLoading, error } = useQuery({
    queryKey: ['evidence', analysisId, evidenceId],
    queryFn: () =>
      apiRequest<EvidenceSnippetPayload>(
        `/analyses/${analysisId}/evidence/${encodeURIComponent(evidenceId)}`,
      ),
    staleTime: 5 * 60 * 1000,
  });

  if (isLoading) {
    return <Skeleton className="h-24 w-full" />;
  }
  if (error || !data) {
    return (
      <div className="flex items-center justify-between rounded-[6px] border border-[#E5E3DC] bg-[#FAF9F6] px-3 py-2 text-xs text-[#525B65]">
        <span>Evidence {evidenceId}</span>
        <button
          type="button"
          onClick={() => onOpenModal(analysisId, evidenceId)}
          className="cursor-pointer font-medium text-[#0F766E] hover:underline"
        >
          Open viewer
        </button>
      </div>
    );
  }

  const lines = data.excerpt.split(/\r?\n/);

  return (
    <div className="overflow-hidden rounded-[6px] border border-[#E5E3DC] bg-[#181B20] text-[#E6E9EE]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2B3039] bg-[#1F242C] px-3 py-1.5 text-[11px]">
        <div className="flex min-w-0 items-center gap-2">
          <Code2 className="h-3.5 w-3.5 shrink-0 text-[#2DD4BF]" />
          <span className="truncate font-mono text-[#F3F4F6]">
            {data.path}:{data.startLine}-{data.endLine}
          </span>
          <span className="rounded bg-[#2B3039] px-1.5 py-0.5 font-mono text-[10px] uppercase text-[#9CA3AF]">
            {data.id}
          </span>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => onOpenModal(analysisId, evidenceId)}
            className="cursor-pointer font-medium text-[#5EEAD4] hover:underline"
          >
            Inspect
          </button>
          {data.permalink && (
            <a
              href={data.permalink}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[#9CA3AF] hover:text-white"
            >
              <span>GitHub</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      </div>
      <div className="max-h-56 overflow-x-auto overflow-y-auto py-2 font-mono text-[11.5px] leading-5">
        {lines.map((line, i) => (
          <div key={i} className="flex px-3 hover:bg-white/[0.04]">
            <span className="w-10 shrink-0 select-none pr-3 text-right text-[#6B7280]">
              {data.startLine + i}
            </span>
            <code className="whitespace-pre text-[#E5E7EB]">{line || ' '}</code>
          </div>
        ))}
      </div>
    </div>
  );
}

function EvidenceButtons({
  analysisId,
  evidenceIds,
  onOpenEvidence,
}: {
  analysisId: string;
  evidenceIds?: string[];
  onOpenEvidence: (analysisId: string, evidenceId: string) => void;
}) {
  if (!evidenceIds || evidenceIds.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {evidenceIds.slice(0, 5).map((evId) => (
        <button
          key={evId}
          type="button"
          onClick={() => onOpenEvidence(analysisId, evId)}
          className="inline-flex cursor-pointer items-center gap-1 rounded-[5px] border border-[#E5E3DC] bg-[#FAF9F6] px-2 py-0.5 font-mono text-[11px] text-[#0F766E] transition-colors hover:border-[#0F766E] hover:bg-[#F0FDFA]"
        >
          <Eye className="h-3 w-3" />
          <span>{evId}</span>
        </button>
      ))}
    </div>
  );
}

function SectionHeading({
  number,
  title,
  description,
  source,
  rightSlot,
}: {
  number: number;
  title: string;
  description: string;
  source?: string;
  rightSlot?: React.ReactNode;
}) {
  return (
    <div className="border-b border-[#E5E3DC] pb-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#0F766E]">
              Section {String(number).padStart(2, '0')} / 14
            </span>
            {source && (
              <span
                className={`rounded-[4px] border px-1.5 py-0.5 font-mono text-[10px] uppercase ${
                  source === 'deterministic'
                    ? 'border-[#E5E3DC] bg-[#F6F5F0] text-[#525B65]'
                    : source === 'hybrid'
                      ? 'border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E]'
                      : 'border-[#DDD6FE] bg-[#F5F3FF] text-[#5B21B6]'
                }`}
              >
                {source.replace(/_/g, ' ')}
              </span>
            )}
          </div>
          <h2 className="text-xl font-semibold tracking-[-0.02em] text-[#14171A] sm:text-2xl">
            {title}
          </h2>
          <p className="max-w-3xl text-sm text-[#525B65]">{description}</p>
        </div>
        {rightSlot && <div className="shrink-0">{rightSlot}</div>}
      </div>
    </div>
  );
}

function StructuredTable({
  items,
  maxRows = 25,
}: {
  items: Array<Record<string, unknown>>;
  maxRows?: number;
}) {
  if (items.length === 0) return null;
  const cols = Object.keys(items[0]!);
  return (
    <div className="overflow-x-auto rounded-[6px] border border-[#E5E3DC] bg-white">
      <table className="w-full min-w-[440px] text-left text-xs">
        <thead className="border-b border-[#E5E3DC] bg-[#F6F5F0] text-[#525B65]">
          <tr>
            {cols.map((col) => (
              <th key={col} className="px-3.5 py-2.5 font-semibold whitespace-nowrap capitalize">
                {col.replace(/([A-Z])/g, ' $1')}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[#ECEAE2] text-[#14171A]">
          {items.slice(0, maxRows).map((row, rIdx) => (
            <tr key={rIdx} className="hover:bg-[#FAF9F6]">
              {cols.map((col, cIdx) => {
                const raw = row[col];
                const text = String(raw ?? '—');
                const isNumericOrCode =
                  typeof raw === 'number' ||
                  typeof raw === 'boolean' ||
                  col === 'severity' ||
                  col === 'ruleId' ||
                  col === 'source' ||
                  col === 'location' ||
                  col === 'path' ||
                  col === 'module' ||
                  col === 'directory' ||
                  col === 'files' ||
                  col === 'version';
                return (
                  <td
                    key={cIdx}
                    className={`px-3.5 py-2.5 align-top break-words ${
                      isNumericOrCode
                        ? 'font-mono text-[11.5px] text-[#1F2937]'
                        : 'text-[12.5px] text-[#374151]'
                    }`}
                  >
                    {text}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {items.length > maxRows && (
        <div className="border-t border-[#ECEAE2] bg-[#FAF9F6] px-3.5 py-2 text-[11px] text-[#707A84]">
          Showing {maxRows} of {items.length} records.
        </div>
      )}
    </div>
  );
}

function ReportBlockRenderer({
  block,
  analysisId,
  onOpenEvidence,
}: {
  block: ReportBlock;
  analysisId: string;
  onOpenEvidence: (analysisId: string, evidenceId: string) => void;
}) {
  const isAi = block.label === 'ai_interpretation';
  const isDirectoryList =
    block.items &&
    block.items.length > 0 &&
    Object.keys(block.items[0]!).length === 1 &&
    Object.keys(block.items[0]!)[0] === 'directory';

  return (
    <div
      className={`space-y-3 ${
        isAi ? 'border-l-2 border-[#6366F1]/40 pl-4' : 'border-l-2 border-[#E5E3DC] pl-4'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {block.heading && (
            <h3 className="text-sm font-semibold text-[#14171A]">{block.heading}</h3>
          )}
          <EvidenceOriginBadge label={block.label} />
        </div>
        <EvidenceButtons
          analysisId={analysisId}
          evidenceIds={block.evidenceIds}
          onOpenEvidence={onOpenEvidence}
        />
      </div>

      <p className="max-w-3xl text-sm leading-[1.68] text-[#374151]">{block.text}</p>

      {block.items &&
        block.items.length > 0 &&
        (isDirectoryList ? (
          <div className="grid grid-cols-1 gap-1.5 rounded-[6px] border border-[#E5E3DC] bg-[#FAF9F6] p-3 font-mono text-[11.5px] text-[#374151] sm:grid-cols-2 lg:grid-cols-3">
            {block.items.map((item, idx) => (
              <div
                key={idx}
                className="truncate rounded px-2 py-1 hover:bg-white"
                title={String(item.directory ?? '')}
              >
                {String(item.directory ?? '')}
              </div>
            ))}
          </div>
        ) : (
          <StructuredTable items={block.items} />
        ))}
    </div>
  );
}

/* =========================================================================
 * SECTION 1: EXECUTIVE SUMMARY
 * ========================================================================= */
export function ExecutiveSummaryView({
  report,
  analysis,
  analysisId,
  engineeringCount,
  productCount,
  onSelectSection,
  onOpenEvidence,
}: {
  report: ReportPayload;
  analysis: AnalysisSummary;
  analysisId: string;
  engineeringCount: number;
  productCount: number;
  onSelectSection: (id: ReportSectionId) => void;
  onOpenEvidence: (analysisId: string, evidenceId: string) => void;
}) {
  const execSection = report.sections.find((s) => s.key === 'executive_summary');
  const criticalCount =
    report.charts.findingsBySeverity.find((s) => s.severity === 'critical')?.count ?? 0;
  const highCount = report.charts.findingsBySeverity.find((s) => s.severity === 'high')?.count ?? 0;
  const parsed = analysis.coverage?.filesParsed ?? 0;
  const total = analysis.coverage?.totalFilesDiscovered ?? 0;
  const languages = report.charts.languageDistribution;
  const primaryLang = languages[0]?.language ?? 'Not detected';

  return (
    <div className="space-y-8">
      <SectionHeading
        number={1}
        title="Executive Summary"
        description="Consolidated analysis snapshot, AI synthesis status, and static verification scope."
        source={
          execSection?.source ?? (report.aiStatus === 'available' ? 'hybrid' : 'deterministic')
        }
      />

      {/* Compact Metric Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-[6px] border border-[#E5E3DC] bg-white px-4 py-3">
          <div className="text-[11px] font-medium uppercase tracking-wider text-[#707A84]">
            Files Parsed
          </div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="font-mono text-2xl font-semibold text-[#14171A]">{parsed}</span>
            <span className="font-mono text-xs text-[#707A84]">/ {total}</span>
          </div>
          <div className="mt-0.5 text-[11px] text-[#525B65]">
            {analysis.coverage?.filesSkipped ?? 0} skipped · {analysis.coverage?.filesFailed ?? 0}{' '}
            failed
          </div>
        </div>

        <div className="rounded-[6px] border border-[#E5E3DC] bg-white px-4 py-3">
          <div className="text-[11px] font-medium uppercase tracking-wider text-[#707A84]">
            Total Findings
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-semibold text-[#14171A]">
              {report.findings.length}
            </span>
            {(criticalCount > 0 || highCount > 0) && (
              <span className="font-mono text-xs text-[#B91C1C]">
                {criticalCount}C / {highCount}H
              </span>
            )}
          </div>
          <div className="mt-0.5 text-[11px] text-[#525B65]">
            {analysis.coverage?.rulesRun ?? 16} deterministic rules run
          </div>
        </div>

        <div className="rounded-[6px] border border-[#E5E3DC] bg-white px-4 py-3">
          <div className="text-[11px] font-medium uppercase tracking-wider text-[#707A84]">
            Primary Stack
          </div>
          <div className="mt-1 truncate text-lg font-semibold text-[#14171A]" title={primaryLang}>
            {primaryLang}
          </div>
          <div className="mt-0.5 text-[11px] text-[#525B65]">
            {languages.length} language{languages.length === 1 ? '' : 's'} detected
          </div>
        </div>

        <div className="rounded-[6px] border border-[#E5E3DC] bg-white px-4 py-3">
          <div className="text-[11px] font-medium uppercase tracking-wider text-[#707A84]">
            AI Intelligence
          </div>
          {(() => {
            const aiView = resolveAiDisplayState({
              aiStatus: report.aiStatus,
              aiProvider: report.aiProvider,
              aiModel: report.aiModel,
              aiErrors: report.aiErrors,
            });
            return (
              <>
                <div className="mt-1 flex items-center gap-1.5">
                  <span className={`inline-block h-2 w-2 rounded-full ${aiView.dotClass}`} />
                  <span className="font-mono text-xs font-semibold uppercase text-[#14171A]">
                    {aiView.shortLabel}
                  </span>
                </div>
                <div className="mt-0.5 truncate font-mono text-[11px] text-[#525B65]">
                  {aiView.subLabel}
                </div>
              </>
            );
          })()}
        </div>
      </div>

      {/* Executive Narrative Blocks */}
      {execSection ? (
        <div className="space-y-6">
          {execSection.blocks.map((block, idx) => (
            <ReportBlockRenderer
              key={idx}
              block={block}
              analysisId={analysisId}
              onOpenEvidence={onOpenEvidence}
            />
          ))}
        </div>
      ) : (
        <div className="space-y-4 border-l-2 border-[#E5E3DC] pl-4">
          <h3 className="text-sm font-semibold text-[#14171A]">Analysis Summary</h3>
          <p className="max-w-3xl text-sm leading-[1.68] text-[#374151]">
            {analysis.repository?.fullName ?? 'This repository'} was statically analyzed at commit{' '}
            <code className="rounded bg-[#F3F2EC] px-1 py-0.5 font-mono text-xs">
              {analysis.commitSha.slice(0, 12)}
            </code>
            . {parsed} of {total} discovered files were parsed via AST, producing{' '}
            {report.findings.length} evidence-backed findings.
          </p>
        </div>
      )}

      {/* Quick Navigation Strip */}
      <div className="border-t border-[#ECEAE2] pt-5">
        <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-[#707A84]">
          Jump to Detailed Breakdown
        </h3>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onSelectSection('findings_and_evidence')}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[6px] border border-[#E5E3DC] bg-white px-3 py-1.5 text-xs font-medium text-[#14171A] transition-colors hover:border-[#0F766E] hover:text-[#0F766E]"
          >
            <ShieldAlert className="h-3.5 w-3.5 text-[#0F766E]" />
            <span>Findings &amp; Evidence ({report.findings.length})</span>
          </button>
          <button
            type="button"
            onClick={() => onSelectSection('engineering_improvements')}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[6px] border border-[#E5E3DC] bg-white px-3 py-1.5 text-xs font-medium text-[#14171A] transition-colors hover:border-[#0F766E] hover:text-[#0F766E]"
          >
            <Wrench className="h-3.5 w-3.5 text-[#0F766E]" />
            <span>Engineering Improvements ({engineeringCount})</span>
          </button>
          <button
            type="button"
            onClick={() => onSelectSection('product_feature_improvements')}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[6px] border border-[#E5E3DC] bg-white px-3 py-1.5 text-xs font-medium text-[#14171A] transition-colors hover:border-[#0F766E] hover:text-[#0F766E]"
          >
            <Sparkles className="h-3.5 w-3.5 text-[#0F766E]" />
            <span>Product Feature Ideas ({productCount})</span>
          </button>
          <Link
            to={`/a/${analysisId}/relations`}
            className="inline-flex items-center gap-1.5 rounded-[6px] border border-[#E5E3DC] bg-[#FAF9F6] px-3 py-1.5 text-xs font-medium text-[#525B65] transition-colors hover:border-[#0F766E] hover:text-[#0F766E]"
          >
            <Network className="h-3.5 w-3.5" />
            <span>Open Relations Graph</span>
            <ArrowUpRight className="h-3 w-3" />
          </Link>
          <Link
            to={`/a/${analysisId}/flow`}
            className="inline-flex items-center gap-1.5 rounded-[6px] border border-[#E5E3DC] bg-[#FAF9F6] px-3 py-1.5 text-xs font-medium text-[#525B65] transition-colors hover:border-[#0F766E] hover:text-[#0F766E]"
          >
            <GitBranch className="h-3.5 w-3.5" />
            <span>Open Execution Flowchart</span>
            <ArrowUpRight className="h-3 w-3" />
          </Link>
        </div>
      </div>

      {/* Limitations */}
      {report.limitations.length > 0 && (
        <div className="rounded-[6px] border border-[#E5E3DC] bg-[#F6F5F0]/70 p-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[#525B65]">
            Analysis Limitations &amp; Scope Notes
          </h3>
          <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-[#525B65]">
            {report.limitations.map((lim, i) => (
              <li key={i} className="flex items-start gap-2">
                <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-[#707A84]" />
                <span>{lim}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/* =========================================================================
 * SECTION 2: REPOSITORY OVERVIEW (Definition List + Coverage Breakdown)
 * ========================================================================= */
export function RepositoryOverviewView({
  section,
  analysis,
  analysisId,
  onOpenEvidence,
}: {
  section?: ReportSectionData;
  analysis: AnalysisSummary;
  analysisId: string;
  onOpenEvidence: (analysisId: string, evidenceId: string) => void;
}) {
  const firstBlock = section?.blocks[0];
  const metricRows = firstBlock?.items ?? [];
  const total = Math.max(1, analysis.coverage?.totalFilesDiscovered ?? 0);
  const parsed = analysis.coverage?.filesParsed ?? 0;
  const skipped = analysis.coverage?.filesSkipped ?? 0;
  const failed = analysis.coverage?.filesFailed ?? 0;

  return (
    <div className="space-y-7">
      <SectionHeading
        number={2}
        title="Repository Overview"
        description="Verified repository identity, pinned commit reference, detected languages, and AST file coverage."
        source={section?.source ?? 'deterministic'}
      />

      {firstBlock && (
        <p className="max-w-3xl text-sm leading-[1.68] text-[#374151]">{firstBlock.text}</p>
      )}

      {/* Coverage Ratio Bar */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-[#14171A]">File Parsing Coverage</span>
          <span className="font-mono text-[#525B65]">
            {parsed} parsed ({Math.round((parsed / total) * 100)}%) · {skipped} skipped · {failed}{' '}
            failed
          </span>
        </div>
        <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[#ECEAE2]">
          <div
            className="bg-[#0F766E] transition-all"
            style={{ width: `${Math.min(100, (parsed / total) * 100)}%` }}
            title={`Parsed: ${parsed}`}
          />
          <div
            className="bg-[#CBD5E1] transition-all"
            style={{ width: `${Math.min(100, (skipped / total) * 100)}%` }}
            title={`Skipped: ${skipped}`}
          />
          <div
            className="bg-[#DC2626] transition-all"
            style={{ width: `${Math.min(100, (failed / total) * 100)}%` }}
            title={`Failed: ${failed}`}
          />
        </div>
      </div>

      {/* Clean Key-Value Specification Grid */}
      {metricRows.length > 0 && (
        <dl className="grid grid-cols-1 divide-y divide-[#ECEAE2] rounded-[6px] border border-[#E5E3DC] bg-white sm:grid-cols-2 sm:divide-y-0">
          {metricRows.map((row, idx) => (
            <div
              key={idx}
              className="flex flex-col gap-1 border-b border-[#ECEAE2] px-4 py-3 last:border-b-0 sm:odd:border-r"
            >
              <dt className="text-[11px] font-medium uppercase tracking-wider text-[#707A84]">
                {String(row.metric ?? '')}
              </dt>
              <dd className="break-all font-mono text-xs text-[#14171A]">
                {String(row.value ?? '—')}
              </dd>
            </div>
          ))}
        </dl>
      )}

      {/* Extra blocks if present */}
      {section?.blocks.slice(1).map((b, i) => (
        <ReportBlockRenderer
          key={i}
          block={b}
          analysisId={analysisId}
          onOpenEvidence={onOpenEvidence}
        />
      ))}
    </div>
  );
}

/* =========================================================================
 * SECTIONS 3–10: EDITORIAL & STRUCTURED TECHNICAL SECTIONS
 * ========================================================================= */
export function StandardReportSectionView({
  number,
  title,
  description,
  section,
  analysisId,
  report,
  onOpenEvidence,
}: {
  number: number;
  title: string;
  description: string;
  section?: ReportSectionData;
  analysisId: string;
  report: ReportPayload;
  onOpenEvidence: (analysisId: string, evidenceId: string) => void;
}) {
  const isArchitecture = section?.key === 'architecture';
  const isAiAssessment = section?.key === 'ai_engineering_assessment';

  const strengthsBlock = isAiAssessment
    ? section?.blocks.find((b) => b.heading?.toLowerCase().includes('strength'))
    : undefined;
  const weaknessesBlock = isAiAssessment
    ? section?.blocks.find((b) => b.heading?.toLowerCase().includes('weakness'))
    : undefined;
  const roadmapBlock = isAiAssessment
    ? section?.blocks.find((b) => b.heading?.toLowerCase().includes('roadmap'))
    : undefined;
  const otherBlocks = isAiAssessment
    ? (section?.blocks ?? []).filter(
        (b) => b !== strengthsBlock && b !== weaknessesBlock && b !== roadmapBlock,
      )
    : (section?.blocks ?? []);

  return (
    <div className="space-y-7">
      <SectionHeading
        number={number}
        title={title}
        description={description}
        source={section?.source}
        rightSlot={
          isArchitecture ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" size="sm" asChild>
                <Link to={`/a/${analysisId}/relations`}>
                  <Network className="h-3.5 w-3.5 text-[#0F766E]" />
                  <span>Relations Graph</span>
                </Link>
              </Button>
              <Button variant="secondary" size="sm" asChild>
                <Link to={`/a/${analysisId}/flow`}>
                  <GitBranch className="h-3.5 w-3.5 text-[#0F766E]" />
                  <span>Flowchart</span>
                </Link>
              </Button>
            </div>
          ) : undefined
        }
      />

      {/* AI Provider Provenance Banner for Section 10 */}
      {isAiAssessment && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] border border-[#E5E3DC] bg-[#F6F5F0]/70 px-4 py-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <Cpu className="h-4 w-4 text-[#0F766E]" />
            <span className="font-semibold text-[#14171A]">
              Provider:{' '}
              {report.aiProvider && report.aiProvider !== 'null' ? report.aiProvider : 'None'}
            </span>
            <span className="text-[#707A84]">·</span>
            <span className="font-mono text-[#525B65]">
              Model: {report.aiModel && report.aiModel !== 'none' ? report.aiModel : 'Not active'}
            </span>
            <span className="text-[#707A84]">·</span>
            <span className="font-mono uppercase text-[#0F766E]">Status: {report.aiStatus}</span>
          </div>
          {report.droppedAiClaims > 0 && (
            <span className="font-mono text-[11px] text-[#707A84]">
              {report.droppedAiClaims} unverified claim(s) filtered
            </span>
          )}
        </div>
      )}

      {!section || section.blocks.length === 0 ? (
        <div className="rounded-[6px] border border-[#E5E3DC] bg-white p-5 text-sm text-[#525B65]">
          No data was recorded for this section in this analysis run.
        </div>
      ) : (
        <div className="space-y-7">
          {otherBlocks.map((block, idx) => (
            <ReportBlockRenderer
              key={idx}
              block={block}
              analysisId={analysisId}
              onOpenEvidence={onOpenEvidence}
            />
          ))}

          {/* Side-by-Side Strengths & Weaknesses for Section 10 */}
          {(strengthsBlock || weaknessesBlock) && (
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
              {strengthsBlock && (
                <div className="rounded-[6px] border border-[#E5E3DC] bg-white p-4">
                  <div className="mb-3 flex items-center justify-between gap-2 border-b border-[#ECEAE2] pb-2">
                    <h3 className="text-sm font-semibold text-[#0F766E]">
                      Key Engineering Strengths
                    </h3>
                    <EvidenceOriginBadge label={strengthsBlock.label} />
                  </div>
                  <ul className="space-y-2.5 text-sm leading-relaxed text-[#374151]">
                    {(strengthsBlock.items ?? []).map((item, idx) => (
                      <li key={idx} className="flex items-start gap-2.5">
                        <span className="mt-1 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#F0FDFA] font-mono text-[10px] font-semibold text-[#0F766E]">
                          +
                        </span>
                        <span>{String(item.strength ?? '')}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {weaknessesBlock && (
                <div className="rounded-[6px] border border-[#E5E3DC] bg-white p-4">
                  <div className="mb-3 flex items-center justify-between gap-2 border-b border-[#ECEAE2] pb-2">
                    <h3 className="text-sm font-semibold text-[#B91C1C]">
                      Key Engineering Weaknesses
                    </h3>
                    <EvidenceOriginBadge label={weaknessesBlock.label} />
                  </div>
                  <ul className="space-y-2.5 text-sm leading-relaxed text-[#374151]">
                    {(weaknessesBlock.items ?? []).map((item, idx) => (
                      <li key={idx} className="flex items-start gap-2.5">
                        <span className="mt-1 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#FEF2F2] font-mono text-[10px] font-semibold text-[#B91C1C]">
                          !
                        </span>
                        <span>{String(item.weakness ?? '')}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* Numbered Engineering Roadmap for Section 10 */}
          {roadmapBlock && roadmapBlock.items && roadmapBlock.items.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-[#14171A]">
                    Prioritized Engineering Roadmap
                  </h3>
                  <EvidenceOriginBadge label={roadmapBlock.label} />
                </div>
                <EvidenceButtons
                  analysisId={analysisId}
                  evidenceIds={roadmapBlock.evidenceIds}
                  onOpenEvidence={onOpenEvidence}
                />
              </div>
              <ol className="divide-y divide-[#ECEAE2] rounded-[6px] border border-[#E5E3DC] bg-white">
                {roadmapBlock.items.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-3 px-4 py-3 text-sm text-[#1F2937]">
                    <span className="mt-0.5 shrink-0 rounded bg-[#F0FDFA] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#0F766E]">
                      {String(item.priority ?? `P${idx + 1}`)}
                    </span>
                    <span className="leading-relaxed">{String(item.action ?? '')}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* =========================================================================
 * SECTION 11: ENGINEERING IMPROVEMENTS
 * ========================================================================= */
export function EngineeringImprovementsSection({
  items,
  analysisId,
  isLoading,
  onOpenEvidence,
}: {
  items: ReportRecommendationItem[];
  analysisId: string;
  isLoading: boolean;
  onOpenEvidence: (analysisId: string, evidenceId: string) => void;
}) {
  const [sevFilter, setSevFilter] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(items[0]?.id ?? null);

  const filtered = useMemo(
    () => items.filter((item) => (!sevFilter ? true : item.severity === sevFilter)),
    [items, sevFilter],
  );

  return (
    <div className="space-y-6">
      <SectionHeading
        number={11}
        title="Engineering Improvements"
        description="Code, security, reliability, and architecture recommendations grounded in repository evidence."
        source="hybrid"
        rightSlot={
          <Button variant="secondary" size="sm" asChild>
            <Link to={`/a/${analysisId}/improvements`}>
              <Wrench className="h-3.5 w-3.5 text-[#0F766E]" />
              <span>Open Diff Workflow</span>
            </Link>
          </Button>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-[#525B65]">
          Showing <strong className="text-[#14171A]">{filtered.length}</strong> of {items.length}{' '}
          engineering recommendations
        </span>
        <select
          aria-label="Filter engineering improvements by priority severity"
          value={sevFilter}
          onChange={(e) => setSevFilter(e.target.value)}
          className="h-8 rounded-[6px] border border-[#D8D5CD] bg-white px-2.5 text-xs text-[#14171A]"
        >
          <option value="">All severities</option>
          <option value="critical">Critical</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>
      </div>

      {isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-[6px] border border-[#E5E3DC] bg-white p-5 text-sm text-[#525B65]">
          No engineering improvements match the current filter.
        </div>
      ) : (
        <div className="divide-y divide-[#ECEAE2] rounded-[6px] border border-[#E5E3DC] bg-white">
          {filtered.map((item) => {
            const isOpen = expandedId === item.id;
            const complexityClass =
              COMPLEXITY_BADGE[item.complexity ?? 'medium'] ?? COMPLEXITY_BADGE.medium!;
            return (
              <article key={item.id} className="p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-[#F6F5F0] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#14171A]">
                        P{item.priorityRank}
                      </span>
                      <SeverityBadge severity={item.severity} />
                      <span
                        className={`rounded-[4px] border px-1.5 py-0.5 font-mono text-[10px] uppercase ${complexityClass}`}
                      >
                        Effort: {item.complexity ?? 'medium'}
                      </span>
                      <span className="rounded-[4px] border border-[#E5E3DC] bg-[#FAF9F6] px-1.5 py-0.5 font-mono text-[10px] uppercase text-[#525B65]">
                        {item.category}
                      </span>
                      <span
                        className={`rounded-[4px] border px-1.5 py-0.5 font-mono text-[10px] uppercase ${
                          item.source === 'deterministic'
                            ? 'border-[#E5E3DC] bg-[#F6F5F0] text-[#525B65]'
                            : 'border-[#DDD6FE] bg-[#F5F3FF] text-[#5B21B6]'
                        }`}
                      >
                        {(item.source ?? 'deterministic').replace(/_/g, ' ')}
                      </span>
                    </div>
                    <h3 className="text-sm font-semibold text-[#14171A]">{item.title}</h3>
                    <p className="text-xs leading-relaxed text-[#525B65]">
                      {item.problemIdentified || item.explanation}
                    </p>
                  </div>

                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setExpandedId(isOpen ? null : item.id)}
                    aria-expanded={isOpen}
                  >
                    {isOpen ? (
                      <>
                        <ChevronUp className="h-3.5 w-3.5" />
                        <span>Less</span>
                      </>
                    ) : (
                      <>
                        <ChevronDown className="h-3.5 w-3.5" />
                        <span>Guidance</span>
                      </>
                    )}
                  </Button>
                </div>

                {isOpen && (
                  <div className="mt-4 grid grid-cols-1 gap-4 border-t border-[#ECEAE2] pt-4 text-xs md:grid-cols-2">
                    <div className="space-y-2.5">
                      {item.whyItMatters && (
                        <div>
                          <div className="font-semibold text-[#14171A]">Why It Matters</div>
                          <p className="mt-0.5 leading-relaxed text-[#374151]">
                            {item.whyItMatters}
                          </p>
                        </div>
                      )}
                      <div>
                        <div className="font-semibold text-[#14171A]">
                          Expected Technical Benefit
                        </div>
                        <p className="mt-0.5 leading-relaxed text-[#374151]">
                          {item.expectedBenefit}
                        </p>
                      </div>
                      {item.affectedFiles.length > 0 && (
                        <div>
                          <div className="font-semibold text-[#14171A]">Affected Files</div>
                          <div className="mt-1 flex flex-wrap gap-1.5">
                            {item.affectedFiles.slice(0, 8).map((fp) => (
                              <code
                                key={fp}
                                className="rounded border border-[#E5E3DC] bg-[#FAF9F6] px-1.5 py-0.5 font-mono text-[11px] text-[#374151]"
                              >
                                {fp}
                              </code>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="space-y-2.5">
                      {item.suggestedSolution && (
                        <div>
                          <div className="font-semibold text-[#14171A]">Suggested Solution</div>
                          <p className="mt-0.5 leading-relaxed text-[#374151]">
                            {item.suggestedSolution}
                          </p>
                        </div>
                      )}
                      <div>
                        <div className="font-semibold text-[#14171A]">Implementation Approach</div>
                        <p className="mt-0.5 leading-relaxed text-[#374151]">
                          {item.implementationApproach}
                        </p>
                      </div>
                      <div>
                        <div className="font-semibold text-[#14171A]">Verification Approach</div>
                        <p className="mt-0.5 leading-relaxed text-[#374151]">
                          {item.verificationApproach}
                        </p>
                      </div>
                    </div>

                    {item.evidenceIds.length > 0 && (
                      <div className="md:col-span-2">
                        <EvidenceButtons
                          analysisId={analysisId}
                          evidenceIds={item.evidenceIds}
                          onOpenEvidence={onOpenEvidence}
                        />
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* =========================================================================
 * SECTION 12: PRODUCT FEATURE IMPROVEMENTS
 * ========================================================================= */
export function ProductFeaturesSection({
  items,
  analysisId,
  aiStatus,
  isLoading,
  onOpenEvidence,
}: {
  items: ReportRecommendationItem[];
  analysisId: string;
  aiStatus: ReportPayload['aiStatus'];
  isLoading: boolean;
  onOpenEvidence: (analysisId: string, evidenceId: string) => void;
}) {
  return (
    <div className="space-y-6">
      <SectionHeading
        number={12}
        title="Product Feature Improvements"
        description="Repository-specific new product capabilities proposed from actual project purpose, workflows, and modules. Distinct from existing features."
        source={items.length > 0 ? 'ai_over_verified_facts' : 'deterministic'}
        rightSlot={
          <Button variant="secondary" size="sm" asChild>
            <Link to={`/a/${analysisId}/improvements?tab=product`}>
              <Sparkles className="h-3.5 w-3.5 text-[#0F766E]" />
              <span>View in Improvements</span>
            </Link>
          </Button>
        }
      />

      {isLoading ? (
        <div className="space-y-4">
          <Skeleton className="h-36 w-full" />
          <Skeleton className="h-36 w-full" />
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-[6px] border border-[#E5E3DC] bg-white p-5 text-sm text-[#525B65]">
          {aiStatus === 'unavailable' ? (
            <>
              <p className="font-semibold text-[#14171A]">
                AI provider is required for product feature recommendations
              </p>
              <p className="mt-1 text-xs leading-relaxed text-[#525B65]">
                CodeAtlas does not fabricate generic feature ideas when AI analysis is unavailable.
                Configure Gemini (production) or Ollama/Qwen (local development) and re-run this
                analysis to generate repository-specific product feature proposals.
              </p>
            </>
          ) : (
            'No product feature recommendations were validated for this repository.'
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5">
          {items.map((item) => {
            const pd = item.productDetails;
            const complexityClass =
              COMPLEXITY_BADGE[pd?.complexity ?? item.complexity ?? 'medium'] ??
              COMPLEXITY_BADGE.medium!;
            return (
              <article
                key={item.id}
                className="rounded-[8px] border border-[#E5E3DC] bg-white p-5 shadow-[0_1px_2px_rgba(17,24,39,0.02)]"
              >
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#ECEAE2] pb-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 rounded-[4px] border border-[#99F6E4] bg-[#F0FDFA] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#0F766E]">
                        <Sparkles className="h-3 w-3" />
                        Proposed New Feature
                      </span>
                      <span
                        className={`rounded-[4px] border px-1.5 py-0.5 font-mono text-[10px] uppercase ${complexityClass}`}
                      >
                        Complexity: {pd?.complexity ?? item.complexity ?? 'medium'}
                      </span>
                      <span className="rounded-[4px] border border-[#E5E3DC] bg-[#F6F5F0] px-1.5 py-0.5 font-mono text-[10px] uppercase text-[#525B65]">
                        Priority: {pd?.priority ?? item.severity}
                      </span>
                    </div>
                    <h3 className="text-base font-semibold text-[#14171A]">
                      {pd?.featureName || item.title}
                    </h3>
                  </div>
                  <EvidenceButtons
                    analysisId={analysisId}
                    evidenceIds={item.evidenceIds}
                    onOpenEvidence={onOpenEvidence}
                  />
                </div>

                <div className="mt-4 grid grid-cols-1 gap-4 text-xs md:grid-cols-2">
                  <div className="space-y-3">
                    <div>
                      <div className="font-semibold text-[#14171A]">Problem Solved</div>
                      <p className="mt-0.5 leading-relaxed text-[#374151]">
                        {pd?.problemSolved || item.problemIdentified || item.explanation}
                      </p>
                    </div>
                    {pd?.relevanceToProject && (
                      <div>
                        <div className="font-semibold text-[#14171A]">
                          Relevance to This Project
                        </div>
                        <p className="mt-0.5 leading-relaxed text-[#374151]">
                          {pd.relevanceToProject}
                        </p>
                      </div>
                    )}
                    <div>
                      <div className="font-semibold text-[#14171A]">Proposed Functionality</div>
                      <p className="mt-0.5 leading-relaxed text-[#374151]">
                        {pd?.proposedFunctionality || item.suggestedSolution || item.explanation}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-3">
                    {pd?.intendedUsers && (
                      <div>
                        <div className="font-semibold text-[#14171A]">Intended Users</div>
                        <p className="mt-0.5 leading-relaxed text-[#374151]">{pd.intendedUsers}</p>
                      </div>
                    )}
                    <div>
                      <div className="font-semibold text-[#14171A]">Expected User Value</div>
                      <p className="mt-0.5 leading-relaxed text-[#374151]">
                        {pd?.expectedBenefit || item.expectedBenefit}
                      </p>
                    </div>
                    <div>
                      <div className="font-semibold text-[#14171A]">Implementation Approach</div>
                      <p className="mt-0.5 leading-relaxed text-[#374151]">
                        {pd?.implementationApproach || item.implementationApproach}
                      </p>
                    </div>
                  </div>
                </div>

                {(pd?.backendChanges ||
                  pd?.frontendChanges ||
                  pd?.databaseChanges ||
                  pd?.externalIntegrations) && (
                  <div className="mt-4 grid grid-cols-1 gap-3 rounded-[6px] border border-[#ECEAE2] bg-[#FAF9F6] p-3.5 text-xs sm:grid-cols-2">
                    {pd?.backendChanges && (
                      <div>
                        <span className="font-semibold text-[#14171A]">Backend: </span>
                        <span className="text-[#374151]">{pd.backendChanges}</span>
                      </div>
                    )}
                    {pd?.frontendChanges && (
                      <div>
                        <span className="font-semibold text-[#14171A]">Frontend: </span>
                        <span className="text-[#374151]">{pd.frontendChanges}</span>
                      </div>
                    )}
                    {pd?.databaseChanges && (
                      <div>
                        <span className="font-semibold text-[#14171A]">Database: </span>
                        <span className="text-[#374151]">{pd.databaseChanges}</span>
                      </div>
                    )}
                    {pd?.externalIntegrations && (
                      <div>
                        <span className="font-semibold text-[#14171A]">Integrations: </span>
                        <span className="text-[#374151]">{pd.externalIntegrations}</span>
                      </div>
                    )}
                  </div>
                )}

                {((pd?.relatedExistingModules && pd.relatedExistingModules.length > 0) ||
                  item.affectedFiles.length > 0) && (
                  <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="font-semibold text-[#525B65]">Related modules:</span>
                    {(pd?.relatedExistingModules ?? item.affectedFiles).slice(0, 6).map((mod) => (
                      <code
                        key={mod}
                        className="rounded border border-[#E5E3DC] bg-[#FAF9F6] px-1.5 py-0.5 font-mono text-[#374151]"
                      >
                        {mod}
                      </code>
                    ))}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* =========================================================================
 * SECTION 13: FINDINGS AND EVIDENCE
 * ========================================================================= */
export function FindingsAndEvidenceSection({
  findings,
  analysisId,
  rulesRun,
  focusedFinding,
  onOpenEvidence,
}: {
  findings: ReportFinding[];
  analysisId: string;
  rulesRun: number;
  focusedFinding: string | null;
  onOpenEvidence: (analysisId: string, evidenceId: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [severity, setSeverity] = useState('');
  const [method, setMethod] = useState('');
  const [expandedMap, setExpandedMap] = useState<Record<string, boolean>>(() =>
    focusedFinding ? { [focusedFinding]: true } : {},
  );

  const filtered = useMemo(() => {
    return findings.filter((f) => {
      if (severity && f.severity !== severity) return false;
      if (method && (f.analysisMethod ?? 'deterministic_rule') !== method) return false;
      if (query.trim()) {
        const q = query.toLowerCase();
        return (
          f.title.toLowerCase().includes(q) ||
          f.description.toLowerCase().includes(q) ||
          f.ruleId.toLowerCase().includes(q) ||
          f.affectedFiles.some((fp) => fp.toLowerCase().includes(q))
        );
      }
      return true;
    });
  }, [findings, severity, method, query]);

  const allExpanded =
    filtered.length > 0 &&
    filtered.every((f) => Boolean(expandedMap[f.id] || focusedFinding === f.id));

  const toggleAll = () => {
    if (allExpanded) {
      setExpandedMap({});
    } else {
      const next: Record<string, boolean> = {};
      for (const f of filtered) next[f.id] = true;
      setExpandedMap(next);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeading
        number={13}
        title="Findings and Evidence"
        description="Complete register of deterministic rule findings and AI-interpreted observations with expandable inline source code evidence."
        source="hybrid"
        rightSlot={
          filtered.length > 0 ? (
            <Button variant="secondary" size="sm" onClick={toggleAll}>
              {allExpanded ? 'Collapse all' : 'Expand all'}
            </Button>
          ) : undefined
        }
      />

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-2 rounded-[6px] border border-[#E5E3DC] bg-white p-3">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#707A84]" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by rule ID, file path, or keyword…"
            aria-label="Search findings"
            className="h-8 pl-8 text-xs"
          />
        </div>
        <select
          aria-label="Filter findings by severity"
          value={severity}
          onChange={(e) => setSeverity(e.target.value)}
          className="h-8 rounded-[6px] border border-[#D8D5CD] bg-white px-2.5 text-xs text-[#14171A]"
        >
          <option value="">All severities ({findings.length})</option>
          <option value="critical">Critical</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>
        <select
          aria-label="Filter findings by analysis method"
          value={method}
          onChange={(e) => setMethod(e.target.value)}
          className="h-8 rounded-[6px] border border-[#D8D5CD] bg-white px-2.5 text-xs text-[#14171A]"
        >
          <option value="">All methods</option>
          <option value="deterministic_rule">Deterministic rule</option>
          <option value="ai_interpreted">AI-interpreted</option>
          <option value="unverified_hypothesis">Unverified hypothesis</option>
        </select>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-[6px] border border-[#E5E3DC] bg-white p-5 text-sm text-[#525B65]">
          {findings.length === 0
            ? `No findings triggered from the ${rulesRun} deterministic rules that ran. Absence of static findings does not guarantee absence of defects.`
            : 'No findings match your current search or filters.'}
        </div>
      ) : (
        <div className="divide-y divide-[#ECEAE2] rounded-[6px] border border-[#E5E3DC] bg-white">
          {filtered.map((f) => {
            const isExpanded = Boolean(expandedMap[f.id] || focusedFinding === f.id);
            const methodMeta =
              METHOD_LABELS[f.analysisMethod ?? 'deterministic_rule'] ??
              METHOD_LABELS.deterministic_rule!;

            return (
              <article
                key={f.id}
                className={`p-4 sm:p-5 ${focusedFinding === f.id ? 'bg-[#F0FDFA]/60' : ''}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <SeverityBadge severity={f.severity} />
                      <span className="font-mono text-xs font-medium text-[#525B65]">
                        {f.ruleId}
                      </span>
                      <span
                        className={`rounded-[4px] border px-1.5 py-0.5 text-[10px] font-medium ${methodMeta.style}`}
                      >
                        {methodMeta.label}
                      </span>
                      <span className="rounded-[4px] border border-[#E5E3DC] bg-[#FAF9F6] px-1.5 py-0.5 font-mono text-[10px] uppercase text-[#525B65]">
                        Confidence: {f.confidence ?? (f.status === 'confirmed' ? 'high' : 'medium')}
                      </span>
                    </div>
                    <h3 className="text-sm font-semibold text-[#14171A]">{f.title}</h3>
                    <p className="text-xs leading-relaxed text-[#525B65]">{f.description}</p>
                  </div>

                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setExpandedMap((prev) => ({ ...prev, [f.id]: !isExpanded }))}
                    aria-expanded={isExpanded}
                  >
                    {isExpanded ? (
                      <>
                        <ChevronUp className="h-3.5 w-3.5" />
                        <span>Hide evidence</span>
                      </>
                    ) : (
                      <>
                        <ChevronDown className="h-3.5 w-3.5" />
                        <span>Inspect evidence</span>
                      </>
                    )}
                  </Button>
                </div>

                {isExpanded && (
                  <div className="mt-4 space-y-3 border-t border-[#ECEAE2] pt-3.5">
                    <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                      {f.affectedFiles.length > 0 && (
                        <div>
                          <span className="font-semibold text-[#14171A]">Affected files: </span>
                          <span className="break-all font-mono text-[#525B65]">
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

                    {f.evidenceIds[0] && (
                      <InlineEvidenceCodeBlock
                        analysisId={analysisId}
                        evidenceId={f.evidenceIds[0]}
                        onOpenModal={onOpenEvidence}
                      />
                    )}

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {f.evidenceIds.map((evId) => (
                        <Button
                          key={evId}
                          variant="secondary"
                          size="sm"
                          onClick={() => onOpenEvidence(analysisId, evId)}
                        >
                          <Eye className="h-3.5 w-3.5 text-[#0F766E]" />
                          <span>Evidence {evId}</span>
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
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* =========================================================================
 * SECTION 14: CHARTS AND METRICS
 * ========================================================================= */
export function ChartsAndMetricsSection({ report }: { report: ReportPayload }) {
  const { findingsBySeverity, languageDistribution, findingsByCategory, topComplexFunctions } =
    report.charts;

  return (
    <div className="space-y-8">
      <SectionHeading
        number={14}
        title="Charts and Metrics"
        description="Visual distribution of static and AI-interpreted findings, repository languages, and cyclomatic complexity hotspots."
        source="deterministic"
      />

      {/* Chart 1 & 2 */}
      <div className="grid grid-cols-1 gap-8 xl:grid-cols-2">
        <div className="space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-[#14171A]">Findings by Severity</h3>
            <p className="text-xs text-[#707A84]">
              Count of deterministic and validated AI findings grouped by severity level.
            </p>
          </div>
          <div className="h-56 w-full rounded-[6px] border border-[#E5E3DC] bg-white p-3">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={findingsBySeverity}>
                <CartesianGrid stroke="#ECEAE2" strokeDasharray="3 3" />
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
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="count" name="Findings" radius={[3, 3, 0, 0]}>
                  {findingsBySeverity.map((entry) => (
                    <Cell key={entry.severity} fill={SEV_COLORS[entry.severity] ?? '#0F766E'} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="flex flex-wrap gap-3 text-xs text-[#525B65]">
            {findingsBySeverity.map((r) => (
              <span key={r.severity} className="inline-flex items-center gap-1.5 font-mono">
                <span
                  className="h-2.5 w-2.5 rounded-sm"
                  style={{ backgroundColor: SEV_COLORS[r.severity] ?? '#0F766E' }}
                />
                <span className="uppercase">{r.severity}:</span>
                <strong className="text-[#14171A]">{r.count}</strong>
              </span>
            ))}
          </div>
        </div>

        <div className="space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-[#14171A]">Language Distribution</h3>
            <p className="text-xs text-[#707A84]">
              Discovered source files grouped by detected programming language.
            </p>
          </div>
          <div className="h-56 w-full rounded-[6px] border border-[#E5E3DC] bg-white p-3">
            {languageDistribution.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={languageDistribution}>
                  <CartesianGrid stroke="#ECEAE2" strokeDasharray="3 3" />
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
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="files" name="Source files" fill="#0F766E" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full items-center justify-center text-xs text-[#707A84]">
                No supported source languages detected.
              </div>
            )}
          </div>
          {languageDistribution.length > 0 && (
            <div className="flex flex-wrap gap-3 text-xs text-[#525B65]">
              {languageDistribution.map((r) => (
                <span key={r.language} className="font-mono">
                  {r.language}: <strong className="text-[#14171A]">{r.files}</strong>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Chart 3: Findings by Category */}
      {findingsByCategory.length > 0 && (
        <div className="space-y-3 border-t border-[#ECEAE2] pt-6">
          <div>
            <h3 className="text-sm font-semibold text-[#14171A]">Findings by Category</h3>
            <p className="text-xs text-[#707A84]">
              Breakdown of engineering findings across security, maintainability, reliability, and
              other categories.
            </p>
          </div>
          <div className="h-56 w-full rounded-[6px] border border-[#E5E3DC] bg-white p-3">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={findingsByCategory}>
                <CartesianGrid stroke="#ECEAE2" strokeDasharray="3 3" />
                <XAxis dataKey="category" stroke="#525B65" fontSize={11} />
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
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="count" name="Findings" fill="#334155" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Chart 4: Top Complex Functions */}
      {topComplexFunctions.length > 0 && (
        <div className="space-y-3 border-t border-[#ECEAE2] pt-6">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-[#0F766E]" />
            <div>
              <h3 className="text-sm font-semibold text-[#14171A]">
                Top Cyclomatic Complexity Hotspots
              </h3>
              <p className="text-xs text-[#707A84]">
                Functions and methods ranked by static AST cyclomatic complexity.
              </p>
            </div>
          </div>
          <StructuredTable
            items={topComplexFunctions.map((fn) => ({
              symbol: fn.name,
              location: `${fn.path}:${fn.line}`,
              complexity: fn.complexity,
            }))}
          />
        </div>
      )}
    </div>
  );
}

export type AiDisplayKind =
  'completed' | 'partial' | 'credentials_missing' | 'request_failed' | 'deterministic_only';

export function resolveAiDisplayState(input: {
  aiStatus: ReportPayload['aiStatus'];
  aiProvider?: string;
  aiModel?: string;
  aiErrors?: string[];
}): {
  kind: AiDisplayKind;
  shortLabel: string;
  subLabel: string;
  bannerHeading: string;
  bannerDetail: string;
  dotClass: string;
  bannerClass: string;
  iconClass: string;
} {
  const provider = (input.aiProvider ?? 'null').trim().toLowerCase();
  const model = input.aiModel && input.aiModel !== 'none' ? input.aiModel : '';
  const firstError = input.aiErrors?.[0] ?? '';

  if (input.aiStatus === 'available') {
    return {
      kind: 'completed',
      shortLabel: 'AI Completed',
      subLabel: provider !== 'null' ? `${provider}${model ? ` · ${model}` : ''}` : 'Verified AI',
      bannerHeading: '',
      bannerDetail: '',
      dotClass: 'bg-[#0F766E]',
      bannerClass: '',
      iconClass: '',
    };
  }

  if (input.aiStatus === 'partial') {
    return {
      kind: 'partial',
      shortLabel: 'AI Partial',
      subLabel: provider !== 'null' ? `${provider}${model ? ` · ${model}` : ''}` : 'Partial stages',
      bannerHeading: 'AI Analysis Partially Completed: ',
      bannerDetail:
        firstError ||
        'Some AI analysis stages succeeded while others failed. Completed AI sections and all deterministic findings are shown below.',
      dotClass: 'bg-[#D97706]',
      bannerClass: 'border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]',
      iconClass: 'text-[#B45309]',
    };
  }

  const isMissingCreds =
    /missing|not set|credentials|GEMINI_API_KEY is missing/i.test(firstError) &&
    provider !== 'null';

  if (isMissingCreds) {
    return {
      kind: 'credentials_missing',
      shortLabel: 'Credentials Missing',
      subLabel: `${provider} · key not set`,
      bannerHeading: 'Gemini Credentials Missing: ',
      bannerDetail: `${firstError} After updating environment variables, start a fresh repository analysis (saved reports are not retroactively modified).`,
      dotClass: 'bg-[#D97706]',
      bannerClass: 'border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]',
      iconClass: 'text-[#B45309]',
    };
  }

  if (provider !== 'null' && firstError) {
    return {
      kind: 'request_failed',
      shortLabel: 'AI Failed',
      subLabel: `${provider}${model ? ` · ${model}` : ''}`,
      bannerHeading: `AI Request Failed (${provider}${model ? ` / ${model}` : ''}): `,
      bannerDetail: `${firstError} Deterministic static analysis, graphs, and rule findings remain complete.`,
      dotClass: 'bg-[#DC2626]',
      bannerClass: 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]',
      iconClass: 'text-[#DC2626]',
    };
  }

  return {
    kind: 'deterministic_only',
    shortLabel: 'Deterministic Only',
    subLabel: 'Static analysis',
    bannerHeading: 'Deterministic-Only Analysis: ',
    bannerDetail:
      'No AI provider was active when this snapshot was generated. Static analysis, graphs, and deterministic findings are complete. Start a new repository analysis to run with Gemini once configured.',
    dotClass: 'bg-[#9CA3AF]',
    bannerClass: 'border-[#E5E3DC] bg-[#F6F5F0] text-[#525B65]',
    iconClass: 'text-[#525B65]',
  };
}

export function AiDiagnosticBanner({
  aiStatus,
  aiProvider,
  aiModel,
  aiErrors,
}: {
  aiStatus: ReportPayload['aiStatus'];
  aiProvider?: string;
  aiModel?: string;
  aiErrors?: string[];
}) {
  const view = resolveAiDisplayState({ aiStatus, aiProvider, aiModel, aiErrors });
  if (view.kind === 'completed') {
    return null;
  }

  return (
    <div
      role="status"
      className={`flex items-start gap-2.5 border-b px-4 py-2.5 text-xs sm:px-6 ${view.bannerClass}`}
    >
      <AlertTriangle className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${view.iconClass}`} />
      <div className="min-w-0">
        <span className="font-semibold">{view.bannerHeading}</span>
        <span>{view.bannerDetail}</span>
      </div>
    </div>
  );
}
