import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { analyzeDirectory } from './index.js';

const FIXTURES = path.resolve(process.cwd(), 'tests/fixtures/repos');

describe('packages/analyzer — fixtures', () => {
  it('parses express-react fixture accurately (TS/React/Express/Mongoose)', async () => {
    const res = await analyzeDirectory(path.join(FIXTURES, 'express-react'));
    expect(res.discovery.coverage.filesParsed).toBeGreaterThanOrEqual(8);
    expect(res.discovery.coverage.filesFailed).toBe(0);
    expect(res.detection.frameworks).toContain('Express');
    expect(res.detection.frameworks).toContain('React');
    expect(res.detection.frameworks).toContain('Mongoose');
    expect(res.detection.expressMajorVersion).toBe(4);

    const allRoutes = res.parseResults.flatMap((r) => r.routes);
    expect(allRoutes.some((r) => r.method === 'GET' && r.fullPath === '/api/orders')).toBe(true);
    expect(allRoutes.some((r) => r.method === 'POST' && r.fullPath === '/api/orders')).toBe(true);
    expect(allRoutes.some((r) => r.framework === 'react-router' && r.fullPath === '/orders')).toBe(
      true,
    );

    // Relative import resolution (100% static relative imports)
    const indexFile = res.parseResults.find((r) => r.path === 'server/src/index.ts');
    const ordersImp = indexFile?.imports.find((i) => i.specifier === './routes/orders');
    expect(ordersImp?.resolvedPath).toBe('server/src/routes/orders.ts');
  });

  it('parses spring-rest Java fixture via web-tree-sitter WASM', async () => {
    const res = await analyzeDirectory(path.join(FIXTURES, 'spring-rest'));
    expect(res.discovery.coverage.filesParsed).toBe(5);
    expect(res.discovery.coverage.filesFailed).toBe(0);
    expect(res.detection.frameworks).toContain('Spring Boot');
    expect(res.detection.frameworks).toContain('Spring Data JPA');

    const routes = res.parseResults.flatMap((r) => r.routes);
    expect(routes.some((r) => r.method === 'GET' && r.fullPath === '/api/users')).toBe(true);
    expect(routes.some((r) => r.method === 'POST' && r.fullPath === '/api/users')).toBe(true);

    const appFile = res.parseResults.find((r) => r.path.endsWith('Application.java'));
    expect(appFile?.hasMainMethod).toBe(true);
    expect(appFile?.isServerBootstrap).toBe(true);
  });

  it('handles empty, unsupported, large-generated, and broken-syntax fixtures honestly', async () => {
    const emptyRes = await analyzeDirectory(path.join(FIXTURES, 'empty'));
    expect(emptyRes.discovery.coverage.filesParsed).toBe(0);

    const unsupRes = await analyzeDirectory(path.join(FIXTURES, 'unsupported'));
    expect(unsupRes.discovery.coverage.filesParsed).toBe(0);
    expect(unsupRes.detection.languages.Python).toBe(1);

    const genRes = await analyzeDirectory(path.join(FIXTURES, 'large-generated'));
    expect(genRes.discovery.coverage.filesParsed).toBe(1);
    expect(genRes.discovery.coverage.skippedByReason.excluded_dir).toBeGreaterThanOrEqual(1);
    expect(genRes.discovery.coverage.skippedByReason.minified).toBeGreaterThanOrEqual(1);
    expect(genRes.discovery.coverage.skippedByReason.generated).toBeGreaterThanOrEqual(1);

    const brokenRes = await analyzeDirectory(path.join(FIXTURES, 'broken-syntax'));
    expect(brokenRes.discovery.coverage.filesParsed).toBe(1);
    expect(brokenRes.discovery.coverage.filesFailed).toBe(1);
    expect(brokenRes.discovery.coverage.failedFiles[0]?.path).toBe('src/broken.ts');
  });
});
