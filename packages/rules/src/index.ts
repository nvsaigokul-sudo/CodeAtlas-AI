import {
  CATEGORY_PRIORITY_RANK,
  SEVERITY_RANK,
  type Confidence,
  type RecommendationCategory,
  type Severity,
} from '@codeatlas/shared';
import {
  createEvidenceStore,
  type EvidenceRecord,
  type FindingRecord,
  type OsvLookupResult,
  type RuleContext,
  type RuleDefinition,
} from './types.js';
import {
  sec01HardcodedSecret,
  sec02CommittedEnv,
  sec03WildcardCors,
  sec04UnauthenticatedMutatingRoute,
  sec05UnsafeEvalExecSql,
  sec06VulnerableDependency,
} from './securityRules.js';
import {
  rel01EmptyCatch,
  rel02AsyncExpressNoErrorPath,
  rel03UnvalidatedRequestBody,
} from './reliabilityRules.js';
import {
  mnt01HighComplexity,
  mnt02DuplicatedBlock,
  mnt03CircularDependency,
  mnt04PossiblyUnusedExport,
  tst01UntestedModules,
  doc01MissingReadmeOrSetup,
  imp01TodoOrStub,
} from './maintainabilityRules.js';
import { queryOsvAdvisories } from './osvClient.js';

export * from './types.js';
export * from './osvClient.js';

export const ALL_RULES: RuleDefinition[] = [
  sec01HardcodedSecret,
  sec02CommittedEnv,
  sec03WildcardCors,
  sec04UnauthenticatedMutatingRoute,
  sec05UnsafeEvalExecSql,
  sec06VulnerableDependency,
  rel01EmptyCatch,
  rel02AsyncExpressNoErrorPath,
  rel03UnvalidatedRequestBody,
  mnt01HighComplexity,
  mnt02DuplicatedBlock,
  mnt03CircularDependency,
  mnt04PossiblyUnusedExport,
  tst01UntestedModules,
  doc01MissingReadmeOrSetup,
  imp01TodoOrStub,
];

export interface RankedRecommendation {
  findingFingerprints: string[];
  title: string;
  explanation: string;
  reason: string;
  category: RecommendationCategory;
  severity: Severity;
  confidence: Confidence;
  priorityRank: number;
  evidenceIds: string[];
  affectedFiles: string[];
  affectedSymbols: string[];
  graphNodeKeys: string[];
  flowNodeIds: string[];
  expectedBenefit: string;
  implementationApproach: string;
  verificationApproach: string;
  source: 'deterministic' | 'ai_enhanced';
}

export interface RuleEngineResult {
  evidence: EvidenceRecord[];
  findings: FindingRecord[];
  recommendations: RankedRecommendation[];
  rulesRun: number;
  osvStatus: { performed: boolean; note?: string };
}

export async function runRuleEngine(
  input: Omit<RuleContext, 'addEvidence'>,
): Promise<RuleEngineResult> {
  const store = createEvidenceStore();
  let osvStatus: { performed: boolean; note?: string } = { performed: true };

  const wrappedOsvLookup = async (deps: RuleContext['dependencies']): Promise<OsvLookupResult> => {
    const fn = input.osvLookup ?? queryOsvAdvisories;
    const res = await fn(deps);
    osvStatus = { performed: res.performed, ...(res.note ? { note: res.note } : {}) };
    return res;
  };

  const ctx: RuleContext = {
    ...input,
    osvLookup: wrappedOsvLookup,
    addEvidence: store.addEvidence,
  };

  const findings: FindingRecord[] = [];
  const seenFingerprints = new Set<string>();

  for (const rule of ALL_RULES) {
    const ruleFindings = await rule.run(ctx);
    for (const f of ruleFindings) {
      // Enforce 100% traceability (PRD Section 3): never emit a finding without evidence
      if (f.evidenceIds.length === 0) continue;
      if (seenFingerprints.has(f.fingerprint)) continue;
      seenFingerprints.add(f.fingerprint);
      findings.push(f);
    }
  }

  // Compute fan-in lookup for sorting tie-breaker (PRD Section 7.5)
  const fanInMap = new Map(input.graph.nodes.map((n) => [n.key, n.metrics.fanIn]));
  const flowNodeByGraphKey = new Map<string, string[]>();
  for (const flow of input.graph.flows) {
    for (const fn of flow.nodes) {
      if (fn.nodeKey) {
        const list = flowNodeByGraphKey.get(fn.nodeKey) ?? [];
        list.push(`${flow.entryKey}::${fn.id}`);
        flowNodeByGraphKey.set(fn.nodeKey, list);
      }
    }
  }

  const maxFanIn = (nodeKeys: string[]) =>
    nodeKeys.reduce((max, k) => Math.max(max, fanInMap.get(k) ?? 0), 0);

  // Priority order (PRD 7.5): category rank -> severity -> confidence (confirmed > potential) -> affected fan-in
  const sorted = [...findings].sort((a, b) => {
    const catDiff = CATEGORY_PRIORITY_RANK[a.category] - CATEGORY_PRIORITY_RANK[b.category];
    if (catDiff !== 0) return catDiff;
    const sevDiff = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
    if (sevDiff !== 0) return sevDiff;
    const confA = a.status === 'confirmed' ? 0 : 1;
    const confB = b.status === 'confirmed' ? 0 : 1;
    if (confA !== confB) return confA - confB;
    return maxFanIn(b.nodeKeys) - maxFanIn(a.nodeKeys);
  });

  const recommendations: RankedRecommendation[] = sorted.map((f, index) => {
    const flowIds = new Set<string>();
    for (const nk of f.nodeKeys) {
      for (const fid of flowNodeByGraphKey.get(nk) ?? []) flowIds.add(fid);
    }
    return {
      findingFingerprints: [f.fingerprint],
      title: f.title,
      explanation: f.description,
      reason: f.recommendationTemplate.reason,
      category: f.category,
      severity: f.severity,
      confidence: f.status === 'confirmed' ? 'high' : 'medium',
      priorityRank: index + 1,
      evidenceIds: f.evidenceIds,
      affectedFiles: f.affectedFiles,
      affectedSymbols: f.affectedSymbols,
      graphNodeKeys: f.nodeKeys,
      flowNodeIds: Array.from(flowIds),
      expectedBenefit: f.recommendationTemplate.expectedBenefit,
      implementationApproach: f.recommendationTemplate.implementationApproach,
      verificationApproach: f.recommendationTemplate.verificationApproach,
      source: 'deterministic',
    };
  });

  return {
    evidence: store.records,
    findings: sorted,
    recommendations,
    rulesRun: ALL_RULES.length,
    osvStatus,
  };
}
