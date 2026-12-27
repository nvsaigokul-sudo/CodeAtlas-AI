import { z } from 'zod';

export const ANALYZER_VERSION = '2.0.0';

export const DEFAULT_ANALYSIS_LIMITS = {
  maxArchiveBytes: 25 * 1024 * 1024, // 25 MB
  maxExtractedTextBytes: 60 * 1024 * 1024, // 60 MB
  maxArchiveEntries: 10_000,
  maxParsedFiles: 600,
  maxSingleFileBytes: 300 * 1024, // 300 KB
  maxParseTimePerFileMs: 5_000,
  maxTotalJobTimeMs: 10 * 60 * 1000,
  maxAiCallsPerAnalysis: 12,
  maxConcurrentJobs: 1,
  guestDailyAnalyses: 3,
  registeredDailyAnalyses: 10,
} as const;

export const ANALYSIS_STAGES = [
  'retrieve',
  'discover',
  'detect',
  'parse',
  'relate',
  'flow',
  'rules',
  'ai',
  'assemble',
] as const;

export type AnalysisStageName = (typeof ANALYSIS_STAGES)[number];

export const ANALYSIS_STATUSES = [
  'queued',
  'running',
  'succeeded',
  'partial',
  'failed',
  'cancelled',
] as const;
export type AnalysisStatus = (typeof ANALYSIS_STATUSES)[number];

export const STAGE_STATUSES = ['pending', 'running', 'done', 'skipped', 'failed'] as const;
export type StageStatus = (typeof STAGE_STATUSES)[number];

export const StageProgressSchema = z.object({
  stage: z.enum(ANALYSIS_STAGES),
  status: z.enum(STAGE_STATUSES),
  done: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
  message: z.string(),
  startedAt: z.string().optional(),
  completedAt: z.string().optional(),
});
export type StageProgress = z.infer<typeof StageProgressSchema>;

export const SseProgressEventSchema = z.object({
  stage: z.enum(ANALYSIS_STAGES),
  status: z.enum(STAGE_STATUSES),
  done: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
  message: z.string(),
  seq: z.number().int().nonnegative(),
  analysisStatus: z.enum(ANALYSIS_STATUSES).optional(),
});
export type SseProgressEvent = z.infer<typeof SseProgressEventSchema>;

export const CoverageSchema = z.object({
  totalFilesDiscovered: z.number().int().nonnegative(),
  filesParsed: z.number().int().nonnegative(),
  filesSkipped: z.number().int().nonnegative(),
  filesFailed: z.number().int().nonnegative(),
  skippedByReason: z.record(z.string(), z.number().int().nonnegative()),
  failedFiles: z.array(
    z.object({
      path: z.string(),
      reason: z.string(),
    }),
  ),
  unresolvedCalls: z.number().int().nonnegative(),
  rulesRun: z.number().int().nonnegative(),
  isPartialScope: z.boolean(),
  scopePath: z.string(),
});
export type Coverage = z.infer<typeof CoverageSchema>;

export const NODE_KINDS = [
  'directory',
  'file',
  'class',
  'interface',
  'function',
  'method',
  'route',
  'model',
  'external',
] as const;
export type NodeKind = (typeof NODE_KINDS)[number];

export const EDGE_KINDS = [
  'imports',
  'exports',
  'uses',
  'calls',
  'extends',
  'implements',
  'contains',
  'handles_route',
  'uses_model',
  'requests_api',
  'renders',
  'depends_on',
] as const;
export type EdgeKind = (typeof EDGE_KINDS)[number];

export const CONFIDENCE_LEVELS = ['high', 'medium', 'low'] as const;
export type Confidence = (typeof CONFIDENCE_LEVELS)[number];

export const FLOW_NODE_TYPES = [
  'entry',
  'component',
  'api_request',
  'route',
  'middleware',
  'controller',
  'service',
  'function',
  'database',
  'external_call',
  'response',
  'unresolved',
] as const;
export type FlowNodeType = (typeof FLOW_NODE_TYPES)[number];

export const SEVERITIES = ['critical', 'high', 'medium', 'low'] as const;
export type Severity = (typeof SEVERITIES)[number];

export const SEVERITY_RANK: Record<Severity, number> = {
  critical: 1,
  high: 2,
  medium: 3,
  low: 4,
};

export const RECOMMENDATION_CATEGORIES = [
  'security',
  'correctness',
  'missing_implementation',
  'error_handling',
  'architecture',
  'performance',
  'maintainability',
  'duplication',
  'testing',
  'documentation',
  'future_enhancement',
] as const;
export type RecommendationCategory = (typeof RECOMMENDATION_CATEGORIES)[number];

export const CATEGORY_PRIORITY_RANK: Record<RecommendationCategory, number> = {
  security: 1,
  correctness: 2,
  missing_implementation: 3,
  error_handling: 4,
  architecture: 5,
  performance: 6,
  maintainability: 7,
  duplication: 8,
  testing: 9,
  documentation: 10,
  future_enhancement: 11,
};

export const RECOMMENDATION_STATES = [
  'Identified',
  'Proposed',
  'Approved',
  'Rejected',
  'Dismissed',
  'Implemented',
  'Tested',
  'TestFailed',
  'Verified',
] as const;
export type RecommendationState = (typeof RECOMMENDATION_STATES)[number];

export const LEGAL_STATE_TRANSITIONS: Record<RecommendationState, RecommendationState[]> = {
  Identified: ['Proposed', 'Dismissed'],
  Proposed: ['Approved', 'Rejected'],
  Rejected: ['Proposed'],
  Approved: ['Implemented'],
  Implemented: ['Tested', 'TestFailed'],
  TestFailed: ['Proposed'],
  Tested: ['Verified', 'TestFailed'],
  Dismissed: [],
  Verified: [],
};

export function canTransitionState(from: RecommendationState, to: RecommendationState): boolean {
  return LEGAL_STATE_TRANSITIONS[from].includes(to);
}

export const EVIDENCE_KINDS = ['source', 'parser', 'metadata', 'advisory'] as const;
export type EvidenceKind = (typeof EVIDENCE_KINDS)[number];

export const EVIDENCE_LABELS = ['detected', 'inferred', 'ai_interpretation', 'unknown'] as const;
export type EvidenceLabel = (typeof EVIDENCE_LABELS)[number];

export const ClaimSchema = z.object({
  text: z.string().min(1).max(800),
  kind: z.enum(['interpretation', 'unknown']),
  evidenceIds: z.array(z.string()),
  confidence: z.enum(CONFIDENCE_LEVELS),
  uncertainty: z.string().max(300).optional(),
});
export type Claim = z.infer<typeof ClaimSchema>;

export function makeNodeKey(
  kind: NodeKind,
  filePath: string,
  qualifiedName?: string,
  signature?: string,
): string {
  const norm = filePath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!qualifiedName) {
    return `${kind}:${norm}`;
  }
  if (!signature) {
    return `${kind}:${norm}#${qualifiedName}`;
  }
  return `${kind}:${norm}#${qualifiedName}(${signature})`;
}

// Auth & API Request Schemas
export const RegisterSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Name is required')
      .max(80, 'Name must be 80 characters or fewer'),
    email: z.string().trim().toLowerCase().email('Enter a valid email address'),
    password: z
      .string()
      .min(10, 'Password must be at least 10 characters')
      .max(128, 'Password must be 128 characters or fewer'),
    confirmPassword: z.string(),
  })
  .strict()
  .refine((data) => data.password === data.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords must match',
  });

export const LoginSchema = z
  .object({
    email: z.string().trim().toLowerCase().email('Enter a valid email address'),
    password: z.string().min(1, 'Password is required').max(128),
    remember: z.boolean().default(false),
  })
  .strict();

export const VerifyEmailSchema = z
  .object({
    token: z.string().min(16).max(256),
  })
  .strict();

export const GoogleAuthSchema = z
  .object({
    credential: z.string().min(20),
    nonce: z.string().min(8).max(128),
  })
  .strict();

export const GoogleLinkSchema = z
  .object({
    credential: z.string().min(20),
    password: z.string().min(1).max(128),
  })
  .strict();

export const ForgotPasswordSchema = z
  .object({
    email: z.string().trim().toLowerCase().email('Enter a valid email address'),
  })
  .strict();

export const ResetPasswordSchema = z
  .object({
    token: z.string().min(16).max(256),
    password: z.string().min(10).max(128),
    confirmPassword: z.string(),
  })
  .strict()
  .refine((data) => data.password === data.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords must match',
  });

export const UpdateMeSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
  })
  .strict();

export const DeleteMeSchema = z
  .object({
    password: z.string().min(1).max(128).optional(),
    googleCredential: z.string().min(20).optional(),
  })
  .strict()
  .refine((d) => Boolean(d.password || d.googleCredential), {
    message: 'Provide your password or a fresh Google sign-in credential to confirm deletion.',
  });

export const RepoPreviewRequestSchema = z
  .object({
    url: z.string().trim().min(1).max(500),
  })
  .strict();

export const CreateAnalysisRequestSchema = z
  .object({
    url: z.string().trim().min(1).max(500),
    ref: z.string().trim().max(200).optional(),
    scopePath: z.string().trim().max(300).optional(),
  })
  .strict();

export const PatchHistorySchema = z
  .object({
    title: z.string().trim().min(1).max(100),
  })
  .strict();

export const CreateSearchHistorySchema = z
  .object({
    query: z.string().trim().min(1).max(100),
  })
  .strict();

export const PatchRecommendationSchema = z
  .object({
    state: z.literal('Dismissed').optional(),
    saved: z.boolean().optional(),
  })
  .strict()
  .refine((d) => d.state !== undefined || d.saved !== undefined, {
    message: 'Provide state or saved field.',
  });

export const ApprovalDecisionSchema = z
  .object({
    diffHash: z.string().regex(/^[a-f0-9]{64}$/i, 'Invalid SHA-256 diffHash'),
    decision: z.enum(['approve', 'reject']),
  })
  .strict();

export interface MeResponse {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  hasPassword?: boolean;
  hasGoogle?: boolean;
}
