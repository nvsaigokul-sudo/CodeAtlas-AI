import { memo, useEffect, useMemo, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Background,
  Controls,
  Handle,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import { AlertTriangle, ExternalLink, List, Network, Search, Zap } from 'lucide-react';
import { apiRequest, ApiClientError } from '@/lib/api';
import { layoutGraphWithElk } from '@/lib/elkLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';

interface RelNode {
  key: string;
  nodeKind: string;
  name: string;
  qualifiedName: string;
  path: string;
  lines: [number, number];
  metrics?: { fanIn?: number; fanOut?: number; fileCount?: number; complexity?: number };
}

interface RelEdge {
  key: string;
  edgeKind: string;
  from: string;
  to: string;
  confidence: 'high' | 'medium' | 'low';
  count?: number;
}

interface RelationsResponse {
  level: 'directory' | 'file' | 'symbol';
  nodes: RelNode[];
  edges: RelEdge[];
  truncated: boolean;
  truncationReason?: string;
  cycles: Array<{ id: string; filePaths: string[]; nodeKeys: string[] }>;
}

interface NodeDetailResponse {
  node: RelNode;
  incoming: RelEdge[];
  outgoing: RelEdge[];
  findings: Array<{ id: string; ruleId: string; severity: string; title: string }>;
  permalink: string | null;
}

interface ImpactResponse {
  label: string;
  affected: Array<{ node: RelNode; depth: number; viaEdgeKind: string; confidence: string }>;
  truncated: boolean;
}

const RelationCustomNode = memo(({ data, selected }: NodeProps) => {
  const d = data as { label: string; kind: string; sub?: string; highlighted?: boolean };
  return (
    <div
      className={`w-[214px] rounded-[8px] border px-3 py-2 text-left shadow-[0_1px_3px_rgba(17,24,39,0.06)] transition-colors duration-150 ${
        selected || d.highlighted ? 'border-[#0F766E] bg-[#F0FDFA]' : 'border-[#D8D5CD] bg-white'
      }`}
    >
      <Handle type="target" position={Position.Left} className="!bg-[#0F766E]" />
      <div className="flex items-center justify-between gap-1">
        <span className="truncate font-mono text-xs font-medium text-[#14171A]">{d.label}</span>
        <span className="shrink-0 rounded bg-[#F3F2EC] px-1.5 py-0.5 font-mono text-[9px] uppercase text-[#525B65]">
          {d.kind}
        </span>
      </div>
      {d.sub && <div className="mt-0.5 truncate font-mono text-[10px] text-[#707A84]">{d.sub}</div>}
      <Handle type="source" position={Position.Right} className="!bg-[#0F766E]" />
    </div>
  );
});
RelationCustomNode.displayName = 'RelationCustomNode';

const nodeTypes = { relationNode: RelationCustomNode };

export function RelationsTab() {
  const { analysisId } = useParams<{ analysisId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialSelected = searchParams.get('node');

  const [level, setLevel] = useState<'directory' | 'file' | 'symbol'>(() => {
    if (initialSelected?.startsWith('function:') || initialSelected?.startsWith('method:')) {
      return 'symbol';
    }
    return initialSelected ? 'file' : 'directory';
  });
  const [viewMode, setViewMode] = useState<'graph' | 'table'>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'table' : 'graph',
  );
  const [edgeFilter, setEdgeFilter] = useState<string>('all');
  const [searchQ, setSearchQ] = useState('');
  const [manualSelectedKey, setSelectedKey] = useState<string | null>(null);
  const [showImpact, setShowImpact] = useState(false);
  const [layoutedNodes, setLayoutedNodes] = useState<Node[]>([]);

  const selectedKey = manualSelectedKey ?? initialSelected;

  const { data, isLoading, error } = useQuery({
    queryKey: ['relations', analysisId, level, edgeFilter],
    enabled: Boolean(analysisId),
    queryFn: () => {
      const qs = new URLSearchParams({ level });
      if (edgeFilter !== 'all') qs.set('types', edgeFilter);
      return apiRequest<RelationsResponse>(`/analyses/${analysisId}/relations?${qs.toString()}`);
    },
    retry: (c, err) => err instanceof ApiClientError && err.code === 'NOT_READY' && c < 10,
    retryDelay: 2500,
  });

  const { data: nodeDetail } = useQuery({
    queryKey: ['node-detail', analysisId, selectedKey],
    enabled: Boolean(analysisId && selectedKey),
    queryFn: () =>
      apiRequest<NodeDetailResponse>(
        `/analyses/${analysisId}/nodes/${encodeURIComponent(selectedKey!)}`,
      ),
  });

  const { data: impactData } = useQuery({
    queryKey: ['node-impact', analysisId, selectedKey],
    enabled: Boolean(analysisId && selectedKey && showImpact),
    queryFn: () =>
      apiRequest<ImpactResponse>(
        `/analyses/${analysisId}/nodes/${encodeURIComponent(selectedKey!)}/impact?depth=3`,
      ),
  });

  const filteredNodes = useMemo(() => {
    const list = data?.nodes ?? [];
    if (!searchQ.trim()) return list;
    const q = searchQ.toLowerCase();
    return list.filter((n) => n.name.toLowerCase().includes(q) || n.path.toLowerCase().includes(q));
  }, [data?.nodes, searchQ]);

  const neighborKeys = useMemo(() => {
    const s = new Set<string>();
    if (!selectedKey || !data) return s;
    s.add(selectedKey);
    for (const e of data.edges) {
      if (e.from === selectedKey) s.add(e.to);
      if (e.to === selectedKey) s.add(e.from);
    }
    return s;
  }, [selectedKey, data]);

  const rfEdges: Edge[] = useMemo(() => {
    const visibleKeys = new Set(filteredNodes.map((n) => n.key));
    return (data?.edges ?? [])
      .filter((e) => visibleKeys.has(e.from) && visibleKeys.has(e.to))
      .map((e) => {
        const isNeighborEdge = selectedKey && (e.from === selectedKey || e.to === selectedKey);
        return {
          id: e.key,
          source: e.from,
          target: e.to,
          label: e.count && e.count > 1 ? `${e.edgeKind} (${e.count})` : e.edgeKind,
          style: {
            stroke: isNeighborEdge ? '#0F766E' : '#B9B5AA',
            strokeWidth: isNeighborEdge ? 2 : 1.25,
          },
          labelStyle: { fill: '#525B65', fontSize: 10 },
          labelBgStyle: { fill: '#FAF9F6' },
        };
      });
  }, [data?.edges, filteredNodes, selectedKey]);

  useEffect(() => {
    let active = true;
    const rawNodes: Node[] = filteredNodes.map((n) => ({
      id: n.key,
      type: 'relationNode',
      position: { x: 0, y: 0 },
      selected: n.key === selectedKey,
      data: {
        label: n.name,
        kind: n.nodeKind,
        sub:
          n.nodeKind === 'directory'
            ? `${n.metrics?.fileCount ?? 0} files`
            : `in ${n.metrics?.fanIn ?? 0} · out ${n.metrics?.fanOut ?? 0}`,
        highlighted: neighborKeys.has(n.key),
      },
    }));

    layoutGraphWithElk(rawNodes, rfEdges, 'RIGHT').then((laid) => {
      if (active) setLayoutedNodes(laid);
    });
    return () => {
      active = false;
    };
  }, [filteredNodes, rfEdges, selectedKey, neighborKeys]);

  if (isLoading) {
    return <Skeleton className="h-[520px] w-full" />;
  }

  if (error || !data) {
    return (
      <div className="rounded-[10px] border border-[#E5E3DC] bg-white p-6 text-sm text-[#525B65]">
        Relations graph is still building or unavailable.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[#E5E3DC] bg-white p-3 shadow-[0_1px_2px_rgba(17,24,39,0.03)]">
        <div className="flex flex-wrap items-center gap-2">
          {(['directory', 'file', 'symbol'] as const).map((lvl) => (
            <Button
              key={lvl}
              size="sm"
              variant={level === lvl ? 'primary' : 'secondary'}
              onClick={() => setLevel(lvl)}
            >
              {lvl.charAt(0).toUpperCase() + lvl.slice(1)}
            </Button>
          ))}

          <select
            aria-label="Filter by edge type"
            value={edgeFilter}
            onChange={(e) => setEdgeFilter(e.target.value)}
            className="h-8 rounded-[6px] border border-[#D8D5CD] bg-white px-2.5 text-xs text-[#14171A] focus:border-[#0F766E] focus:outline-none"
          >
            <option value="all">All edges</option>
            <option value="imports">imports</option>
            <option value="calls">calls</option>
            <option value="handles_route">handles_route</option>
            <option value="uses_model">uses_model</option>
            <option value="requests_api">requests_api</option>
            <option value="depends_on">depends_on</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#707A84]" />
            <Input
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder="Filter nodes…"
              aria-label="Filter graph nodes"
              className="h-8 w-44 pl-8 text-xs"
            />
          </div>
          <Button
            size="sm"
            variant={viewMode === 'graph' ? 'primary' : 'secondary'}
            onClick={() => setViewMode('graph')}
          >
            <Network className="h-3.5 w-3.5" />
            <span>Graph</span>
          </Button>
          <Button
            size="sm"
            variant={viewMode === 'table' ? 'primary' : 'secondary'}
            onClick={() => setViewMode('table')}
          >
            <List className="h-3.5 w-3.5" />
            <span>Table</span>
          </Button>
        </div>
      </div>

      {/* Circular Dependency Notice */}
      {data.cycles.length > 0 && (
        <div className="flex items-start gap-2 rounded-[10px] border border-[#FDE68A] bg-[#FEFCE8] px-4 py-2.5 text-xs text-[#A16207]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <strong>{data.cycles.length} circular import cycle(s) detected (Tarjan SCC):</strong>{' '}
            {data.cycles.map((c) => c.filePaths.join(' <-> ')).join(' | ')}
          </div>
        </div>
      )}

      {data.truncated && (
        <div className="rounded-[8px] border border-[#E5E3DC] bg-white px-3.5 py-2 text-xs text-[#525B65]">
          {data.truncationReason ?? 'Graph too large, showing directory view.'}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        {/* Graph Canvas or Accessible Table View */}
        <div className="min-w-0 overflow-hidden rounded-[10px] border border-[#E5E3DC] bg-[#F7F6F2] shadow-[0_1px_2px_rgba(17,24,39,0.03)]">
          {viewMode === 'graph' ? (
            <div className="h-[540px] w-full">
              <ReactFlow
                nodes={layoutedNodes}
                edges={rfEdges}
                nodeTypes={nodeTypes}
                onlyRenderVisibleElements
                fitView
                onNodeClick={(_e, node) => {
                  setSelectedKey(node.id);
                  setShowImpact(false);
                  setSearchParams({ node: node.id });
                }}
              >
                <Background color="#D8D5CD" gap={20} />
                <Controls />
              </ReactFlow>
            </div>
          ) : (
            <div className="max-h-[540px] overflow-auto bg-white">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 border-b border-[#E5E3DC] bg-[#F6F5F0] text-[#525B65]">
                  <tr>
                    <th className="px-3.5 py-2.5 font-semibold">Node</th>
                    <th className="px-3.5 py-2.5 font-semibold">Kind</th>
                    <th className="px-3.5 py-2.5 font-semibold">Path</th>
                    <th className="px-3.5 py-2.5 font-semibold">Fan-in / Fan-out</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECEAE2]">
                  {filteredNodes.map((n) => (
                    <tr
                      key={n.key}
                      onClick={() => {
                        setSelectedKey(n.key);
                        setShowImpact(false);
                      }}
                      className={`cursor-pointer hover:bg-[#FAF9F6] ${
                        selectedKey === n.key ? 'bg-[#F0FDFA]' : ''
                      }`}
                    >
                      <td className="px-3.5 py-2 font-mono font-medium text-[#14171A]">{n.name}</td>
                      <td className="px-3.5 py-2 font-mono uppercase text-[#525B65]">
                        {n.nodeKind}
                      </td>
                      <td className="px-3.5 py-2 font-mono text-[#525B65]">{n.path}</td>
                      <td className="px-3.5 py-2 font-mono text-[#14171A]">
                        {n.metrics?.fanIn ?? 0} / {n.metrics?.fanOut ?? 0}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Node Side Panel */}
        <aside className="rounded-[10px] border border-[#E5E3DC] bg-white p-4 text-xs shadow-[0_1px_2px_rgba(17,24,39,0.03)]">
          {!selectedKey ? (
            <p className="leading-relaxed text-[#525B65]">
              Select any node in the graph or table to inspect its incoming/outgoing dependencies,
              source permalink, related findings, and reverse impact.
            </p>
          ) : !nodeDetail ? (
            <Skeleton className="h-48 w-full" />
          ) : (
            <div className="space-y-4">
              <div>
                <span className="rounded-[5px] border border-[#99F6E4] bg-[#F0FDFA] px-2 py-0.5 font-mono text-[10px] font-medium uppercase text-[#0F766E]">
                  {nodeDetail.node.nodeKind}
                </span>
                <h3 className="mt-2 break-all font-mono text-sm font-semibold text-[#14171A]">
                  {nodeDetail.node.qualifiedName}
                </h3>
                <p className="mt-0.5 break-all font-mono text-[11px] text-[#525B65]">
                  {nodeDetail.node.path}
                </p>
                {nodeDetail.permalink && (
                  <a
                    href={nodeDetail.permalink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 inline-flex items-center gap-1 font-medium text-[#0F766E] hover:underline"
                  >
                    <span>View on GitHub</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>

              <Button
                variant="secondary"
                size="sm"
                className="w-full"
                onClick={() => setShowImpact((v) => !v)}
              >
                <Zap className="h-3.5 w-3.5 text-[#A16207]" />
                <span>
                  {showImpact ? 'Hide Impact View' : 'Impact View (Potentially affected)'}
                </span>
              </Button>

              {showImpact && impactData && (
                <div className="space-y-1.5 rounded-[7px] border border-[#FDE68A] bg-[#FEFCE8] p-3">
                  <div className="font-semibold text-[#A16207]">
                    {impactData.label} ({impactData.affected.length})
                  </div>
                  {impactData.affected.length === 0 ? (
                    <p className="text-[#525B65]">No reverse dependents detected within depth 3.</p>
                  ) : (
                    <ul className="max-h-36 space-y-1 overflow-y-auto font-mono text-[11px] text-[#14171A]">
                      {impactData.affected.map((a) => (
                        <li key={a.node.key} className="truncate">
                          d{a.depth} · {a.node.name} ({a.viaEdgeKind})
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              <div>
                <h4 className="font-semibold text-[#14171A]">
                  Incoming ({nodeDetail.incoming.length})
                </h4>
                <ul className="mt-1.5 max-h-32 space-y-1 overflow-y-auto font-mono text-[11px] text-[#525B65]">
                  {nodeDetail.incoming.length === 0 ? (
                    <li>None detected</li>
                  ) : (
                    nodeDetail.incoming.map((e) => (
                      <li key={e.key} className="truncate">
                        {e.edgeKind} ← {e.from} ({e.confidence})
                      </li>
                    ))
                  )}
                </ul>
              </div>

              <div>
                <h4 className="font-semibold text-[#14171A]">
                  Outgoing ({nodeDetail.outgoing.length})
                </h4>
                <ul className="mt-1.5 max-h-32 space-y-1 overflow-y-auto font-mono text-[11px] text-[#525B65]">
                  {nodeDetail.outgoing.length === 0 ? (
                    <li>None detected</li>
                  ) : (
                    nodeDetail.outgoing.map((e) => (
                      <li key={e.key} className="truncate">
                        {e.edgeKind} → {e.to} ({e.confidence})
                      </li>
                    ))
                  )}
                </ul>
              </div>

              {nodeDetail.findings.length > 0 && (
                <div>
                  <h4 className="font-semibold text-[#14171A]">
                    Related Findings ({nodeDetail.findings.length})
                  </h4>
                  <ul className="mt-1.5 space-y-1 text-[11px] text-[#C2410C]">
                    {nodeDetail.findings.map((f) => (
                      <li key={f.id}>
                        [{f.ruleId}] {f.title}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
