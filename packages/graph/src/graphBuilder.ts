import path from 'node:path';
import { makeNodeKey, type Confidence, type EdgeKind } from '@codeatlas/shared';
import type {
  AnalyzerFileResult,
  AnalyzerRoute,
  AnalyzerSymbol,
  BuiltGraph,
  DependencyCycle,
  GraphEdge,
  GraphNode,
  RepositoryInventoryInput,
} from './types.js';
import { inferExecutionFlows } from './flowInference.js';

const CONFIDENCE_ORDER: Record<Confidence, number> = { high: 3, medium: 2, low: 1 };

export function weakestConfidence(a: Confidence, b: Confidence): Confidence {
  return CONFIDENCE_ORDER[a] <= CONFIDENCE_ORDER[b] ? a : b;
}

function getDirPath(filePath: string): string {
  const d = path.posix.dirname(filePath);
  return d === '.' ? '' : d;
}

function addEdgeUnique(
  edgeMap: Map<string, GraphEdge>,
  edgeKind: EdgeKind,
  from: string,
  to: string,
  confidence: Confidence,
  label?: string,
  line?: number,
): void {
  if (from === to) return;
  const key = `${edgeKind}:${from}->${to}`;
  const existing = edgeMap.get(key);
  if (!existing) {
    edgeMap.set(key, {
      key,
      edgeKind,
      from,
      to,
      confidence,
      ...(label ? { label } : {}),
      ...(line !== undefined ? { line } : {}),
      count: 1,
    });
  } else {
    existing.count = (existing.count ?? 1) + 1;
    if (CONFIDENCE_ORDER[confidence] > CONFIDENCE_ORDER[existing.confidence]) {
      existing.confidence = confidence;
    }
  }
}

/**
 * Tarjan's Strongly Connected Components over file-level import edges (RL-06).
 */
export function detectImportCycles(nodes: GraphNode[], edges: GraphEdge[]): DependencyCycle[] {
  const fileNodeMap = new Map<string, GraphNode>();
  for (const n of nodes) {
    if (n.nodeKind === 'file') fileNodeMap.set(n.key, n);
  }

  const adj = new Map<string, string[]>();
  for (const key of fileNodeMap.keys()) {
    adj.set(key, []);
  }
  for (const e of edges) {
    if (e.edgeKind === 'imports' && fileNodeMap.has(e.from) && fileNodeMap.has(e.to)) {
      adj.get(e.from)!.push(e.to);
    }
  }

  let index = 0;
  const indices = new Map<string, number>();
  const lowlink = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const sccs: string[][] = [];

  function strongConnect(v: string): void {
    indices.set(v, index);
    lowlink.set(v, index);
    index++;
    stack.push(v);
    onStack.add(v);

    for (const w of adj.get(v) ?? []) {
      if (!indices.has(w)) {
        strongConnect(w);
        lowlink.set(v, Math.min(lowlink.get(v)!, lowlink.get(w)!));
      } else if (onStack.has(w)) {
        lowlink.set(v, Math.min(lowlink.get(v)!, indices.get(w)!));
      }
    }

    if (lowlink.get(v) === indices.get(v)) {
      const component: string[] = [];
      let w: string;
      do {
        w = stack.pop()!;
        onStack.delete(w);
        component.push(w);
      } while (w !== v);

      if (component.length >= 2) {
        sccs.push(component.sort());
      }
    }
  }

  for (const v of Array.from(fileNodeMap.keys()).sort()) {
    if (!indices.has(v)) {
      strongConnect(v);
    }
  }

  return sccs.map((comp, idx) => {
    const compSet = new Set(comp);
    const cycleEdges: Array<{ from: string; to: string }> = [];
    for (const u of comp) {
      for (const w of adj.get(u) ?? []) {
        if (compSet.has(w)) cycleEdges.push({ from: u, to: w });
      }
    }
    return {
      id: `cycle-${idx + 1}`,
      nodeKeys: comp,
      filePaths: comp.map((k) => fileNodeMap.get(k)!.path).sort(),
      edges: cycleEdges,
    };
  });
}

/**
 * Reverse BFS traversal for Impact View (RL-07).
 */
export function computeImpact(
  nodes: GraphNode[],
  edges: GraphEdge[],
  startKey: string,
  maxDepth = 3,
  maxNodes = 200,
): {
  affected: Array<{
    node: GraphNode;
    depth: number;
    viaEdgeKind: EdgeKind;
    confidence: Confidence;
  }>;
  truncated: boolean;
} {
  const nodeMap = new Map(nodes.map((n) => [n.key, n]));
  const incomingAdj = new Map<string, GraphEdge[]>();

  for (const e of edges) {
    if (e.edgeKind === 'contains' || e.edgeKind === 'exports') continue;
    const list = incomingAdj.get(e.to) ?? [];
    list.push(e);
    incomingAdj.set(e.to, list);
  }

  const visited = new Set<string>([startKey]);
  const queue: Array<{ key: string; depth: number }> = [{ key: startKey, depth: 0 }];
  const affected: Array<{
    node: GraphNode;
    depth: number;
    viaEdgeKind: EdgeKind;
    confidence: Confidence;
  }> = [];
  let truncated = false;

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current.depth >= maxDepth) continue;

    for (const edge of incomingAdj.get(current.key) ?? []) {
      if (visited.has(edge.from)) continue;
      const targetNode = nodeMap.get(edge.from);
      if (!targetNode) continue;

      if (affected.length >= maxNodes) {
        truncated = true;
        break;
      }

      visited.add(edge.from);
      affected.push({
        node: targetNode,
        depth: current.depth + 1,
        viaEdgeKind: edge.edgeKind,
        confidence: edge.confidence,
      });
      queue.push({ key: edge.from, depth: current.depth + 1 });
    }
  }

  return { affected, truncated };
}

export interface AggregateOptions {
  level: 'directory' | 'file' | 'symbol';
  parent?: string;
  types?: EdgeKind[];
  confidence?: Confidence[];
  maxNodes?: number;
  maxEdges?: number;
}

export function aggregateGraphView(
  nodes: GraphNode[],
  edges: GraphEdge[],
  cycles: DependencyCycle[],
  options: AggregateOptions,
): {
  level: 'directory' | 'file' | 'symbol';
  nodes: GraphNode[];
  edges: GraphEdge[];
  truncated: boolean;
  truncationReason?: string;
  cycles: DependencyCycle[];
} {
  const maxNodes = options.maxNodes ?? 300;
  const maxEdges = options.maxEdges ?? 600;
  const allowedEdgeTypes = options.types?.length ? new Set(options.types) : null;
  const allowedConfidence = options.confidence?.length ? new Set(options.confidence) : null;

  const filterEdges = (rawEdges: GraphEdge[]) =>
    rawEdges.filter((e) => {
      if (allowedEdgeTypes && !allowedEdgeTypes.has(e.edgeKind)) return false;
      if (allowedConfidence && !allowedConfidence.has(e.confidence)) return false;
      return true;
    });

  function buildDirectoryLevel() {
    const dirNodes = nodes.filter((n) => n.nodeKind === 'directory');
    const dirKeySet = new Set(dirNodes.map((n) => n.key));
    const fileToDir = new Map<string, string>();
    for (const n of nodes) {
      if (n.nodeKind === 'file') {
        const dp = getDirPath(n.path);
        fileToDir.set(n.key, makeNodeKey('directory', dp || '.'));
      }
    }

    const aggEdges = new Map<string, GraphEdge>();
    for (const e of filterEdges(edges)) {
      if (e.edgeKind === 'contains') {
        // Preserve parent directory -> child directory hierarchy edges
        if (dirKeySet.has(e.from) && dirKeySet.has(e.to)) {
          addEdgeUnique(aggEdges, 'contains', e.from, e.to, e.confidence, 'contains');
        }
        continue;
      }
      const fromDir = fileToDir.get(e.from);
      const toDir = fileToDir.get(e.to);
      if (fromDir && toDir && fromDir !== toDir) {
        addEdgeUnique(aggEdges, e.edgeKind, fromDir, toDir, e.confidence);
      }
    }

    const visibleNodes = dirNodes.slice(0, maxNodes);
    const visibleKeySet = new Set(visibleNodes.map((n) => n.key));
    const visibleEdges = Array.from(aggEdges.values())
      .filter((e) => visibleKeySet.has(e.from) && visibleKeySet.has(e.to))
      .slice(0, maxEdges);

    return {
      level: 'directory' as const,
      nodes: visibleNodes,
      edges: visibleEdges,
      truncated: dirNodes.length > maxNodes || aggEdges.size > maxEdges,
      ...(dirNodes.length > maxNodes
        ? { truncationReason: `Capped at ${maxNodes} directory nodes.` }
        : {}),
      cycles,
    };
  }

  if (options.level === 'directory') {
    return buildDirectoryLevel();
  }

  if (options.level === 'file') {
    const fileNodes = nodes.filter((n) => {
      if (n.nodeKind !== 'file' && n.nodeKind !== 'external') return false;
      if (options.parent) {
        if (n.nodeKind === 'external') return true;
        const dp = getDirPath(n.path) || '.';
        return dp === options.parent || dp.startsWith(`${options.parent}/`);
      }
      return true;
    });

    const nodeSet = new Set(fileNodes.map((n) => n.key));
    const fileEdges = filterEdges(edges).filter(
      (e) => e.edgeKind !== 'contains' && nodeSet.has(e.from) && nodeSet.has(e.to),
    );

    if (fileNodes.length > maxNodes || fileEdges.length > maxEdges) {
      const fallback = buildDirectoryLevel();
      return {
        ...fallback,
        truncated: true,
        truncationReason: `Graph exceeds ${maxNodes} nodes or ${maxEdges} edges; showing directory view.`,
      };
    }

    return {
      level: 'file',
      nodes: fileNodes,
      edges: fileEdges,
      truncated: false,
      cycles,
    };
  }

  // Symbol level (optionally scoped by parent file)
  const symbolNodes = nodes.filter((n) => {
    if (n.nodeKind === 'directory') return false;
    if (options.parent) {
      return n.path === options.parent;
    }
    return n.nodeKind !== 'file';
  });

  const symKeys = new Set(symbolNodes.map((n) => n.key));
  const symEdges = filterEdges(edges).filter(
    (e) => e.edgeKind !== 'contains' && symKeys.has(e.from) && symKeys.has(e.to),
  );

  // Also include directly connected external neighbor symbols if parent is set
  if (options.parent) {
    const nodeMap = new Map(nodes.map((n) => [n.key, n]));
    const extraEdges = filterEdges(edges).filter(
      (e) => e.edgeKind !== 'contains' && (symKeys.has(e.from) || symKeys.has(e.to)),
    );
    const expandedKeys = new Set(symKeys);
    for (const e of extraEdges) {
      if (expandedKeys.size >= maxNodes) break;
      expandedKeys.add(e.from);
      expandedKeys.add(e.to);
    }
    const expandedNodes = Array.from(expandedKeys)
      .map((k) => nodeMap.get(k))
      .filter((n): n is GraphNode => Boolean(n));
    const finalEdges = extraEdges
      .filter((e) => expandedKeys.has(e.from) && expandedKeys.has(e.to))
      .slice(0, maxEdges);
    return {
      level: 'symbol',
      nodes: expandedNodes.slice(0, maxNodes),
      edges: finalEdges,
      truncated: expandedNodes.length > maxNodes || extraEdges.length > maxEdges,
      cycles,
    };
  }

  if (symbolNodes.length > maxNodes || symEdges.length > maxEdges) {
    const fallback = buildDirectoryLevel();
    return {
      ...fallback,
      truncated: true,
      truncationReason: `Symbol graph exceeds ${maxNodes} nodes or ${maxEdges} edges; showing directory view.`,
    };
  }

  return {
    level: 'symbol',
    nodes: symbolNodes,
    edges: symEdges,
    truncated: false,
    cycles,
  };
}

export function buildRepositoryGraph(
  files: AnalyzerFileResult[],
  inventory?: RepositoryInventoryInput,
): BuiltGraph {
  const nodeMap = new Map<string, GraphNode>();
  const edgeMap = new Map<string, GraphEdge>();

  const symbolsByFile = new Map<string, AnalyzerSymbol[]>();
  const symbolsByName = new Map<string, AnalyzerSymbol[]>();
  const symbolsByQualified = new Map<string, AnalyzerSymbol[]>();
  const symbolsByPackage = new Map<string, AnalyzerSymbol[]>();
  const routeNodeKeyMap = new Map<string, { route: AnalyzerRoute; key: string }[]>();

  let unresolvedCalls = 0;

  // Helper: ensure full directory hierarchy exists (root '.' -> 'app' -> 'app/src' -> ...)
  function ensureDirectoryHierarchy(dirPath: string): string {
    const normalized = dirPath || '.';
    const key = makeNodeKey('directory', normalized);
    if (!nodeMap.has(key)) {
      const parentDir =
        normalized === '.'
          ? undefined
          : path.posix.dirname(normalized) === '.'
            ? '.'
            : path.posix.dirname(normalized);
      const parentKey = parentDir !== undefined ? ensureDirectoryHierarchy(parentDir) : undefined;
      nodeMap.set(key, {
        key,
        nodeKind: 'directory',
        name: normalized === '.' ? '(root)' : normalized,
        qualifiedName: normalized,
        path: normalized,
        lines: [1, 1],
        ...(parentKey ? { parentKey } : {}),
        metrics: { fanIn: 0, fanOut: 0, fileCount: 0 },
      });
      if (parentKey) {
        addEdgeUnique(edgeMap, 'contains', parentKey, key, 'high');
      }
    }
    return key;
  }

  // 1. Register directory, file, external package, symbol, and route nodes
  const dirFileCounts = new Map<string, number>();

  for (const file of files) {
    const dirPath = getDirPath(file.path) || '.';
    dirFileCounts.set(dirPath, (dirFileCounts.get(dirPath) ?? 0) + 1);
    const dirKey = ensureDirectoryHierarchy(dirPath);

    const fileKey = makeNodeKey('file', file.path);
    nodeMap.set(fileKey, {
      key: fileKey,
      nodeKind: 'file',
      name: path.posix.basename(file.path),
      qualifiedName: file.path,
      path: file.path,
      lines: [1, Math.max(1, file.lineCount)],
      parentKey: dirKey,
      metrics: { fanIn: 0, fanOut: 0, lineCount: file.lineCount },
      meta: {
        language: file.language,
        astParsed: true,
        isTestFile: file.isTestFile,
        isServerBootstrap: file.isServerBootstrap,
        hasMainMethod: file.hasMainMethod,
        isScheduledJob: file.isScheduledJob,
      },
    });
    addEdgeUnique(edgeMap, 'contains', dirKey, fileKey, 'high');

    symbolsByFile.set(file.path, file.symbols);
    for (const sym of file.symbols) {
      nodeMap.set(sym.key, {
        key: sym.key,
        nodeKind: sym.kind,
        name: sym.name,
        qualifiedName: sym.qualifiedName,
        path: sym.path,
        lines: [sym.startLine, sym.endLine],
        parentKey: fileKey,
        metrics: { fanIn: 0, fanOut: 0, complexity: sym.complexity },
        meta: {
          exported: sym.exported,
          isAsync: sym.isAsync,
          annotations: sym.annotations,
          hasResponseStatement: sym.hasResponseStatement,
        },
      });
      addEdgeUnique(edgeMap, 'contains', fileKey, sym.key, 'high');
      if (sym.exported) {
        addEdgeUnique(edgeMap, 'exports', fileKey, sym.key, 'high', 'exports', sym.startLine);
      }

      const byName = symbolsByName.get(sym.name) ?? [];
      byName.push(sym);
      symbolsByName.set(sym.name, byName);

      const byQual = symbolsByQualified.get(sym.qualifiedName) ?? [];
      byQual.push(sym);
      symbolsByQualified.set(sym.qualifiedName, byQual);

      if (file.packageName) {
        const byPkg = symbolsByPackage.get(file.packageName) ?? [];
        byPkg.push(sym);
        symbolsByPackage.set(file.packageName, byPkg);
      }
    }

    // Routes
    for (const route of file.routes) {
      const routeLabel = `${route.method} ${route.fullPath}`;
      const routeKey = makeNodeKey('route', file.path, `${route.method}_${route.fullPath}`);
      nodeMap.set(routeKey, {
        key: routeKey,
        nodeKind: 'route',
        name: routeLabel,
        qualifiedName: routeLabel,
        path: file.path,
        lines: [route.line, route.line],
        parentKey: fileKey,
        metrics: { fanIn: 0, fanOut: 0 },
        meta: {
          method: route.method,
          fullPath: route.fullPath,
          framework: route.framework,
          middlewares: route.middlewares,
          handlerName: route.handlerName,
          hasAuthIndicator: route.hasAuthIndicator,
          isMutating: route.isMutating,
        },
      });
      addEdgeUnique(edgeMap, 'contains', fileKey, routeKey, 'high');

      if (
        route.framework === 'express' ||
        route.framework === 'spring' ||
        route.framework === 'ktor'
      ) {
        const lookupKey = `${route.method.toUpperCase()} ${route.fullPath}`;
        const list = routeNodeKeyMap.get(lookupKey) ?? [];
        list.push({ route, key: routeKey });
        routeNodeKeyMap.set(lookupKey, list);
      }
    }
  }

  // 1b. Register full repository directory & file inventory (including non-AST / unsupported-language files)
  if (inventory?.inventoryFiles) {
    for (const invFile of inventory.inventoryFiles) {
      const fileKey = makeNodeKey('file', invFile.path);
      if (nodeMap.has(fileKey)) continue;
      const dirPath = getDirPath(invFile.path) || '.';
      dirFileCounts.set(dirPath, (dirFileCounts.get(dirPath) ?? 0) + 1);
      const dirKey = ensureDirectoryHierarchy(dirPath);
      nodeMap.set(fileKey, {
        key: fileKey,
        nodeKind: 'file',
        name: path.posix.basename(invFile.path),
        qualifiedName: invFile.path,
        path: invFile.path,
        lines: [1, 1],
        parentKey: dirKey,
        metrics: { fanIn: 0, fanOut: 0, lineCount: 0 },
        meta: {
          language: invFile.language,
          astParsed: false,
          isTestFile: invFile.isTestFile,
          sizeBytes: invFile.sizeBytes,
        },
      });
      addEdgeUnique(edgeMap, 'contains', dirKey, fileKey, 'high');
    }
  }

  if (inventory?.directoryTree) {
    for (const dir of inventory.directoryTree) {
      ensureDirectoryHierarchy(dir);
    }
  }

  for (const [dirPath, count] of dirFileCounts.entries()) {
    const dirNode = nodeMap.get(makeNodeKey('directory', dirPath));
    if (dirNode) dirNode.metrics.fileCount = count;
  }

  // Helper to resolve a symbol name referenced from a given file
  function resolveSymbolFromFile(
    file: AnalyzerFileResult,
    name: string,
    receiverType?: string,
  ): { symbol: AnalyzerSymbol; confidence: Confidence } | null {
    // 1. Same file exact match
    const localSyms = symbolsByFile.get(file.path) ?? [];
    const localExact = localSyms.find((s) => s.qualifiedName === name || s.name === name);
    if (localExact) return { symbol: localExact, confidence: 'high' };

    // 2. Declared receiver type (Java/Kotlin DI or typed instance method call: api.login -> SeatSpotApi.login)
    if (receiverType) {
      const qual = `${receiverType}.${name}`;
      const byQual = symbolsByQualified.get(qual);
      if (byQual && byQual.length === 1) {
        return { symbol: byQual[0]!, confidence: 'high' };
      }
      const byType = symbolsByName.get(receiverType);
      if (byType && byType.length === 1) {
        return { symbol: byType[0]!, confidence: 'medium' };
      }
    }

    // 3. Direct import from resolved in-repo file
    for (const imp of file.imports) {
      if (!imp.resolvedPath) continue;
      const targetSyms = symbolsByFile.get(imp.resolvedPath) ?? [];
      if (imp.importedNames.includes(name) || imp.importedNames.includes('*')) {
        const match = targetSyms.find((s) => s.name === name || s.qualifiedName === name);
        if (match) return { symbol: match, confidence: 'high' };
      }
    }

    // 4. Same JVM/Kotlin package match (Kotlin & Java allow calling same-package symbols without explicit import)
    if (file.packageName) {
      const pkgSyms = symbolsByPackage.get(file.packageName) ?? [];
      const pkgMatch = pkgSyms.find((s) => s.qualifiedName === name || s.name === name);
      if (pkgMatch) return { symbol: pkgMatch, confidence: 'high' };
    }

    // 5. Unique global qualified or simple name match
    const qualMatches = symbolsByQualified.get(name);
    if (qualMatches && qualMatches.length === 1) {
      return { symbol: qualMatches[0]!, confidence: 'medium' };
    }
    const nameMatches = symbolsByName.get(name);
    if (nameMatches && nameMatches.length === 1) {
      return { symbol: nameMatches[0]!, confidence: 'low' };
    }

    return null;
  }

  // 2. Build import, depends_on, extends, implements, handles_route, calls, renders, uses_model, requests_api edges
  for (const file of files) {
    const fileKey = makeNodeKey('file', file.path);

    for (const imp of file.imports) {
      if (imp.isExternal && imp.externalPackage) {
        const extKey = makeNodeKey('external', imp.externalPackage);
        if (!nodeMap.has(extKey)) {
          nodeMap.set(extKey, {
            key: extKey,
            nodeKind: 'external',
            name: imp.externalPackage,
            qualifiedName: imp.externalPackage,
            path: imp.externalPackage,
            lines: [1, 1],
            metrics: { fanIn: 0, fanOut: 0 },
          });
        }
        addEdgeUnique(edgeMap, 'depends_on', fileKey, extKey, 'high', undefined, imp.line);
      } else if (imp.resolvedPath) {
        const targetFileKey = makeNodeKey('file', imp.resolvedPath);
        if (nodeMap.has(targetFileKey)) {
          addEdgeUnique(edgeMap, 'imports', fileKey, targetFileKey, 'high', undefined, imp.line);
          const targetSyms = symbolsByFile.get(imp.resolvedPath) ?? [];
          for (const importedName of imp.importedNames) {
            const symMatch = targetSyms.find(
              (s) => s.name === importedName || s.qualifiedName === importedName,
            );
            if (symMatch) {
              addEdgeUnique(edgeMap, 'uses', fileKey, symMatch.key, 'high', 'uses', imp.line);
            }
          }
        }
      }
    }

    // Route -> middleware & handler links
    for (const route of file.routes) {
      const routeKey = makeNodeKey('route', file.path, `${route.method}_${route.fullPath}`);
      for (const mw of route.middlewares) {
        const resolvedMw = resolveSymbolFromFile(file, mw);
        if (resolvedMw) {
          addEdgeUnique(
            edgeMap,
            'handles_route',
            routeKey,
            resolvedMw.symbol.key,
            resolvedMw.confidence,
            'middleware',
            route.line,
          );
        }
      }
      const resolvedHandler = resolveSymbolFromFile(file, route.handlerName);
      if (resolvedHandler) {
        const edgeKind: EdgeKind =
          route.framework === 'react-router' || route.framework === 'android'
            ? 'renders'
            : 'handles_route';
        addEdgeUnique(
          edgeMap,
          edgeKind,
          routeKey,
          resolvedHandler.symbol.key,
          resolvedHandler.confidence,
          route.framework === 'react-router' || route.framework === 'android' ? 'route' : 'handler',
          route.line,
        );
      }
    }

    // Symbol edges
    for (const sym of file.symbols) {
      for (const extName of sym.extendsNames) {
        const target = resolveSymbolFromFile(file, extName);
        if (target) {
          addEdgeUnique(edgeMap, 'extends', sym.key, target.symbol.key, target.confidence);
        }
      }
      for (const implName of sym.implementsNames) {
        const target = resolveSymbolFromFile(file, implName);
        if (target) {
          addEdgeUnique(edgeMap, 'implements', sym.key, target.symbol.key, target.confidence);
        }
      }
      for (const compName of sym.rendersComponents) {
        const target = resolveSymbolFromFile(file, compName);
        if (target) {
          addEdgeUnique(edgeMap, 'renders', sym.key, target.symbol.key, target.confidence);
        }
      }

      for (const call of sym.calls) {
        if (call.isDynamic) {
          unresolvedCalls++;
          continue;
        }

        if (call.isApiCall && call.httpMethod && call.apiPath) {
          const lookupKey = `${call.httpMethod.toUpperCase()} ${call.apiPath}`;
          const matches = routeNodeKeyMap.get(lookupKey) ?? [];
          if (matches.length === 1) {
            addEdgeUnique(
              edgeMap,
              'requests_api',
              sym.key,
              matches[0]!.key,
              'medium',
              `${call.httpMethod} ${call.apiPath}`,
              call.line,
            );
          } else {
            unresolvedCalls++;
          }
          continue;
        }

        if (call.isDbOp && call.modelName) {
          const target = resolveSymbolFromFile(file, call.modelName);
          if (target) {
            addEdgeUnique(
              edgeMap,
              'uses_model',
              sym.key,
              target.symbol.key,
              target.confidence,
              call.dbMethod,
              call.line,
            );
          } else {
            unresolvedCalls++;
          }
          continue;
        }

        const resolved = resolveSymbolFromFile(file, call.calleeName, call.receiverType);
        if (resolved) {
          addEdgeUnique(
            edgeMap,
            'calls',
            sym.key,
            resolved.symbol.key,
            resolved.confidence,
            call.conditionLabel,
            call.line,
          );
          // For same-package JVM/Kotlin cross-file calls without explicit import, also record file-level import dependency
          if (resolved.symbol.path !== file.path) {
            const targetFileKey = makeNodeKey('file', resolved.symbol.path);
            if (nodeMap.has(targetFileKey)) {
              addEdgeUnique(
                edgeMap,
                'imports',
                fileKey,
                targetFileKey,
                'medium',
                'same-package',
                call.line,
              );
            }
          }
        } else if (
          ![
            'console',
            'Math',
            'Object',
            'Array',
            'JSON',
            'Promise',
            'Number',
            'String',
            'Date',
            'res',
            'req',
            'System',
          ].includes(call.receiverName ?? '') &&
          ![
            'useState',
            'useEffect',
            'useCallback',
            'useMemo',
            'useRef',
            'setTimeout',
            'clearTimeout',
            'parseInt',
            'Number',
            'String',
            'Boolean',
            'next',
            'describe',
            'it',
            'test',
            'expect',
          ].includes(call.calleeName)
        ) {
          unresolvedCalls++;
        }
      }
    }
  }

  const nodes = Array.from(nodeMap.values());
  const edges = Array.from(edgeMap.values());

  // 3. Compute fan-in, fan-out, and entry-point reachability (exclude structural contains/exports edges)
  for (const e of edges) {
    if (e.edgeKind === 'contains' || e.edgeKind === 'exports') continue;
    const fromNode = nodeMap.get(e.from);
    const toNode = nodeMap.get(e.to);
    if (fromNode) fromNode.metrics.fanOut++;
    if (toNode) toNode.metrics.fanIn++;
  }

  // Entry-point reachability over file import edges
  const entryFileKeys = new Set<string>();
  for (const file of files) {
    if (
      file.isServerBootstrap ||
      file.hasMainMethod ||
      file.isScheduledJob ||
      file.routes.length > 0
    ) {
      entryFileKeys.add(makeNodeKey('file', file.path));
    }
  }
  const importAdj = new Map<string, string[]>();
  for (const e of edges) {
    if (e.edgeKind === 'imports') {
      const list = importAdj.get(e.from) ?? [];
      list.push(e.to);
      importAdj.set(e.from, list);
    }
  }
  const reachable = new Set<string>(entryFileKeys);
  const bfsQueue = Array.from(entryFileKeys);
  while (bfsQueue.length > 0) {
    const cur = bfsQueue.shift()!;
    for (const next of importAdj.get(cur) ?? []) {
      if (!reachable.has(next)) {
        reachable.add(next);
        bfsQueue.push(next);
      }
    }
  }
  for (const key of reachable) {
    const n = nodeMap.get(key);
    if (n) n.metrics.entryReachable = true;
  }

  const cycles = detectImportCycles(nodes, edges);
  const flows = inferExecutionFlows(files, nodes, edges);

  return {
    nodes,
    edges,
    cycles,
    unresolvedCalls,
    flows,
  };
}
