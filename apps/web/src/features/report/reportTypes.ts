export interface ReportBlock {
  label: 'detected' | 'inferred' | 'ai_interpretation' | 'unknown';
  heading?: string;
  text: string;
  evidenceIds?: string[];
  items?: Array<Record<string, unknown>>;
}

export interface ReportSectionData {
  key: string;
  title: string;
  source: string;
  blocks: ReportBlock[];
}

export interface ReportFinding {
  id: string;
  ruleId: string;
  category: string;
  severity: string;
  status: string;
  confidence?: string;
  analysisMethod?: string;
  title: string;
  description: string;
  suggestedResolution?: string;
  lineReference?: string;
  evidenceIds: string[];
  nodeKeys: string[];
  affectedFiles: string[];
}

export interface ReportChartsData {
  findingsBySeverity: Array<{ severity: string; count: number }>;
  findingsByCategory: Array<{ category: string; count: number }>;
  languageDistribution: Array<{ language: string; files: number }>;
  topComplexFunctions: Array<{ name: string; path: string; complexity: number; line: number }>;
}

export interface ReportPayload {
  sections: ReportSectionData[];
  charts: ReportChartsData;
  aiStatus: 'available' | 'unavailable' | 'partial';
  aiProvider?: string;
  aiModel?: string;
  aiErrors?: string[];
  droppedAiClaims: number;
  limitations: string[];
  findings: ReportFinding[];
}

export interface RecommendationProductDetails {
  featureName?: string;
  relevanceToProject?: string;
  problemSolved?: string;
  intendedUsers?: string;
  expectedBenefit?: string;
  proposedFunctionality?: string;
  implementationApproach?: string;
  backendChanges?: string;
  frontendChanges?: string;
  databaseChanges?: string;
  externalIntegrations?: string;
  complexity?: string;
  priority?: string;
  relatedExistingModules?: string[];
  isProposedNewFeature?: boolean;
}

export interface ReportRecommendationItem {
  id: string;
  improvementType?: 'engineering' | 'product_feature';
  title: string;
  explanation: string;
  problemIdentified?: string;
  whyItMatters?: string;
  suggestedSolution?: string;
  reason: string;
  category: string;
  severity: string;
  complexity?: 'low' | 'medium' | 'high';
  confidence: string;
  priorityRank: number;
  evidenceIds: string[];
  affectedFiles: string[];
  affectedSymbols: string[];
  graphNodeKeys: string[];
  flowNodeIds: string[];
  expectedBenefit: string;
  implementationApproach: string;
  verificationApproach: string;
  productDetails?: RecommendationProductDetails | null;
  source?: 'deterministic' | 'ai_enhanced' | 'ai_generated';
  state: string;
  saved: boolean;
}

export interface RecommendationsPayload {
  items: ReportRecommendationItem[];
  engineeringCount?: number;
  productFeatureCount?: number;
  rulesRun?: number;
}

export type ReportSectionId =
  | 'executive_summary'
  | 'repository_overview'
  | 'project_understanding'
  | 'architecture'
  | 'dependency_analysis'
  | 'code_quality'
  | 'security'
  | 'performance'
  | 'technical_debt'
  | 'ai_engineering_assessment'
  | 'engineering_improvements'
  | 'product_feature_improvements'
  | 'findings_and_evidence'
  | 'charts_and_metrics';

export interface ReportNavItem {
  id: ReportSectionId;
  number: number;
  label: string;
  shortDescription: string;
  group: 'Overview' | 'Architecture' | 'Quality & Risk' | 'Recommendations' | 'Evidence & Metrics';
}

export const REPORT_NAV_SECTIONS: ReportNavItem[] = [
  {
    id: 'executive_summary',
    number: 1,
    label: 'Executive Summary',
    shortDescription: 'High-level analysis status, key counts, and verification scope.',
    group: 'Overview',
  },
  {
    id: 'repository_overview',
    number: 2,
    label: 'Repository Overview',
    shortDescription: 'Repository metadata, language distribution, and file coverage.',
    group: 'Overview',
  },
  {
    id: 'project_understanding',
    number: 3,
    label: 'Project Understanding',
    shortDescription: 'Intended purpose, core user workflows, and observed capabilities.',
    group: 'Overview',
  },
  {
    id: 'architecture',
    number: 4,
    label: 'Architecture Analysis',
    shortDescription: 'Application layers, entry points, modules, and directory structure.',
    group: 'Architecture',
  },
  {
    id: 'dependency_analysis',
    number: 5,
    label: 'Dependency Analysis',
    shortDescription: 'Module coupling, circular imports, and package manifests.',
    group: 'Architecture',
  },
  {
    id: 'code_quality',
    number: 6,
    label: 'Code Quality',
    shortDescription: 'Complexity hotspots, maintainability indicators, and testability.',
    group: 'Quality & Risk',
  },
  {
    id: 'security',
    number: 7,
    label: 'Security Assessment',
    shortDescription: 'Static security rules, advisory coverage, and posture notes.',
    group: 'Quality & Risk',
  },
  {
    id: 'performance',
    number: 8,
    label: 'Performance Assessment',
    shortDescription: 'Statically identifiable performance risks and complexity hotspots.',
    group: 'Quality & Risk',
  },
  {
    id: 'technical_debt',
    number: 9,
    label: 'Technical Debt',
    shortDescription: 'Maintainability debt, structural trade-offs, and refactoring targets.',
    group: 'Quality & Risk',
  },
  {
    id: 'ai_engineering_assessment',
    number: 10,
    label: 'AI Engineering Assessment',
    shortDescription: 'AI strengths, weaknesses, and prioritized engineering roadmap.',
    group: 'Quality & Risk',
  },
  {
    id: 'engineering_improvements',
    number: 11,
    label: 'Engineering Improvements',
    shortDescription: 'Evidence-backed technical fixes ranked by priority and effort.',
    group: 'Recommendations',
  },
  {
    id: 'product_feature_improvements',
    number: 12,
    label: 'Product Feature Improvements',
    shortDescription: 'Proposed new repository-specific capabilities and rollout guidance.',
    group: 'Recommendations',
  },
  {
    id: 'findings_and_evidence',
    number: 13,
    label: 'Findings and Evidence',
    shortDescription: 'Filterable findings register with expandable code evidence.',
    group: 'Evidence & Metrics',
  },
  {
    id: 'charts_and_metrics',
    number: 14,
    label: 'Charts and Metrics',
    shortDescription: 'Severity, language, category, and complexity visualizations.',
    group: 'Evidence & Metrics',
  },
];

export const SEV_COLORS: Record<string, string> = {
  critical: '#B91C1C',
  high: '#C2410C',
  medium: '#A16207',
  low: '#1D4ED8',
};

export const METHOD_LABELS: Record<string, { label: string; style: string }> = {
  deterministic_rule: {
    label: 'Deterministic rule',
    style: 'border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E]',
  },
  static_analysis: {
    label: 'Static analysis',
    style: 'border-[#BFDBFE] bg-[#EFF6FF] text-[#1D4ED8]',
  },
  ai_interpreted: {
    label: 'AI-interpreted',
    style: 'border-[#DDD6FE] bg-[#F5F3FF] text-[#5B21B6]',
  },
  unverified_hypothesis: {
    label: 'Unverified hypothesis',
    style: 'border-[#FDE68A] bg-[#FEFCE8] text-[#A16207]',
  },
};

export const COMPLEXITY_BADGE: Record<string, string> = {
  low: 'border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E]',
  medium: 'border-[#FDE68A] bg-[#FEFCE8] text-[#A16207]',
  high: 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]',
};
