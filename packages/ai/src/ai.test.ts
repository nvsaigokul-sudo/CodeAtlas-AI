import { describe, it, expect } from 'vitest';
import {
  validateClaims,
  validateProposedDiffPaths,
  NullProvider,
  createAiProvider,
  OllamaProvider,
  GeminiProvider,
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

    // Missing Gemini API key falls back to explicit NullProvider rather than crashing or faking
    const missingKey = createAiProvider({
      provider: 'gemini',
      nodeEnv: 'production',
      geminiApiKey: '',
    });
    expect(missingKey.name).toBe('null');
  });
});
