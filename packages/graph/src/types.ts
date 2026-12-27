import type { Confidence, EdgeKind, FlowNodeType, NodeKind } from '@codeatlas/shared';

export interface GraphNode {
  key: string;
  nodeKind: NodeKind;
  name: string;
  qualifiedName: string;
  path: string;
  lines: [number, number];
  parentKey?: string;
  metrics: {
    fanIn: number;
    fanOut: number;
    complexity?: number;
    lineCount?: number;
    entryReachable?: boolean;
    fileCount?: number;
  };
  meta?: Record<string, unknown>;
}

export interface GraphEdge {
  key: string;
  edgeKind: EdgeKind;
  from: string;
  to: string;
  confidence: Confidence;
  label?: string;
  count?: number;
  line?: number;
}

export interface DependencyCycle {
  id: string;
  nodeKeys: string[];
  filePaths: string[];
  edges: Array<{ from: string; to: string }>;
}

export interface FlowNode {
  id: string;
  nodeKey?: string;
  type: FlowNodeType;
  name: string;
  path: string;
  lines: [number, number];
  purpose: string;
  confidence: Confidence;
  branchLabel?: string;
  inErrorPath?: boolean;
}

export interface FlowEdge {
  id: string;
  from: string;
  to: string;
  edgeKind: string;
  confidence: Confidence;
  label?: string;
  isBackEdge?: boolean;
}

export interface ExecutionFlow {
  entryKey: string;
  title: string;
  type: 'http_route' | 'ui_route' | 'main' | 'bootstrap' | 'scheduled_job' | 'call_graph';
  pathConfidence: Confidence;
  nodes: FlowNode[];
  edges: FlowEdge[];
  truncated: boolean;
}

export interface BuiltGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  cycles: DependencyCycle[];
  unresolvedCalls: number;
  flows: ExecutionFlow[];
}

// Structural input matching @codeatlas/analyzer ParseResult
export interface AnalyzerCallSite {
  calleeName: string;
  receiverName?: string;
  receiverType?: string;
  line: number;
  isApiCall?: boolean;
  httpMethod?: string;
  apiPath?: string;
  isDbOp?: boolean;
  modelName?: string;
  dbMethod?: string;
  isDynamic?: boolean;
  conditionLabel?: string;
  inTryBlock?: boolean;
  inCatchBlock?: boolean;
}

export interface AnalyzerSymbol {
  key: string;
  kind: 'class' | 'interface' | 'function' | 'method' | 'model';
  name: string;
  qualifiedName: string;
  signature?: string;
  path: string;
  startLine: number;
  endLine: number;
  exported: boolean;
  isAsync?: boolean;
  complexity: number;
  calls: AnalyzerCallSite[];
  extendsNames: string[];
  implementsNames: string[];
  hasTryCatch?: boolean;
  emptyCatches: Array<{ startLine: number; endLine: number }>;
  conditionalBranches: Array<{ condition: string; line: number }>;
  hasResponseStatement?: boolean;
  rendersComponents: string[];
  annotations: string[];
}

export interface AnalyzerImport {
  specifier: string;
  resolvedPath?: string;
  isExternal: boolean;
  externalPackage?: string;
  importedNames: string[];
  line: number;
}

export interface AnalyzerRoute {
  method: string;
  path: string;
  fullPath: string;
  middlewares: string[];
  handlerName: string;
  filePath: string;
  line: number;
  framework: 'express' | 'spring' | 'react-router' | 'android' | 'ktor';
  hasAuthIndicator: boolean;
  isMutating: boolean;
}

export interface AnalyzerFileResult {
  path: string;
  language: string;
  lineCount: number;
  symbols: AnalyzerSymbol[];
  imports: AnalyzerImport[];
  exports?: Array<{ name: string; kind: string; line: number; isDefault: boolean }>;
  routes: AnalyzerRoute[];
  isScheduledJob: boolean;
  isServerBootstrap: boolean;
  hasMainMethod: boolean;
  isTestFile: boolean;
  packageName?: string;
}

export interface RepositoryInventoryInput {
  inventoryFiles?: Array<{
    path: string;
    language: string;
    sizeBytes: number;
    supportedForAst: boolean;
    isTestFile: boolean;
  }>;
  directoryTree?: string[];
}
