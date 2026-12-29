# Hackathon log

- **Project:** AuditPulse
- **Event:** Build Break
- **What it does:** Fuses deterministic scientific/quantum physicality checks (NaN/Inf, loss divergence, Lindblad trace preservation & density-matrix positivity) with Lean 4-grounded SQL 3VL rewrite safety checks, exporting SARIF 2.1.0 findings into a live Convex production audit log, proving invariants inside ephemeral EU Daytona sandboxes, and verifying the live UI end-to-end with Revyl.
- **Live app:** https://auditpulse-buildbreak.sicimzuhal.workers.dev
- **Repo:** https://github.com/zuhalsicim/auditpulse-buildbreak
- **Frontend:** Other
- **Convex deployment:** https://beaming-monitor-642.convex.cloud
- **Components:** none
- **Partner stack:** convex, daytona, revyl, firecrawl, assemblyai, supermemory, sentry, anchorbrowser
- **Convex features:** schema, tables, indexes, queries, mutations, Node actions, HTTP actions
- **Auth:** none
- **AI models:** none
- **Started:** 2026-12-27T18:22:00Z
- **Last updated:** 2026-12-29T10:34:00Z

## Partner evidence

- **Convex:** production deployment `https://beaming-monitor-642.convex.cloud` (HTTP actions at `https://beaming-monitor-642.convex.site`) with 3 tables (`runs`, `findings`, `sandboxRuns`), 4 indexes (`by_created`, `by_repo`, `by_run`, `sandboxRuns.by_created`), `listRuns` / `listSandboxRuns` queries, `recordAuditRun` / `recordSandboxRun` mutations, Node action `verifyInDaytona`, and live HTTP actions (`/api/health`, `/api/runs`, `/api/audit`, `/api/daytona`) persisted from the Cloudflare Worker (`convex/schema.ts`, `convex/audits.ts`, `convex/daytonaAudit.ts`, `convex/http.ts`, `worker.js`, `orchestrator.py`)
- **Daytona:** live `@daytona/sdk` (`^2.20.0`) integration in `convex/daytonaAudit.ts` spinning up ephemeral, network-isolated EU Python 3.14 + SQLite 3.46.1 sandboxes (deleting each sandbox in `finally`), verifying Lindblad density-matrix trace/eigenvalue physicality and real SQLite 3VL `NOT IN` vs `NOT EXISTS` row divergence, and persisting verdicts into `sandboxRuns` (`convex/daytonaAudit.ts`, `convex/http.ts`, `worker.js`)
- **Revyl:** checks in `@revyl/verify` config (`verify.config.ts`, pinned to Revyl web app `bc639103-0c1f-47e5-80be-723dd5d895d0`) and natural-language cloud browser verification script (`.revyl/auditpulse.verify.mts`, `npm run verify:revyl`), verified with a passing 3-step live cloud browser run at `https://app.revyl.ai/sessions/0f75ed48-057d-45e8-8ca5-7c3bd6e8ffaa` (`verify.config.ts`, `.revyl/auditpulse.verify.mts`, `package.json`)
- **Firecrawl:** configured on production Convex env (`FIRECRAWL_API_KEY`) and optional env-gated orchestrator hook, off by default in CLI (`orchestrator.py`, `test_orchestrator.py`)
- **AssemblyAI:** configured on production Convex env (`ASSEMBLYAI_API_KEY`) and optional env-gated orchestrator hook, off by default in CLI (`orchestrator.py`, `test_orchestrator.py`)
- **Supermemory:** configured on production Convex env (`SUPERMEMORY_API_KEY`) and optional env-gated orchestrator hook, off by default in CLI (`orchestrator.py`, `test_orchestrator.py`)
- **Sentry:** optional env-gated telemetry hook via `SENTRY_DSN`, off by default (`orchestrator.py`, `test_orchestrator.py`)
- **Anchor Browser:** optional env-gated browser ingestion hook via `ANCHORBROWSER_API_KEY`, off by default (`orchestrator.py`, `test_orchestrator.py`)

## Log

### 2026-12-27 - 687c21f
Built and deployed AuditPulse on Cloudflare Workers (`https://auditpulse-buildbreak.sicimzuhal.workers.dev`) with a GitHub Pages mirror (`docs/index.html`) and public GitHub repository (`zuhalsicim/auditpulse-buildbreak`). Expanded `orchestrator.py` and `worker.js` to run numerical (`NON_FINITE`, `DIVERGENCE`), quantum Lindblad (`LINDBLAD_TRACE_DRIFT`, `POSITIVITY_VIOLATION`), and SQL 3VL rewrite soundness checks (`RULE01_NOT_IN_NULLABLE`, `RULE02_COUNT_NULLABLE`, `RULE05_OUTER_JOIN_WHERE`, `RULE15_IS_DISTINCT_FROM`, `RULE16_EQ_NULL` skipping `UPDATE ... SET`) with SARIF 2.1.0 output. Added Convex HTTP actions (`convex/http.ts`) alongside schema, indexes, queries, and mutations (`convex/schema.ts`, `convex/audits.ts`), verified 3/3 unit tests passing (`test_orchestrator.py`).

### 2026-12-29
Deployed a dedicated Convex production backend (`https://beaming-monitor-642.convex.cloud` / `https://beaming-monitor-642.convex.site`) with a new `sandboxRuns` table and live `@daytona/sdk` EU sandbox verification action (`convex/daytonaAudit.ts`, `convex/schema.ts`, `convex/audits.ts`, `convex/http.ts`). Wired `worker.js` (compatibility date `2026-12-29`, Logs and Traces enabled) and `docs/index.html` to persist audit runs live to Convex (`POST /api/audit`, `GET /api/runs`) and execute real isolated Python 3.14 + SQLite 3.46.1 verification in Daytona (`POST /api/daytona`). Added Vitest tests (`audit.test.mjs`, 3/3 passing alongside 3/3 Python tests), GitHub Actions CI (`.github/workflows/ci.yml`), and `@revyl/verify` cloud browser testing (`verify.config.ts`, `.revyl/auditpulse.verify.mts`), passing 3/3 live verification steps in Revyl session `https://app.revyl.ai/sessions/0f75ed48-057d-45e8-8ca5-7c3bd6e8ffaa`.
