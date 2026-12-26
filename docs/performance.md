# CodeAtlas AI — Performance & Quality Verification Report

Date: 2026-12-26
Test Environment: Local Windows workstation, Node.js `v24.17.0`, Vite `8.4.6` production build, single-origin Express 5 server.

## 1. Frontend Production Bundle Measurements (PRD Section 22)

Route-level lazy loading (`React.lazy`) isolates graph, chart, and code-diff dependencies from the initial landing bundle:

| Chunk                                              |      Raw Size |     Gzip Size | Loaded When                     |
| -------------------------------------------------- | ------------: | ------------: | ------------------------------- |
| `index-*.js` (Landing + Router + Query + Shared)   |     432.53 kB | **132.50 kB** | Initial Landing Load            |
| `motion-*.js`                                      |     156.99 kB |  **54.53 kB** | Initial Landing Load            |
| `index-*.css` (Tailwind v4 + tokens)               |      51.11 kB |  **12.78 kB** | Initial Landing Load            |
| **Total Landing Initial JS**                       | **589.52 kB** | **187.03 kB** | **Meets <= 200 kB gzip target** |
| `WorkspaceLayout-*.js`                             |      72.00 kB |      23.20 kB | Lazy on `/a/:id/*`              |
| `ReportTab-*.js` + `recharts-*.js`                 |     427.09 kB |     120.51 kB | Lazy on `/report`               |
| `RelationsTab-*.js` + `xyflow-*.js` + `elkjs-*.js` |     246.29 kB |      83.56 kB | Lazy on `/relations`            |
| `FlowchartTab-*.js`                                |       8.41 kB |       3.04 kB | Lazy on `/flow`                 |
| `ImprovementsTab-*.js` + `codemirror-*.js`         |     460.11 kB |     159.18 kB | Lazy on `/improvements`         |
| `elk-worker.min-*.js`                              |   1,440.36 kB |    Web Worker | Off-main-thread layout only     |

## 2. Backend & Analysis Pipeline Timings (Local Reference Fixtures)

| Workload                                                                                                                                | Measured Time (Local) | PRD Target | Status |
| --------------------------------------------------------------------------------------------------------------------------------------- | --------------------: | ---------: | ------ |
| Full `express-react` fixture end-to-end (tarball extract -> TS/React AST -> graph -> Tarjan SCC -> flows -> 16 rules -> MongoDB -> PDF) |            **5.14 s** |    <= 60 s | Pass   |
| `malicious` fixture analysis + secret redaction + PDF generation                                                                        |            **0.67 s** |    <= 60 s | Pass   |
| `spring-rest` Java fixture WASM parsing + flow inference                                                                                |            **0.19 s** |    <= 60 s | Pass   |
| Vite production client build                                                                                                            |            **1.78 s** |          — | Pass   |

> **Hosted free-tier note (PRD Section 22):** Hosted 0.1 CPU / 512 MB instances (such as Render Free) will run substantially slower than local hardware and experience ~60 s cold starts after 15 idle minutes.

## 3. Accessibility & Motion Controls

- Dark-first token palette enforces >= 4.5:1 text contrast (primary buttons use `#0B1020` text on `#4F8CFF` fill).
- Facts, inferences, AI interpretations, and unknowns are always distinguished by both **label and icon**, never color alone.
- Both Relations and Flowchart provide full keyboard/screen-reader alternatives (Relations **Table** view; Flowchart **Outline** view; mobile <768 px defaults to list/table views).
- Recharts graphs are paired with semantic HTML data tables.
- `<MotionConfig reducedMotion="user">` and `@media (prefers-reduced-motion: reduce)` disable motion while keeping instant state transitions.
- Zero `eslint-plugin-jsx-a11y` violations across `apps/web/src`.
