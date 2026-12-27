import type { Coverage } from '@codeatlas/shared';

export interface SourceFile {
  path: string;
  content: string;
  sizeBytes: number;
  language: string;
}

export interface CallSite {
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

export interface SymbolInfo {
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
  calls: CallSite[];
  extendsNames: string[];
  implementsNames: string[];
  throwsNotImplemented?: boolean;
  usesReqBody?: boolean;
  hasValidationIndicator?: boolean;
  hasTryCatch?: boolean;
  emptyCatches: Array<{ startLine: number; endLine: number }>;
  conditionalBranches: Array<{ condition: string; line: number }>;
  hasResponseStatement?: boolean;
  rendersComponents: string[];
  annotations: string[];
}

export interface ImportInfo {
  specifier: string;
  resolvedPath?: string;
  isExternal: boolean;
  externalPackage?: string;
  importedNames: string[];
  line: number;
}

export interface ExportInfo {
  name: string;
  kind: string;
  line: number;
  isDefault: boolean;
}

export interface RouteInfo {
  method: string;
  path: string;
  fullPath: string;
  routerVar?: string;
  middlewares: string[];
  handlerName: string;
  filePath: string;
  line: number;
  framework: 'express' | 'spring' | 'react-router' | 'android' | 'ktor';
  hasAuthIndicator: boolean;
  isMutating: boolean;
}

export interface ModelInfo {
  name: string;
  filePath: string;
  line: number;
  framework: 'mongoose' | 'jpa' | 'kotlin_data' | 'prisma';
}

export interface ParseDiagnostic {
  path: string;
  line?: number;
  message: string;
  severity: 'error' | 'warning';
}

export interface ParseResult {
  path: string;
  language: string;
  lineCount: number;
  symbols: SymbolInfo[];
  imports: ImportInfo[];
  exports: ExportInfo[];
  calls: CallSite[];
  routes: RouteInfo[];
  models: ModelInfo[];
  todos: Array<{ kind: 'TODO' | 'FIXME' | 'STUB'; text: string; line: number }>;
  diagnostics: ParseDiagnostic[];
  parseFailed: boolean;
  corsWildcardWithCredentials: Array<{ line: number; snippet: string }>;
  unsafeCalls: Array<{ kind: 'eval' | 'exec' | 'sql_concat'; line: number; snippet: string }>;
  expressRouterMounts: Array<{ prefix: string; routerName: string; line: number }>;
  isScheduledJob: boolean;
  isServerBootstrap: boolean;
  hasMainMethod: boolean;
  isTestFile: boolean;
  packageName?: string;
  fieldTypes?: Record<string, string>;
}

export interface LanguageParser {
  supports(path: string): boolean;
  parse(file: SourceFile): Promise<ParseResult> | ParseResult;
}

export interface DependencyInfo {
  name: string;
  version: string;
  exactVersion?: string;
  ecosystem: 'npm' | 'Maven' | 'Gradle';
  dev: boolean;
  sourceFile: string;
}

export interface DiscoveredFile {
  path: string;
  absPath: string;
  sizeBytes: number;
  language: string;
  supportedForAst: boolean;
  isTestFile: boolean;
  isEnvFile: boolean;
  isLockfile: boolean;
}

export interface InventoryFile {
  path: string;
  language: string;
  sizeBytes: number;
  supportedForAst: boolean;
  isTestFile: boolean;
}

export interface DiscoveryResult {
  files: DiscoveredFile[];
  inventoryFiles: InventoryFile[];
  allManifestPaths: string[];
  envFiles: Array<{ path: string; content: string; hasValues: boolean }>;
  readmeFile?: { path: string; content: string };
  packageManifests: Array<{ path: string; content: string }>;
  lockfiles: Array<{ path: string; content: string }>;
  languageCounts: Record<string, number>;
  directoryTree: string[];
  coverage: Coverage;
}

export interface DetectionResult {
  languages: Record<string, number>;
  frameworks: string[];
  expressMajorVersion?: number;
  packageManagers: string[];
  testFrameworks: string[];
  dependencies: DependencyInfo[];
  entryPointFiles: string[];
}
