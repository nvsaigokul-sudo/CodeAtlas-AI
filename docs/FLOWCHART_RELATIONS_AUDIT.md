# Flowchart & Relations Audit and Root-Cause Resolution

## 1. Original Production Issues (SeatSpot Screenshots)

### Issue A — Flowchart Page

- **Observed Symptom**: Header showed `1 parsed · 63 skipped · 0 failed`, and Flowchart displayed _"No supported flow patterns detected"_.
- **Root Causes Identified**:
  1. `nvsaigokul-sudo/SeatSpot` is a Kotlin Android Jetpack Compose project (`9 .kt` files + `1 .java` file `app/pgfix/PGPropertyMaxResultBufferParser.java`).
  2. `packages/analyzer/src/discovery.ts` restricted `SUPPORTED_AST_LANGS` to `TypeScript`, `JavaScript`, and `Java` only — skipping all 9 Kotlin files as `unsupported_language`.
  3. The single parsed Java file (`PGPropertyMaxResultBufferParser.java`) was a driver helper class with no `main()` or Spring annotations.
  4. `packages/graph/src/flowInference.ts` only recognized Express, React Router, Spring Boot, `main()`, server bootstrap, and `@Scheduled` jobs, returning zero flows for Android Activities/Composables, inline Express handlers, and general static call-graph entry points.

### Issue B — Relations Page

- **Observed Symptom**: Relations graph rendered only one lone directory node (`app/pgfix`) containing 1 file, omitting the entire repository architecture.
- **Root Causes Identified**:
  1. `packages/graph/src/graphBuilder.ts` (`buildRepositoryGraph`) constructed directory and file nodes **exclusively** from `parseResults` (AST-parsed files), discarding `discovery.inventoryFiles` and `discovery.directoryTree`.
  2. Parent-to-child directory hierarchy nodes (`(root) → app → app/src → ...`) and `contains` hierarchy edges were never created.
  3. `aggregateGraphView` in `directory` mode discarded all `contains` edges, so directories without cross-directory AST imports appeared completely disconnected or missing.

## 2. Implemented Engineering Fixes

### Analysis & Parsing (`packages/analyzer`)

- Added dedicated **`KotlinParser`** (`packages/analyzer/src/parsers/kotlinParser.ts`) supporting packages, imports, `class`/`data class`/`sealed class`/`enum class`/`object`/`interface`, annotations (`@Composable`, `@AndroidActivity`, `@ViewModel`, Spring mappings), constructor & field DI types, functions/methods, cyclomatic complexity, call sites, empty catches, TODOs, and Android Activity / Compose Screen entry detection.
- Upgraded **`TypeScriptParser`** to extract CommonJS `require(...)` imports, inline Express arrow/function route handlers (so Flowchart traces inside inline routes), JSX opening `<Route>` elements, and `@/` / `~/` path aliases.
- Upgraded **`JavaParser`** to extract Spring Boot constructor-injection parameter types (`constructor_declaration`) into `fieldTypes` for accurate controller → service → repository DI call resolution.
- Upgraded **`detector.ts`** to detect Android, Jetpack Compose, PostgreSQL, Supabase, Gradle `build.gradle.kts` & `libs.versions.toml` dependencies, Vite, Tailwind CSS, TanStack Query, and Zustand.
- Added `inventoryFiles` to `DiscoveryResult` so every non-binary discovered file is tracked truthfully.

### Multigraph & Flowchart (`packages/graph` + `apps/web`)

- **`buildRepositoryGraph`** now builds:
  - Complete parent-child directory hierarchy (`(root)` → nested folders with `contains` edges) for **every** repository, including unsupported-language repos.
  - Full file inventory nodes (tagging non-AST files with `meta.astParsed: false` and their detected language).
  - All relationship types where static evidence exists: `contains`, `imports`, `exports`, `uses`, `calls`, `extends`, `implements`, `renders`, `handles_route`, `uses_model`, `requests_api`, `depends_on`.
  - Same-package JVM/Kotlin symbol resolution and typed receiver method resolution (`api.login` → `SeatSpotApi.login`, `supabase.signIn` → `SupabaseAuth.signIn`).
- **`inferExecutionFlows`** now infers:
  - Express, React Router, Spring Boot, Ktor, and Android Activity / Jetpack Compose Screen flows.
  - `main()`, server bootstrap, and `@Scheduled`/cron flows.
  - Genuine static call-graph flows (`type: 'call_graph'`) from uncovered exported/service/controller/ViewModel root symbols with real outgoing edges — never inventing fake order or nodes.
- **UI Upgrades**:
  - `FlowchartTab.tsx`: Flow-type filter, node-type filter, search, Fit-to-Screen, Canvas & Outline toggle, incoming/outgoing flow links, GitHub source permalink, and honest coverage breakdown on empty state.
  - `RelationsTab.tsx`: Directory / File / Symbol levels, drill-down parent scoping ("View files in directory", "Inspect symbols in file"), full edge-type filter (including `contains` hierarchy, `exports`, `uses`, `extends`, `implements`, `renders`), clickable Incoming/Outgoing navigation, reverse impact analysis, and Graph/Table modes.
- Bumped `ANALYZER_VERSION` to `'2.0.0'` so stale v1 cached analyses in MongoDB automatically refresh.
