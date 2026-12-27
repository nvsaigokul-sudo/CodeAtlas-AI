# Local Development Setup — Qwen via Ollama

> **Important:** Ollama and local Qwen models are used **exclusively for local development and testing** to exercise the full Hybrid AI pipeline without consuming Gemini API quota. They are **never deployed to Render**, and `OllamaProvider` explicitly refuses to start when `NODE_ENV=production`.

## 1. Prerequisites

1. Node.js 24+ and npm 11+
2. Local MongoDB or MongoDB Atlas connection string (`MONGODB_URI`)
3. Ollama installed locally

## 2. Verify Installed Local Models

Start the Ollama daemon (if not already running) and verify available models:

```powershell
ollama serve
ollama list
```

Verified local models on this workstation:

- `qwen3.5:4b` (3.3 GB — primary local LLM for hybrid analysis)
- `nomic-embed-text:latest` (274 MB)

If `qwen3.5:4b` is not yet pulled on another developer machine:

```bash
ollama pull qwen3.5:4b
```

## 3. Local `.env` Configuration

Copy `.env.example` to `.env` in the repository root (`.env` is gitignored and must never be committed):

```env
NODE_ENV=development
PORT=4000
APP_ORIGIN=http://localhost:5173
MONGODB_URI=<your-mongodb-connection-string>
SESSION_SECRET=<at-least-32-char-random-secret>

# Local Qwen via Ollama (development/testing only)
AI_PROVIDER=ollama
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_MODEL=qwen3.5:4b
```

## 4. Verify Connectivity & Run Locally

```bash
npm run build:packages
npm run dev
```

Verify the AI provider health endpoint:

```bash
curl http://localhost:4000/api/v1/ai/health
```

Expected response when Ollama and `qwen3.5:4b` are ready:

```json
{
  "provider": "ollama",
  "model": "qwen3.5:4b",
  "available": true,
  "checkedAt": "..."
}
```

## 5. Performance Notes for Local CPU Execution

- `OllamaProvider` disables chain-of-thought verbosity (`think: false`), uses native JSON mode (`format: "json"`), caps context cleanly (`num_ctx: 4096`), and bounds per-stage payloads to ~5,400 chars so CPU-only laptops can complete all 4 stages reliably.
- If Ollama is stopped or the configured model is missing, CodeAtlas logs the exact configuration error and completes deterministic static analysis without fabricating AI results.
