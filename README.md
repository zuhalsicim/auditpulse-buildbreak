# AuditPulse — Scientific, Quantum & SQL 3VL Invariant Gate

Built for **Build Break** (https://buildbreak.sh) on **Convex**.

AuditPulse fuses deterministic numerical/quantum physicality checks (from [Invaria](https://github.com/zuhalsicim/invaria) and [qec-lindblad-audit](https://github.com/zuhalsicim/qec-lindblad-audit)) with SQL three-valued logic (3VL) rewrite safety checks (from [sql-rewrite-scorecard](https://github.com/zuhalsicim/sql-rewrite-scorecard)), exporting standard **SARIF 2.1.0** findings and streaming realtime audit history into Convex.

## What It Catches
- **Numerical & ML stability:** `NON_FINITE` (`NaN`/`Inf`), `DIVERGENCE` (loss/error blow-up), `EMPTY_SERIES`
- **Quantum physicality:** `LINDBLAD_TRACE_DRIFT` (`|Tr(rho) - 1| > 1e-3`), `POSITIVITY_VIOLATION` (`min_eig(rho) < 0`)
- **SQL 3VL rewrite soundness:** `RULE01_NOT_IN_NULLABLE`, `RULE02_COUNT_NULLABLE`, `RULE05_OUTER_JOIN_WHERE`, `RULE15_IS_DISTINCT_FROM`, and `RULE16_EQ_NULL` (skipping `UPDATE ... SET col = NULL`)

## Run Tests Locally
```bash
python -m unittest discover -s . -p "test_*.py" -v
```

## Architecture
- `convex/schema.ts`, `convex/audits.ts`, `convex/http.ts` — Realtime audit runs & findings tables, indexes (`by_created`, `by_repo`, `by_run`), queries, mutations, and HTTP router (`/api/health`, `/api/audit`).
- `orchestrator.py` — Deterministic Python verification engine with SARIF 2.1.0 export and env-gated Build Break partner hooks (`CONVEX_DEPLOYMENT_URL`, `FIRECRAWL_API_KEY`, `DAYTONA_API_KEY`, `ASSEMBLYAI_API_KEY`, `SUPERMEMORY_API_KEY`, `SENTRY_DSN`, `ANCHORBROWSER_API_KEY`).
- `worker.js` + `wrangler.toml` — Live interactive web UI and JSON/SARIF API (`GET /api/health`, `POST /api/audit`) deployed on Cloudflare Workers.
