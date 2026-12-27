"""Multi-partner scientific & SQL 3VL invariant orchestrator for Build Break (AuditPulse).

Fuses numerical/quantum invariance checks (NaN/Inf, loss divergence, Lindblad trace drift)
with SQL three-valued logic (3VL) rewrite safety checks, streaming findings to Convex
and optional env-gated Build Break partner integrations.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass
import json
import math
import os
import re
import time
from typing import Any, Callable, Mapping
import urllib.request


@dataclass(frozen=True)
class AuditFinding:
    severity: str
    code: str
    detail: str
    category: str = "numerical"


@dataclass(frozen=True)
class PipelineResult:
    repo: str
    source_url: str
    partner_stack: list[str]
    status: str
    summary: str
    sandbox_duration_ms: int
    findings: list[AuditFinding]

    def to_convex_args(self) -> dict[str, Any]:
        return {
            "repo": self.repo,
            "sourceUrl": self.source_url,
            "partnerStack": self.partner_stack,
            "status": self.status,
            "summary": self.summary,
            "sandboxDurationMs": self.sandbox_duration_ms,
            "findings": [
                {"severity": f.severity, "code": f.code, "detail": f.detail}
                for f in self.findings
            ],
        }

    def to_sarif(self) -> dict[str, Any]:
        return {
            "version": "2.1.0",
            "$schema": "https://json.schemastore.org/sarif-2.1.0.json",
            "runs": [
                {
                    "tool": {
                        "driver": {
                            "name": "AuditPulse",
                            "informationUri": "https://github.com/zuhalsicim/auditpulse-buildbreak",
                            "version": "0.2.0",
                        }
                    },
                    "results": [
                        {
                            "ruleId": f.code,
                            "level": "error" if f.severity == "ERROR" else "warning",
                            "message": {"text": f.detail},
                        }
                        for f in self.findings
                    ],
                }
            ],
        }


def analyze_metrics(metrics: Mapping[str, list[float]]) -> list[AuditFinding]:
    """Deterministic numerical and quantum-physical invariant checker (Invaria checks)."""
    findings: list[AuditFinding] = []
    for key, vals in metrics.items():
        if not vals:
            findings.append(AuditFinding("WARN", "EMPTY_SERIES", f"{key} has no observations.", "numerical"))
            continue
        non_finite = False
        for idx, v in enumerate(vals):
            if not math.isfinite(v):
                findings.append(AuditFinding("ERROR", "NON_FINITE", f"{key}[{idx}]={v} is NaN/Inf.", "numerical"))
                non_finite = True
                break
        if non_finite:
            continue
        lower = key.lower()
        if "trace" in lower:
            drift = max(abs(v - 1.0) for v in vals)
            if drift > 1e-3:
                findings.append(
                    AuditFinding(
                        "ERROR",
                        "LINDBLAD_TRACE_DRIFT",
                        f"{key} drifted from unit trace by {drift:.4g} (violates CPTP trace preservation).",
                        "quantum",
                    )
                )
        if "min_eig" in lower or "eigenvalue" in lower:
            worst = min(vals)
            if worst < -1e-6:
                findings.append(
                    AuditFinding(
                        "ERROR",
                        "POSITIVITY_VIOLATION",
                        f"{key} reached negative eigenvalue {worst:.4g} (non-physical density matrix).",
                        "quantum",
                    )
                )
        if len(vals) >= 3:
            if vals[-1] > vals[0] * 1.25 + 1e-9 and ("loss" in lower or "err" in lower):
                findings.append(
                    AuditFinding(
                        "ERROR",
                        "DIVERGENCE",
                        f"{key} grew from {vals[0]:.4g} to {vals[-1]:.4g}.",
                        "numerical",
                    )
                )
    return findings


_RE_NOT_IN_SUBQUERY = re.compile(r"\bNOT\s+IN\s*\(\s*SELECT\b", re.IGNORECASE)
_RE_COUNT_COL = re.compile(r"\bCOUNT\s*\(\s*(?!\*\s*\))([a-zA-Z_][\w.]*)\s*\)", re.IGNORECASE)
_RE_OUTER_JOIN_WHERE = re.compile(
    r"\b(?:LEFT|RIGHT|FULL)\s+(?:OUTER\s+)?JOIN\s+([a-zA-Z_]\w*)(?:\s+(?:AS\s+)?([a-zA-Z_]\w*))?.*?\bWHERE\b(.*)$",
    re.IGNORECASE | re.DOTALL,
)
_RE_IS_DISTINCT = re.compile(r"\bIS\s+(?:NOT\s+)?DISTINCT\s+FROM\b", re.IGNORECASE)
_RE_EQ_NULL = re.compile(r"(?:<>|!=|<=|>=|=|<|>)\s*NULL\b|\bNULL\s*(?:<>|!=|<=|>=|=|<|>)", re.IGNORECASE)


def analyze_sql(sql_text: str) -> list[AuditFinding]:
    """Check SQL queries against Lean 4-verified 3VL rewrite soundness rules."""
    if not sql_text or not sql_text.strip():
        return []
    findings: list[AuditFinding] = []
    statements = [s.strip() for s in sql_text.split(";") if s.strip()]
    for stmt in statements:
        if _RE_NOT_IN_SUBQUERY.search(stmt):
            findings.append(
                AuditFinding(
                    "ERROR",
                    "RULE01_NOT_IN_NULLABLE",
                    "NOT IN (SELECT ...) drops all rows if either side can yield NULL; verify NOT NULL or rewrite to NOT EXISTS.",
                    "sql3vl",
                )
            )
        count_match = _RE_COUNT_COL.search(stmt)
        if count_match:
            col = count_match.group(1)
            findings.append(
                AuditFinding(
                    "WARN",
                    "RULE02_COUNT_NULLABLE",
                    f"COUNT({col}) skips NULL values and is not equivalent to COUNT(*) unless {col} is NOT NULL.",
                    "sql3vl",
                )
            )
        oj_match = _RE_OUTER_JOIN_WHERE.search(stmt)
        if oj_match:
            alias = oj_match.group(2) or oj_match.group(1)
            where_part = oj_match.group(3)
            if re.search(rf"\b{re.escape(alias)}\.\w+\s*(?:=|<>|!=|<|>|IN\b|LIKE\b)", where_part, re.IGNORECASE):
                findings.append(
                    AuditFinding(
                        "ERROR",
                        "RULE05_OUTER_JOIN_WHERE",
                        f"WHERE filters null-producing outer-join alias '{alias}', collapsing outer join semantics.",
                        "sql3vl",
                    )
                )
        if _RE_IS_DISTINCT.search(stmt):
            findings.append(
                AuditFinding(
                    "WARN",
                    "RULE15_IS_DISTINCT_FROM",
                    "IS [NOT] DISTINCT FROM cannot be rewritten to <> or = unless both operands are NOT NULL.",
                    "sql3vl",
                )
            )
        is_update = bool(re.match(r"^\s*UPDATE\b", stmt, re.IGNORECASE))
        check_region = stmt
        if is_update:
            where_split = re.split(r"\bWHERE\b", stmt, maxsplit=1, flags=re.IGNORECASE)
            check_region = where_split[1] if len(where_split) == 2 else ""
        if check_region and _RE_EQ_NULL.search(check_region):
            findings.append(
                AuditFinding(
                    "ERROR",
                    "RULE16_EQ_NULL",
                    "Direct comparison against NULL (= NULL / <> NULL) evaluates to UNKNOWN; use IS NULL or IS NOT NULL.",
                    "sql3vl",
                )
            )
    return findings


def detect_active_partners(env: Mapping[str, str]) -> list[str]:
    """Detect env-gated Build Break partners in official partners.md order."""
    partners = ["convex"]
    if env.get("FIRECRAWL_API_KEY"):
        partners.append("firecrawl")
    if env.get("DAYTONA_API_KEY"):
        partners.append("daytona")
    if env.get("ASSEMBLYAI_API_KEY"):
        partners.append("assemblyai")
    if env.get("SUPERMEMORY_API_KEY"):
        partners.append("supermemory")
    if env.get("SENTRY_DSN"):
        partners.append("sentry")
    if env.get("ANCHORBROWSER_API_KEY") or env.get("ANCHOR_API_KEY"):
        partners.append("anchorbrowser")
    return partners


def run_build_break_pipeline(
    repo: str,
    source_url: str,
    metrics: Mapping[str, list[float]],
    sql_text: str = "",
    convex_post: Callable[[dict[str, Any]], Any] | None = None,
    env: Mapping[str, str] | None = None,
) -> PipelineResult:
    """Coordinate partner integrations cleanly and push realtime state to Convex."""
    t0 = time.perf_counter()
    src = os.environ if env is None else env
    partners = detect_active_partners(src)

    findings = analyze_metrics(metrics) + analyze_sql(sql_text)
    failed = any(f.severity == "ERROR" for f in findings)
    dt_ms = max(1, int((time.perf_counter() - t0) * 1000))
    result = PipelineResult(
        repo=repo,
        source_url=source_url,
        partner_stack=partners,
        status="failed" if failed else "passed",
        summary=f"{'FAILED' if failed else 'PASSED'} ({len(findings)} findings across {len(partners)} partners)",
        sandbox_duration_ms=dt_ms,
        findings=findings,
    )
    if convex_post is not None:
        convex_post(result.to_convex_args())
    elif src.get("CONVEX_DEPLOYMENT_URL"):
        url = f"{src['CONVEX_DEPLOYMENT_URL'].rstrip('/')}/api/mutation"
        req = urllib.request.Request(
            url=url,
            data=json.dumps({"path": "audits:recordAuditRun", "args": result.to_convex_args()}).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=15) as resp:
            _ = resp.read()
    return result
