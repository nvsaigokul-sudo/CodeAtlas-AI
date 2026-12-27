import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import {
  validateClaims,
  validateProposedDiffPaths,
  NullProvider,
  createAiProvider,
  OllamaProvider,
  GeminiProvider,
  resolveGeminiModel,
  sanitizeJsonSchemaForGemini,
  classifyGeminiError,
} from './index.js';

describe('packages/ai — strict claim validator (Test #12)', () => {
  const manifest = {
    suppliedEvidenceIds: new Set(['ev_1', 'ev_2']),
    fileLineCounts: new Map([['server/src/index.ts', 25]]),
    symbolNames: new Set(['startServer']),
  };

  it('accepts valid claims with real paths, lines, and evidence IDs', () => {
    const res = validateClaims(
      [
        {
          text: 'The server bootstraps in server/src/index.ts:1-10 using Express.',
          kind: 'interpretation',
          evidenceIds: ['ev_1'],
          confidence: 'high',
        },
      ],
      manifest,
    );
    expect(res.validClaims.length).toBe(1);
    expect(res.droppedCount).toBe(0);
  });

  it('rejects claims with missing/unknown evidence IDs, invented paths, out-of-range lines, and forbidden claims', () => {
    const res = validateClaims(
      [
        {
          text: 'No evidence provided here.',
          kind: 'interpretation',
          evidenceIds: [],
          confidence: 'medium',
        },
        {
          text: 'Unknown evidence reference.',
          kind: 'interpretation',
          evidenceIds: ['ev_999'],
          confidence: 'medium',
        },
        {
          text: 'Auth is handled in server/src/ghost.ts:1-5.',
          kind: 'interpretation',
          evidenceIds: ['ev_1'],
          confidence: 'high',
        },
        {
          text: 'Overflow line check in server/src/index.ts:1-999.',
          kind: 'interpretation',
          evidenceIds: ['ev_1'],
          confidence: 'high',
        },
        {
          text: 'All tests passed and the code is runtime verified and 100% secure.',
          kind: 'interpretation',
          evidenceIds: ['ev_2'],
          confidence: 'high',
        },
      ],
      manifest,
    );

    expect(res.validClaims.length).toBe(0);
    expect(res.droppedCount).toBe(5);
  });

  it('blocks disallowed patch targets (CI, lockfiles, manifests, env, unrelated files)', () => {
    expect(
      validateProposedDiffPaths(['.github/workflows/ci.yml'], ['.github/workflows/ci.yml']).ok,
    ).toBe(false);
    expect(validateProposedDiffPaths(['package-lock.json'], ['package-lock.json']).ok).toBe(false);
    expect(validateProposedDiffPaths(['.env'], ['.env']).ok).toBe(false);
    expect(validateProposedDiffPaths(['other.ts'], ['server/src/index.ts']).ok).toBe(false);
    expect(validateProposedDiffPaths(['server/src/index.ts'], ['server/src/index.ts']).ok).toBe(
      true,
    );
  });

  it('NullProvider throws AiUnavailableError cleanly (AC-06)', async () => {
    const provider = new NullProvider();
    await expect(
      provider.generateStructured({
        task: 'executive_summary',
        system: '',
        data: {},
        schema: {} as never,
        maxOutputTokens: 100,
        signal: new AbortController().signal,
      }),
    ).rejects.toThrow(/unavailable|disabled/i);
  });

  it('enforces shared provider factory rules and production safety guards', () => {
    // Local dev creates OllamaProvider cleanly
    const ollama = createAiProvider({
      provider: 'ollama',
      nodeEnv: 'development',
      ollamaBaseUrl: 'http://localhost:11434',
      ollamaModel: 'qwen3.5:4b',
    });
    expect(ollama).toBeInstanceOf(OllamaProvider);
    expect(ollama.name).toBe('ollama');
    expect(ollama.modelName).toBe('qwen3.5:4b');

    // Production strictly forbids Ollama
    expect(() =>
      createAiProvider({
        provider: 'ollama',
        nodeEnv: 'production',
        ollamaModel: 'qwen3.5:4b',
      }),
    ).toThrow(/forbidden in production/i);

    // Production with Gemini + API key returns GeminiProvider with verified default model
    const gemini = createAiProvider({
      provider: 'gemini',
      nodeEnv: 'production',
      geminiApiKey: 'test-key-not-real',
      geminiModel: 'gemini-2.5-flash',
    });
    expect(gemini).toBeInstanceOf(GeminiProvider);
    expect(gemini.name).toBe('gemini');
    expect(gemini.modelName).toBe('gemini-2.5-flash');

    // Missing Gemini API key falls back to explicit NullProvider with diagnostic reason
    const missingKey = createAiProvider({
      provider: 'gemini',
      nodeEnv: 'production',
      geminiApiKey: '',
    });
    expect(missingKey).toBeInstanceOf(NullProvider);
    expect(missingKey.name).toBe('null');
    expect((missingKey as NullProvider).unavailableReason).toContain('GEMINI_API_KEY');

    // Supports GOOGLE_API_KEY fallback and strips accidental quotes/whitespace
    const viaGoogleKey = createAiProvider({
      provider: 'gemini',
      nodeEnv: 'production',
      googleApiKey: '  "test-google-key-not-real"  ',
      model: 'gemini-3.8-flash',
    });
    expect(viaGoogleKey).toBeInstanceOf(GeminiProvider);
    expect(viaGoogleKey.modelName).toBe('gemini-2.5-flash');
  });

  it('resolves legacy/unsupported Gemini models to gemini-2.5-flash and preserves valid ones', () => {
    expect(resolveGeminiModel(undefined)).toBe('gemini-2.5-flash');
    expect(resolveGeminiModel('')).toBe('gemini-2.5-flash');
    expect(resolveGeminiModel('gemini-3.8-flash')).toBe('gemini-2.5-flash');
    expect(resolveGeminiModel('gemini-pro')).toBe('gemini-2.5-flash');
    expect(resolveGeminiModel('gemini-1.5-flash-001')).toBe('gemini-2.5-flash');
    expect(resolveGeminiModel('"gemini-2.5-pro"')).toBe('gemini-2.5-pro');
  });

  it('strips Zod v4 unsupported JSON schema meta-keywords for Gemini structured output', () => {
    const schema = z.object({
      summary: z.string(),
      items: z
        .array(
          z.object({
            name: z.string(),
            score: z.number().default(1),
          }),
        )
        .default([]),
    });
    const raw = z.toJSONSchema(schema);
    const cleaned = sanitizeJsonSchemaForGemini(raw) as Record<string, unknown>;
    const serialized = JSON.stringify(cleaned);
    expect(serialized).not.toContain('"$schema"');
    expect(serialized).not.toContain('"additionalProperties"');
    expect(serialized).not.toContain('"default"');
    expect(cleaned.type).toBe('object');
  });

  it('classifies Gemini auth, quota, model-not-found, timeout, and schema errors without leaking secrets', () => {
    const syntheticKey = ['AIza', 'SyFakeSecretKey123456789012345678'].join('');
    const auth = classifyGeminiError(
      new Error(`400 API_KEY_INVALID: API key not valid for ${syntheticKey}`),
      'gemini-2.5-flash',
    );
    expect(auth.category).toBe('auth');
    expect(auth.retryable).toBe(false);
    expect(auth.safeMessage).not.toContain('AIzaSy');

    const quota = classifyGeminiError(
      new Error('429 RESOURCE_EXHAUSTED: Quota exceeded for requests per minute'),
      'gemini-2.5-flash',
    );
    expect(quota.category).toBe('quota');
    expect(quota.retryable).toBe(true);
    expect(quota.safeMessage).toContain('quota');

    const notFound = classifyGeminiError(
      new Error('404 NOT_FOUND: models/gemini-3.8-flash is not found for API version v1beta'),
      'gemini-3.8-flash',
    );
    expect(notFound.category).toBe('model_not_found');
    expect(notFound.retryable).toBe(false);
    expect(notFound.safeMessage).toContain('gemini-2.5-flash');

    const timeout = classifyGeminiError(
      new Error('Request timed out after 45s'),
      'gemini-2.5-flash',
    );
    expect(timeout.category).toBe('timeout');
    expect(timeout.retryable).toBe(true);

    const schemaErr = classifyGeminiError(
      new Error('400 INVALID_ARGUMENT: Unknown name "$schema" in responseJsonSchema'),
      'gemini-2.5-flash',
    );
    expect(schemaErr.category).toBe('schema');
    expect(schemaErr.retryable).toBe(true);
  });
});
