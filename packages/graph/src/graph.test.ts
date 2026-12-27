import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { analyzeDirectory } from '@codeatlas/analyzer';
import { aggregateGraphView, buildRepositoryGraph, computeImpact } from './index.js';

const FIXTURES = path.resolve(process.cwd(), 'tests/fixtures/repos');

describe('packages/graph — multigraph, cycles, impact, and flows', () => {
  it('builds graph, detects circular imports via Tarjan SCC, and infers full Express+React flow (AC-03 & AC-04)', async () => {
    const analyzed = await analyzeDirectory(path.join(FIXTURES, 'express-react'));
    const graph = buildRepositoryGraph(analyzed.parseResults);

    // No dangling edges
    const nodeKeys = new Set(graph.nodes.map((n) => n.key));
    for (const edge of graph.edges) {
      expect(nodeKeys.has(edge.from), `Missing from node ${edge.from}`).toBe(true);
      expect(nodeKeys.has(edge.to), `Missing to node ${edge.to}`).toBe(true);
    }

    // Tarjan SCC detects utils/a.ts <-> utils/b.ts
    expect(graph.cycles.length).toBe(1);
    expect(graph.cycles[0]!.filePaths).toEqual(['server/src/utils/a.ts', 'server/src/utils/b.ts']);

    // Reverse impact from Order.ts reaches orderService and orderController
    const impact = computeImpact(graph.nodes, graph.edges, 'file:server/src/models/Order.ts', 3);
    const affectedPaths = impact.affected.map((a) => a.node.path);
    expect(affectedPaths).toContain('server/src/services/orderService.ts');

    // Directory aggregation works
    const dirView = aggregateGraphView(graph.nodes, graph.edges, graph.cycles, {
      level: 'directory',
    });
    expect(dirView.nodes.length).toBeGreaterThan(0);

    // AC-03: UI route /orders traces OrdersPage -> API request -> GET /api/orders -> requireAuth -> listOrders -> fetchAllOrders -> OrderModel -> response
    const uiFlow = graph.flows.find((f) => f.type === 'ui_route');
    expect(uiFlow).toBeDefined();
    const types = new Set(uiFlow!.nodes.map((n) => n.type));
    expect(types.has('component')).toBe(true);
    expect(types.has('api_request')).toBe(true);
    expect(types.has('route')).toBe(true);
    expect(types.has('middleware')).toBe(true);
    expect(types.has('controller')).toBe(true);
    expect(types.has('service')).toBe(true);
    expect(types.has('database')).toBe(true);
    expect(types.has('response')).toBe(true);
  });

  it('infers Spring Boot Java controller -> service -> repository flows', async () => {
    const analyzed = await analyzeDirectory(path.join(FIXTURES, 'spring-rest'));
    const graph = buildRepositoryGraph(analyzed.parseResults);

    const getUsersFlow = graph.flows.find((f) => f.title === 'GET /api/users');
    expect(getUsersFlow).toBeDefined();
    const names = getUsersFlow!.nodes.map((n) => n.name);
    expect(names.some((n) => n.includes('UserController.getUsers'))).toBe(true);
    expect(names.some((n) => n.includes('UserService.findAll'))).toBe(true);
    expect(names.some((n) => n.includes('UserRepository'))).toBe(true);
  });

  it('populates full directory hierarchy & file inventory even for unsupported-language repositories', async () => {
    const analyzed = await analyzeDirectory(path.join(FIXTURES, 'unsupported'));
    const graph = buildRepositoryGraph(analyzed.parseResults, {
      inventoryFiles: analyzed.discovery.inventoryFiles,
      directoryTree: analyzed.discovery.directoryTree,
    });

    const fileView = aggregateGraphView(graph.nodes, graph.edges, graph.cycles, { level: 'file' });
    expect(fileView.nodes.some((n) => n.path === 'main.py')).toBe(true);

    const dirView = aggregateGraphView(graph.nodes, graph.edges, graph.cycles, {
      level: 'directory',
    });
    expect(dirView.nodes.some((n) => n.path === '.')).toBe(true);
  });
});
