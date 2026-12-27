import type { Coverage } from '@codeatlas/shared';
import type { DetectionResult, ParseResult } from '@codeatlas/analyzer';
import type { BuiltGraph } from '@codeatlas/graph';
import type { FindingRecord } from '@codeatlas/rules';
import type { HybridAiAnalysisResult } from '@codeatlas/ai';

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
    | 'project_understanding'
    | 'architecture'
    | 'dependency_analysis'
    | 'code_quality'
    | 'security'
    | 'performance'
    | 'technical_debt'
    | 'ai_engineering_assessment';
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
  aiProvider: string;
  aiModel: string;
  aiErrors: string[];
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
  hybridAi?: HybridAiAnalysisResult | null;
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
    hybridAi,
    droppedAiClaims,
    aiStatus,
  } = input;

  const understanding = hybridAi?.understanding ?? null;
  const assessment = hybridAi?.assessment ?? null;
  const aiFindings = hybridAi?.aiFindings ?? [];

  const limitations: string[] = [
    MANDATORY_STATIC_DISCLAIMER,
    'AST symbol-level analysis covers JavaScript, TypeScript, Java, and Kotlin within supported patterns; other languages are represented in the directory and file inventory.',
    'Execution flows are statically inferred and are not runtime verified; dynamic dispatches are omitted or marked unresolved.',
    'Advisory data covers only dependencies with exact determinable versions.',
    'AI interpretations are explicitly labelled and grounded in retrieved repository evidence, but should be verified by an engineer.',
    `Results describe pinned commit ${commitSha.slice(0, 12)} only.`,
  ];
  if (coverage.isPartialScope) {
    limitations.unshift(`Partial repository analysis scoped to "${coverage.scopePath}".`);
  }
  if (!osvStatus.performed) {
    limitations.push(osvStatus.note ?? 'Dependency advisory check was not performed.');
  }

  // Charts & Metrics
  const sevCounts = { critical: 0, high: 0, medium: 0, low: 0 };
  const catCounts = new Map<string, number>();
  for (const f of findings) {
    sevCounts[f.severity]++;
    catCounts.set(f.category, (catCounts.get(f.category) ?? 0) + 1);
  }
  for (const af of aiFindings) {
    sevCounts[af.severity]++;
    catCounts.set(af.category, (catCounts.get(af.category) ?? 0) + 1);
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

  const sortedLanguages = Object.entries(detection.languages).sort((a, b) => b[1] - a[1]);
  const mainLanguage = sortedLanguages[0]?.[0] ?? 'Not detected';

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
    languageDistribution: sortedLanguages.map(([language, files]) => ({ language, files })),
    topComplexFunctions,
  };

  // Important files ranked by fan-in, fan-out, and entry-point reachability
  const importantFiles = graph.nodes
    .filter((n) => n.nodeKind === 'file')
    .map((n) => ({
      path: n.path,
      language: String(n.meta?.language ?? 'Other'),
      fanIn: n.metrics.fanIn,
      fanOut: n.metrics.fanOut,
      entryReachable: Boolean(n.metrics.entryReachable),
      lineCount: n.metrics.lineCount ?? 0,
      score: n.metrics.fanIn * 3 + n.metrics.fanOut + (n.metrics.entryReachable ? 5 : 0),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 15);

  const routes = parseResults.flatMap((r) => r.routes);
  const models = parseResults.flatMap((r) => r.models);
  const middlewareFiles = parseResults
    .filter((r) => r.path.toLowerCase().includes('middleware'))
    .map((r) => r.path);
  const controllerFiles = parseResults
    .filter((r) => /controller|viewmodel/i.test(r.path))
    .map((r) => r.path);
  const serviceFiles = parseResults
    .filter((r) => /service|api|auth/i.test(r.path))
    .map((r) => r.path);
  const externalPackages = graph.nodes.filter((n) => n.nodeKind === 'external').map((n) => n.name);
  const nonContainsEdges = graph.edges.filter((e) => e.edgeKind !== 'contains');

  // =========================================================================
  // SECTION 1: EXECUTIVE SUMMARY
  // =========================================================================
  const totalFindingsCount = findings.length + aiFindings.length;
  const execBlocks: ReportBlock[] = [
    {
      label: 'detected',
      heading: 'Analysis Snapshot',
      text: `${repository.fullName} (branch ${repository.defaultBranch}, commit ${commitSha.slice(0, 12)}) was analyzed across ${coverage.totalFilesDiscovered} discovered files (${coverage.filesParsed} parsed via AST, ${coverage.filesSkipped} skipped, ${coverage.filesFailed} failed). Primary language: ${mainLanguage}${detection.frameworks.length ? `; detected stack: ${detection.frameworks.slice(0, 6).join(', ')}` : ''}. Indexed ${allSymbols.length} symbols, ${nonContainsEdges.length} structural dependency edges, ${graph.flows.length} statically inferred execution flows, and ${totalFindingsCount} findings (${sevCounts.critical} critical, ${sevCounts.high} high, ${sevCounts.medium} medium, ${sevCounts.low} low).`,
    },
  ];
  if (understanding) {
    execBlocks.push({
      label: 'ai_interpretation',
      heading: 'AI Executive Synthesis',
      text: `${understanding.projectSummary} Architecture style: ${understanding.architectureStyle}.${assessment?.prioritizedRoadmap[0] ? ` Top recommended priority: ${assessment.prioritizedRoadmap[0]}` : ''}`,
      evidenceIds: understanding.evidenceIds.slice(0, 4),
    });
  } else {
    execBlocks.push({
      label: 'unknown',
      heading: 'AI Analysis Status',
      text: hybridAi?.errors.length
        ? `Hybrid AI provider (${hybridAi.provider}/${hybridAi.model}) was unavailable: ${hybridAi.errors[0]}. All deterministic metrics, graphs, execution flows, and rule findings in this report remain verified and complete.`
        : 'AI analysis was not active for this run. Deterministic static analysis, graphs, execution flows, and rule findings remain complete.',
    });
  }
  execBlocks.push({
    label: 'detected',
    heading: 'Scope & Verification Boundaries',
    text: `${MANDATORY_STATIC_DISCLAIMER} Results reflect pinned commit ${commitSha.slice(0, 12)} only${coverage.isPartialScope ? ` (scoped to "${coverage.scopePath}")` : ''}.`,
  });

  // =========================================================================
  // SECTION 2: REPOSITORY OVERVIEW
  // =========================================================================
  const overviewBlocks: ReportBlock[] = [
    {
      label: 'detected',
      heading: 'Repository Inventory & Analysis Coverage',
      text: `${repository.fullName} (${repository.url}) analyzed at pinned commit ${commitSha} on branch ${repository.defaultBranch}. ${repository.description || 'No repository description was provided in GitHub metadata.'} ${MANDATORY_STATIC_DISCLAIMER}`,
      items: [
        { metric: 'Repository Name', value: repository.fullName },
        { metric: 'Repository URL', value: repository.url },
        { metric: 'Analysis Commit SHA', value: commitSha },
        { metric: 'Main Language', value: mainLanguage },
        {
          metric: 'Languages Detected',
          value: sortedLanguages.map(([lang, n]) => `${lang} (${n})`).join(', ') || 'Not detected',
        },
        { metric: 'Total Files Discovered', value: String(coverage.totalFilesDiscovered) },
        { metric: 'Parsed Files (AST)', value: String(coverage.filesParsed) },
        { metric: 'Skipped Files', value: String(coverage.filesSkipped) },
        { metric: 'Failed Files', value: String(coverage.filesFailed) },
        { metric: 'Total Symbols Extracted', value: String(allSymbols.length) },
        {
          metric: 'Total Dependencies',
          value: `${detection.dependencies.length} manifest / ${externalPackages.length} imported packages`,
        },
        {
          metric: 'Frameworks & Tooling',
          value: detection.frameworks.join(', ') || 'Not detected',
        },
      ],
    },
  ];

  // =========================================================================
  // SECTION 2: PROJECT UNDERSTANDING
  // =========================================================================
  const understandingBlocks: ReportBlock[] = [];
  if (understanding) {
    understandingBlocks.push(
      {
        label: 'ai_interpretation',
        heading: 'What This Project Does & Intended Purpose',
        text: `${understanding.projectSummary} Intended purpose: ${understanding.intendedPurpose} Intended users: ${understanding.intendedUsers}`,
        evidenceIds: understanding.evidenceIds.slice(0, 5),
      },
      {
        label: 'ai_interpretation',
        heading: 'Main User & System Workflows',
        text:
          understanding.mainWorkflows.length > 0
            ? understanding.mainWorkflows.map((w, idx) => `${idx + 1}. ${w}`).join(' ')
            : 'INSUFFICIENT EVIDENCE to determine detailed end-to-end workflows.',
        evidenceIds: understanding.evidenceIds.slice(0, 4),
        ...(understanding.mainWorkflows.length > 0
          ? {
              items: understanding.mainWorkflows.map((workflow, i) => ({
                step: `#${i + 1}`,
                workflow,
              })),
            }
          : {}),
      },
      {
        label: 'ai_interpretation',
        heading: 'Existing Capabilities & Technology Stack',
        text: `Observed technologies: ${detection.frameworks.join(', ') || mainLanguage} (${detection.packageManagers.join(', ') || 'standard tooling'}). Major capabilities identified in the repository:`,
        evidenceIds: understanding.evidenceIds.slice(0, 4),
        ...(understanding.majorCapabilities.length > 0
          ? {
              items: understanding.majorCapabilities.map((cap, i) => ({
                '#': String(i + 1),
                capability: cap,
              })),
            }
          : {}),
      },
    );
  } else {
    understandingBlocks.push({
      label: 'detected',
      heading: 'Deterministic Project Summary (AI Provider Not Active)',
      text: `${repository.fullName} is primarily a ${mainLanguage} codebase${detection.frameworks.length ? ` using ${detection.frameworks.join(', ')}` : ''}. ${repository.description ? `Description: ${repository.description}. ` : ''}Detected ${routes.length} route/screen entry registration(s), ${models.length} data model(s), and ${graph.flows.length} statically inferred execution flow(s). Configure AI_PROVIDER=ollama (local Qwen) or AI_PROVIDER=gemini (production) for deep AI domain interpretation.`,
    });
  }

  // =========================================================================
  // SECTION 3: ARCHITECTURE ANALYSIS
  // =========================================================================
  const archBlocks: ReportBlock[] = [
    {
      label: 'detected',
      heading: 'Application Layers & Entry Points',
      text: `Detected ${routes.length} route/screen entry registration(s), ${models.length} data model/entity definition(s), ${controllerFiles.length} controller/ViewModel file(s), ${serviceFiles.length} service/API file(s), and ${middlewareFiles.length} middleware file(s) across ${directoryTree.length} directory(ies).`,
      items: [
        {
          layer: 'Entry Points',
          detected: detection.entryPointFiles.slice(0, 10).join(', ') || 'Not detected',
        },
        {
          layer: 'Frontend / UI',
          detected:
            detection.frameworks
              .filter((f) =>
                ['React', 'React Router', 'Next.js', 'Android', 'Jetpack Compose', 'Vite'].includes(
                  f,
                ),
              )
              .join(', ') || 'Not detected',
        },
        {
          layer: 'Backend / API',
          detected:
            detection.frameworks
              .filter((f) =>
                ['Express', 'Spring Boot', 'Fastify', 'NestJS', 'Ktor', 'Supabase'].includes(f),
              )
              .join(', ') || 'Not detected',
        },
        {
          layer: 'Data Models & Storage',
          detected:
            models.length > 0
              ? models
                  .slice(0, 12)
                  .map((m) => `${m.name} (${m.framework})`)
                  .join(', ')
              : 'Not detected',
        },
        {
          layer: 'Routes / Screens',
          detected:
            routes.length > 0
              ? routes
                  .slice(0, 12)
                  .map((r) => `${r.method} ${r.fullPath}`)
                  .join(', ')
              : 'Not detected',
        },
      ],
    },
    {
      label: 'detected',
      heading: 'Directory Structure',
      text:
        directoryTree.length > 0
          ? `Discovered ${directoryTree.length} directories in the analyzed repository.`
          : 'Flat repository structure (all files in root directory).',
      items: directoryTree.slice(0, 35).map((d) => ({ directory: d })),
    },
  ];

  if (understanding) {
    archBlocks.unshift({
      label: 'ai_interpretation',
      heading: `Architectural Style: ${understanding.architectureStyle}`,
      text: `${understanding.architectureOverview}${understanding.architecturalPatterns.length ? ` Patterns observed: ${understanding.architecturalPatterns.join('; ')}.` : ''}`,
      evidenceIds: understanding.evidenceIds.slice(0, 4),
    });
    if (understanding.moduleResponsibilities.length > 0) {
      archBlocks.push({
        label: 'ai_interpretation',
        heading: 'Key Module Responsibilities',
        text: `Mapped responsibilities for ${understanding.moduleResponsibilities.length} high-impact module(s) from verified repository context.`,
        evidenceIds: understanding.moduleResponsibilities.flatMap((m) => m.evidenceIds).slice(0, 6),
        items: understanding.moduleResponsibilities.map((m) => ({
          module: m.modulePath,
          responsibility: m.responsibility,
        })),
      });
    }
  }

  // =========================================================================
  // SECTION 4: DEPENDENCY ANALYSIS
  // =========================================================================
  const highlyConnected = importantFiles.filter((f) => f.fanIn > 0 || f.fanOut > 0).slice(0, 12);
  const depBlocks: ReportBlock[] = [
    {
      label: 'detected',
      heading: 'Dependency Graph & Coupling Metrics',
      text: `Indexed ${nonContainsEdges.length} structural relationship edge(s), ${detection.dependencies.length} declared manifest dependency(ies), ${externalPackages.length} imported external package(s), and ${graph.cycles.length} circular import cycle(s) (Tarjan SCC). High fan-in modules carry the largest reverse-impact blast radius.`,
      ...(highlyConnected.length > 0 ? { items: highlyConnected } : {}),
    },
    graph.cycles.length > 0
      ? {
          label: 'detected',
          heading: 'Circular Dependencies Detected',
          text: `Detected ${graph.cycles.length} strongly connected import cycle(s) that increase tight coupling and complicate refactoring.`,
          items: graph.cycles.map((c) => ({
            cycleId: c.id,
            files: c.filePaths.join(' <-> '),
          })),
        }
      : {
          label: 'detected',
          heading: 'Circular Dependencies',
          text: 'No circular file-to-file import cycles detected among AST-parsed modules.',
        },
  ];

  if (detection.dependencies.length > 0) {
    depBlocks.push({
      label: 'detected',
      heading: 'Declared Package Dependencies',
      text: `Extracted ${detection.dependencies.length} package dependency(ies) from repository manifests.`,
      items: detection.dependencies.slice(0, 20).map((d) => ({
        package: d.name,
        version: d.exactVersion ?? d.version,
        ecosystem: d.ecosystem,
        scope: d.dev ? 'dev/test' : 'runtime',
      })),
    });
  }

  if (understanding?.dependencyObservations) {
    depBlocks.push({
      label: 'ai_interpretation',
      heading: 'Dependency & Coupling Assessment',
      text: understanding.dependencyObservations,
      evidenceIds: understanding.evidenceIds.slice(0, 4),
    });
  }

  // =========================================================================
  // SECTION 5: CODE QUALITY
  // =========================================================================
  const testFiles = parseResults.filter((r) => r.isTestFile);
  const dupFindings = findings.filter((f) => f.ruleId === 'MNT-02');
  const unusedFindings = findings.filter((f) => f.ruleId === 'MNT-04');
  const todoFindings = findings.filter((f) => f.ruleId === 'IMP-01');
  const relFindings = findings.filter((f) => f.ruleId.startsWith('REL-'));

  const qualityBlocks: ReportBlock[] = [
    {
      label: 'detected',
      heading: 'Complexity, Duplication & Maintainability Metrics',
      text: `Evaluated ${allSymbols.length} symbol(s) across ${parseResults.length} parsed file(s). Detected ${dupFindings.length} duplicated block finding(s), ${unusedFindings.length} possibly unused export(s), ${relFindings.length} error-handling/validation finding(s), and ${todoFindings.length} TODO/FIXME/stub indicator(s).`,
      ...(topComplexFunctions.length > 0
        ? {
            items: topComplexFunctions.map((fn) => ({
              symbol: fn.name,
              location: `${fn.path}:${fn.line}`,
              cyclomaticComplexity: fn.complexity,
            })),
          }
        : {}),
    },
    {
      label: 'detected',
      heading: 'Testability Indicators (No Runtime Execution)',
      text:
        testFiles.length > 0
          ? `Identified ${testFiles.length} test file(s)${detection.testFrameworks.length ? ` using ${detection.testFrameworks.join(', ')}` : ''}. Runtime test execution and code coverage percentages were NOT measured.`
          : 'No automated test files were detected in the analyzed scope. Runtime test coverage was NOT measured.',
      ...(testFiles.length > 0
        ? {
            items: testFiles.slice(0, 15).map((tf) => ({ testFile: tf.path, lines: tf.lineCount })),
          }
        : {}),
    },
  ];

  if (assessment) {
    qualityBlocks.push(
      {
        label: 'ai_interpretation',
        heading: 'AI Code Quality & Organization Review',
        text: assessment.codeQualitySummary,
        evidenceIds: assessment.evidenceIds.slice(0, 4),
      },
      {
        label: 'ai_interpretation',
        heading: 'Error Handling & Input Validation Review',
        text: assessment.errorHandlingAndValidation,
        evidenceIds: assessment.evidenceIds.slice(0, 4),
      },
    );
  }

  // =========================================================================
  // SECTION 6: SECURITY ASSESSMENT
  // =========================================================================
  const secFindings = findings.filter((f) => f.ruleId.startsWith('SEC-'));
  const aiSecFindings = aiFindings.filter((f) => f.category === 'security');
  const secBlocks: ReportBlock[] = [
    {
      label: 'detected',
      heading: 'Static Security Scope & Limitations',
      text: `${MANDATORY_STATIC_DISCLAIMER} Dependency advisory lookup (OSV.dev): ${osvStatus.performed ? 'Performed' : `Not performed (${osvStatus.note ?? 'unavailable'})`}. Static rules detect concrete patterns (hardcoded secrets, committed .env files, wildcard CORS with credentials, unauthenticated mutating routes, unsafe eval/exec/SQL concatenation, known vulnerable exact versions) but cannot verify runtime auth enforcement, network configuration, or business-logic flaws.`,
    },
    secFindings.length > 0 || aiSecFindings.length > 0
      ? {
          label: 'detected',
          heading: 'Identified Security Findings',
          text: `Detected ${secFindings.length} deterministic security finding(s) and ${aiSecFindings.length} AI-interpreted security observation(s).`,
          evidenceIds: [
            ...secFindings.flatMap((f) => f.evidenceIds),
            ...aiSecFindings.flatMap((f) => f.evidenceIds),
          ].slice(0, 10),
          items: [
            ...secFindings.map((f) => ({
              source: f.ruleId,
              severity: f.severity.toUpperCase(),
              method: 'Deterministic rule',
              title: f.title,
              files: f.affectedFiles.join(', ') || 'repository',
            })),
            ...aiSecFindings.map((f) => ({
              source: 'AI-SEC',
              severity: f.severity.toUpperCase(),
              method:
                f.analysisMethod === 'ai_interpreted' ? 'AI-interpreted' : 'Unverified hypothesis',
              title: f.title,
              files: f.affectedFiles.join(', ') || 'repository',
            })),
          ],
        }
      : {
          label: 'unknown',
          heading: 'Security Findings',
          text: `No security findings triggered by the ${coverage.rulesRun} deterministic rules that ran. Absence of static findings does NOT confirm the repository is secure.`,
        },
  ];
  if (assessment?.securityAssessment) {
    secBlocks.push({
      label: 'ai_interpretation',
      heading: 'AI Security Posture Analysis',
      text: assessment.securityAssessment,
      evidenceIds: assessment.evidenceIds.slice(0, 4),
    });
  }

  // =========================================================================
  // SECTION 7: PERFORMANCE ASSESSMENT
  // =========================================================================
  const aiPerfFindings = aiFindings.filter((f) => f.category === 'performance');
  const perfBlocks: ReportBlock[] = [
    {
      label: 'detected',
      heading: 'Static Performance Scope Notice',
      text: 'CodeAtlas performs static source analysis only and does NOT execute benchmarks, profiling, or load tests. All performance observations below are strictly inferred from static code patterns (complexity hotspots, I/O patterns, synchronous calls, or architectural coupling).',
    },
  ];
  if (assessment?.performanceAssessment) {
    perfBlocks.push({
      label: 'ai_interpretation',
      heading: 'Statically Identifiable Performance Risks & Optimizations',
      text: assessment.performanceAssessment,
      evidenceIds: assessment.evidenceIds.slice(0, 4),
      ...(aiPerfFindings.length > 0
        ? {
            items: aiPerfFindings.map((f) => ({
              severity: f.severity.toUpperCase(),
              finding: f.title,
              files: f.affectedFiles.join(', ') || '—',
              suggestion: f.suggestedResolution,
            })),
          }
        : {}),
    });
  } else {
    perfBlocks.push({
      label: 'unknown',
      heading: 'Performance Pattern Assessment',
      text:
        topComplexFunctions.length > 0
          ? `Highest cyclomatic complexity hotspot: ${topComplexFunctions[0]!.name} (${topComplexFunctions[0]!.path}:${topComplexFunctions[0]!.line}, complexity ${topComplexFunctions[0]!.complexity}). Enable the hybrid AI provider for deeper static performance-pattern review.`
          : 'INSUFFICIENT EVIDENCE: no AST complexity hotspots or AI performance analysis available.',
    });
  }

  // =========================================================================
  // SECTION 8: TECHNICAL DEBT
  // =========================================================================
  const debtFindings = findings.filter(
    (f) =>
      f.ruleId.startsWith('MNT-') || f.ruleId.startsWith('IMP-') || f.ruleId.startsWith('TST-'),
  );
  const debtBlocks: ReportBlock[] = [
    {
      label: 'detected',
      heading: 'Structural & Maintainability Debt Indicators',
      text: `Detected ${debtFindings.length} maintainability/testing/stub indicator(s), ${graph.cycles.length} circular dependency cycle(s), and ${coverage.unresolvedCalls} unresolved static call(s).`,
      ...(debtFindings.length > 0
        ? {
            evidenceIds: debtFindings.flatMap((f) => f.evidenceIds).slice(0, 8),
            items: debtFindings.slice(0, 12).map((f) => ({
              ruleId: f.ruleId,
              severity: f.severity.toUpperCase(),
              title: f.title,
              files: f.affectedFiles.join(', ') || 'repository',
            })),
          }
        : {}),
    },
  ];
  if (assessment?.technicalDebtAssessment) {
    debtBlocks.push({
      label: 'ai_interpretation',
      heading: 'Architectural Weaknesses, Trade-offs & Refactoring Opportunities',
      text: assessment.technicalDebtAssessment,
      evidenceIds: assessment.evidenceIds.slice(0, 4),
    });
  }

  // =========================================================================
  // SECTION 9: AI ENGINEERING ASSESSMENT
  // =========================================================================
  const aiAssessBlocks: ReportBlock[] = [
    {
      label: 'detected',
      heading: 'Hybrid Analysis Summary & Findings Breakdown',
      text: `Findings totals — Critical: ${sevCounts.critical}, High: ${sevCounts.high}, Medium: ${sevCounts.medium}, Low: ${sevCounts.low} (${findings.length} deterministic rule findings + ${aiFindings.length} AI-interpreted findings). AI Provider: ${hybridAi?.provider ?? 'null'} (${hybridAi?.model ?? 'none'}), Status: ${aiStatus}.`,
    },
  ];

  if (assessment) {
    if (assessment.strengths.length > 0) {
      aiAssessBlocks.push({
        label: 'ai_interpretation',
        heading: 'Key Engineering Strengths',
        text: assessment.strengths.join(' '),
        evidenceIds: assessment.evidenceIds.slice(0, 4),
        items: assessment.strengths.map((s, i) => ({ '#': String(i + 1), strength: s })),
      });
    }
    if (assessment.weaknesses.length > 0) {
      aiAssessBlocks.push({
        label: 'ai_interpretation',
        heading: 'Key Engineering Weaknesses',
        text: assessment.weaknesses.join(' '),
        evidenceIds: assessment.evidenceIds.slice(0, 4),
        items: assessment.weaknesses.map((w, i) => ({ '#': String(i + 1), weakness: w })),
      });
    }
    if (assessment.prioritizedRoadmap.length > 0) {
      aiAssessBlocks.push({
        label: 'ai_interpretation',
        heading: 'Prioritized Engineering Roadmap',
        text: 'Recommended engineering sequence grounded in verified repository findings:',
        evidenceIds: assessment.evidenceIds.slice(0, 4),
        items: assessment.prioritizedRoadmap.map((step, i) => ({
          priority: `P${i + 1}`,
          action: step,
        })),
      });
    }
  } else {
    aiAssessBlocks.push({
      label: 'unknown',
      heading: 'AI Engineering Assessment Unavailable',
      text: hybridAi?.errors.length
        ? `AI provider (${hybridAi.provider}/${hybridAi.model}) did not complete: ${hybridAi.errors[0]}. All deterministic static analysis, dependency graphs, execution flows, and rule findings above remain complete.`
        : 'AI explanation is disabled (AI_PROVIDER=null). Configure Ollama (local Qwen) or Gemini (production) to enable hybrid AI engineering and product intelligence.',
    });
  }

  const sections: ReportSection[] = [
    {
      key: 'executive_summary',
      title: '1. Executive Summary',
      source: understanding || assessment ? 'hybrid' : 'deterministic',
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
      key: 'project_understanding',
      title: '3. Project Understanding',
      source: understanding ? 'hybrid' : 'deterministic',
      blocks: understandingBlocks,
      evidenceIds: understandingBlocks.flatMap((b) => b.evidenceIds ?? []),
    },
    {
      key: 'architecture',
      title: '4. Architecture Analysis',
      source: understanding ? 'hybrid' : 'deterministic',
      blocks: archBlocks,
      evidenceIds: archBlocks.flatMap((b) => b.evidenceIds ?? []),
    },
    {
      key: 'dependency_analysis',
      title: '5. Dependency Analysis',
      source: understanding ? 'hybrid' : 'deterministic',
      blocks: depBlocks,
      evidenceIds: depBlocks.flatMap((b) => b.evidenceIds ?? []),
    },
    {
      key: 'code_quality',
      title: '6. Code Quality',
      source: assessment ? 'hybrid' : 'deterministic',
      blocks: qualityBlocks,
      evidenceIds: qualityBlocks.flatMap((b) => b.evidenceIds ?? []),
    },
    {
      key: 'security',
      title: '7. Security Assessment',
      source: assessment ? 'hybrid' : 'deterministic',
      blocks: secBlocks,
      evidenceIds: secBlocks.flatMap((b) => b.evidenceIds ?? []),
    },
    {
      key: 'performance',
      title: '8. Performance Assessment',
      source: assessment ? 'ai_over_verified_facts' : 'deterministic',
      blocks: perfBlocks,
      evidenceIds: perfBlocks.flatMap((b) => b.evidenceIds ?? []),
    },
    {
      key: 'technical_debt',
      title: '9. Technical Debt',
      source: assessment ? 'hybrid' : 'deterministic',
      blocks: debtBlocks,
      evidenceIds: debtBlocks.flatMap((b) => b.evidenceIds ?? []),
    },
    {
      key: 'ai_engineering_assessment',
      title: '10. AI Engineering Assessment',
      source: assessment ? 'ai_over_verified_facts' : 'deterministic',
      blocks: aiAssessBlocks,
      evidenceIds: aiAssessBlocks.flatMap((b) => b.evidenceIds ?? []),
    },
  ];

  return {
    sections,
    charts,
    aiStatus,
    aiProvider: hybridAi?.provider ?? 'null',
    aiModel: hybridAi?.model ?? 'none',
    aiErrors: hybridAi?.errors ?? [],
    droppedAiClaims,
    limitations,
  };
}
