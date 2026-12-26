import ELK from 'elkjs/lib/elk-api.js';
import type { Edge, Node } from '@xyflow/react';

const positionCache = new Map<string, Map<string, { x: number; y: number }>>();

let elkInstance: InstanceType<typeof ELK> | null = null;

function getElk() {
  if (!elkInstance) {
    elkInstance = new ELK({
      workerFactory: () => new Worker(new URL('elkjs/lib/elk-worker.min.js', import.meta.url)),
    });
  }
  return elkInstance;
}

export async function layoutGraphWithElk<T extends Record<string, unknown>>(
  nodes: Node<T>[],
  edges: Edge[],
  direction: 'RIGHT' | 'DOWN' = 'RIGHT',
): Promise<Node<T>[]> {
  if (nodes.length === 0) return nodes;

  const cacheKey = `${direction}|${nodes.map((n) => n.id).join(',')}|${edges
    .map((e) => `${e.source}->${e.target}`)
    .join(',')}`;

  const cached = positionCache.get(cacheKey);
  if (cached) {
    return nodes.map((n) => ({
      ...n,
      position: cached.get(n.id) ?? n.position,
    }));
  }

  const graph = {
    id: 'root',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': direction,
      'elk.spacing.nodeNode': '48',
      'elk.layered.spacing.nodeNodeBetweenLayers': '88',
    },
    children: nodes.map((n) => ({
      id: n.id,
      width: 210,
      height: 58,
    })),
    edges: edges.map((e) => ({
      id: e.id,
      sources: [e.source],
      targets: [e.target],
    })),
  };

  try {
    const res = await getElk().layout(graph);
    const posMap = new Map<string, { x: number; y: number }>();
    for (const child of res.children ?? []) {
      posMap.set(child.id, { x: child.x ?? 0, y: child.y ?? 0 });
    }
    positionCache.set(cacheKey, posMap);
    return nodes.map((n) => ({
      ...n,
      position: posMap.get(n.id) ?? { x: 0, y: 0 },
    }));
  } catch {
    // Fallback deterministic grid layout if worker fails in restricted environment
    const cols = Math.max(1, Math.ceil(Math.sqrt(nodes.length)));
    return nodes.map((n, idx) => ({
      ...n,
      position: { x: (idx % cols) * 250, y: Math.floor(idx / cols) * 100 },
    }));
  }
}
