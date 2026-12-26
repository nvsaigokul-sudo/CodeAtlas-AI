import { z } from 'zod';

export type AiTask =
  | 'executive_summary'
  | 'section_explanation'
  | 'finding_recommendations'
  | 'final_assessment'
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
}

export interface AiStructuredResponse<T> {
  output: T;
  usage: TokenUsage;
  model: string;
}

export interface AiProvider {
  readonly name: string;
  generateStructured<T>(input: AiStructuredRequest<T>): Promise<AiStructuredResponse<T>>;
}

export class AiUnavailableError extends Error {
  constructor(message = 'AI provider is unavailable or disabled.') {
    super(message);
    this.name = 'AiUnavailableError';
  }
}
