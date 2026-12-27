import { makeNodeKey, type Confidence, type FlowNodeType } from '@codeatlas/shared';
import type {
  AnalyzerFileResult,
  AnalyzerSymbol,
  ExecutionFlow,
  FlowEdge,
  FlowNode,
  GraphEdge,
  GraphNode,
} from './types.js';
import { weakestConfidence } from './graphBuilder.js';

function classifySymbolFlowType(sym: AnalyzerSymbol | undefined, node: GraphNode): FlowNodeType {
  if (node.nodeKind === 'model') return 'database';
  if (node.nodeKind === 'route') return 'route';
  const p = node.path.toLowerCase();
  const n = node.name.toLowerCase();
  const anns = sym?.annotations ?? [];
  if (anns.some((a) => a.includes('@AndroidActivity')) || n === 'oncreate') return 'entry';
  if (anns.some((a) => a.includes('@Composable'))) return 'component';
  if (p.includes('middleware') || /auth|guard|middleware/i.test(n)) return 'middleware';
  if (
    p.includes('controller') ||
    p.includes('viewmodel') ||
    anns.some((a) => /Controller|ViewModel/.test(a))
  ) {
    return 'controller';
  }
  if (p.includes('service') || p.includes('api') || anns.some((a) => /Service/.test(a))) {
    return 'service';
  }
  if (p.includes('repository') || p.includes('model') || p.includes('dao')) return 'database';
  if (/\.(tsx|jsx)$/.test(p) && /^[A-Z]/.test(node.name)) return 'component';
  return 'function';
}

const FLOW_EDGE_KINDS = new Set([
  'calls',
  'handles_route',
  'requests_api',
  'renders',
  'uses_model',
]);

export function inferExecutionFlows(
  files: AnalyzerFileResult[],
  nodes: GraphNode[],
  edges: GraphEdge[],
  maxDepth = 6,
  maxNodes = 60,
): ExecutionFlow[] {
  const nodeMap = new Map(nodes.map((n) => [n.key, n]));
  const symbolMap = new Map<string, AnalyzerSymbol>();
  for (const f of files) {
    for (const s of f.symbols) symbolMap.set(s.key, s);
  }

  const outAdj = new Map<string, GraphEdge[]>();
  for (const e of edges) {
    if (!FLOW_EDGE_KINDS.has(e.edgeKind)) continue;
    const list = outAdj.get(e.from) ?? [];
    list.push(e);
    outAdj.set(e.from, list);
  }

  const flows: ExecutionFlow[] = [];

  function buildFlowFromEntry(
    entryKey: string,
    title: string,
    flowType: ExecutionFlow['type'],
    seedNodeKey: string,
    seedFlowType: FlowNodeType,
  ): ExecutionFlow {
    const flowNodes: FlowNode[] = [];
    const flowEdges: FlowEdge[] = [];
    const keyToFlowId = new Map<string, string>();
    const activeStack = new Set<string>();
    let truncated = false;
    let overallConfidence: Confidence = 'high';
    let edgeSeq = 1;

    const addFlowNode = (fn: FlowNode): string => {
      if (fn.nodeKey && keyToFlowId.has(fn.nodeKey)) {
        return keyToFlowId.get(fn.nodeKey)!;
      }
      flowNodes.push(fn);
      if (fn.nodeKey) keyToFlowId.set(fn.nodeKey, fn.id);
      return fn.id;
    };

    function dfs(
      currentKey: string,
      currentFlowId: string,
      depth: number,
      pathConf: Confidence,
    ): void {
      if (depth >= maxDepth) {
        if ((outAdj.get(currentKey)?.length ?? 0) > 0) truncated = true;
        return;
      }

      activeStack.add(currentKey);
      const currentNode = nodeMap.get(currentKey);
      const currentSym = symbolMap.get(currentKey);

      // Handle Express/Spring route middleware chain cleanly (route -> mw1 -> ... -> handler)
      if (currentNode?.nodeKind === 'route') {
        const outEdges = outAdj.get(currentKey) ?? [];
        const mwEdges = outEdges.filter((e) => e.label === 'middleware');
        const handlerEdges = outEdges.filter((e) => e.label !== 'middleware');

        let chainPrevId = currentFlowId;
        let chainConf = pathConf;

        for (const mwEdge of mwEdges) {
          const targetNode = nodeMap.get(mwEdge.to);
          if (!targetNode) continue;
          if (flowNodes.length >= maxNodes) {
            truncated = true;
            break;
          }
          chainConf = weakestConfidence(chainConf, mwEdge.confidence);
          overallConfidence = weakestConfidence(overallConfidence, chainConf);
          const mwId = addFlowNode({
            id: `fn-${flowNodes.length + 1}`,
            nodeKey: targetNode.key,
            type: 'middleware',
            name: targetNode.name,
            path: targetNode.path,
            lines: targetNode.lines,
            purpose: `Middleware ${targetNode.name}`,
            confidence: chainConf,
          });
          flowEdges.push({
            id: `fe-${edgeSeq++}`,
            from: chainPrevId,
            to: mwId,
            edgeKind: mwEdge.edgeKind,
            confidence: mwEdge.confidence,
            label: 'middleware',
          });
          chainPrevId = mwId;
        }

        for (const hEdge of handlerEdges) {
          const targetNode = nodeMap.get(hEdge.to);
          if (!targetNode) continue;
          if (flowNodes.length >= maxNodes) {
            truncated = true;
            break;
          }
          const nextConf = weakestConfidence(chainConf, hEdge.confidence);
          overallConfidence = weakestConfidence(overallConfidence, nextConf);
          const targetSym = symbolMap.get(targetNode.key);
          const hId = addFlowNode({
            id: `fn-${flowNodes.length + 1}`,
            nodeKey: targetNode.key,
            type: classifySymbolFlowType(targetSym, targetNode),
            name: targetNode.qualifiedName,
            path: targetNode.path,
            lines: targetNode.lines,
            purpose: `${hEdge.edgeKind === 'renders' ? 'Renders component' : 'Handles route'} ${targetNode.qualifiedName}`,
            confidence: nextConf,
          });
          flowEdges.push({
            id: `fe-${edgeSeq++}`,
            from: chainPrevId,
            to: hId,
            edgeKind: hEdge.edgeKind,
            confidence: hEdge.confidence,
            ...(hEdge.label ? { label: hEdge.label } : {}),
          });
          dfs(targetNode.key, hId, depth + 1, nextConf);
        }

        activeStack.delete(currentKey);
        return;
      }

      // Check unresolved API calls from this symbol (FL-03 / Section 7.3)
      if (currentSym) {
        const resolvedApiLabels = new Set(
          (outAdj.get(currentKey) ?? [])
            .filter((e) => e.edgeKind === 'requests_api')
            .map((e) => e.label),
        );
        for (const call of currentSym.calls) {
          if (call.isApiCall && call.httpMethod && call.apiPath) {
            const label = `${call.httpMethod} ${call.apiPath}`;
            if (!resolvedApiLabels.has(label) && flowNodes.length < maxNodes) {
              const unresId = `fn-${flowNodes.length + 1}`;
              flowNodes.push({
                id: unresId,
                type: 'unresolved',
                name: `Unresolved target (${label})`,
                path: currentSym.path,
                lines: [call.line, call.line],
                purpose: 'No unique matching server route detected statically',
                confidence: 'low',
              });
              flowEdges.push({
                id: `fe-${edgeSeq++}`,
                from: currentFlowId,
                to: unresId,
                edgeKind: 'requests_api',
                confidence: 'low',
                label,
              });
              overallConfidence = weakestConfidence(overallConfidence, 'low');
            }
          }
        }
      }

      const outEdges = outAdj.get(currentKey) ?? [];
      for (const edge of outEdges) {
        const targetNode = nodeMap.get(edge.to);
        if (!targetNode) continue;

        if (activeStack.has(targetNode.key) && keyToFlowId.has(targetNode.key)) {
          flowEdges.push({
            id: `fe-${edgeSeq++}`,
            from: currentFlowId,
            to: keyToFlowId.get(targetNode.key)!,
            edgeKind: edge.edgeKind,
            confidence: edge.confidence,
            label: 'recursive',
            isBackEdge: true,
          });
          continue;
        }

        if (flowNodes.length >= maxNodes) {
          truncated = true;
          break;
        }

        const nextConf = weakestConfidence(pathConf, edge.confidence);
        overallConfidence = weakestConfidence(overallConfidence, nextConf);

        // If edge is requests_api, insert an explicit api_request step before the server route (AC-03)
        let prevId = currentFlowId;
        if (edge.edgeKind === 'requests_api' && flowNodes.length + 1 < maxNodes) {
          const reqId = `fn-${flowNodes.length + 1}`;
          flowNodes.push({
            id: reqId,
            type: 'api_request',
            name: edge.label ?? `API ${targetNode.name}`,
            path: currentNode?.path ?? targetNode.path,
            lines: [edge.line ?? 1, edge.line ?? 1],
            purpose: `Client HTTP request ${edge.label ?? targetNode.name}`,
            confidence: nextConf,
          });
          flowEdges.push({
            id: `fe-${edgeSeq++}`,
            from: currentFlowId,
            to: reqId,
            edgeKind: 'requests_api',
            confidence: edge.confidence,
            ...(edge.label ? { label: edge.label } : {}),
          });
          prevId = reqId;
        }

        const targetSym = symbolMap.get(targetNode.key);
        const alreadyExists = keyToFlowId.has(targetNode.key);
        const targetFlowId = addFlowNode({
          id: `fn-${flowNodes.length + 1}`,
          nodeKey: targetNode.key,
          type: classifySymbolFlowType(targetSym, targetNode),
          name: targetNode.qualifiedName,
          path: targetNode.path,
          lines: targetNode.lines,
          purpose:
            targetNode.nodeKind === 'model'
              ? `Database model ${targetNode.name}`
              : targetNode.nodeKind === 'route'
                ? `Server route ${targetNode.name}`
                : `${targetNode.nodeKind} ${targetNode.qualifiedName}`,
          confidence: nextConf,
          ...(edge.label && edge.edgeKind === 'calls'
            ? { branchLabel: edge.label.slice(0, 60) }
            : {}),
        });

        flowEdges.push({
          id: `fe-${edgeSeq++}`,
          from: prevId,
          to: targetFlowId,
          edgeKind: edge.edgeKind,
          confidence: edge.confidence,
          ...(edge.label ? { label: edge.label.slice(0, 60) } : {}),
        });

        if (!alreadyExists) {
          dfs(targetNode.key, targetFlowId, depth + 1, nextConf);
        }
      }

      // Add response node ONLY if a detected response/return statement exists on a controller/handler (Section 19)
      if (
        currentSym?.hasResponseStatement &&
        (classifySymbolFlowType(currentSym, currentNode!) === 'controller' ||
          currentNode?.path.toLowerCase().includes('controller')) &&
        flowNodes.length < maxNodes
      ) {
        const respId = `fn-${flowNodes.length + 1}`;
        flowNodes.push({
          id: respId,
          type: 'response',
          name: `Response (${currentSym.name})`,
          path: currentSym.path,
          lines: [currentSym.endLine, currentSym.endLine],
          purpose: `Detected return/response statement in ${currentSym.name}`,
          confidence: pathConf,
        });
        flowEdges.push({
          id: `fe-${edgeSeq++}`,
          from: currentFlowId,
          to: respId,
          edgeKind: 'response',
          confidence: pathConf,
          label: currentSym.hasTryCatch ? 'try/catch response' : 'response',
        });
      }

      activeStack.delete(currentKey);
    }

    const seedNode = nodeMap.get(seedNodeKey);
    if (seedNode) {
      const rootId = addFlowNode({
        id: 'fn-1',
        nodeKey: seedNode.key,
        type: seedFlowType,
        name: seedNode.qualifiedName,
        path: seedNode.path,
        lines: seedNode.lines,
        purpose: `Entry point ${title}`,
        confidence: 'high',
      });
      dfs(seedNode.key, rootId, 0, 'high');
    }

    return {
      entryKey,
      title,
      type: flowType,
      pathConfidence: overallConfidence,
      nodes: flowNodes.slice(0, 200),
      edges: flowEdges,
      truncated,
    };
  }

  // 1. UI Routes (React Router & Android Activities/Screens) and HTTP Routes (Express / Spring / Ktor)
  const seenEntryKeys = new Set<string>();
  const coveredSymbolKeys = new Set<string>();

  const pushFlow = (flow: ExecutionFlow) => {
    if (seenEntryKeys.has(flow.entryKey)) return;
    seenEntryKeys.add(flow.entryKey);
    for (const fn of flow.nodes) {
      if (fn.nodeKey) coveredSymbolKeys.add(fn.nodeKey);
    }
    flows.push(flow);
  };

  for (const file of files) {
    if (file.isTestFile) continue;

    for (const route of file.routes) {
      const routeKey = makeNodeKey('route', file.path, `${route.method}_${route.fullPath}`);
      if (route.framework === 'react-router' || route.framework === 'android') {
        const labelPrefix = route.framework === 'android' ? route.method : 'UI Route';
        pushFlow(
          buildFlowFromEntry(
            routeKey,
            `${labelPrefix} ${route.fullPath} (${route.handlerName})`,
            'ui_route',
            routeKey,
            'entry',
          ),
        );
      } else {
        pushFlow(
          buildFlowFromEntry(
            routeKey,
            `${route.method} ${route.fullPath}`,
            'http_route',
            routeKey,
            'route',
          ),
        );
      }
    }

    // 2. Main methods / Scheduled jobs / Server bootstrap
    if (file.hasMainMethod) {
      const mainSym = file.symbols.find((s) => s.name === 'main');
      if (mainSym) {
        pushFlow(
          buildFlowFromEntry(
            mainSym.key,
            `main (${mainSym.qualifiedName})`,
            'main',
            mainSym.key,
            'entry',
          ),
        );
      }
    }

    if (file.isServerBootstrap && file.routes.length === 0) {
      const bootSym = file.symbols.find((s) => s.kind === 'function' || s.kind === 'class');
      if (bootSym) {
        pushFlow(
          buildFlowFromEntry(
            bootSym.key,
            `Server Bootstrap (${file.path})`,
            'bootstrap',
            bootSym.key,
            'entry',
          ),
        );
      }
    }

    if (file.isScheduledJob) {
      const jobSym =
        file.symbols.find((s) => s.annotations.some((a) => a.includes('Scheduled'))) ??
        file.symbols[0];
      if (jobSym) {
        pushFlow(
          buildFlowFromEntry(
            jobSym.key,
            `Scheduled Job (${jobSym.qualifiedName})`,
            'scheduled_job',
            jobSym.key,
            'entry',
          ),
        );
      }
    }
  }

  // 3. Static Call-Graph Entry Flows for uncovered exported/service/controller/viewmodel functions with genuine outgoing edges
  const inDegree = new Map<string, number>();
  for (const e of edges) {
    if (!FLOW_EDGE_KINDS.has(e.edgeKind)) continue;
    inDegree.set(e.to, (inDegree.get(e.to) ?? 0) + 1);
  }

  const callGraphCandidates: Array<{ sym: AnalyzerSymbol; score: number }> = [];
  for (const file of files) {
    if (file.isTestFile) continue;
    for (const sym of file.symbols) {
      if (sym.kind !== 'function' && sym.kind !== 'method') continue;
      if (coveredSymbolKeys.has(sym.key)) continue;
      const outEdges = outAdj.get(sym.key) ?? [];
      if (outEdges.length === 0) continue;
      const inDeg = inDegree.get(sym.key) ?? 0;
      const isEntryLike =
        /(?:index|main|app|viewmodel|controller|service|api|router|server|handler)/i.test(
          file.path,
        );
      // Prioritize true call-tree roots (inDegree === 0) and exported symbols in key modules
      const score =
        (inDeg === 0 ? 10 : 0) +
        (sym.exported ? 4 : 0) +
        (isEntryLike ? 4 : 0) +
        Math.min(outEdges.length, 6);
      callGraphCandidates.push({ sym, score });
    }
  }

  callGraphCandidates.sort((a, b) => b.score - a.score);
  const maxCallGraphFlows = flows.length === 0 ? 15 : 8;
  let addedCallGraphs = 0;
  for (const cand of callGraphCandidates) {
    if (addedCallGraphs >= maxCallGraphFlows) break;
    if (coveredSymbolKeys.has(cand.sym.key)) continue;
    const flow = buildFlowFromEntry(
      cand.sym.key,
      `Call Flow: ${cand.sym.qualifiedName}`,
      'call_graph',
      cand.sym.key,
      classifySymbolFlowType(cand.sym, nodeMap.get(cand.sym.key)!),
    );
    if (flow.nodes.length >= 2) {
      pushFlow(flow);
      addedCallGraphs++;
    }
  }

  return flows;
}
