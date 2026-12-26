import { useState } from 'react';
import { motion } from 'motion/react';

interface ArchModule {
  id: string;
  label: string;
  layer: string;
  file: string;
  relationNote: string;
  confidence: string;
  x: number;
  y: number;
  w: number;
  h: number;
  depth: number;
  accent?: boolean;
}

interface ArchLink {
  id: string;
  from: string;
  to: string;
  path: string;
  kind: string;
}

const MODULES: ArchModule[] = [
  {
    id: 'client',
    label: 'Web Router',
    layer: 'UI Entry',
    file: 'apps/web/src/App.tsx:42',
    relationNote: 'requests_api → API Gateway',
    confidence: 'Detected (AST)',
    x: 245,
    y: 44,
    w: 118,
    h: 58,
    depth: 14,
  },
  {
    id: 'gateway',
    label: 'Express Router',
    layer: 'HTTP Layer',
    file: 'apps/api/src/routes/orders.ts:18',
    relationNote: '2 incoming · 2 outgoing edges',
    confidence: 'High (Static Route)',
    x: 112,
    y: 136,
    w: 124,
    h: 62,
    depth: 16,
    accent: true,
  },
  {
    id: 'auth',
    label: 'Session Guard',
    layer: 'Middleware',
    file: 'apps/api/src/middleware/auth.ts:64',
    relationNote: 'guards → Express Router',
    confidence: 'Detected (AST)',
    x: 348,
    y: 136,
    w: 120,
    h: 60,
    depth: 14,
  },
  {
    id: 'service',
    label: 'Domain Service',
    layer: 'Core Logic',
    file: 'packages/core/orderService.ts:91',
    relationNote: 'calls → Data Model & Rule Audit',
    confidence: 'High (Resolved Call)',
    x: 224,
    y: 236,
    w: 130,
    h: 64,
    depth: 18,
    accent: true,
  },
  {
    id: 'model',
    label: 'Data Schema',
    layer: 'Persistence',
    file: 'apps/api/src/models/Order.ts:12',
    relationNote: '0 cycles · 3 reverse dependents',
    confidence: 'Detected (Schema)',
    x: 92,
    y: 332,
    w: 118,
    h: 58,
    depth: 15,
  },
  {
    id: 'rules',
    label: 'Rule Findings',
    layer: 'Static Audit',
    file: 'SEC-04 · REL-01 · CYC-01',
    relationNote: 'Attached to pinned commit SHA',
    confidence: 'Deterministic Rules',
    x: 360,
    y: 332,
    w: 118,
    h: 58,
    depth: 15,
  },
];

const LINKS: ArchLink[] = [
  {
    id: 'l1',
    from: 'client',
    to: 'gateway',
    path: 'M 255 96 L 178 140',
    kind: 'requests_api',
  },
  {
    id: 'l2',
    from: 'client',
    to: 'auth',
    path: 'M 342 96 L 404 138',
    kind: 'csrf_token',
  },
  {
    id: 'l3',
    from: 'auth',
    to: 'gateway',
    path: 'M 348 166 L 238 166',
    kind: 'middleware',
  },
  {
    id: 'l4',
    from: 'gateway',
    to: 'service',
    path: 'M 192 200 L 258 240',
    kind: 'calls',
  },
  {
    id: 'l5',
    from: 'service',
    to: 'model',
    path: 'M 244 298 L 166 336',
    kind: 'uses_model',
  },
  {
    id: 'l6',
    from: 'service',
    to: 'rules',
    path: 'M 334 298 L 404 336',
    kind: 'evidence',
  },
];

function IsometricTile({
  mod,
  active,
  dimmed,
  onSelect,
}: {
  mod: ArchModule;
  active: boolean;
  dimmed: boolean;
  onSelect: (id: string) => void;
}) {
  const { x, y, w, h, depth } = mod;
  const topFace = `M ${x + w / 2} ${y} L ${x + w} ${y + h / 2} L ${x + w / 2} ${y + h} L ${x} ${y + h / 2} Z`;
  const leftFace = `M ${x} ${y + h / 2} L ${x + w / 2} ${y + h} L ${x + w / 2} ${y + h + depth} L ${x} ${y + h / 2 + depth} Z`;
  const rightFace = `M ${x + w} ${y + h / 2} L ${x + w / 2} ${y + h} L ${x + w / 2} ${y + h + depth} L ${x + w} ${y + h / 2 + depth} Z`;

  const topFill = active ? '#F0FDFA' : mod.accent ? '#FFFFFF' : '#FCFBF8';
  const leftFill = active ? '#CCFBF1' : mod.accent ? '#E6ECEA' : '#ECEAE2';
  const rightFill = active ? '#99F6E4' : mod.accent ? '#D6E0DD' : '#DFDDD4';
  const stroke = active ? '#0F766E' : mod.accent ? '#B8C9C4' : '#D5D2C8';

  return (
    <g
      role="button"
      tabIndex={0}
      aria-label={`Inspect ${mod.label} (${mod.layer})`}
      onMouseEnter={() => onSelect(mod.id)}
      onFocus={() => onSelect(mod.id)}
      onClick={() => onSelect(mod.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect(mod.id);
        }
      }}
      style={{
        opacity: dimmed ? 0.58 : 1,
        transition: 'opacity 180ms ease, transform 220ms ease',
        transform: active ? 'translateY(-3px)' : 'translateY(0px)',
        cursor: 'pointer',
      }}
    >
      {/* Ground ambient shadow */}
      <ellipse
        cx={x + w / 2}
        cy={y + h + depth + 6}
        rx={w * 0.42}
        ry={10}
        fill="rgba(20, 23, 26, 0.06)"
      />
      {/* 3D Isometric Prism Faces */}
      <path d={leftFace} fill={leftFill} stroke={stroke} strokeWidth="1" strokeLinejoin="round" />
      <path d={rightFace} fill={rightFill} stroke={stroke} strokeWidth="1" strokeLinejoin="round" />
      <path
        d={topFace}
        fill={topFill}
        stroke={stroke}
        strokeWidth={active ? '1.6' : '1.1'}
        strokeLinejoin="round"
      />
      {/* Status indicator dot on top plane */}
      <circle
        cx={x + w / 2}
        cy={y + h * 0.3}
        r={active ? 3.5 : 2.6}
        fill={active || mod.accent ? '#0F766E' : '#8A929B'}
      />
      {/* Module Title */}
      <text
        x={x + w / 2}
        y={y + h * 0.55}
        textAnchor="middle"
        fill="#14171A"
        fontSize="10.5"
        fontWeight="600"
        fontFamily="Inter Variable, Inter, system-ui, sans-serif"
      >
        {mod.label}
      </text>
      {/* Layer Sub-label */}
      <text
        x={x + w / 2}
        y={y + h * 0.77}
        textAnchor="middle"
        fill={active ? '#0F766E' : '#525B65'}
        fontSize="8.5"
        fontFamily="JetBrains Mono Variable, monospace"
      >
        {mod.layer}
      </text>
    </g>
  );
}

export function ArchitectureVisual() {
  const [activeId, setActiveId] = useState<string>('service');

  const activeModule = MODULES.find((m) => m.id === activeId) ?? MODULES[3]!;
  const connectedIds = new Set<string>([activeId]);
  const connectedLinkIds = new Set<string>();

  for (const link of LINKS) {
    if (link.from === activeId || link.to === activeId) {
      connectedIds.add(link.from);
      connectedIds.add(link.to);
      connectedLinkIds.add(link.id);
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: 'easeOut' }}
      className="relative overflow-hidden rounded-[12px] border border-[#E5E3DC] bg-white shadow-[0_14px_40px_rgba(17,24,39,0.06)]"
    >
      {/* Minimal Architectural Header */}
      <div className="flex items-center justify-between border-b border-[#ECEAE2] bg-[#FCFBF8] px-4 py-2.5 text-[11px]">
        <div className="flex items-center gap-2 font-mono text-[#525B65]">
          <span className="inline-block h-2 w-2 rounded-full bg-[#0F766E]" />
          <span>architecture.graph</span>
        </div>
        <span className="font-mono text-[10px] uppercase tracking-wider text-[#707A84]">
          Interactive Model · Hover or Select Module
        </span>
      </div>

      {/* Isometric Canvas */}
      <div className="atlas-dot-grid relative bg-[#FAF9F6]/70 px-3 py-4 sm:px-5">
        <svg
          viewBox="0 0 560 426"
          className="mx-auto h-auto w-full max-w-[540px]"
          role="img"
          aria-label="Interactive 3D isometric architecture visualization showing client router, Express API, session guard, domain service, data schema, and static audit rules"
        >
          {/* Subtle Isometric Base Grid */}
          <g stroke="#E6E4DD" strokeWidth="0.9" fill="none" opacity="0.9">
            <path d="M 280 18 L 520 156 L 280 294 L 40 156 Z" />
            <path d="M 280 96 L 520 234 L 280 372 L 40 234 Z" strokeDasharray="3 4" />
            <path d="M 160 87 L 400 225" strokeDasharray="2 4" />
            <path d="M 400 87 L 160 225" strokeDasharray="2 4" />
          </g>

          {/* Dependency Conduits */}
          {LINKS.map((link) => {
            const isHighlighted = connectedLinkIds.has(link.id);
            return (
              <g key={link.id}>
                <path
                  d={link.path}
                  fill="none"
                  stroke={isHighlighted ? '#0F766E' : '#CFCBC0'}
                  strokeWidth={isHighlighted ? '2' : '1.25'}
                  strokeDasharray={isHighlighted ? '5 4' : undefined}
                  style={{ transition: 'stroke 180ms ease, stroke-width 180ms ease' }}
                />
              </g>
            );
          })}

          {/* 3D Module Prisms */}
          {MODULES.map((mod) => (
            <IsometricTile
              key={mod.id}
              mod={mod}
              active={mod.id === activeId}
              dimmed={!connectedIds.has(mod.id)}
              onSelect={setActiveId}
            />
          ))}
        </svg>
      </div>

      {/* Live Inspector Readout Strip */}
      <div className="grid grid-cols-1 gap-2 border-t border-[#ECEAE2] bg-white px-4 py-3 text-xs sm:grid-cols-3 sm:items-center">
        <div className="min-w-0">
          <div className="text-[10px] font-medium uppercase tracking-wider text-[#707A84]">
            Selected Module
          </div>
          <div className="truncate font-semibold text-[#14171A]">{activeModule.label}</div>
        </div>
        <div className="min-w-0">
          <div className="text-[10px] font-medium uppercase tracking-wider text-[#707A84]">
            Source Reference
          </div>
          <div className="truncate font-mono text-[11px] text-[#0F766E]">{activeModule.file}</div>
        </div>
        <div className="min-w-0 sm:text-right">
          <div className="text-[10px] font-medium uppercase tracking-wider text-[#707A84]">
            {activeModule.confidence}
          </div>
          <div className="truncate font-mono text-[11px] text-[#525B65]">
            {activeModule.relationNote}
          </div>
        </div>
      </div>
    </motion.div>
  );
}
