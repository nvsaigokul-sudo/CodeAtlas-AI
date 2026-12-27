import crypto from 'node:crypto';
import path from 'node:path';
import { makeNodeKey } from '@codeatlas/shared';
import { extractLines, makeFingerprint, type FindingRecord, type RuleDefinition } from './types.js';

export const mnt01HighComplexity: RuleDefinition = {
  id: 'MNT-01',
  name: 'High cyclomatic complexity (> 15)',
  run(ctx) {
    const findings: FindingRecord[] = [];
    for (const file of ctx.parseResults) {
      if (file.isTestFile) continue;
      const content = ctx.fileContents.get(file.path);
      for (const sym of file.symbols) {
        if (sym.complexity <= 15) continue;
        const evId = ctx.addEvidence({
          type: 'parser',
          path: file.path,
          startLine: sym.startLine,
          endLine: Math.min(sym.endLine, sym.startLine + 15),
          rawExcerpt: extractLines(
            content,
            sym.startLine,
            Math.min(sym.endLine, sym.startLine + 15),
          ),
          parserFact: { ruleId: 'MNT-01', complexity: sym.complexity, threshold: 15 },
        });
        findings.push({
          ruleId: 'MNT-01',
          fingerprint: makeFingerprint(['MNT-01', file.path, sym.qualifiedName]),
          category: 'maintainability',
          severity: 'medium',
          status: 'confirmed',
          title: `High cyclomatic complexity (${sym.complexity}) in ${sym.qualifiedName}`,
          description: `Function ${sym.qualifiedName} has a cyclomatic complexity of ${sym.complexity}, exceeding the threshold of 15.`,
          evidenceIds: [evId],
          nodeKeys: [sym.key, makeNodeKey('file', file.path)],
          affectedFiles: [file.path],
          affectedSymbols: [sym.qualifiedName],
          recommendationTemplate: {
            reason:
              'Highly branching functions are harder to reason about, modify safely, and achieve branch coverage on.',
            expectedBenefit:
              'Improves readability, testability, and lowers defect rate during edits.',
            implementationApproach:
              'Extract cohesive helper functions, use lookup maps/early returns, and separate validation from core logic.',
            verificationApproach:
              'Re-run static metrics and verify complexity drops to 15 or below.',
          },
        });
      }
    }
    return findings;
  },
};

function tokenizeNormalized(content: string): Array<{ token: string; line: number }> {
  const result: Array<{ token: string; line: number }> = [];
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.replace(/\/\/.*$/, '');
    const tokens = line.match(/[A-Za-z_$][A-Za-z0-9_$]*|\d+|[{}()[\];,.=<>!+-/*&|]+/g);
    if (!tokens) continue;
    for (const tok of tokens) {
      result.push({ token: tok, line: i + 1 });
    }
  }
  return result;
}

export const mnt02DuplicatedBlock: RuleDefinition = {
  id: 'MNT-02',
  name: 'Duplicated code block (>= 30 tokens)',
  run(ctx) {
    const WINDOW = 30;
    const seen = new Map<string, { filePath: string; startLine: number; endLine: number }>();
    const reportedPairs = new Set<string>();
    const findings: FindingRecord[] = [];

    for (const file of ctx.parseResults) {
      if (file.isTestFile) continue;
      const content = ctx.fileContents.get(file.path);
      if (!content) continue;
      const toks = tokenizeNormalized(content);
      if (toks.length < WINDOW) continue;

      for (let i = 0; i <= toks.length - WINDOW; i += 10) {
        const slice = toks.slice(i, i + WINDOW);
        const hash = crypto
          .createHash('sha1')
          .update(slice.map((t) => t.token).join(' '))
          .digest('hex');
        const startLine = slice[0]!.line;
        const endLine = slice[slice.length - 1]!.line;

        const first = seen.get(hash);
        if (!first) {
          seen.set(hash, { filePath: file.path, startLine, endLine });
        } else if (first.filePath !== file.path || Math.abs(first.startLine - startLine) > 10) {
          const pairKey = [first.filePath, file.path].sort().join('::');
          if (reportedPairs.has(pairKey)) continue;
          reportedPairs.add(pairKey);

          const ev1 = ctx.addEvidence({
            type: 'source',
            path: first.filePath,
            startLine: first.startLine,
            endLine: first.endLine,
            rawExcerpt: extractLines(
              ctx.fileContents.get(first.filePath),
              first.startLine,
              first.endLine,
            ),
            parserFact: { ruleId: 'MNT-02', tokenWindow: WINDOW },
          });
          const ev2 = ctx.addEvidence({
            type: 'source',
            path: file.path,
            startLine,
            endLine,
            rawExcerpt: extractLines(content, startLine, endLine),
            parserFact: { ruleId: 'MNT-02', tokenWindow: WINDOW },
          });
          findings.push({
            ruleId: 'MNT-02',
            fingerprint: makeFingerprint(['MNT-02', pairKey]),
            category: 'duplication',
            severity: 'low',
            status: 'confirmed',
            title: `Duplicated logic block between ${first.filePath} and ${file.path}`,
            description: `A matching block of at least ${WINDOW} normalized tokens appears in both ${first.filePath}:${first.startLine}-${first.endLine} and ${file.path}:${startLine}-${endLine}.`,
            evidenceIds: [ev1, ev2],
            nodeKeys: [makeNodeKey('file', first.filePath), makeNodeKey('file', file.path)],
            affectedFiles: Array.from(new Set([first.filePath, file.path])),
            affectedSymbols: [],
            recommendationTemplate: {
              reason:
                'Duplicated code requires fixing bugs in multiple places and invites behavioral drift.',
              expectedBenefit: 'Single source of truth for shared logic.',
              implementationApproach:
                'Extract the shared logic into a dedicated reusable utility module.',
              verificationApproach: 'Verify both callers import the shared helper and tests pass.',
            },
          });
        }
      }
    }
    return findings;
  },
};

export const mnt03CircularDependency: RuleDefinition = {
  id: 'MNT-03',
  name: 'Circular import dependency',
  run(ctx) {
    const findings: FindingRecord[] = [];
    for (const cycle of ctx.graph.cycles) {
      const primaryFile = cycle.filePaths[0]!;
      const evIds = cycle.filePaths.slice(0, 4).map((fp) =>
        ctx.addEvidence({
          type: 'parser',
          path: fp,
          startLine: 1,
          endLine: Math.min(10, ctx.fileContents.get(fp)?.split(/\r?\n/).length ?? 1),
          rawExcerpt: extractLines(ctx.fileContents.get(fp), 1, 10),
          parserFact: { ruleId: 'MNT-03', cycleId: cycle.id, members: cycle.filePaths },
        }),
      );
      findings.push({
        ruleId: 'MNT-03',
        fingerprint: makeFingerprint(['MNT-03', ...cycle.filePaths]),
        category: 'architecture',
        severity: 'medium',
        status: 'confirmed',
        title: `Circular dependency detected across ${cycle.filePaths.length} files`,
        description: `Tarjan strongly-connected-component analysis detected an import cycle involving: ${cycle.filePaths.join(' <-> ')}.`,
        evidenceIds: evIds,
        nodeKeys: cycle.nodeKeys,
        affectedFiles: cycle.filePaths,
        affectedSymbols: [],
        recommendationTemplate: {
          reason: `Circular imports starting at ${primaryFile} complicate module initialization order and coupling.`,
          expectedBenefit: 'Produces an acyclic dependency graph and safer module loading.',
          implementationApproach:
            'Extract shared types or pure helper functions into a leaf module that both files import.',
          verificationApproach: 'Re-run graph analysis and confirm zero circular import SCCs.',
        },
      });
    }
    return findings;
  },
};

export const mnt04PossiblyUnusedExport: RuleDefinition = {
  id: 'MNT-04',
  name: 'Possibly unused export',
  run(ctx) {
    const inboundTargets = new Set<string>();
    for (const e of ctx.graph.edges) {
      if (e.edgeKind !== 'contains' && e.edgeKind !== 'exports') {
        inboundTargets.add(e.to);
      }
    }

    const findings: FindingRecord[] = [];
    for (const file of ctx.parseResults) {
      if (file.isTestFile) continue;
      if (/(?:^|\/)(?:index|main|app|server|application)\.[a-z]+$/i.test(file.path)) continue;
      const content = ctx.fileContents.get(file.path);

      for (const sym of file.symbols) {
        if (!sym.exported) continue;
        if (sym.kind !== 'function' && sym.kind !== 'class') continue;
        if (sym.name === 'main') continue;
        if (inboundTargets.has(sym.key)) continue;

        const evId = ctx.addEvidence({
          type: 'parser',
          path: file.path,
          startLine: sym.startLine,
          endLine: Math.min(sym.endLine, sym.startLine + 5),
          rawExcerpt: extractLines(
            content,
            sym.startLine,
            Math.min(sym.endLine, sym.startLine + 5),
          ),
          parserFact: { ruleId: 'MNT-04', symbol: sym.qualifiedName, inboundReferences: 0 },
        });

        findings.push({
          ruleId: 'MNT-04',
          fingerprint: makeFingerprint(['MNT-04', file.path, sym.qualifiedName]),
          category: 'maintainability',
          severity: 'low',
          status: 'potential',
          // PRD 7.2: MUST be worded "Possibly unused", never "unused"
          title: `Possibly unused export ${sym.qualifiedName} in ${file.path}`,
          description: `No static inbound references to exported symbol ${sym.qualifiedName} were found inside the analyzed scope. Dynamic imports, reflection, external consumers, or DI containers may still reference it.`,
          evidenceIds: [evId],
          nodeKeys: [sym.key, makeNodeKey('file', file.path)],
          affectedFiles: [file.path],
          affectedSymbols: [sym.qualifiedName],
          recommendationTemplate: {
            reason:
              'Unreferenced exports increase public surface area and maintenance burden if truly dead.',
            expectedBenefit: 'Reduces dead code and clarifies the module public API.',
            implementationApproach:
              'Verify no external package consumer, reflection hook, or dynamic import uses the export; then unexport or remove it.',
            verificationApproach:
              'Run full build and test suite after narrowing export visibility.',
          },
        });
      }
    }
    return findings;
  },
};

export const tst01UntestedModules: RuleDefinition = {
  id: 'TST-01',
  name: 'Module without detected test files',
  run(ctx) {
    const dirsWithCode = new Map<string, string[]>();
    const dirsWithTests = new Set<string>();

    for (const file of ctx.parseResults) {
      const topDir = path.posix.dirname(file.path);
      if (file.isTestFile) {
        dirsWithTests.add(topDir);
        const parent = path.posix.dirname(topDir);
        if (parent && parent !== '.') dirsWithTests.add(parent);
      } else {
        const list = dirsWithCode.get(topDir) ?? [];
        list.push(file.path);
        dirsWithCode.set(topDir, list);
      }
    }

    const findings: FindingRecord[] = [];
    for (const [dir, codeFiles] of dirsWithCode.entries()) {
      if (dirsWithTests.has(dir)) continue;
      if (codeFiles.length === 0) continue;
      const sampleFile = codeFiles[0]!;
      const evId = ctx.addEvidence({
        type: 'metadata',
        path: sampleFile,
        startLine: 1,
        endLine: 1,
        rawExcerpt: `Directory "${dir}" contains ${codeFiles.length} source file(s) and 0 co-located test files.`,
        parserFact: { ruleId: 'TST-01', directory: dir, sourceFileCount: codeFiles.length },
      });
      findings.push({
        ruleId: 'TST-01',
        fingerprint: makeFingerprint(['TST-01', dir]),
        category: 'testing',
        severity: 'medium',
        status: 'potential',
        title: `No detected test files for module directory "${dir}"`,
        description: `Static file discovery found ${codeFiles.length} source file(s) in "${dir}" with no matching test files in that module directory.`,
        evidenceIds: [evId],
        nodeKeys: [makeNodeKey('directory', dir)],
        affectedFiles: codeFiles.slice(0, 5),
        affectedSymbols: [],
        recommendationTemplate: {
          reason:
            'Modules without automated tests are more susceptible to regressions during refactoring.',
          expectedBenefit: 'Establishes fast regression safety for core module behavior.',
          implementationApproach: `Add focused unit or integration tests covering primary entry functions in ${dir}.`,
          verificationApproach:
            'Run the project test suite and confirm new tests execute and pass.',
        },
      });
    }
    return findings;
  },
};

export const doc01MissingReadmeOrSetup: RuleDefinition = {
  id: 'DOC-01',
  name: 'Missing README or setup instructions',
  run(ctx) {
    if (!ctx.readmeFile) {
      const firstPath = ctx.parseResults[0]?.path ?? 'README.md';
      const evId = ctx.addEvidence({
        type: 'metadata',
        path: firstPath,
        startLine: 1,
        endLine: 1,
        rawExcerpt: 'No README file was detected in the repository root.',
        parserFact: { ruleId: 'DOC-01', readmeFound: false },
      });
      return [
        {
          ruleId: 'DOC-01',
          fingerprint: makeFingerprint(['DOC-01', 'missing-readme']),
          category: 'documentation',
          severity: 'low',
          status: 'confirmed',
          title: 'Missing README documentation',
          description: 'No README file was found in the analyzed repository root.',
          evidenceIds: [evId],
          nodeKeys: [],
          affectedFiles: [],
          affectedSymbols: [],
          recommendationTemplate: {
            reason: 'New contributors need a README to understand project purpose and local setup.',
            expectedBenefit: 'Faster onboarding and clearer usage expectations.',
            implementationApproach:
              'Create a README.md covering project purpose, prerequisites, installation, environment variables, and test commands.',
            verificationApproach:
              'Follow the README steps on a clean checkout to confirm accuracy.',
          },
        },
      ];
    }

    const hasSetup =
      /(?:install|setup|getting started|quick start|run|usage|build|npm |mvn |gradle )/i.test(
        ctx.readmeFile.content,
      );
    if (!hasSetup) {
      const evId = ctx.addEvidence({
        type: 'source',
        path: ctx.readmeFile.path,
        startLine: 1,
        endLine: Math.min(10, ctx.readmeFile.content.split(/\r?\n/).length),
        rawExcerpt: ctx.readmeFile.content.slice(0, 400),
        parserFact: { ruleId: 'DOC-01', readmeFound: true, hasSetupInstructions: false },
      });
      return [
        {
          ruleId: 'DOC-01',
          fingerprint: makeFingerprint(['DOC-01', 'missing-setup']),
          category: 'documentation',
          severity: 'low',
          status: 'confirmed',
          title: `README (${ctx.readmeFile.path}) lacks setup or run instructions`,
          description: `A README was detected at ${ctx.readmeFile.path}, but no setup, installation, or run instructions were detected.`,
          evidenceIds: [evId],
          nodeKeys: [],
          affectedFiles: [ctx.readmeFile.path],
          affectedSymbols: [],
          recommendationTemplate: {
            reason: 'Documented setup steps reduce onboarding friction and configuration mistakes.',
            expectedBenefit: 'Developers can build and test the repository reproducibly.',
            implementationApproach:
              'Add a Setup section documenting prerequisites, env vars, and start/test commands.',
            verificationApproach:
              'Verify a contributor can boot the app using only the README instructions.',
          },
        },
      ];
    }
    return [];
  },
};

export const imp01TodoOrStub: RuleDefinition = {
  id: 'IMP-01',
  name: 'TODO, FIXME, or unimplemented stub',
  run(ctx) {
    const findings: FindingRecord[] = [];
    for (const file of ctx.parseResults) {
      const content = ctx.fileContents.get(file.path);
      for (const todo of file.todos) {
        const evId = ctx.addEvidence({
          type: 'source',
          path: file.path,
          startLine: todo.line,
          endLine: todo.line,
          rawExcerpt: extractLines(content, todo.line, todo.line),
          parserFact: { ruleId: 'IMP-01', kind: todo.kind, text: todo.text },
        });
        findings.push({
          ruleId: 'IMP-01',
          fingerprint: makeFingerprint(['IMP-01', file.path, String(todo.line), todo.kind]),
          category: todo.kind === 'STUB' ? 'missing_implementation' : 'maintainability',
          severity: todo.kind === 'STUB' ? 'medium' : 'low',
          status: 'confirmed',
          title: `${todo.kind} indicator in ${file.path}:${todo.line}`,
          description: todo.text
            ? `${todo.kind} comment/stub found: "${todo.text}".`
            : `${todo.kind} marker found at line ${todo.line}.`,
          evidenceIds: [evId],
          nodeKeys: [makeNodeKey('file', file.path)],
          affectedFiles: [file.path],
          affectedSymbols: [],
          recommendationTemplate: {
            reason:
              'Unresolved TODO/FIXME markers and stubs represent incomplete behavior or known debt.',
            expectedBenefit: 'Closes unfinished functionality and tracks remaining work cleanly.',
            implementationApproach:
              'Complete the deferred implementation or convert the note into a tracked issue with clear acceptance criteria.',
            verificationApproach: 'Confirm the stub/marker is resolved and covered by a test.',
          },
        });
      }
    }
    return findings;
  },
};
