import crypto from 'node:crypto';
import { redactSecrets } from '@codeatlas/shared';

export interface ContextEvidenceRecord {
  id: string;
  type: 'source' | 'parser' | 'metadata' | 'advisory';
  path: string;
  startLine: number;
  endLine: number;
  excerpt: string;
  parserFact: Record<string, unknown>;
  contentHash: string;
}

export interface ContextBuilderInput {
  repository: {
    fullName: string;
    description: string;
    url: string;
    defaultBranch: string;
  };
  commitSha: string;
  languages: Record<string, number>;
  frameworks: string[];
  packageManagers: string[];
  testFrameworks: string[];
  dependencies: Array<{ name: string; version: string; ecosystem: string; dev: boolean }>;
  directoryTree: string[];
  allManifestPaths: string[];
  readmeFile?: { path: string; content: string };
  packageManifests: Array<{ path: string; content: string }>;
  parseResults: Array<{
    path: string;
    language: string;
    lineCount: number;
    isTestFile: boolean;
    isServerBootstrap: boolean;
    hasMainMethod: boolean;
    isScheduledJob: boolean;
    symbols: Array<{
      name: string;
      qualifiedName: string;
      kind: string;
      startLine: number;
      endLine: number;
      complexity: number;
      exported: boolean;
      annotations: string[];
    }>;
    routes: Array<{
      method: string;
      fullPath: string;
      handlerName: string;
      framework: string;
      line: number;
    }>;
    models: Array<{ name: string; framework: string; line: number }>;
    imports: Array<{ specifier: string; resolvedPath?: string; isExternal: boolean }>;
  }>;
  fileContents: Map<string, string>;
  graph: {
    nodes: Array<{
      key: string;
      nodeKind: string;
      name: string;
      path: string;
      metrics: { fanIn: number; fanOut: number; lineCount?: number; entryReachable?: boolean };
    }>;
    edges: Array<{ edgeKind: string; from: string; to: string }>;
    cycles: Array<{ filePaths: string[] }>;
    flows: Array<{ title: string; type: string; nodes: Array<{ name: string; type: string }> }>;
  };
  existingEvidence: Array<{
    id: string;
    type: string;
    path: string;
    startLine: number;
    endLine: number;
    excerpt: string;
  }>;
  findings: Array<{
    ruleId: string;
    category: string;
    severity: string;
    status: string;
    title: string;
    affectedFiles: string[];
    evidenceIds: string[];
  }>;
}

export interface PreparedAiContext {
  contextEvidence: ContextEvidenceRecord[];
  allEvidenceIds: Set<string>;
  allFilePaths: Set<string>;
  fileLineCounts: Map<string, number>;
  symbolNames: Set<string>;
  understandingPayload: Record<string, unknown>;
  assessmentPayload: Record<string, unknown>;
  improvementsPayload: Record<string, unknown>;
  productFeaturesPayload: Record<string, unknown>;
}

function sha256(text: string): string {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function boundedExcerpt(content: string, maxChars: number): { excerpt: string; endLine: number } {
  const safe = redactSecrets(content);
  const sliced = safe.slice(0, maxChars);
  const endLine = Math.max(1, sliced.split(/\r?\n/).length);
  return { excerpt: sliced, endLine };
}

/**
 * Bounded, secret-redacted repository context preparation & retrieval (Sections 5B & 9).
 * Selects high-signal files (README, manifests, entry points, high fan-in/fan-out modules,
 * controllers/services/screens/viewmodels) within strict token budgets so BOTH local Qwen
 * and production Gemini receive rich, concrete evidence without overflowing context windows.
 */
export function buildHybridAiContext(input: ContextBuilderInput): PreparedAiContext {
  const contextEvidence: ContextEvidenceRecord[] = [];
  let seq = 1;

  const addCtxEvidence = (
    type: ContextEvidenceRecord['type'],
    filePath: string,
    startLine: number,
    endLine: number,
    rawExcerpt: string,
    parserFact: Record<string, unknown>,
  ): string => {
    const id = `CTX-${String(seq++).padStart(4, '0')}`;
    const excerpt = redactSecrets(rawExcerpt).slice(0, 1900);
    contextEvidence.push({
      id,
      type,
      path: filePath,
      startLine,
      endLine: Math.max(startLine, endLine),
      excerpt,
      parserFact,
      contentHash: sha256(excerpt),
    });
    return id;
  };

  const fileLineCounts = new Map<string, number>();
  const allFilePaths = new Set<string>(input.allManifestPaths);
  const symbolNames = new Set<string>();

  for (const pr of input.parseResults) {
    allFilePaths.add(pr.path);
    fileLineCounts.set(pr.path, pr.lineCount);
    for (const s of pr.symbols) {
      symbolNames.add(s.name);
      symbolNames.add(s.qualifiedName);
    }
  }
  if (input.readmeFile) {
    allFilePaths.add(input.readmeFile.path);
    fileLineCounts.set(input.readmeFile.path, input.readmeFile.content.split(/\r?\n/).length);
  }
  for (const mf of input.packageManifests) {
    allFilePaths.add(mf.path);
    fileLineCounts.set(mf.path, mf.content.split(/\r?\n/).length);
  }

  // 1. README evidence
  let readmeEvidence: { evidenceId: string; path: string; excerpt: string } | null = null;
  if (input.readmeFile) {
    const { excerpt, endLine } = boundedExcerpt(input.readmeFile.content, 1100);
    const evId = addCtxEvidence('metadata', input.readmeFile.path, 1, endLine, excerpt, {
      kind: 'readme',
    });
    readmeEvidence = { evidenceId: evId, path: input.readmeFile.path, excerpt };
  }

  // 2. Package / build manifests (up to 3 most informative manifests)
  const manifestSnippets: Array<{ evidenceId: string; path: string; excerpt: string }> = [];
  for (const mf of input.packageManifests.slice(0, 3)) {
    const { excerpt, endLine } = boundedExcerpt(mf.content, 700);
    const evId = addCtxEvidence('metadata', mf.path, 1, endLine, excerpt, {
      kind: 'manifest',
    });
    manifestSnippets.push({ evidenceId: evId, path: mf.path, excerpt });
  }

  // 3. Rank important source files by structural centrality, entry-point status, routes, and symbols
  const nodeMetricsByPath = new Map<
    string,
    { fanIn: number; fanOut: number; entryReachable: boolean }
  >();
  for (const n of input.graph.nodes) {
    if (n.nodeKind === 'file') {
      nodeMetricsByPath.set(n.path, {
        fanIn: n.metrics.fanIn,
        fanOut: n.metrics.fanOut,
        entryReachable: Boolean(n.metrics.entryReachable),
      });
    }
  }

  const rankedFiles = [...input.parseResults]
    .filter((pr) => !pr.isTestFile)
    .map((pr) => {
      const m = nodeMetricsByPath.get(pr.path) ?? { fanIn: 0, fanOut: 0, entryReachable: false };
      const isKeyRole =
        /(?:main|app|index|server|route|controller|service|viewmodel|screen|api|auth|model)/i.test(
          pr.path,
        );
      const score =
        (pr.isServerBootstrap || pr.hasMainMethod ? 12 : 0) +
        pr.routes.length * 4 +
        pr.models.length * 3 +
        m.fanIn * 3 +
        m.fanOut * 2 +
        (m.entryReachable ? 5 : 0) +
        (isKeyRole ? 6 : 0) +
        Math.min(pr.symbols.length, 10);
      return { pr, score, metrics: m };
    })
    .sort((a, b) => b.score - a.score);

  // 4. Retrieve bounded source chunks for top 6 files (keeps context lean for both local Qwen & Gemini)
  const retrievedModules: Array<{
    evidenceId: string;
    path: string;
    language: string;
    lineCount: number;
    fanIn: number;
    fanOut: number;
    symbols: string[];
    routes: string[];
    imports: string[];
    excerpt: string;
  }> = [];

  for (const item of rankedFiles.slice(0, 6)) {
    const rawContent = input.fileContents.get(item.pr.path) ?? '';
    const { excerpt, endLine } = boundedExcerpt(rawContent, 850);
    const evId = addCtxEvidence(
      'source',
      item.pr.path,
      1,
      endLine,
      excerpt || `File ${item.pr.path}`,
      {
        kind: 'key_module',
        language: item.pr.language,
        symbolCount: item.pr.symbols.length,
      },
    );
    retrievedModules.push({
      evidenceId: evId,
      path: item.pr.path,
      language: item.pr.language,
      lineCount: item.pr.lineCount,
      fanIn: item.metrics.fanIn,
      fanOut: item.metrics.fanOut,
      symbols: item.pr.symbols
        .slice(0, 8)
        .map((s) => `${s.kind}:${s.qualifiedName}(L${s.startLine})`),
      routes: item.pr.routes.slice(0, 6).map((r) => `${r.method} ${r.fullPath}`),
      imports: item.pr.imports
        .filter((i) => i.resolvedPath)
        .slice(0, 8)
        .map((i) => i.resolvedPath!),
      excerpt,
    });
  }

  // Ensure at least one repository metadata evidence record always exists even for empty/unsupported repos
  if (contextEvidence.length === 0) {
    addCtxEvidence(
      'metadata',
      input.allManifestPaths[0] ?? 'README.md',
      1,
      1,
      `Repository ${input.repository.fullName} (${input.repository.description || 'no description'}) with ${input.allManifestPaths.length} files across ${input.directoryTree.length} directories.`,
      { kind: 'repo_summary' },
    );
  }

  const allEvidenceIds = new Set<string>([
    ...input.existingEvidence.map((e) => e.id),
    ...contextEvidence.map((e) => e.id),
  ]);

  const topComplexFunctions = input.parseResults
    .flatMap((pr) =>
      pr.symbols
        .filter((s) => s.kind === 'function' || s.kind === 'method')
        .map((s) => ({
          name: s.qualifiedName,
          path: pr.path,
          line: s.startLine,
          complexity: s.complexity,
        })),
    )
    .sort((a, b) => b.complexity - a.complexity)
    .slice(0, 10);

  const flowSummaries = input.graph.flows.slice(0, 10).map((f) => ({
    title: f.title,
    type: f.type,
    steps: f.nodes.slice(0, 8).map((n) => `${n.name}[${n.type}]`),
  }));

  const existingRuleEvidence = input.existingEvidence.slice(0, 25).map((e) => ({
    id: e.id,
    path: e.path,
    lines: `${e.startLine}-${e.endLine}`,
    excerpt: e.excerpt.slice(0, 260),
  }));

  const findingsSummary = input.findings.slice(0, 20).map((f) => ({
    ruleId: f.ruleId,
    category: f.category,
    severity: f.severity,
    status: f.status,
    title: f.title,
    affectedFiles: f.affectedFiles.slice(0, 3),
    evidenceIds: f.evidenceIds.slice(0, 3),
  }));

  const sharedRepoMeta = {
    repository: input.repository.fullName,
    description: input.repository.description,
    commitSha: input.commitSha.slice(0, 12),
    languages: input.languages,
    frameworks: input.frameworks,
    packageManagers: input.packageManagers,
    testFrameworks: input.testFrameworks,
    dependencies: input.dependencies.slice(0, 25).map((d) => `${d.name}@${d.version}`),
    directoryTree: input.directoryTree.slice(0, 40),
    totalFiles: input.allManifestPaths.length,
    parsedFiles: input.parseResults.length,
    cycles: input.graph.cycles.slice(0, 5).map((c) => c.filePaths),
  };

  const validEvidenceIndex = [
    ...contextEvidence.map((e) => ({
      id: e.id,
      path: e.path,
      lines: `${e.startLine}-${e.endLine}`,
    })),
    ...existingRuleEvidence.map((e) => ({ id: e.id, path: e.path, lines: e.lines })),
  ];

  const understandingPayload = {
    repo: sharedRepoMeta,
    readme: readmeEvidence,
    manifests: manifestSnippets,
    keyModules: retrievedModules,
    executionFlows: flowSummaries,
    validEvidenceIds: validEvidenceIndex,
  };

  const assessmentPayload = {
    repo: sharedRepoMeta,
    keyModules: retrievedModules.map((m) => ({
      evidenceId: m.evidenceId,
      path: m.path,
      language: m.language,
      fanIn: m.fanIn,
      fanOut: m.fanOut,
      symbols: m.symbols,
      routes: m.routes,
      excerpt: m.excerpt.slice(0, 900),
    })),
    topComplexFunctions,
    deterministicFindings: findingsSummary,
    ruleEvidence: existingRuleEvidence,
    validEvidenceIds: validEvidenceIndex,
  };

  const improvementsPayload = {
    repo: sharedRepoMeta,
    keyModules: retrievedModules.map((m) => ({
      evidenceId: m.evidenceId,
      path: m.path,
      fanIn: m.fanIn,
      fanOut: m.fanOut,
      symbols: m.symbols.slice(0, 8),
      excerpt: m.excerpt.slice(0, 800),
    })),
    topComplexFunctions: topComplexFunctions.slice(0, 8),
    existingDeterministicFindings: findingsSummary,
    validEvidenceIds: validEvidenceIndex,
  };

  const productFeaturesPayload = {
    repo: sharedRepoMeta,
    readme: readmeEvidence,
    keyModules: retrievedModules.map((m) => ({
      evidenceId: m.evidenceId,
      path: m.path,
      symbols: m.symbols.slice(0, 8),
      routes: m.routes,
      excerpt: m.excerpt.slice(0, 700),
    })),
    executionFlows: flowSummaries,
    validEvidenceIds: validEvidenceIndex,
  };

  return {
    contextEvidence,
    allEvidenceIds,
    allFilePaths,
    fileLineCounts,
    symbolNames,
    understandingPayload,
    assessmentPayload,
    improvementsPayload,
    productFeaturesPayload,
  };
}
