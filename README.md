# AuditPulse — Scientific, Quantum & SQL 3VL Invariant Gate

Built for **Build Break** (https://buildbreak.sh) on **Convex**.

- **Live App:** https://auditpulse-buildbreak.sicimzuhal.workers.dev
- **Convex Production Backend:** https://beaming-monitor-642.convex.cloud
- **Build Log:** [hackathon.md](./hackathon.md)

AuditPulse fuses deterministic numerical & quantum physicality checks (from [Invaria](https://github.com/zuhalsicim/invaria) and [qec-lindblad-audit](https://github.com/zuhalsicim/qec-lindblad-audit)) with Lean 4-grounded SQL three-valued logic (3VL) rewrite safety checks (from [sql-rewrite-scorecard](https://github.com/zuhalsicim/sql-rewrite-scorecard)), exporting standard **SARIF 2.1.0** findings and orchestrating **10 live Build Break partners**.

## Live Partner Stack (10 Verified)
- **Convex** — 5 tables (`runs`, `findings`, `sandboxRuns`, `partnerRuns`, `audioBriefs`), 6 indexes, Node actions, 10 HTTP endpoints, and **Convex File Storage** streaming spoken WAV briefings.
- **Daytona** — Ephemeral, network-isolated EU Python 3.14 + SQLite 3.46.1 sandboxes verifying Lindblad density-matrix trace/positivity and SQLite `NOT IN` vs `NOT EXISTS` divergence.
- **Firecrawl v4** — Live Markdown scraping of repository docs & SQL files (`POST /api/partners/firecrawl`).
- **Anchor Browser** — Live Web Unlocker rendering of JS-heavy technical pages (`POST /api/partners/anchor`).
- **AssemblyAI** — Spoken diagnostic audit briefings (`assemblyai-tts-1-1`) persisted as WAV in Convex File Storage (`POST /api/partners/assemblyai`).
- **Supermemory** — Semantic indexing and recall of past invariant violations in `auditpulse-invariants` (`POST /api/partners/supermemory`).
- **Treg** — Smart-routed live scientific & SQL 3VL documentation citations via `treg.web.search` (`POST /api/partners/treg`).
- **Git Cafe** — Native public Markdown / `llms.txt` / PR `diffs.md` ingestion (`POST /api/partners/gitcafe`).
- **Revyl** — Cloud browser E2E verification (`verify.config.ts`, `.revyl/auditpulse.verify.mts`).
- **Entire** — Agent checkpointing (`.entire/settings.json`, `.agents/hooks.json`).

## What It Catches
- **Numerical & ML stability:** `NON_FINITE` (`NaN`/`Inf`), `DIVERGENCE` (loss/error blow-up), `EMPTY_SERIES`
- **Quantum physicality:** `LINDBLAD_TRACE_DRIFT` (`|Tr(rho) - 1| > 1e-3`), `POSITIVITY_VIOLATION` (`min_eig(rho) < 0`)
- **SQL 3VL rewrite soundness:** `RULE01_NOT_IN_NULLABLE`, `RULE02_COUNT_NULLABLE`, `RULE05_OUTER_JOIN_WHERE`, `RULE15_IS_DISTINCT_FROM`, and `RULE16_EQ_NULL` (skipping `UPDATE ... SET col = NULL`)

## Run Tests Locally
```bash
npm test
python -m unittest discover -s . -p "test_*.py" -v
```
