# CodeAtlas AI — Performance & Accessibility Verification Report

Date: 2026-12-28

Test Environment: Local Windows workstation, Node.js `v24.17.0`, Vite `8.4.6` production build, single-origin Express 5 server.

## 1. Frontend Production Bundle Measurements

Route-level lazy loading (`React.lazy`) isolates graph, chart, and code-diff dependencies from the initial landing page bundle:

| Chunk                                              |      Raw Size |     Gzip Size | Loaded When                     |
| -------------------------------------------------- | ------------: | ------------: | ------------------------------- |
| `index-*.js` (Landing + Router + Query + Shared)   |     475.20 kB | **143.12 kB** | Initial Landing Load            |
| `motion-*.js`                                      |     156.99 kB |  **54.53 kB** | Initial Landing Load            |
| `index-*.css` (Tailwind v4 + design tokens)        |      69.74 kB |  **15.45 kB** | Initial Landing Load            |
| **Total Landing Initial JS**                       | **632.19 kB** | **197.65 kB** | **Meets <= 200 kB gzip target** |
| `WorkspaceLayout-*.js`                             |      72.71 kB |      23.40 kB | Lazy on `/a/:id/*`              |
| `ReportTab-*.js` + `recharts-*.js`                 |     493.10 kB |     135.56 kB | Lazy on `/report`               |
| `RelationsTab-*.js` + `xyflow-*.js` + `elkjs-*.js` |     250.46 kB |      84.45 kB | Lazy on `/relations`            |
| `FlowchartTab-*.js`                                |      13.91 kB |       4.52 kB | Lazy on `/flow`                 |
| `ImprovementsTab-*.js` + `codemirror-*.js`         |     469.20 kB |     160.66 kB | Lazy on `/improvements`         |
| `elk-worker.min-*.js`                              |   1,440.38 kB |    Web Worker | Off-main-thread layout only     |

## 2. Automated Suite & Pipeline Timings (Local Verification, 2026-12-28)

| Workload                                                                                                                                                          | Measured Time (Local) | Status |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------: | ------ |
| Full `express-react` integration test (tarball extract -> TS/React AST -> graph -> Tarjan SCC -> flows -> 16 rules -> MongoDB -> 14-section PDF -> diff workflow) |            **4.96 s** | Pass   |
| `malicious` fixture analysis + secret redaction + PDF generation                                                                                                  |            **0.80 s** | Pass   |
| Full Vitest suite (6 files, 33 tests)                                                                                                                             |           **24.70 s** | Pass   |
| Playwright E2E responsive suite (2 specs across 1440px, 1280px, 768px, 390px, 360px)                                                                              |            **10.9 s** | Pass   |
| Vite production client build                                                                                                                                      |            **3.02 s** | Pass   |

> **Hosted free-tier note:** Hosted 0.1 CPU / 512 MB instances (such as Render Free) run slower than local hardware, experience ~60 s cold starts after 15 idle minutes, and throttle Gemini requests to `AI_MAX_RPM=10` (6 s minimum spacing across 4 hybrid AI stages).

## 3. Accessibility & Motion Controls

- Light-editorial SaaS design system (`#FAF9F6` warm-white canvas, `#FFFFFF` surfaces, `#14171A` deep charcoal text, `#0F766E` emerald accent) maintains high text contrast across cards, tables, and badges.
- Facts, inferences, AI interpretations, and unknowns are always distinguished by both **text label and visual indicator**, never color alone.
- Report UI supports independent desktop scrolling (`overflow-y: auto` on navigation sidebar and central content pane), keyboard-accessible section buttons (`aria-current="page"`), progress bar semantics (`role="progressbar"`), and an `Escape`-dismissible mobile/tablet drawer (`role="dialog"`).
- Both Relations and Flowchart provide keyboard/screen-reader alternatives (Relations **Table** view; Flowchart **Outline** view; mobile `<768px` defaults to list/table views).
- Recharts graphs are paired with accessible legends and tabular summaries.
- `<MotionConfig reducedMotion="user">` respects OS reduced-motion preferences.
- Zero `eslint-plugin-jsx-a11y` violations across `apps/web/src`.
