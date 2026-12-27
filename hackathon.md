# Hackathon log

- **Project:** AuditPulse
- **Event:** Build Break
- **What it does:** Streams deterministic numerical invariant checks for scientific and AI repositories into a realtime Convex audit log.
- **Live app:** not deployed
- **Repo:** none
- **Frontend:** not deployed
- **Convex deployment:** not deployed
- **Components:** none
- **Partner stack:** convex, firecrawl, daytona, assemblyai, sentry
- **Convex features:** schema, tables, indexes, queries, mutations
- **Auth:** none
- **AI models:** none
- **Started:** 2026-12-27T10:17:43Z
- **Last updated:** 2026-12-27T10:17:43Z

## Partner evidence

- **Convex:** schema, indexes, `listRuns` query, `recordAuditRun` mutation, and HTTP mutation posting via `CONVEX_DEPLOYMENT_URL` (`convex/schema.ts`, `convex/audits.ts`, `orchestrator.py`)
- **Firecrawl:** optional env-gated partner stack flag via `FIRECRAWL_API_KEY`, off by default (`orchestrator.py`, `test_orchestrator.py`)
- **Daytona:** optional env-gated partner stack flag via `DAYTONA_API_KEY`, off by default (`orchestrator.py`, `test_orchestrator.py`)
- **AssemblyAI:** optional env-gated partner stack flag via `ASSEMBLYAI_API_KEY`, off by default (`orchestrator.py`, `test_orchestrator.py`)
- **Sentry:** optional env-gated partner stack flag via `SENTRY_DSN`, off by default (`orchestrator.py`, `test_orchestrator.py`)

## Log

### 2026-12-27
Initialized the AuditPulse Convex backend and Python numerical invariant orchestrator (no Git repository initialized yet; timestamp from source file modification times). Defined `runs` and `findings` tables with `by_created`, `by_repo`, and `by_run` indexes, plus `listRuns` and `recordAuditRun` functions (`convex/schema.ts`, `convex/audits.ts`). Implemented `analyze_metrics` (empty series, `NaN`/`Inf`, and loss/error divergence detection), `run_build_break_pipeline` with optional env-gated partner flags (also checks `ANCHOR_API_KEY` for Anchor Browser), and unit tests passing 2/2 (`orchestrator.py`, `test_orchestrator.py`).
