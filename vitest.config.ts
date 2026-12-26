import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['packages/**/*.test.ts', 'apps/api/**/*.test.ts', 'tests/integration/**/*.test.ts'],
    testTimeout: 30000,
    hookTimeout: 30000,
    coverage: {
      provider: 'v8',
      include: [
        'packages/analyzer/src/**/*.ts',
        'packages/graph/src/**/*.ts',
        'packages/rules/src/**/*.ts',
        'packages/ai/src/**/*.ts',
      ],
    },
  },
  resolve: {
    alias: {
      '@codeatlas/shared': path.resolve(import.meta.dirname, 'packages/shared/src/index.ts'),
      '@codeatlas/analyzer': path.resolve(import.meta.dirname, 'packages/analyzer/src/index.ts'),
      '@codeatlas/graph': path.resolve(import.meta.dirname, 'packages/graph/src/index.ts'),
      '@codeatlas/rules': path.resolve(import.meta.dirname, 'packages/rules/src/index.ts'),
      '@codeatlas/ai': path.resolve(import.meta.dirname, 'packages/ai/src/index.ts'),
    },
  },
});
