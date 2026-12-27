# CodeAtlas AI — Implementation & Verification Report

## 1. Executive Summary

This report documents the completed engineering upgrade of **CodeAtlas AI** covering authentication/Google OAuth hardening, Flowchart and Relations pipeline fixes (resolving both production SeatSpot screenshot failures), a shared Hybrid AI Engine supporting local **Qwen (`qwen3.5:4b`) via Ollama** and production **Gemini (`gemini-2.5-flash`) on Render**, a 9-section detailed engineering report with upgraded PDF export, and dual-category Improvements (Code & Engineering Improvements + Repository-Specific Product Feature Recommendations).

## 2. Status Breakdown (Evidence-Backed)

| Area                                                                  | Implemented | Tested Locally |                         Verified with Real Repo Data                          | Ready for Production |        Deployed        | Verified in Production |
| --------------------------------------------------------------------- | :---------: | :------------: | :---------------------------------------------------------------------------: | :------------------: | :--------------------: | :--------------------: |
| Google OAuth + Email/Password + Guest + MongoDB Auth                  |     Yes     |      Yes       |                          N/A (DB integration tests)                           |         Yes          | No (awaiting approval) |           No           |
| Analysis Foundation (TS/JS, Java, Kotlin + Full Repo Inventory)       |     Yes     |      Yes       |            Yes (SeatSpot, CodeAtlas-AI, expressjs/cors, fixtures)             |         Yes          | No (awaiting approval) |           No           |
| Flowchart Fix (Activities, Compose Screens, Routes, Call Graphs + UI) |     Yes     |      Yes       |             Yes (SeatSpot: 0 → 10 flows; CodeAtlas-AI: 76 flows)              |         Yes          | No (awaiting approval) |           No           |
| Relations Fix (3-Level Graph, Hierarchy, Inventory, Impact + UI)      |     Yes     |      Yes       |              Yes (SeatSpot: 1 → 39 dirs, 59 files, 137 symbols)               |         Yes          | No (awaiting approval) |           No           |
| Shared AI Provider Architecture (`OllamaProvider` + `GeminiProvider`) |     Yes     |      Yes       | Yes (`ollama/qwen3.5:4b` live 4/4 stages; Gemini config & guards unit-tested) |         Yes          | No (awaiting approval) |           No           |
| Hybrid AI Analysis Engine & Evidence Validator                        |     Yes     |      Yes       |             Yes (SeatSpot 4/4 stages, 0 dropped items, 0 errors)              |         Yes          | No (awaiting approval) |           No           |
| 9-Section Engineering Report + Expandable Findings + PDF Export       |     Yes     |      Yes       |                  Yes (SeatSpot 9 sections, 103,206-byte PDF)                  |         Yes          | No (awaiting approval) |           No           |
| Dual-Tab Improvements (Code + Product Features)                       |     Yes     |      Yes       |          Yes (SeatSpot 4 AI code improvements + 4 product features)           |         Yes          | No (awaiting approval) |           No           |
| Render Production Configuration (`render.yaml`, `.env.example`, docs) |     Yes     |      Yes       |                                      N/A                                      |         Yes          | No (awaiting approval) |           No           |

## 3. Root Causes Resolved

1. **SeatSpot Flowchart (`1 parsed, 63 skipped, No supported flow patterns detected`)**:
   - _Root Cause_: `discovery.ts` excluded `.kt` files from `SUPPORTED_AST_LANGS`, leaving only 1 helper Java file (`app/pgfix/PGPropertyMaxResultBufferParser.java`). Additionally, `flowInference.ts` had no support for Android Activities, Jetpack Compose screens, inline Express arrow handlers, or static call-graph entry flows.
   - _Fix_: Added `KotlinParser`, upgraded `TypeScriptParser` and `JavaParser`, and extended `flowInference.ts` to infer genuine statically-evidenced flows across JS/TS, Java, and Kotlin without fabricating fake nodes.
2. **SeatSpot Relations (only 1 node: `app/pgfix`)**:
   - _Root Cause_: `buildRepositoryGraph()` only generated nodes for AST-parsed files, discarding `discovery.inventoryFiles` and `discovery.directoryTree`, and omitted parent→child directory `contains` hierarchy edges.
   - _Fix_: `buildRepositoryGraph()` now indexes full directory hierarchies (`(root)` → nested folders) and complete file inventories (including non-AST languages) alongside AST symbols and edges (`contains`, `imports`, `exports`, `uses`, `calls`, `extends`, `implements`, `renders`, `handles_route`, `uses_model`, `requests_api`, `depends_on`).
3. **AI Provider & Hybrid Analysis**:
   - _Root Cause_: Previously `render.yaml` set `AI_PROVIDER='null'` and defaulted `AI_MODEL` to nonexistent `gemini-3.8-flash`; there was no `OllamaProvider` for local Qwen testing, no bounded repository context builder (`CTX-*` evidence), and no repository-specific product feature recommendation pipeline.
   - _Fix_: Implemented shared `AiProvider` architecture (`OllamaProvider` for local `qwen3.5:4b` with strict `NODE_ENV=production` block; `GeminiProvider` for Render with `gemini-2.5-flash`), bounded `buildHybridAiContext`, 4-stage `runHybridAiAnalysis`, and `GET /api/v1/ai/health`.
4. **Google OAuth UX**:
   - _Fix_: Stabilized GIS button `useEffect` dependencies on `googleNonce`, added explicit server misconfiguration notice when `GOOGLE_CLIENT_ID` is absent, added duplicate-key race guard in `POST /auth/google`, and exposed `googleConfigured` in `GET /api/v1/auth/config`.

## 4. Real Repository Verification Matrix

| Repository                     | Commit SHA | Languages                          | Discovered / Parsed / Skipped / Failed | Graph Nodes / Edges (Dir / File / Sym) | Flows     | Det. Findings | AI Provider / Model              | AI Result                            | PDF Bytes          |
| ------------------------------ | ---------- | ---------------------------------- | -------------------------------------- | -------------------------------------- | --------- | ------------- | -------------------------------- | ------------------------------------ | ------------------ |
| `nvsaigokul-sudo/SeatSpot`     | `84606bba` | Kotlin (12), Java (1)              | 66 / 10 / 52 / 0                       | 222 / 532 (39d / 59f / 137s)           | 10        | 13            | `ollama` / `qwen3.5:4b`          | **4/4 stages, available, 0 dropped** | 103,206            |
| `nvsaigokul-sudo/CodeAtlas-AI` | `19feb054` | TS (103), Java (5), JS (1), Py (1) | 188 / 107 / 71 / 1*                    | 788 / 2230 (84d / 241f / 84s*)         | 76        | 144           | Static run                       | Deterministic verified               | —                  |
| `expressjs/cors`               | `5317ebe6` | JavaScript (6)                     | 17 / 6 / 10 / 0                        | 40 / 46 (6d / 18f / 17s)               | 0**       | 6             | Static run                       | Deterministic verified               | —                  |
| `fixture/express-react`        | fixture    | TypeScript (11)                    | 14 / 11 / 0 / 0                        | Full multigraph + 1 Tarjan cycle       | UI + HTTP | Confirmed     | Integration test w/ FakeProvider | 4/4 stages verified                  | Verified (`%PDF-`) |
| `fixture/spring-rest`          | fixture    | Java (5)                           | 8 / 5 / 0 / 0                          | 34 / 66 (10d / 10f / 17s)              | 4         | 8             | Static run                       | Deterministic verified               | —                  |
| `fixture/unsupported-python`   | fixture    | Python (1)                         | 2 / 0 / 1 / 0                          | 2 / 1 (1d / 1f / 0s)                   | 0         | 1             | Static run                       | Full file/dir inventory verified     | —                  |
| `fixture/broken-syntax`        | fixture    | TypeScript (2)                     | 3 / 1 / 0 / 1                          | 6 / 7 (2d / 2f / 2s)                   | 0         | 4             | Static run                       | Honest failure count verified        | —                  |
| `fixture/large-generated`      | fixture    | TypeScript (1)                     | Filtered                               | 2f / 1s                                | 0         | 2             | Static run                       | Generated/minified skip verified     | —                  |

\* `CodeAtlas-AI` includes `tests/fixtures/repos/broken-syntax/src/broken.ts` which intentionally tests 1 parse failure; symbol view capped gracefully at 300 nodes and fell back to directory view as designed.
\*\* `expressjs/cors` is a single-module CommonJS middleware with test files; no routes/bootstrap/cross-function entry flows were invented.

## 5. Live Local Qwen (`qwen3.5:4b`) Verification Summary (SeatSpot)

- **Provider**: `ollama` (`http://localhost:11434`) · **Model**: `qwen3.5:4b`
- **Stages Completed**: `4/4` (`repository_understanding`, `engineering_assessment`, `engineering_improvements`, `product_features`)
- **Tokens**: `8,385` input tokens · `3,714` output tokens · **Dropped unverified items**: `0` · **Errors**: `0`
- **Project Understanding**: _"SeatSpot is a native Android application designed for smart library seat management and real-time study space reservation."_ (Modular MVVM with Jetpack Compose & Supabase)
- **AI Findings**: 5 validated findings citing `Models.kt`, `SeatSpotViewModel.kt`, and verified `CTX-*` evidence IDs.
- **Category A — Engineering Improvements**: 4 validated code improvements (`Models.kt`, `SeatSpotViewModel.kt`, `MainActivity.kt`).
- **Category B — SeatSpot Product Features**:
  1. _Real-time Seat Availability Sync_ (`SeatSpotApi.kt`, `SeatSpotViewModel.kt`)
  2. _AI-Powered Study Partner Matching_ (`Models.kt`, `SeatSpotViewModel.kt`)
  3. _Session Timer and Auto-Release Logic_ (`Models.kt`, `SeatSpotViewModel.kt`)
  4. _Offline Seat Cache and Sync Queue_ (`SeatSpotApi.kt`, `SeatSpotViewModel.kt`)

## 6. Automated Quality Checks

- `npm run build` (all 7 workspaces + Vite production bundle): **PASS**
- `npm run typecheck`: **PASS**
- `npm run lint` (ESLint across entire monorepo): **PASS**
- `npm test` (Vitest — 6 test files, 29 tests including MongoDB persistence, Argon2id, CSRF, Google OAuth verification, guest transfer, PDF export, isolated diff overlay, hybrid AI Category A+B persistence, and provider safety guards): **PASS**

## 7. Remaining Known Limitations

1. **MongoDB Atlas Live Smoke Test**: Local automated integration tests verified real MongoDB document persistence via `mongodb-memory-server` because no live `MONGODB_URI` `.env` file is stored in this local workspace. Production MongoDB Atlas persistence should be verified once deployed with Render's Atlas URI.
2. **Live Gemini API Call**: Not executed locally to avoid consuming Gemini API quota during local development (as instructed); `GeminiProvider` configuration, SDK integration, structured JSON schema call, retry/throttle logic, and production guards are verified by build and unit tests.
3. **AST Language Scope**: Deep AST parsing supports JavaScript, TypeScript, Java, and Kotlin. Other languages (Python, Go, Rust, etc.) receive full directory & file inventory graphs and manifest scanning without fabricated symbol edges.
4. **Local CPU Latency for Qwen**: Running `qwen3.5:4b` on CPU averages ~8.4 tokens/sec (~2–3 minutes per stage); production Gemini (`gemini-2.5-flash`) executes in seconds per stage.
5. **P2 Test Sandbox**: Isolated remote test execution remains disabled by design (`ENABLE_TEST_SANDBOX=false`); users download `.patch` files to run tests locally.
