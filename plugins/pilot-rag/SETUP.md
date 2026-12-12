# pilot-rag — 30-Minute Setup Guide

This guide walks you through running `/fsp-rag-init` from scratch: installing prerequisites, scaffolding the RAG system, verifying the `/ask` endpoint, and common troubleshooting.

**What you'll have at the end:** A locally-hosted Q&A system that answers questions about your Angular/.NET/SQL/Azure codebase, cited to real files, running entirely on your machine.

---

## Prerequisites (~10 minutes)

### 1. Docker Desktop

The RAG scaffold spins up a Qdrant vector store via Docker Compose.

- **Windows / Mac:** Install [Docker Desktop](https://www.docker.com/products/docker-desktop/) and start it.
- **Linux:** Install Docker Engine + Docker Compose plugin via your distro's package manager.

Verify: `docker compose version` should print `v2.x.x` or later.

### 2. Ollama

Ollama runs the LLM and embedding models locally (no GPU required; CPU mode is slower but works).

- Download from [ollama.com](https://ollama.com) and run the installer.
- Verify: `ollama --version`

Pull the two required models (this takes 5–15 minutes depending on bandwidth):

```shell
ollama pull qwen2.5:7b-instruct
ollama pull nomic-embed-text
```

Verify both are listed: `ollama list`

> **Azure OpenAI instead of Ollama?** Skip the Ollama step — the scaffold is provider-agnostic. Set `RagProvider=AzureOpenAI` in `appsettings.json` after scaffolding and fill in your Azure OpenAI endpoint/key. No code changes required.

### 3. .NET 8 SDK

```shell
dotnet --version   # must print 8.x.x
```

Download from [dotnet.microsoft.com](https://dotnet.microsoft.com/download/dotnet/8.0) if needed.

### 4. Node.js 20+ (for the Angular UI)

```shell
node --version   # must print v20.x.x or later
```

---

## Scaffold (~5 minutes)

**Install pilot-rag** if you haven't already:

```
/plugin install pilot-rag@fullstack-pilot
```

Navigate to your project root in a Claude Code session and run:

```
/fsp-rag-init
```

The command runs 7 gated phases. Claude will pause at any gate that fails and report the issue — do not proceed until each gate is green. Total wall time for a medium-sized codebase (200–500 source files): 15–25 minutes.

| Phase | What happens | Gate |
|-------|-------------|------|
| 0 Discovery | Scans your codebase, writes `pilot-rag/INGESTION_MANIFEST.md`, configures secret redaction | Manifest exists; globs resolve |
| 1 Infrastructure | Creates `docker-compose.yml` (Qdrant, pinned tag) + Ollama setup scripts | `docker compose up -d` → Qdrant healthy |
| 2 Provider abstraction | Scaffolds the .NET solution — Core/Ingestion/Api/Tests | Zero-warning build; architecture test green |
| 3 Chunking & ingestion | Builds chunkers (Roslyn/Markdown/OpenAPI), runs first ingestion | Ingestion completes; second run writes 0 |
| 4 Retrieval | Wires `/ask` SSE endpoint with 0.35 score floor and source citations | Streams answer + `sources`; off-corpus → not-found |
| 5 Angular UI | Scaffolds a minimal Signals chat UI in `pilot-rag/ui` | `ng build` clean; 3-question smoke passes |
| 6 Eval & swap proof | Runs the hit-rate eval gate | ≥ 80% retrieval hit rate |

---

## Verify the endpoint

Once Phase 4 passes, test the `/ask` endpoint directly:

```shell
curl -N -X POST http://localhost:5200/ask \
  -H "Content-Type: application/json" \
  -d '{"question": "How is authentication configured in this project?"}'
```

You should see a streaming SSE response with an `answer` and a `sources` array citing real files from your codebase. If you get `404` or no sources, see [Troubleshooting](#troubleshooting) below.

Inspect the Angular UI at `http://localhost:4200` (run `ng serve` from `pilot-rag/ui`).

---

## Switching to Azure OpenAI

Edit `pilot-rag/RagPilot.Api/appsettings.json`:

```json
{
  "RagProvider": "AzureOpenAI",
  "AzureOpenAI": {
    "Endpoint": "https://<your-resource>.openai.azure.com/",
    "ApiKey": "<your-key>",
    "ChatDeployment": "gpt-4o",
    "EmbeddingDeployment": "text-embedding-3-large"
  }
}
```

No code changes required — the `IChatClient` / `IEmbeddingGenerator` abstraction in Phase 2 handles the swap. Re-run Phase 3 (re-ingestion with the new embedding model) after switching.

> Store `ApiKey` in User Secrets or Key Vault — never commit it. The secret-guard hook will block you if it appears in a file write.

---

## Troubleshooting

### Qdrant doesn't start

```shell
docker compose -f pilot-rag/docker-compose.yml logs qdrant
```

Common causes:
- Port 6333 already in use — change `ports:` in `docker-compose.yml` and update `QdrantUrl` in `appsettings.json`
- Docker Desktop not running — start it and retry

### Ollama model pull fails

```shell
ollama pull qwen2.5:7b-instruct   # re-run; it resumes from where it stopped
ollama list                        # verify both models present
```

If `ollama` is not on PATH after install, restart your terminal (the installer adds it to PATH).

### `/ask` returns empty `sources`

The question fell below the 0.35 score floor — Qdrant has no sufficiently similar chunks. Causes:
1. **Ingestion didn't run** — check Phase 3 output; run `dotnet run --project pilot-rag/RagPilot.Ingestion` manually.
2. **Wrong embedding model** — if you switched providers, re-ingest with the new model (old vectors are incompatible).
3. **Question too broad** — try a more specific question referencing a filename or class name from your codebase.

### Build fails in Phase 2 with `PackageSourceCredentials`

Your project has a private NuGet feed. Add credentials to `pilot-rag/NuGet.Config` or set the `NUGET_CREDENTIALPROVIDERS_PATH` environment variable.

### hit-rate < 80% in Phase 6

The eval gate is checking retrieval quality. Run the eval explicitly to see which questions fail:

```shell
dotnet run --project pilot-rag/RagPilot.Api -- eval
```

Low recall usually means: too few chunks (increase `MaxChunkTokens`), wrong file type not included (update `INGESTION_MANIFEST.md`), or the question set references files not yet ingested.

---

## Re-ingesting after code changes

The ingestion is idempotent — re-running it only writes new or changed chunks:

```shell
dotnet run --project pilot-rag/RagPilot.Ingestion
```

Add this to a git post-merge hook or CI step to keep the index current:

```shell
# .git/hooks/post-merge (chmod +x)
dotnet run --project pilot-rag/RagPilot.Ingestion
```

---

## What's NOT in scope

- The RAG system is **read-only** — it never modifies your application code.
- **No agents, no tool calling** — it answers questions, it doesn't take actions.
- **Question-answering only** — not a code-completion or PR-review system; use the main FullStack Pilot agents for those.
