import type { Claim, Coverage } from '@codeatlas/shared';
import type { DetectionResult, ParseResult } from '@codeatlas/analyzer';
import type { BuiltGraph } from '@codeatlas/graph';
import type { FindingRecord } from '@codeatlas/rules';
import type { ExecutiveSummaryAiOutput, FinalAssessmentAiOutput } from '@codeatlas/ai';

export const MANDATORY_STATIC_DISCLAIMER =
  'Static analysis only. This is not a complete security audit. Tests were not executed.';

export interface ReportBlock {
  label: 'detected' | 'inferred' | 'ai_interpretation' | 'unknown';
  heading?: string;
  text: string;
  evidenceIds?: string[];
  items?: Array<Record<string, unknown>>;
}

export interface ReportSection {
  key:
    | 'executive_summary'
    | 'repository_overview'
    | 'architecture'
    | 'codebase'
    | 'security'
    | 'testing_reliability'
    | 'final_assessment';
  title: string;
  source: 'deterministic' | 'ai_over_verified_facts' | 'hybrid';
  blocks: ReportBlock[];
  evidenceIds: string[];
}

export interface ReportCharts {
  findingsBySeverity: Array<{ severity: string; count: number }>;
  findingsByCategory: Array<{ category: string; count: number }>;
  languageDistribution: Array<{ language: string; files: number }>;
  topComplexFunctions: Array<{ name: string; path: string; complexity: number; line: number }>;
}

export interface AssembledReport {
  sections: ReportSection[];
  charts: ReportCharts;
  aiStatus: 'available' | 'unavailable' | 'partial';
  droppedAiClaims: number;
  limitations: string[];
}

export function assembleReport(input: {
  repository: {
    fullName: string;
    description: string;
    url: string;
    defaultBranch: string;
  };
  commitSha: string;
  coverage: Coverage;
  detection: DetectionResult;
  directoryTree: string[];
  parseResults: ParseResult[];
  graph: BuiltGraph;
  findings: FindingRecord[];
  osvStatus: { performed: boolean; note?: string };
  aiSummary?: ExecutiveSummaryAiOutput | null;
  aiAssessment?: FinalAssessmentAiOutput | null;
  droppedAiClaims: number;
  aiStatus: 'available' | 'unavailable' | 'partial';
}): AssembledReport {
  const {
    repository,
    commitSha,
    coverage,
    detection,
    directoryTree,
    parseResults,
    graph,
    findings,
    osvStatus,
    aiSummary,
    aiAssessment,
    droppedAiClaims,
    aiStatus,
  } = input;

  const limitations: string[] = [
    MANDATORY_STATIC_DISCLAIMER,
    'Symbol-level analysis covers JavaScript, TypeScript, and Java only within supported patterns.',
    'Execution flows are statically inferred and are not runtime verified; unresolved dynamic calls are omitted.',
    'Advisory data covers only dependencies with exact determinable versions.',
    'AI explanations are labelled as AI interpretation and can be wrong even when references are verified.',
    `Results describe commit ${commitSha.slice(0, 12)} only.`,
  ];
  if (coverage.isPartialScope) {
    limitations.unshift(`Partial repository analysis scoped to "${coverage.scopePath}".`);
  }
  if (!osvStatus.performed) {
    limitations.push(osvStatus.note ?? 'Dependency advisory check was not performed.');
  }

  // Charts data (PRD 7.2)
  const sevCounts = { critical: 0, high: 0, medium: 0, low: 0 };
  const catCounts = new Map<string, number>();
  for (const f of findings) {
    sevCounts[f.severity]++;
    catCounts.set(f.category, (catCounts.get(f.category) ?? 0) + 1);
  }

  const allSymbols = parseResults.flatMap((r) => r.symbols);
  const topComplexFunctions = allSymbols
    .filter((s) => s.kind === 'function' || s.kind === 'method')
    .sort((a, b) => b.complexity - a.complexity)
    .slice(0, 10)
    .map((s) => ({
      name: s.qualifiedName,
      path: s.path,
      complexity: s.complexity,
      line: s.startLine,
    }));

  const charts: ReportCharts = {
    findingsBySeverity: [
      { severity: 'critical', count: sevCounts.critical },
      { severity: 'high', count: sevCounts.high },
      { severity: 'medium', count: sevCounts.medium },
      { severity: 'low', count: sevCounts.low },
    ],
    findingsByCategory: Array.from(catCounts.entries()).map(([category, count]) => ({
      category,
      count,
    })),
    languageDistribution: Object.entries(detection.languages).map(([language, files]) => ({
      language,
      files,
    })),
    topComplexFunctions,
  };

  // Important files ranked by fan-in, fan-out, and entry-point reachability
  const importantFiles = graph.nodes
    .filter((n) => n.nodeKind === 'file')
    .map((n) => ({
      path: n.path,
      fanIn: n.metrics.fanIn,
      fanOut: n.metrics.fanOut,
      entryReachable: Boolean(n.metrics.entryReachable),
      lineCount: n.metrics.lineCount ?? 0,
      score: n.metrics.fanIn * 3 + n.metrics.fanOut + (n.metrics.entryReachable ? 5 : 0),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 15);

  const claimToBlock = (c: Claim, heading?: string): ReportBlock => ({
    label: c.kind === 'unknown' ? 'unknown' : 'ai_interpretation',
    ...(heading ? { heading } : {}),
    text: c.text,
    evidenceIds: c.evidenceIds,
  });

  // Section 1: Executive Summary
  const execBlocks: ReportBlock[] = [
    {
      label: 'detected',
      heading: 'Analysis Scope & Disclaimer',
      text: `${MANDATORY_STATIC_DISCLAIMER} Parsed ${coverage.filesParsed} source file(s), skipped ${coverage.filesSkipped}, failed ${coverage.filesFailed}. Detected ${findings.length} finding(s) across ${coverage.rulesRun} deterministic rules.`,
    },
  ];
  if (aiSummary) {
    for (const c of aiSummary.purposeClaims) execBlocks.push(claimToBlock(c, 'Purpose'));
    for (const c of aiSummary.architectureClaims) execBlocks.push(claimToBlock(c, 'Architecture'));
    for (const c of aiSummary.strengthClaims) execBlocks.push(claimToBlock(c, 'Strengths'));
    for (const c of aiSummary.concernClaims) execBlocks.push(claimToBlock(c, 'Critical Concerns'));
    execBlocks.push(claimToBlock(aiSummary.overallAssessment, 'Overall Assessment'));
  } else {
    execBlocks.push({
      label: 'unknown',
      heading: 'AI Explanation Unavailable',
      text: 'AI explanation unavailable for this analysis. All deterministic metrics, graphs, flows, and rule findings below remain complete and evidence-backed.',
    });
  }

  // Section 2: Repository Overview
  const overviewBlocks: ReportBlock[] = [
    {
      label: 'detected',
      heading: 'Repository Metadata',
      text: `${repository.fullName} (${repository.url}) on branch ${repository.defaultBranch}, pinned to commit ${commitSha}. ${repository.description || 'No repository description provided.'}`,
      items: [
        { key: 'Languages', value: Object.keys(detection.languages).join(', ') || 'Not detected' },
        { key: 'Frameworks', value: detection.frameworks.join(', ') || 'Not detected' },
        { key: 'Package Managers', value: detection.packageManagers.join(', ') || 'Not detected' },
        { key: 'Test Frameworks', value: detection.testFrameworks.join(', ') || 'Not detected' },
        { key: 'Dependencies', value: String(detection.dependencies.length) },
        {
          key: 'Entry Points',
          value: detection.entryPointFiles.slice(0, 10).join(', ') || 'Not detected',
        },
      ],
    },
    {
      label: 'detected',
      heading: 'Directory Structure',
      text:
        directoryTree.length > 0
          ? `Discovered ${directoryTree.length} directories within analyzed scope.`
          : 'Not detected (flat repository structure).',
      items: directoryTree.slice(0, 40).map((d) => ({ directory: d })),
    },
  ];

  // Section 3: Architecture
  const routes = parseResults.flatMap((r) => r.routes);
  const models = parseResults.flatMap((r) => r.models);
  const middlewareFiles = parseResults
    .filter((r) => r.path.toLowerCase().includes('middleware'))
    .map((r) => r.path);
  const controllerFiles = parseResults
    .filter((r) => r.path.toLowerCase().includes('controller'))
    .map((r) => r.path);
  const serviceFiles = parseResults
    .filter((r) => r.path.toLowerCase().includes('service'))
    .map((r) => r.path);

  const archBlocks: ReportBlock[] = [
    {
      label: 'detected',
      heading: 'Architectural Layers',
      text: `Detected ${routes.length} route/UI route registration(s), ${models.length} data model(s)/repository(ies), ${controllerFiles.length} controller file(s), ${serviceFiles.length} service file(s), and ${middlewareFiles.length} middleware file(s).`,
      items: [
        {
          layer: 'Frontend',
          detected:
            detection.frameworks
              .filter((f) => ['React', 'React Router', 'Next.js'].includes(f))
              .join(', ') || 'Not detected',
        },
        {
          layer: 'Backend / API',
          detected:
            detection.frameworks
              .filter((f) => ['Express', 'Spring Boot', 'Fastify', 'NestJS'].includes(f))
              .join(', ') || 'Not detected',
        },
        {
          layer: 'Database / Models',
          detected:
            models.length > 0
              ? models.map((m) => `${m.name} (${m.framework})`).join(', ')
              : 'Not detected',
        },
        {
          layer: 'HTTP Routes',
          detected:
            routes.filter((r) => r.framework !== 'react-router').length > 0
              ? routes
                  .filter((r) => r.framework !== 'react-router')
                  .slice(0, 15)
                  .map((r) => `${r.method} ${r.fullPath}`)
                  .join(', ')
              : 'Not detected',
        },
        {
          layer: 'Authentication & Middleware',
          detected: middlewareFiles.length > 0 ? middlewareFiles.join(', ') : 'Not detected',
        },
        {
          layer: 'Scheduled Jobs',
          detected:
            parseResults
              .filter((r) => r.isScheduledJob)
              .map((r) => r.path)
              .join(', ') || 'Not detected',
        },
      ],
    },
  ];

  // Section 4: Codebase
  const externalPackages = graph.nodes.filter((n) => n.nodeKind === 'external').map((n) => n.name);
  const todoFindings = findings.filter((f) => f.ruleId === 'IMP-01');
  const unusedFindings = findings.filter((f) => f.ruleId === 'MNT-04');
  const dupFindings = findings.filter((f) => f.ruleId === 'MNT-02');
  const codebaseBlocks: ReportBlock[] = [
    {
      label: 'detected',
      heading: 'Important Files (Fan-in, Fan-out & Entry Reachability)',
      text:
        importantFiles.length > 0
          ? `Ranked top ${importantFiles.length} file(s) from ${parseResults.length} parsed source file(s). Unresolved static calls: ${coverage.unresolvedCalls}.`
          : 'Insufficient evidence: no supported source files were parsed.',
      items: importantFiles,
    },
    {
      label: 'detected',
      heading: 'Symbols, Dependencies & Structural Indicators',
      text: `Extracted ${allSymbols.length} symbol(s), ${graph.edges.length} graph edge(s), ${externalPackages.length} external package reference(s), ${graph.cycles.length} circular import cycle(s), ${dupFindings.length} duplicated block(s), ${unusedFindings.length} possibly unused export(s), and ${todoFindings.length} TODO/FIXME/stub indicator(s).`,
      items: topComplexFunctions.map((fn) => ({
        symbol: fn.name,
        path: `${fn.path}:${fn.line}`,
        cyclomaticComplexity: fn.complexity,
      })),
    },
  ];

  // Section 5: Security
  const secFindings = findings.filter((f) => f.ruleId.startsWith('SEC-'));
  const secBlocks: ReportBlock[] = [
    {
      label: 'detected',
      heading: 'Security Scope & Advisory Status',
      text: `${MANDATORY_STATIC_DISCLAIMER} Dependency advisory lookup (OSV.dev): ${osvStatus.performed ? 'Performed' : `Not performed (${osvStatus.note ?? 'unavailable'})`}.`,
    },
    secFindings.length > 0
      ? {
          label: 'detected',
          heading: 'Security Findings',
          text: `Detected ${secFindings.length} security finding(s) (${secFindings.filter((f) => f.status === 'confirmed').length} Confirmed in source, ${secFindings.filter((f) => f.status === 'potential').length} Potential risk).`,
          evidenceIds: secFindings.flatMap((f) => f.evidenceIds),
          items: secFindings.map((f) => ({
            ruleId: f.ruleId,
            severity: f.severity,
            certainty: f.status === 'confirmed' ? 'Confirmed in source' : 'Potential risk',
            title: f.title,
            files: f.affectedFiles.join(', '),
          })),
        }
      : {
          label: 'unknown',
          heading: 'Security Findings',
          text: `Not detected from the ${coverage.rulesRun} static rules that ran. Absence of findings does not confirm the repository is secure.`,
        },
  ];

  // Section 6: Testing and Reliability
  const testFiles = parseResults.filter((r) => r.isTestFile);
  const relTestFindings = findings.filter(
    (f) => f.ruleId.startsWith('REL-') || f.ruleId.startsWith('TST-'),
  );
  const testBlocks: ReportBlock[] = [
    {
      label: 'detected',
      heading: 'Test Coverage Indicators',
      text:
        testFiles.length > 0
          ? `Detected ${testFiles.length} test file(s) using ${detection.testFrameworks.join(', ') || 'detected test patterns'}. Tests were not executed.`
          : 'Not detected: no test files were identified in the analyzed scope. Tests were not executed.',
      items: testFiles.slice(0, 20).map((tf) => ({ path: tf.path, lines: tf.lineCount })),
    },
    relTestFindings.length > 0
      ? {
          label: 'detected',
          heading: 'Error Handling, Validation & Untested Module Indicators',
          text: `Identified ${relTestFindings.length} reliability/testing finding(s).`,
          evidenceIds: relTestFindings.flatMap((f) => f.evidenceIds),
          items: relTestFindings.map((f) => ({
            ruleId: f.ruleId,
            severity: f.severity,
            title: f.title,
            files: f.affectedFiles.join(', '),
          })),
        }
      : {
          label: 'unknown',
          heading: 'Reliability Indicators',
          text: 'No reliability findings triggered by the rules that ran.',
        },
  ];

  // Section 7: Final Assessment
  const finalBlocks: ReportBlock[] = [
    {
      label: 'detected',
      heading: 'Findings Breakdown by Severity',
      text: `Critical: ${sevCounts.critical}, High: ${sevCounts.high}, Medium: ${sevCounts.medium}, Low: ${sevCounts.low}. No single numeric quality score is assigned in v1.`,
      evidenceIds: findings.slice(0, 30).flatMap((f) => f.evidenceIds),
    },
  ];
  if (aiAssessment) {
    for (const c of aiAssessment.strengths) finalBlocks.push(claimToBlock(c, 'Strength'));
    for (const c of aiAssessment.weaknesses) finalBlocks.push(claimToBlock(c, 'Weakness'));
    for (const c of aiAssessment.roadmap) finalBlocks.push(claimToBlock(c, 'Roadmap'));
  } else {
    finalBlocks.push({
      label: 'unknown',
      heading: 'AI Assessment Unavailable',
      text: 'AI explanation unavailable. Review the prioritized recommendations in the Improvements tab for deterministic remediation steps.',
    });
  }

  const sections: ReportSection[] = [
    {
      key: 'executive_summary',
      title: '1. Executive Summary',
      source: aiSummary ? 'ai_over_verified_facts' : 'deterministic',
      blocks: execBlocks,
      evidenceIds: execBlocks.flatMap((b) => b.evidenceIds ?? []),
    },
    {
      key: 'repository_overview',
      title: '2. Repository Overview',
      source: 'deterministic',
      blocks: overviewBlocks,
      evidenceIds: [],
    },
    {
      key: 'architecture',
      title: '3. Architecture',
      source: 'hybrid',
      blocks: archBlocks,
      evidenceIds: [],
    },
    {
      key: 'codebase',
      title: '4. Codebase',
      source: 'deterministic',
      blocks: codebaseBlocks,
      evidenceIds: [],
    },
    {
      key: 'security',
      title: '5. Security',
      source: 'deterministic',
      blocks: secBlocks,
      evidenceIds: secFindings.flatMap((f) => f.evidenceIds),
    },
    {
      key: 'testing_reliability',
      title: '6. Testing and Reliability',
      source: 'deterministic',
      blocks: testBlocks,
      evidenceIds: relTestFindings.flatMap((f) => f.evidenceIds),
    },
    {
      key: 'final_assessment',
      title: '7. Final Assessment',
      source: aiAssessment ? 'ai_over_verified_facts' : 'deterministic',
      blocks: finalBlocks,
      evidenceIds: findings.flatMap((f) => f.evidenceIds),
    },
  ];

  return {
    sections,
    charts,
    aiStatus,
    droppedAiClaims,
    limitations,
  };
}
