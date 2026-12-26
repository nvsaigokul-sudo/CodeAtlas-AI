import fs from 'node:fs/promises';
import path from 'node:path';
import { normalizeRepoPath } from '@codeatlas/shared';
import { discoverRepository, type DiscoverOptions } from './discovery.js';
import { detectTechnologies } from './detector.js';
import { TypeScriptParser } from './parsers/typescriptParser.js';
import { JavaParser } from './parsers/javaParser.js';
import type {
  DetectionResult,
  DiscoveryResult,
  LanguageParser,
  ParseResult,
  SourceFile,
} from './types.js';

export * from './types.js';
export * from './discovery.js';
export * from './detector.js';
export * from './parsers/typescriptParser.js';
export * from './parsers/javaParser.js';

export interface DirectoryAnalysisResult {
  discovery: DiscoveryResult;
  detection: DetectionResult;
  parseResults: ParseResult[];
  fileContents: Map<string, string>;
}

const TS_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.mts', '.mjs', '.cts', '.cjs'];

function resolveRelativeTsImport(
  fromPath: string,
  specifier: string,
  allPathsSet: Set<string>,
): string | undefined {
  const baseDir = path.posix.dirname(fromPath);
  const rawJoined = normalizeRepoPath(path.posix.normalize(path.posix.join(baseDir, specifier)));

  const candidates = [rawJoined];
  // Strip .js/.jsx/.mjs/.cjs extension for TS ESM imports (`./foo.js` -> `./foo.ts`)
  const stripped = rawJoined.replace(/\.(?:[cm]?js|jsx)$/, '');
  for (const ext of TS_EXTENSIONS) {
    candidates.push(`${rawJoined}${ext}`);
    candidates.push(`${stripped}${ext}`);
    candidates.push(`${rawJoined}/index${ext}`);
  }

  for (const cand of candidates) {
    if (allPathsSet.has(cand)) return cand;
  }
  return undefined;
}

function resolveJavaImport(
  specifier: string,
  javaClassToPath: Map<string, string>,
): string | undefined {
  return javaClassToPath.get(specifier);
}

export async function analyzeDirectory(
  rootDir: string,
  options: DiscoverOptions & {
    onFileParsed?: (done: number, total: number, filePath: string) => void;
  } = {},
): Promise<DirectoryAnalysisResult> {
  const discovery = await discoverRepository(rootDir, options);
  const parsers: LanguageParser[] = [new TypeScriptParser(), new JavaParser()];
  const parseResults: ParseResult[] = [];
  const fileContents = new Map<string, string>();

  const total = discovery.files.length;
  let done = 0;

  for (const file of discovery.files) {
    const parser = parsers.find((p) => p.supports(file.path));
    if (!parser) continue;

    try {
      const content = await fs.readFile(file.absPath, 'utf8');
      fileContents.set(file.path, content);
      const sourceFile: SourceFile = {
        path: file.path,
        content,
        sizeBytes: file.sizeBytes,
        language: file.language,
      };
      const result = await parser.parse(sourceFile);
      parseResults.push(result);
      if (result.parseFailed) {
        discovery.coverage.filesFailed++;
        discovery.coverage.failedFiles.push({
          path: file.path,
          reason: result.diagnostics[0]?.message ?? 'Syntax error',
        });
      } else {
        discovery.coverage.filesParsed++;
      }
    } catch (err) {
      discovery.coverage.filesFailed++;
      discovery.coverage.failedFiles.push({
        path: file.path,
        reason: err instanceof Error ? err.message : 'Parser exception',
      });
    }

    done++;
    options.onFileParsed?.(done, total, file.path);
  }

  // Resolve in-repo imports & Express router mounts across files
  const parsedPathSet = new Set(parseResults.map((r) => r.path));
  const javaClassToPath = new Map<string, string>();
  for (const pr of parseResults) {
    if (pr.language === 'Java' && pr.packageName) {
      for (const sym of pr.symbols) {
        if (sym.kind === 'class' || sym.kind === 'interface' || sym.kind === 'model') {
          javaClassToPath.set(`${pr.packageName}.${sym.name}`, pr.path);
        }
      }
    }
  }

  // Track Express router mounts (routerName -> mountPrefix)
  const routerMountByFileAndVar = new Map<string, string>();
  for (const pr of parseResults) {
    for (const imp of pr.imports) {
      if (!imp.isExternal) {
        if (pr.language === 'Java') {
          imp.resolvedPath = resolveJavaImport(imp.specifier, javaClassToPath);
        } else {
          imp.resolvedPath = resolveRelativeTsImport(pr.path, imp.specifier, parsedPathSet);
        }
      }
    }
    for (const mount of pr.expressRouterMounts) {
      // Find which imported file defines mount.routerName
      const imp = pr.imports.find(
        (i) => i.resolvedPath && i.importedNames.includes(mount.routerName),
      );
      if (imp?.resolvedPath) {
        routerMountByFileAndVar.set(`${imp.resolvedPath}#${mount.routerName}`, mount.prefix);
      } else {
        routerMountByFileAndVar.set(`${pr.path}#${mount.routerName}`, mount.prefix);
      }
    }
  }

  // Apply Express mount prefixes to routes
  for (const pr of parseResults) {
    for (const route of pr.routes) {
      if (route.framework === 'express' && route.routerVar) {
        const prefix = routerMountByFileAndVar.get(`${pr.path}#${route.routerVar}`);
        if (prefix) {
          const joined = `${prefix}${route.path === '/' ? '' : route.path}`.replace(/\/+/g, '/');
          route.fullPath = joined || '/';
        }
      }
    }
  }

  const detection = detectTechnologies(discovery, parseResults);
  return { discovery, detection, parseResults, fileContents };
}
