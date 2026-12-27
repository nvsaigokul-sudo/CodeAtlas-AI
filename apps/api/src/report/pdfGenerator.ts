import { createRequire } from 'node:module';
import { redactSecrets, type Coverage } from '@codeatlas/shared';
import type { ReportCharts, ReportSection } from './assembler.js';

const require = createRequire(import.meta.url);

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildBarChartSvg(
  title: string,
  items: Array<{ label: string; value: number; color: string }>,
): string {
  const width = 480;
  const height = 160;
  const maxVal = Math.max(1, ...items.map((i) => i.value));
  const barWidth = Math.min(72, Math.floor((width - 80) / Math.max(1, items.length)) - 16);

  const bars = items
    .map((item, idx) => {
      const x = 48 + idx * (barWidth + 20);
      const barH = Math.round((item.value / maxVal) * 84);
      const y = 122 - barH;
      return `
        <rect x="${x}" y="${y}" width="${barWidth}" height="${Math.max(2, barH)}" fill="${item.color}" rx="3" />
        <text x="${x + barWidth / 2}" y="${y - 4}" font-size="9" text-anchor="middle" fill="#1E293B">${item.value}</text>
        <text x="${x + barWidth / 2}" y="138" font-size="9" text-anchor="middle" fill="#334155">${escapeXml(item.label.slice(0, 12))}</text>
      `;
    })
    .join('');

  return `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
    <rect width="${width}" height="${height}" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1" rx="6" />
    <text x="16" y="20" font-size="11" font-weight="bold" fill="#0F172A">${escapeXml(title)}</text>
    <line x1="36" y1="122" x2="${width - 20}" y2="122" stroke="#94A3B8" stroke-width="1" />
    ${bars}
  </svg>`;
}

export interface PdfRecommendationInput {
  improvementType: 'engineering' | 'product_feature';
  priorityRank: number;
  severity: string;
  complexity?: string;
  source?: string;
  title: string;
  explanation: string;
  problemIdentified?: string;
  suggestedSolution?: string;
  implementationApproach?: string;
  expectedBenefit?: string;
  affectedFiles: string[];
  productDetails?: {
    featureName?: string;
    problemSolved?: string;
    intendedUsers?: string;
    expectedBenefit?: string;
    proposedFunctionality?: string;
    implementationApproach?: string;
    backendChanges?: string;
    frontendChanges?: string;
    databaseChanges?: string;
    externalIntegrations?: string;
    complexity?: string;
    priority?: string;
    relatedExistingModules?: string[];
  } | null;
}

export interface PdfReportInput {
  repoFullName: string;
  repoUrl: string;
  branch?: string;
  commitSha: string;
  analyzedAt: string;
  aiStatus?: string;
  aiProvider?: string;
  aiModel?: string;
  coverage: Coverage;
  sections: ReportSection[];
  charts: ReportCharts;
  findings: Array<{
    ruleId: string;
    severity: string;
    status: string;
    analysisMethod?: string;
    title: string;
    affectedFiles: string[];
    evidenceIds?: string[];
  }>;
  recommendations?: PdfRecommendationInput[];
}

/**
 * PRD 7.2 PDF Export (P0):
 * Cover page, Table of Contents with page numbers, headers/footers, page numbering,
 * severity text + color, repeating table headers, vector SVG charts, coverage appendix,
 * and mandatory secret redaction.
 */
export async function generateReportPdfBuffer(input: PdfReportInput): Promise<Buffer> {
  // pdfmake 0.3.x CommonJS module loading in Node ESM
  const pdfMakeModule = require('pdfmake/build/pdfmake') as {
    vfs?: Record<string, string>;
    addVirtualFileSystem?: (vfs: Record<string, string>) => void;
    createPdf: (docDefinition: Record<string, unknown>) => {
      getBuffer: (() => Promise<Uint8Array>) & ((cb: (buf: Uint8Array) => void) => void);
    };
  };
  const pdfFonts = require('pdfmake/build/vfs_fonts') as Record<string, unknown>;
  const vfs =
    (pdfFonts.pdfMake as { vfs?: Record<string, string> } | undefined)?.vfs ??
    (pdfFonts.default as { vfs?: Record<string, string> } | undefined)?.vfs ??
    (pdfFonts as Record<string, string>);

  if (typeof pdfMakeModule.addVirtualFileSystem === 'function') {
    pdfMakeModule.addVirtualFileSystem(vfs);
  } else {
    pdfMakeModule.vfs = vfs;
  }

  const severityColors: Record<string, string> = {
    critical: '#DC2626',
    high: '#EA580C',
    medium: '#CA8A04',
    low: '#2563EB',
  };

  const severitySvg = buildBarChartSvg(
    'Findings by Severity',
    input.charts.findingsBySeverity.map((s) => ({
      label: s.severity.toUpperCase(),
      value: s.count,
      color: severityColors[s.severity] ?? '#4F8CFF',
    })),
  );

  const langSvg =
    input.charts.languageDistribution.length > 0
      ? buildBarChartSvg(
          'Language Distribution (Files)',
          input.charts.languageDistribution.slice(0, 6).map((l, idx) => ({
            label: l.language,
            value: l.files,
            color: idx % 2 === 0 ? '#0F766E' : '#334155',
          })),
        )
      : null;

  const categorySvg =
    input.charts.findingsByCategory.length > 0
      ? buildBarChartSvg(
          'Findings by Category',
          input.charts.findingsByCategory.slice(0, 6).map((c) => ({
            label: c.category,
            value: c.count,
            color: '#334155',
          })),
        )
      : null;

  const aiLabel =
    input.aiStatus && input.aiProvider && input.aiProvider !== 'null'
      ? `${input.aiStatus.toUpperCase()} (${input.aiProvider} / ${input.aiModel ?? 'default'})`
      : (input.aiStatus ?? 'unavailable').toUpperCase();

  const content: Array<Record<string, unknown>> = [
    // Cover Page
    { text: 'CODEATLAS AI', style: 'brand', margin: [0, 80, 0, 8] },
    {
      text: 'Repository Engineering Intelligence Report',
      style: 'coverTitle',
      margin: [0, 0, 0, 18],
    },
    { text: redactSecrets(input.repoFullName), style: 'coverRepo', margin: [0, 0, 0, 8] },
    { text: `Repository URL: ${input.repoUrl}`, style: 'meta' },
    {
      text: `Branch: ${input.branch ?? 'main'} · Pinned Commit SHA: ${input.commitSha}`,
      style: 'meta',
    },
    { text: `AI Engine Status: ${aiLabel}`, style: 'meta' },
    { text: `Generated At: ${input.analyzedAt}`, style: 'meta', margin: [0, 0, 0, 24] },
    {
      text: 'Static analysis only. This is not a complete security audit. Tests were not executed.',
      style: 'disclaimerBox',
      margin: [0, 12, 0, 0],
    },
    { text: '', pageBreak: 'after' },

    // Table of Contents with page numbers (All 14 Sections + Appendix)
    {
      toc: {
        title: { text: 'Table of Contents', style: 'h1', margin: [0, 0, 0, 12] },
        numberStyle: { bold: true },
      },
    },
    { text: '', pageBreak: 'after' },
  ];

  // Sections 1–10: Executive Summary through AI Engineering Assessment
  for (const section of input.sections) {
    content.push({
      text: redactSecrets(section.title),
      style: 'h1',
      tocItem: true,
      margin: [0, 14, 0, 6],
    });
    content.push({
      text: `Source: ${section.source.replace(/_/g, ' ')}`,
      style: 'smallMuted',
      margin: [0, 0, 0, 8],
    });

    for (const block of section.blocks) {
      if (block.heading) {
        content.push({
          text: `${redactSecrets(block.heading)} [${block.label.toUpperCase()}]`,
          style: 'h2',
          margin: [0, 6, 0, 3],
        });
      }
      content.push({
        text: redactSecrets(block.text),
        style: 'body',
        margin: [0, 0, 0, 6],
      });
      if (block.items && block.items.length > 0) {
        const cols = Object.keys(block.items[0]!).slice(0, 5);
        if (cols.length > 0) {
          const itemRows: unknown[][] = [
            cols.map((c) => ({ text: c.toUpperCase(), style: 'th' })),
            ...block.items.slice(0, 15).map((row) =>
              cols.map((c) => ({
                text: redactSecrets(String(row[c] ?? '—')).slice(0, 180),
                style: 'td',
              })),
            ),
          ];
          content.push({
            table: {
              headerRows: 1,
              widths: cols.map(() => '*'),
              body: itemRows,
            },
            layout: 'lightHorizontalLines',
            margin: [0, 2, 0, 8],
          });
        }
      }
    }
  }

  // Section 11: Engineering Improvements (Category A)
  const engineeringRecs = (input.recommendations ?? []).filter(
    (r) => r.improvementType !== 'product_feature',
  );
  content.push({
    text: '11. Engineering Improvements',
    style: 'h1',
    tocItem: true,
    pageBreak: 'before',
    margin: [0, 0, 0, 6],
  });
  content.push({
    text: 'Evidence-backed code, security, reliability, and architecture recommendations ranked by priority.',
    style: 'smallMuted',
    margin: [0, 0, 0, 8],
  });

  if (engineeringRecs.length > 0) {
    const engTable: unknown[][] = [
      [
        { text: 'Priority', style: 'th' },
        { text: 'Severity / Effort', style: 'th' },
        { text: 'Recommendation & Implementation Guidance', style: 'th' },
        { text: 'Affected Files', style: 'th' },
      ],
      ...engineeringRecs.slice(0, 30).map((r) => [
        { text: `P${r.priorityRank}`, style: 'td', bold: true },
        {
          text: `${r.severity.toUpperCase()}\n(${r.complexity ?? 'medium'})`,
          style: 'td',
          color: severityColors[r.severity] ?? '#0F172A',
        },
        {
          text: redactSecrets(
            `${r.title}\nProblem: ${r.problemIdentified || r.explanation}\nApproach: ${r.implementationApproach || r.suggestedSolution || 'See findings evidence.'}`,
          ).slice(0, 360),
          style: 'td',
        },
        {
          text: redactSecrets(r.affectedFiles.slice(0, 3).join(', ') || '—').slice(0, 120),
          style: 'td',
        },
      ]),
    ];
    content.push({
      table: {
        headerRows: 1,
        widths: [38, 66, '*', 95],
        body: engTable,
      },
      layout: 'lightHorizontalLines',
      margin: [0, 2, 0, 10],
    });
  } else {
    content.push({
      text: 'No engineering improvements were queued for this analysis.',
      style: 'body',
    });
  }

  // Section 12: Product Feature Improvements (Category B)
  const productRecs = (input.recommendations ?? []).filter(
    (r) => r.improvementType === 'product_feature',
  );
  content.push({
    text: '12. Product Feature Improvements',
    style: 'h1',
    tocItem: true,
    margin: [0, 14, 0, 6],
  });
  content.push({
    text: 'Proposed new repository-specific product features grounded in existing architecture and modules (distinct from existing features).',
    style: 'smallMuted',
    margin: [0, 0, 0, 8],
  });

  if (productRecs.length > 0) {
    for (const r of productRecs.slice(0, 12)) {
      const pd = r.productDetails;
      content.push({
        text: `${redactSecrets(pd?.featureName || r.title)} [PROPOSED NEW FEATURE · ${(pd?.priority ?? r.severity).toUpperCase()} · Complexity: ${pd?.complexity ?? r.complexity ?? 'medium'}]`,
        style: 'h2',
        margin: [0, 6, 0, 3],
      });
      content.push({
        text: redactSecrets(
          `Problem Solved: ${pd?.problemSolved || r.problemIdentified || r.explanation}\n` +
            `Intended Users: ${pd?.intendedUsers || 'Repository end-users'}\n` +
            `Proposed Functionality: ${pd?.proposedFunctionality || r.suggestedSolution || r.explanation}\n` +
            `Expected Value: ${pd?.expectedBenefit || r.expectedBenefit || 'Improved product utility'}\n` +
            `Implementation: ${pd?.implementationApproach || r.implementationApproach || 'Incremental rollout'}` +
            (pd?.backendChanges ? `\nBackend Changes: ${pd.backendChanges}` : '') +
            (pd?.frontendChanges ? `\nFrontend Changes: ${pd.frontendChanges}` : '') +
            (pd?.databaseChanges ? `\nDatabase Changes: ${pd.databaseChanges}` : '') +
            (pd?.relatedExistingModules?.length || r.affectedFiles.length
              ? `\nRelated Modules: ${(pd?.relatedExistingModules ?? r.affectedFiles).slice(0, 5).join(', ')}`
              : ''),
        ),
        style: 'body',
        margin: [0, 0, 0, 8],
      });
    }
  } else {
    content.push({
      text:
        input.aiStatus === 'unavailable'
          ? 'Product feature recommendations require an active AI provider (Gemini in production or Ollama/Qwen locally). No generic features were fabricated.'
          : 'No validated product feature recommendations were generated for this repository.',
      style: 'body',
      margin: [0, 0, 0, 8],
    });
  }

  // Section 13: Findings and Evidence
  content.push({
    text: '13. Findings and Evidence',
    style: 'h1',
    tocItem: true,
    pageBreak: 'before',
    margin: [0, 0, 0, 8],
  });

  if (input.findings.length > 0) {
    const tableBody: unknown[][] = [
      [
        { text: 'Rule', style: 'th' },
        { text: 'Severity', style: 'th' },
        { text: 'Method', style: 'th' },
        { text: 'Finding', style: 'th' },
        { text: 'Files & Evidence', style: 'th' },
      ],
      ...input.findings.slice(0, 150).map((f) => [
        { text: f.ruleId, style: 'td' },
        {
          text: f.severity.toUpperCase(),
          style: 'td',
          bold: true,
          color: severityColors[f.severity] ?? '#0F172A',
        },
        {
          text: (
            f.analysisMethod ?? (f.status === 'confirmed' ? 'deterministic' : 'potential')
          ).replace(/_/g, ' '),
          style: 'td',
        },
        { text: redactSecrets(f.title), style: 'td' },
        {
          text: redactSecrets(
            `${f.affectedFiles.slice(0, 2).join(', ') || '—'}${f.evidenceIds?.length ? ` [${f.evidenceIds.slice(0, 2).join(', ')}]` : ''}`,
          ),
          style: 'td',
        },
      ]),
    ];

    content.push({
      table: {
        headerRows: 1,
        widths: [46, 52, 64, '*', 115],
        body: tableBody,
      },
      layout: 'lightHorizontalLines',
    });
  } else {
    content.push({
      text: 'No findings triggered by the deterministic rules that ran.',
      style: 'body',
    });
  }

  // Section 14: Charts and Metrics
  content.push({
    text: '14. Charts and Metrics',
    style: 'h1',
    tocItem: true,
    pageBreak: 'before',
    margin: [0, 0, 0, 10],
  });
  content.push({ svg: severitySvg, margin: [0, 0, 0, 14] });
  if (langSvg) {
    content.push({ svg: langSvg, margin: [0, 0, 0, 14] });
  }
  if (categorySvg) {
    content.push({ svg: categorySvg, margin: [0, 0, 0, 14] });
  }
  if (input.charts.topComplexFunctions.length > 0) {
    content.push({
      text: 'Top Cyclomatic Complexity Hotspots',
      style: 'h2',
      margin: [0, 6, 0, 4],
    });
    content.push({
      table: {
        headerRows: 1,
        widths: ['*', '*', 60],
        body: [
          [
            { text: 'Symbol', style: 'th' },
            { text: 'Location', style: 'th' },
            { text: 'Complexity', style: 'th' },
          ],
          ...input.charts.topComplexFunctions.slice(0, 10).map((fn) => [
            { text: redactSecrets(fn.name), style: 'td' },
            { text: redactSecrets(`${fn.path}:${fn.line}`), style: 'td' },
            { text: String(fn.complexity), style: 'td', bold: true },
          ]),
        ],
      },
      layout: 'lightHorizontalLines',
      margin: [0, 2, 0, 10],
    });
  }

  // Coverage Appendix
  content.push({
    text: 'Coverage & Limitations Appendix',
    style: 'h1',
    tocItem: true,
    pageBreak: 'before',
    margin: [0, 0, 0, 8],
  });
  content.push({
    table: {
      headerRows: 1,
      widths: ['*', 100],
      body: [
        [
          { text: 'Metric', style: 'th' },
          { text: 'Count', style: 'th' },
        ],
        ['Total files discovered', String(input.coverage.totalFilesDiscovered)],
        ['Supported files parsed', String(input.coverage.filesParsed)],
        ['Files skipped', String(input.coverage.filesSkipped)],
        ['Files failed to parse', String(input.coverage.filesFailed)],
        ['Unresolved static calls', String(input.coverage.unresolvedCalls)],
        ['Deterministic rules run', String(input.coverage.rulesRun)],
      ],
    },
    layout: 'lightHorizontalLines',
  });

  const docDefinition: Record<string, unknown> = {
    info: {
      title: `CodeAtlas AI Report — ${redactSecrets(input.repoFullName)}`,
      author: 'CodeAtlas AI',
    },
    pageMargins: [40, 56, 40, 52],
    header: (currentPage: number) =>
      currentPage === 1
        ? null
        : {
            text: `CodeAtlas AI — ${redactSecrets(input.repoFullName)} (${input.commitSha.slice(0, 8)})`,
            style: 'headerFooter',
            margin: [40, 20, 40, 0],
          },
    footer: (currentPage: number, pageCount: number) => ({
      columns: [
        {
          text: 'Static analysis only — not a complete security audit',
          style: 'headerFooter',
          alignment: 'left',
        },
        {
          text: `Page ${currentPage} of ${pageCount}`,
          style: 'headerFooter',
          alignment: 'right',
        },
      ],
      margin: [40, 12, 40, 0],
    }),
    content,
    styles: {
      brand: { fontSize: 12, bold: true, color: '#2563EB', letterSpacing: 2 },
      coverTitle: { fontSize: 24, bold: true, color: '#0F172A' },
      coverRepo: { fontSize: 16, bold: true, color: '#1E293B' },
      meta: { fontSize: 10, color: '#475569', margin: [0, 2, 0, 2] },
      disclaimerBox: { fontSize: 9.5, italics: true, color: '#334155' },
      h1: { fontSize: 15, bold: true, color: '#0F172A' },
      h2: { fontSize: 11, bold: true, color: '#1E293B' },
      body: { fontSize: 9.5, color: '#1E293B', lineHeight: 1.35 },
      smallMuted: { fontSize: 8.5, color: '#64748B' },
      headerFooter: { fontSize: 8, color: '#64748B' },
      th: { fontSize: 9, bold: true, color: '#0F172A', fillColor: '#F1F5F9' },
      td: { fontSize: 8.5, color: '#1E293B' },
    },
  };

  const pdfDoc = pdfMakeModule.createPdf(docDefinition);
  const bytes = await (pdfDoc.getBuffer as () => Promise<Uint8Array>)();
  return Buffer.from(bytes);
}
