import crypto from 'node:crypto';
import {
  redactEnvContent,
  redactSecrets,
  type EvidenceKind,
  type RecommendationCategory,
  type Severity,
} from '@codeatlas/shared';
import type { BuiltGraph } from '@codeatlas/graph';

export interface EvidenceRecord {
  id: string;
  type: EvidenceKind;
  path: string;
  startLine: number;
  endLine: number;
  excerpt: string;
  parserFact: Record<string, unknown>;
  contentHash: string;
}

export interface FindingRecord {
  ruleId: string;
  fingerprint: string;
  category: RecommendationCategory;
  severity: Severity;
  status: 'confirmed' | 'potential';
  title: string;
  description: string;
  evidenceIds: string[];
  nodeKeys: string[];
  affectedFiles: string[];
  affectedSymbols: string[];
  recommendationTemplate: {
    reason: string;
    expectedBenefit: string;
    implementationApproach: string;
    verificationApproach: string;
  };
}

export interface RuleDependencyInput {
  name: string;
  version: string;
  exactVersion?: string;
  ecosystem: 'npm' | 'Maven' | 'Gradle';
  dev: boolean;
  sourceFile: string;
}

export interface RuleParseFileInput {
  path: string;
  language: string;
  lineCount: number;
  isTestFile: boolean;
  symbols: Array<{
    key: string;
    kind: string;
    name: string;
    qualifiedName: string;
    path: string;
    startLine: number;
    endLine: number;
    exported: boolean;
    isAsync?: boolean;
    complexity: number;
    usesReqBody?: boolean;
    hasValidationIndicator?: boolean;
    hasTryCatch?: boolean;
    emptyCatches: Array<{ startLine: number; endLine: number }>;
    throwsNotImplemented?: boolean;
  }>;
  routes: Array<{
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
  }>;
  todos: Array<{ kind: 'TODO' | 'FIXME' | 'STUB'; text: string; line: number }>;
  corsWildcardWithCredentials: Array<{ line: number; snippet: string }>;
  unsafeCalls: Array<{ kind: 'eval' | 'exec' | 'sql_concat'; line: number; snippet: string }>;
}

export interface RuleContext {
  parseResults: RuleParseFileInput[];
  fileContents: Map<string, string>;
  envFiles: Array<{ path: string; content: string; hasValues: boolean }>;
  readmeFile?: { path: string; content: string };
  dependencies: RuleDependencyInput[];
  expressMajorVersion?: number;
  graph: BuiltGraph;
  osvLookup?: (deps: RuleDependencyInput[]) => Promise<OsvLookupResult>;
  addEvidence: (input: {
    type: EvidenceKind;
    path: string;
    startLine: number;
    endLine: number;
    rawExcerpt: string;
    isEnv?: boolean;
    parserFact?: Record<string, unknown>;
  }) => string;
}

export interface OsvVulnerability {
  id: string;
  packageName: string;
  version: string;
  ecosystem: string;
  summary: string;
  severity: Severity;
  sourceFile: string;
  referenceUrl?: string;
}

export interface OsvLookupResult {
  performed: boolean;
  vulnerabilities: OsvVulnerability[];
  note?: string;
}

export interface RuleDefinition {
  id: string;
  name: string;
  run: (ctx: RuleContext) => Promise<FindingRecord[]> | FindingRecord[];
}

export function extractLines(
  content: string | undefined,
  startLine: number,
  endLine: number,
): string {
  if (!content) return '';
  const lines = content.split(/\r?\n/);
  const s = Math.max(0, startLine - 1);
  const e = Math.min(lines.length, Math.max(startLine, endLine));
  return lines.slice(s, e).join('\n');
}

export function makeFingerprint(parts: string[]): string {
  return crypto.createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 24);
}

export function createEvidenceStore() {
  const records: EvidenceRecord[] = [];
  const byHash = new Map<string, string>();

  function addEvidence(input: {
    type: EvidenceKind;
    path: string;
    startLine: number;
    endLine: number;
    rawExcerpt: string;
    isEnv?: boolean;
    parserFact?: Record<string, unknown>;
  }): string {
    const redacted = (
      input.isEnv ? redactEnvContent(input.rawExcerpt) : redactSecrets(input.rawExcerpt)
    ).slice(0, 2000);

    const contentHash = crypto
      .createHash('sha256')
      .update(`${input.type}|${input.path}|${input.startLine}|${input.endLine}|${redacted}`)
      .digest('hex');

    const existing = byHash.get(contentHash);
    if (existing) return existing;

    const id = `ev_${records.length + 1}`;
    records.push({
      id,
      type: input.type,
      path: input.path,
      startLine: Math.max(1, input.startLine),
      endLine: Math.max(1, input.endLine),
      excerpt: redacted,
      parserFact: input.parserFact ?? {},
      contentHash,
    });
    byHash.set(contentHash, id);
    return id;
  }

  return { records, addEvidence };
}
