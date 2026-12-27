# AI Engineering Report & Improvements Guide

## 1. Detailed 9-Section Engineering Report (`apps/api/src/report/assembler.ts`)

Every completed analysis produces a structured 9-section report (exported identically to vector PDF via `GET /api/v1/analyses/:id/report.pdf`):

1. **Repository Overview**: Name, URL, pinned commit SHA, main language, languages detected, total/parsed/skipped/failed file counts, total extracted symbols, manifest & imported dependency counts, and frameworks.
2. **Project Understanding**: What the project does, intended purpose, intended users, main user/system workflows, existing capabilities, and technology stack.
3. **Architecture Analysis**: Architectural style, layers (Entry Points, Frontend/UI, Backend/API, Data Models, Routes/Screens), directory structure, observed patterns, and module responsibilities grounded in file evidence.
4. **Dependency Analysis**: Structural edge metrics, highly connected modules (fan-in/fan-out/entry-reachability), Tarjan SCC circular dependency cycles, declared manifest packages, and AI coupling observations.
5. **Code Quality**: Top cyclomatic complexity hotspots, duplication/unused-export/TODO counts, test file inventory (explicitly stating tests were NOT executed and runtime coverage is not measured), and AI code quality & error-handling review.
6. **Security Assessment**: Explicit static-analysis limitations, OSV.dev advisory status, deterministic security findings (`SEC-01`..`SEC-06`), AI-interpreted security observations, and recommended resolutions.
7. **Performance Assessment**: Explicit notice that runtime benchmarks/profiling were not run; covers statically identifiable patterns (complexity hotspots, blocking I/O, client DB connections, unbounded queries) and optimization opportunities.
8. **Technical Debt**: Maintainability/testing/stub indicators, circular dependency debt, unresolved static calls, and AI architectural weaknesses & trade-offs.
9. **AI Engineering Assessment**: Findings severity breakdown, AI provider/model provenance, dropped unverified claim count, strengths, weaknesses, and prioritized engineering roadmap.

Each finding in the **Expandable Findings Register** displays severity, rule/AI ID, `analysisMethod` badge (`Deterministic rule`, `Static analysis`, `AI-interpreted`, `Unverified hypothesis`), confidence level, affected files, suggested resolution, clickable Evidence modal, and Relations link.

## 2. Upgraded Dual-Category Improvements (`apps/web/src/features/improvements/ImprovementsTab.tsx`)

The Improvements workspace separates recommendations into two dedicated tabs (`GET /api/v1/analyses/:id/recommendations?type=engineering|product_feature`):

### Category A — Code & Engineering Improvements

- Combines deterministic rule findings (`source: 'deterministic'`) with evidence-grounded AI engineering improvements (`source: 'ai_generated'`).
- Displays: Title, Problem identified, Why it matters, Affected files, Evidence links, Suggested solution, Implementation approach, Verification approach, Complexity (`low`/`medium`/`high`), Priority/Severity, and Expected technical benefit.
- Preserves the complete **Isolated Patch Workflow**:
  1. Generate Diff Proposal (`POST /recommendations/:id/proposals`)
  2. Inspect Side-by-Side (CodeMirror 6) or Unified Diff
  3. Approve/Reject bound to SHA-256 `diffHash` (`POST /code-changes/:id/approval`)
  4. Apply to Isolated Overlay & Syntax Check (`POST /code-changes/:id/apply`) — never pushes to GitHub
  5. Download `.patch` file (`GET /code-changes/:id/patch`).

### Category B — Product Feature Recommendations

- AI-generated **new product capabilities** tailored strictly to the analyzed repository's domain, users, and existing modules — clearly labeled **Proposed New Product Feature** and distinguished from existing features.
- Displays all 15 specification fields: Feature name, Why it is relevant to this project, Problem it solves, Intended users, Expected benefit, Proposed functionality, Suggested implementation approach, Backend changes, Frontend changes, Database changes, External integrations, Implementation complexity, Priority, Related existing modules, and Supporting repository evidence.
