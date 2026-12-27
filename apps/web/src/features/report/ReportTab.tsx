import { useEffect, useMemo, useRef, useState } from 'react';
import { useOutletContext, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Download,
  GitBranch,
  GitCommitHorizontal,
  Info,
  List,
  X,
} from 'lucide-react';
import { apiRequest, ApiClientError } from '@/lib/api';
import { useWorkspaceStore } from '@/lib/store';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import type { AnalysisSummary } from '@/features/workspace/WorkspaceLayout';
import {
  REPORT_NAV_SECTIONS,
  type RecommendationsPayload,
  type ReportNavItem,
  type ReportPayload,
  type ReportSectionId,
} from './reportTypes';
import {
  AiDiagnosticBanner,
  ChartsAndMetricsSection,
  EngineeringImprovementsSection,
  ExecutiveSummaryView,
  FindingsAndEvidenceSection,
  ProductFeaturesSection,
  RepositoryOverviewView,
  resolveAiDisplayState,
  StandardReportSectionView,
} from './ReportSectionViews';

const SECTION_GROUPS: Array<ReportNavItem['group']> = [
  'Overview',
  'Architecture',
  'Quality & Risk',
  'Recommendations',
  'Evidence & Metrics',
];

function formatAnalysisDate(iso?: string): string {
  if (!iso) return 'Current session';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Current session';
  return d.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function isValidSectionId(val: string | null): val is ReportSectionId {
  return Boolean(val && REPORT_NAV_SECTIONS.some((s) => s.id === val));
}

export function ReportTab() {
  const { analysisId } = useParams<{ analysisId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const focusedFinding = searchParams.get('finding');
  const openEvidence = useWorkspaceStore((s) => s.openEvidence);
  const { analysis } = useOutletContext<{ analysis: AnalysisSummary }>();

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const contentScrollRef = useRef<HTMLDivElement>(null);

  const activeSection: ReportSectionId = useMemo(() => {
    if (focusedFinding) return 'findings_and_evidence';
    const param = searchParams.get('section');
    if (isValidSectionId(param)) return param;
    return 'executive_summary';
  }, [focusedFinding, searchParams]);

  // Close mobile drawer on Escape
  useEffect(() => {
    if (!mobileNavOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileNavOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileNavOpen]);

  const { data, isLoading, error } = useQuery({
    queryKey: ['report', analysisId],
    enabled: Boolean(analysisId),
    queryFn: () => apiRequest<ReportPayload>(`/analyses/${analysisId}/report`),
    retry: (count, err) => err instanceof ApiClientError && err.code === 'NOT_READY' && count < 10,
    retryDelay: 2500,
  });

  const { data: recData, isLoading: recLoading } = useQuery({
    queryKey: ['recommendations', analysisId],
    enabled: Boolean(analysisId),
    queryFn: () => apiRequest<RecommendationsPayload>(`/analyses/${analysisId}/recommendations`),
    retry: (count, err) => err instanceof ApiClientError && err.code === 'NOT_READY' && count < 6,
    retryDelay: 2500,
  });

  const engineeringItems = useMemo(
    () => (recData?.items ?? []).filter((item) => item.improvementType !== 'product_feature'),
    [recData?.items],
  );
  const productItems = useMemo(
    () => (recData?.items ?? []).filter((item) => item.improvementType === 'product_feature'),
    [recData?.items],
  );

  const selectSection = (next: ReportSectionId) => {
    setMobileNavOpen(false);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('section', next);
    if (next !== 'findings_and_evidence') {
      nextParams.delete('finding');
    }
    setSearchParams(nextParams, { replace: true });
    if (contentScrollRef.current) {
      contentScrollRef.current.scrollTo({ top: 0, behavior: 'auto' });
    } else if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  };

  const activeIdx = REPORT_NAV_SECTIONS.findIndex((s) => s.id === activeSection);
  const activeMeta = REPORT_NAV_SECTIONS[activeIdx] ?? REPORT_NAV_SECTIONS[0]!;
  const prevSection = activeIdx > 0 ? REPORT_NAV_SECTIONS[activeIdx - 1] : null;
  const nextSection =
    activeIdx >= 0 && activeIdx < REPORT_NAV_SECTIONS.length - 1
      ? REPORT_NAV_SECTIONS[activeIdx + 1]
      : null;

  const badgeCountFor = (id: ReportSectionId): number | null => {
    if (id === 'engineering_improvements') return engineeringItems.length;
    if (id === 'product_feature_improvements') return productItems.length;
    if (id === 'findings_and_evidence') return data?.findings.length ?? 0;
    return null;
  };

  if (isLoading) {
    return (
      <div className="space-y-4 p-4 sm:p-6">
        <Skeleton className="h-16 w-full" />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[270px_minmax(0,1fr)]">
          <Skeleton className="hidden h-96 w-full lg:block" />
          <div className="space-y-4">
            <Skeleton className="h-10 w-64" />
            <Skeleton className="h-44 w-full" />
            <Skeleton className="h-44 w-full" />
          </div>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="p-4 sm:p-6">
        <div className="rounded-[8px] border border-[#E5E3DC] bg-white p-6 text-sm text-[#525B65]">
          {error instanceof ApiClientError && error.code === 'NOT_READY'
            ? 'The engineering report is still being assembled. It will appear automatically once static rules and hybrid AI validation complete.'
            : 'Report data is not available for this analysis.'}
        </div>
      </div>
    );
  }

  const sectionByKey = new Map(data.sections.map((s) => [s.key, s]));

  const renderNavigationList = () => (
    <nav aria-label="Report sections" className="space-y-5">
      {SECTION_GROUPS.map((group) => {
        const items = REPORT_NAV_SECTIONS.filter((s) => s.group === group);
        return (
          <div key={group} className="space-y-1">
            <div className="px-2.5 text-[10.5px] font-semibold uppercase tracking-wider text-[#707A84]">
              {group}
            </div>
            <div className="space-y-0.5">
              {items.map((item) => {
                const isSelected = item.id === activeSection;
                const count = badgeCountFor(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => selectSection(item.id)}
                    aria-current={isSelected ? 'page' : undefined}
                    className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-[6px] px-2.5 py-2 text-left text-xs transition-colors ${
                      isSelected
                        ? 'bg-[#F0FDFA] font-semibold text-[#0F766E] ring-1 ring-inset ring-[#99F6E4]'
                        : 'text-[#525B65] hover:bg-[#F3F2EC] hover:text-[#14171A]'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className={`w-4 shrink-0 font-mono text-[10.5px] ${
                          isSelected ? 'text-[#0F766E]' : 'text-[#8C95A0]'
                        }`}
                      >
                        {String(item.number).padStart(2, '0')}
                      </span>
                      <span className="truncate">{item.label}</span>
                    </span>
                    {count !== null && (
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] ${
                          isSelected ? 'bg-white text-[#0F766E]' : 'bg-[#F3F2EC] text-[#525B65]'
                        }`}
                      >
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </nav>
  );

  const renderActiveSection = () => {
    switch (activeSection) {
      case 'executive_summary':
        return (
          <ExecutiveSummaryView
            report={data}
            analysis={analysis}
            analysisId={analysisId!}
            engineeringCount={engineeringItems.length}
            productCount={productItems.length}
            onSelectSection={selectSection}
            onOpenEvidence={openEvidence}
          />
        );
      case 'repository_overview':
        return (
          <RepositoryOverviewView
            section={sectionByKey.get('repository_overview')}
            analysis={analysis}
            analysisId={analysisId!}
            onOpenEvidence={openEvidence}
          />
        );
      case 'engineering_improvements':
        return (
          <EngineeringImprovementsSection
            items={engineeringItems}
            analysisId={analysisId!}
            isLoading={recLoading}
            onOpenEvidence={openEvidence}
          />
        );
      case 'product_feature_improvements':
        return (
          <ProductFeaturesSection
            items={productItems}
            analysisId={analysisId!}
            aiStatus={data.aiStatus}
            isLoading={recLoading}
            onOpenEvidence={openEvidence}
          />
        );
      case 'findings_and_evidence':
        return (
          <FindingsAndEvidenceSection
            findings={data.findings}
            analysisId={analysisId!}
            rulesRun={analysis.coverage?.rulesRun ?? 16}
            focusedFinding={focusedFinding}
            onOpenEvidence={openEvidence}
          />
        );
      case 'charts_and_metrics':
        return <ChartsAndMetricsSection report={data} />;
      default:
        return (
          <StandardReportSectionView
            number={activeMeta.number}
            title={activeMeta.label}
            description={activeMeta.shortDescription}
            section={sectionByKey.get(activeSection)}
            analysisId={analysisId!}
            report={data}
            onOpenEvidence={openEvidence}
          />
        );
    }
  };

  return (
    <div className="flex min-w-0 flex-1 flex-col lg:min-h-0 lg:overflow-hidden">
      {/* Compact Report Header & Analysis Status Strip (stays accessible above scroll panes) */}
      <div className="shrink-0 border-b border-[#E5E3DC] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h1 className="truncate text-base font-semibold tracking-[-0.015em] text-[#14171A] sm:text-lg">
                {analysis.repository?.fullName ?? 'Repository Report'}
              </h1>
              <span className="inline-flex items-center gap-1 rounded-[4px] border border-[#E5E3DC] bg-[#FAF9F6] px-2 py-0.5 font-mono text-[11px] text-[#525B65]">
                <GitBranch className="h-3 w-3 text-[#707A84]" />
                {analysis.repository?.defaultBranch ?? 'main'}
              </span>
              <span className="inline-flex items-center gap-1 rounded-[4px] border border-[#E5E3DC] bg-[#FAF9F6] px-2 py-0.5 font-mono text-[11px] text-[#525B65]">
                <GitCommitHorizontal className="h-3 w-3 text-[#707A84]" />
                {analysis.commitSha.slice(0, 10)}
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] text-[#707A84]">
                <Calendar className="h-3 w-3" />
                {formatAnalysisDate(analysis.createdAt)}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-[#525B65]">
              {(() => {
                const aiView = resolveAiDisplayState({
                  aiStatus: data.aiStatus,
                  aiProvider: data.aiProvider,
                  aiModel: data.aiModel,
                  aiErrors: data.aiErrors,
                });
                return (
                  <span className="inline-flex items-center gap-1.5 font-mono text-[11px]">
                    <span className={`inline-block h-2 w-2 rounded-full ${aiView.dotClass}`} />
                    <Cpu className="h-3 w-3 text-[#0F766E]" />
                    <span className="font-semibold uppercase text-[#14171A]">
                      {aiView.shortLabel}
                    </span>
                    <span className="text-[#525B65]">({aiView.subLabel})</span>
                  </span>
                );
              })()}
              <span className="text-[#D4D1C7]">|</span>
              <span className="font-mono text-[11px]">
                {analysis.coverage?.filesParsed ?? 0} parsed ·{' '}
                {analysis.coverage?.filesSkipped ?? 0} skipped ·{' '}
                {analysis.coverage?.filesFailed ?? 0} failed
              </span>
              <span className="hidden text-[#D4D1C7] md:inline">|</span>
              <span className="hidden items-center gap-1 text-[11px] text-[#707A84] md:inline-flex">
                <Info className="h-3 w-3 text-[#0F766E]" />
                Static analysis only — tests were not executed
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <Button variant="primary" size="sm" asChild>
              <a href={`/api/v1/analyses/${analysisId}/report.pdf`} download>
                <Download className="h-3.5 w-3.5" />
                <span>Download PDF</span>
              </a>
            </Button>
          </div>
        </div>

        <AiDiagnosticBanner
          aiStatus={data.aiStatus}
          aiProvider={data.aiProvider}
          aiModel={data.aiModel}
          aiErrors={data.aiErrors}
        />

        {/* Mobile / Tablet Section Selector Bar (< lg) */}
        <div className="flex items-center justify-between gap-2 border-t border-[#ECEAE2] bg-[#FAF9F6] px-4 py-2 lg:hidden">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setMobileNavOpen(true)}
            aria-expanded={mobileNavOpen}
            aria-controls="mobile-report-drawer"
          >
            <List className="h-3.5 w-3.5 text-[#0F766E]" />
            <span>Sections</span>
          </Button>
          <select
            aria-label="Select report section"
            value={activeSection}
            onChange={(e) => selectSection(e.target.value as ReportSectionId)}
            className="h-8 min-w-0 flex-1 rounded-[6px] border border-[#D8D5CD] bg-white px-2 text-xs font-medium text-[#14171A]"
          >
            {REPORT_NAV_SECTIONS.map((s) => (
              <option key={s.id} value={s.id}>
                {String(s.number).padStart(2, '0')}. {s.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Independent Scrolling Split Workspace */}
      <div className="flex min-w-0 flex-1 lg:min-h-0 lg:overflow-hidden">
        {/* Desktop Independent Scrolling Left Sidebar */}
        <aside
          aria-label="Report navigation panel"
          className="hidden lg:flex lg:w-72 lg:shrink-0 lg:flex-col lg:border-r lg:border-[#E5E3DC] lg:bg-white"
        >
          <div className="shrink-0 border-b border-[#ECEAE2] px-4 py-3">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-mono font-semibold uppercase tracking-wider text-[#525B65]">
                Report Navigation
              </span>
              <span className="font-mono text-[#0F766E]">
                {activeMeta.number} / {REPORT_NAV_SECTIONS.length}
              </span>
            </div>
            <div
              className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#ECEAE2]"
              role="progressbar"
              aria-valuenow={activeMeta.number}
              aria-valuemin={1}
              aria-valuemax={REPORT_NAV_SECTIONS.length}
              aria-label="Report section progress"
            >
              <div
                className="h-full bg-[#0F766E] transition-all duration-200"
                style={{ width: `${(activeMeta.number / REPORT_NAV_SECTIONS.length) * 100}%` }}
              />
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4">{renderNavigationList()}</div>
        </aside>

        {/* Central Independent Scrolling Section Content Area */}
        <div
          ref={contentScrollRef}
          data-testid="report-content-pane"
          className="min-w-0 flex-1 bg-[#FAF9F6] lg:min-h-0 lg:overflow-y-auto"
        >
          <div className="mx-auto max-w-4xl px-4 py-6 sm:px-8 sm:py-8">
            <section aria-label={activeMeta.label}>{renderActiveSection()}</section>

            {/* Section Footer Pagination */}
            <footer className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-[#E5E3DC] pt-5">
              <div>
                {prevSection && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => selectSection(prevSection.id)}
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    <span>
                      {String(prevSection.number).padStart(2, '0')}. {prevSection.label}
                    </span>
                  </Button>
                )}
              </div>
              <span className="font-mono text-[11px] text-[#707A84]">
                Section {activeMeta.number} of {REPORT_NAV_SECTIONS.length}
              </span>
              <div>
                {nextSection && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => selectSection(nextSection.id)}
                  >
                    <span>
                      {String(nextSection.number).padStart(2, '0')}. {nextSection.label}
                    </span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
            </footer>
          </div>
        </div>
      </div>

      {/* Mobile / Tablet Collapsible Navigation Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-[#14171A]/35"
            aria-hidden="true"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside
            id="mobile-report-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Report sections drawer"
            className="relative z-10 flex h-full w-72 max-w-[85vw] flex-col border-r border-[#E5E3DC] bg-white shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[#ECEAE2] px-4 py-3">
              <span className="font-mono text-xs font-semibold uppercase tracking-wider text-[#14171A]">
                Report Sections ({REPORT_NAV_SECTIONS.length})
              </span>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close report sections drawer"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4">{renderNavigationList()}</div>
          </aside>
        </div>
      )}
    </div>
  );
}
