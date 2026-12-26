import { memo, useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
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
import { AlertCircle, GitBranch, ListTree, Network } from 'lucide-react';
import { apiRequest, ApiClientError } from '@/lib/api';
import { layoutGraphWithElk } from '@/lib/elkLayout';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { EvidenceOriginBadge } from '@/components/shared/EvidenceBadge';

interface FlowSummary {
  id: string;
  entryKey: string;
  title: string;
  type: string;
  pathConfidence: 'high' | 'medium' | 'low';
  nodeCount: number;
  truncated: boolean;
}

interface FlowNodeItem {
  id: string;
  nodeKey?: string;
  type: string;
  name: string;
  path: string;
  lines: [number, number];
  purpose: string;
  confidence: 'high' | 'medium' | 'low';
  branchLabel?: string;
}

interface FlowEdgeItem {
  id: string;
  from: string;
  to: string;
  edgeKind: string;
  confidence: 'high' | 'medium' | 'low';
  label?: string;
  isBackEdge?: boolean;
}

interface FlowDetailResponse {
  id: string;
  entryKey: string;
  title: string;
  type: string;
  pathConfidence: 'high' | 'medium' | 'low';
  nodes: FlowNodeItem[];
  edges: FlowEdgeItem[];
  truncated: boolean;
  banner: string;
}

const TYPE_ACCENTS: Record<string, string> = {
  entry: 'border-l-[#0F766E]',
  component: 'border-l-[#0F766E]',
  api_request: 'border-l-[#1D4ED8]',
  route: 'border-l-[#0F766E]',
  middleware: 'border-l-[#A16207]',
  controller: 'border-l-[#0F766E]',
  service: 'border-l-[#0F766E]',
  database: 'border-l-[#C2410C]',
  response: 'border-l-[#0F766E]',
  unresolved: 'border-l-[#B91C1C]',
  function: 'border-l-[#707A84]',
};

const FlowCustomNode = memo(({ data, selected }: NodeProps) => {
  const d = data as { item: FlowNodeItem };
  const accent = TYPE_ACCENTS[d.item.type] ?? 'border-l-[#707A84]';
  return (
    <div
      className={`w-[216px] rounded-[8px] border border-l-[3px] px-3 py-2 text-left shadow-[0_1px_3px_rgba(17,24,39,0.06)] transition-colors ${accent} ${
        selected ? 'border-[#0F766E] bg-[#F0FDFA]' : 'border-[#D8D5CD] bg-white'
      }`}
    >
      <Handle type="target" position={Position.Left} className="!bg-[#0F766E]" />
      <div className="flex items-center justify-between gap-1">
        <span className="truncate font-mono text-xs font-semibold text-[#14171A]">
          {d.item.name}
        </span>
        <span className="shrink-0 rounded bg-[#F3F2EC] px-1.5 py-0.5 font-mono text-[9px] uppercase text-[#525B65]">
          {d.item.type}
        </span>
      </div>
      <div className="mt-0.5 truncate font-mono text-[10px] text-[#707A84]">
        {d.item.path}:{d.item.lines[0]}
      </div>
      <Handle type="source" position={Position.Right} className="!bg-[#0F766E]" />
    </div>
  );
});
FlowCustomNode.displayName = 'FlowCustomNode';

const nodeTypes = { flowNode: FlowCustomNode };

export function FlowchartTab() {
  const { analysisId } = useParams<{ analysisId: string }>();
  const [searchParams] = useSearchParams();
  const initialFlowParam = searchParams.get('node');

  const [manualFlowId, setSelectedFlowId] = useState<string | null>(null);
  const [manualNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'canvas' | 'outline'>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'outline' : 'canvas',
  );
  const [layoutedNodes, setLayoutedNodes] = useState<Node[]>([]);

  const {
    data: flowsList,
    isLoading,
    error,
  } = useQuery({
    queryKey: ['flows', analysisId],
    enabled: Boolean(analysisId),
    queryFn: () => apiRequest<{ items: FlowSummary[] }>(`/analyses/${analysisId}/flows`),
    retry: (c, err) => err instanceof ApiClientError && err.code === 'NOT_READY' && c < 10,
    retryDelay: 2500,
  });

  const derivedSelection = useMemo(() => {
    const items = flowsList?.items ?? [];
    if (items.length === 0) return { flowId: null as string | null, nodeId: null as string | null };
    if (initialFlowParam) {
      const [entryKey, fnId] = initialFlowParam.split('::');
      const matched = items.find((f) => f.entryKey === entryKey);
      if (matched) return { flowId: matched.id, nodeId: fnId ?? null };
    }
    const preferred = items.find((f) => f.type === 'ui_route') ?? items[0]!;
    return { flowId: preferred.id, nodeId: null };
  }, [flowsList, initialFlowParam]);

  const selectedFlowId = manualFlowId ?? derivedSelection.flowId;
  const selectedNodeId = manualNodeId ?? derivedSelection.nodeId;

  const { data: detail } = useQuery({
    queryKey: ['flow-detail', analysisId, selectedFlowId],
    enabled: Boolean(analysisId && selectedFlowId),
    queryFn: () =>
      apiRequest<FlowDetailResponse>(`/analyses/${analysisId}/flows/${selectedFlowId}`),
  });

  const selectedPathEdgeIds = useMemo(() => {
    const set = new Set<string>();
    if (!detail || !selectedNodeId) return set;
    for (const e of detail.edges) {
      if (e.from === selectedNodeId || e.to === selectedNodeId) {
        set.add(e.id);
      }
    }
    return set;
  }, [detail, selectedNodeId]);

  const rfEdges: Edge[] = useMemo(() => {
    return (detail?.edges ?? []).map((e) => ({
      id: e.id,
      source: e.from,
      target: e.to,
      label: e.label ?? e.edgeKind,
      className: selectedPathEdgeIds.has(e.id) ? 'selected-flow-path' : undefined,
      style: {
        stroke: selectedPathEdgeIds.has(e.id) ? '#0F766E' : '#B9B5AA',
        strokeWidth: selectedPathEdgeIds.has(e.id) ? 2.2 : 1.4,
      },
      labelStyle: { fill: '#525B65', fontSize: 10 },
      labelBgStyle: { fill: '#FAF9F6' },
    }));
  }, [detail?.edges, selectedPathEdgeIds]);

  useEffect(() => {
    let active = true;
    const rawNodes: Node[] = (detail?.nodes ?? []).map((item) => ({
      id: item.id,
      type: 'flowNode',
      position: { x: 0, y: 0 },
      selected: item.id === selectedNodeId,
      data: { item },
    }));

    layoutGraphWithElk(rawNodes, rfEdges, 'RIGHT').then((laid) => {
      if (active) setLayoutedNodes(laid);
    });
    return () => {
      active = false;
    };
  }, [detail?.nodes, rfEdges, selectedNodeId]);

  if (isLoading) return <Skeleton className="h-[520px] w-full" />;

  if (error || !flowsList) {
    return (
      <div className="rounded-[10px] border border-[#E5E3DC] bg-white p-6 text-sm text-[#525B65]">
        Execution flows are still being inferred or are not yet ready.
      </div>
    );
  }

  const selectedNode = detail?.nodes.find((n) => n.id === selectedNodeId) ?? detail?.nodes[0];

  return (
    <div className="space-y-4">
      {/* Permanent Static-Inference Banner */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[#BFDBFE] bg-[#EFF6FF] px-4 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2 font-medium text-[#1E3A8A]">
          <AlertCircle className="h-4 w-4 text-[#1D4ED8]" />
          <span>Statically inferred. Not runtime verified.</span>
          <EvidenceOriginBadge label="inferred" />
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant={viewMode === 'canvas' ? 'primary' : 'secondary'}
            onClick={() => setViewMode('canvas')}
          >
            <GitBranch className="h-3.5 w-3.5" />
            <span>Flowchart</span>
          </Button>
          <Button
            size="sm"
            variant={viewMode === 'outline' ? 'primary' : 'secondary'}
            onClick={() => setViewMode('outline')}
          >
            <ListTree className="h-3.5 w-3.5" />
            <span>Outline</span>
          </Button>
        </div>
      </div>

      {flowsList.items.length === 0 ? (
        <div className="rounded-[10px] border border-[#E5E3DC] bg-white p-6 text-sm text-[#525B65] shadow-[0_1px_2px_rgba(17,24,39,0.03)]">
          <h3 className="font-semibold text-[#14171A]">No supported flow patterns detected</h3>
          <p className="mt-1.5 text-xs leading-relaxed">
            Supported v1 entry patterns include Express routers, React Router routes, Spring
            @RestController mappings, main methods, server bootstraps, and @Scheduled/cron jobs. No
            synthetic fallback flow is shown.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[248px_minmax(0,1fr)_300px]">
          {/* Entry Point List */}
          <aside className="rounded-[10px] border border-[#E5E3DC] bg-white p-3 shadow-[0_1px_2px_rgba(17,24,39,0.03)]">
            <h2 className="px-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#707A84]">
              Entry Points ({flowsList.items.length})
            </h2>
            <ul className="mt-2 max-h-[500px] space-y-1 overflow-y-auto">
              {flowsList.items.map((flow) => (
                <li key={flow.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedFlowId(flow.id);
                      setSelectedNodeId(null);
                    }}
                    className={`w-full rounded-[7px] border px-2.5 py-2 text-left text-xs transition-colors cursor-pointer ${
                      selectedFlowId === flow.id
                        ? 'border-[#99F6E4] bg-[#F0FDFA] text-[#14171A]'
                        : 'border-transparent text-[#525B65] hover:bg-[#FAF9F6]'
                    }`}
                  >
                    <div className="truncate font-mono font-medium text-[#14171A]">
                      {flow.title}
                    </div>
                    <div className="mt-0.5 flex items-center justify-between font-mono text-[10px] uppercase text-[#707A84]">
                      <span>{flow.type.replace('_', ' ')}</span>
                      <span>
                        {flow.nodeCount} nodes · {flow.pathConfidence}
                      </span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          </aside>

          {/* Flow Canvas or Accessible Nested Outline */}
          <div className="min-w-0 overflow-hidden rounded-[10px] border border-[#E5E3DC] bg-[#F7F6F2] shadow-[0_1px_2px_rgba(17,24,39,0.03)]">
            {viewMode === 'canvas' ? (
              <div className="h-[540px] w-full">
                <ReactFlow
                  nodes={layoutedNodes}
                  edges={rfEdges}
                  nodeTypes={nodeTypes}
                  onlyRenderVisibleElements
                  fitView
                  onNodeClick={(_e, n) => setSelectedNodeId(n.id)}
                >
                  <Background color="#D8D5CD" gap={20} />
                  <Controls />
                </ReactFlow>
              </div>
            ) : (
              <div className="max-h-[540px] overflow-auto bg-white p-4">
                <h3 className="text-sm font-semibold text-[#14171A]">
                  Accessible Flow Outline — {detail?.title}
                </h3>
                <ol className="mt-3 space-y-2 text-xs">
                  {(detail?.nodes ?? []).map((n, idx) => (
                    <li
                      key={n.id}
                      className="rounded-[7px] border border-[#E5E3DC] bg-[#FAF9F6] p-3"
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedNodeId(n.id)}
                        className="w-full text-left cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-semibold text-[#14171A]">
                            {idx + 1}. {n.name}
                          </span>
                          <span className="font-mono text-[10px] uppercase text-[#0F766E]">
                            {n.type}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[#525B65]">
                          {n.purpose} ·{' '}
                          <span className="font-mono">
                            {n.path}:{n.lines[0]}
                          </span>{' '}
                          · confidence: {n.confidence}
                        </div>
                      </button>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </div>

          {/* Node Inspector */}
          <aside className="rounded-[10px] border border-[#E5E3DC] bg-white p-4 text-xs shadow-[0_1px_2px_rgba(17,24,39,0.03)]">
            {!selectedNode ? (
              <p className="text-[#525B65]">Select a flow node to inspect its details.</p>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="rounded-[5px] border border-[#99F6E4] bg-[#F0FDFA] px-2 py-0.5 font-mono text-[10px] font-medium uppercase text-[#0F766E]">
                    {selectedNode.type}
                  </span>
                  <span className="text-[11px] text-[#525B65]">
                    Confidence:{' '}
                    <strong className="font-mono uppercase text-[#14171A]">
                      {selectedNode.confidence}
                    </strong>
                  </span>
                </div>
                <h3 className="break-all font-mono text-sm font-semibold text-[#14171A]">
                  {selectedNode.name}
                </h3>
                <p className="leading-relaxed text-[#525B65]">{selectedNode.purpose}</p>
                <div className="rounded-[6px] border border-[#E5E3DC] bg-[#F6F5F0] p-2.5 font-mono text-[11px] text-[#14171A]">
                  {selectedNode.path}:{selectedNode.lines[0]}-{selectedNode.lines[1]}
                </div>
                {selectedNode.branchLabel && (
                  <div className="rounded-[6px] border border-[#FDE68A] bg-[#FEFCE8] px-2.5 py-1.5 text-[11px] text-[#A16207]">
                    Condition: <code>{selectedNode.branchLabel}</code>
                  </div>
                )}
                {selectedNode.nodeKey && (
                  <Button variant="secondary" size="sm" className="w-full" asChild>
                    <Link
                      to={`/a/${analysisId}/relations?node=${encodeURIComponent(selectedNode.nodeKey)}`}
                    >
                      <Network className="h-3.5 w-3.5 text-[#0F766E]" />
                      <span>Open in Relations</span>
                    </Link>
                  </Button>
                )}
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
