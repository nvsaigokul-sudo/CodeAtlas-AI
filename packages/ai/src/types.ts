import { z } from 'zod';

export type AiTask =
  | 'executive_summary'
  | 'section_explanation'
  | 'finding_recommendations'
  | 'final_assessment'
  | 'repository_understanding'
  | 'engineering_assessment'
  | 'engineering_improvements'
  | 'product_features'
  | 'diff_proposal';

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface AiStructuredRequest<T> {
  task: AiTask;
  system: string;
  data: unknown;
  schema: z.ZodType<T>;
  maxOutputTokens: number;
  signal: AbortSignal;
  timeoutMs?: number;
}

export interface AiStructuredResponse<T> {
  output: T;
  usage: TokenUsage;
  model: string;
  provider?: string;
}

export interface AiHealthStatus {
  provider: string;
  model: string;
  available: boolean;
  checkedAt: string;
  reason?: string;
}

export interface AiProvider {
  readonly name: string;
  readonly modelName: string;
  generateStructured<T>(input: AiStructuredRequest<T>): Promise<AiStructuredResponse<T>>;
  checkHealth?(signal?: AbortSignal): Promise<AiHealthStatus>;
}

export class AiUnavailableError extends Error {
  constructor(message = 'AI provider is unavailable or disabled.') {
    super(message);
    this.name = 'AiUnavailableError';
  }
}
