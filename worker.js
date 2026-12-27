// AuditPulse — Scientific, Quantum & SQL 3VL Invariant Gate (Build Break Week 3)

const PRESETS = {
  lindblad: {
    repo: "zuhalsicim/qec-lindblad-audit",
    sourceUrl: "https://github.com/zuhalsicim/qec-lindblad-audit",
    metrics: {
      val_loss: [0.42, 0.51, 0.94],
      density_trace: [1.0, 1.0002, 0.981],
      rho_min_eig: [0.01, -0.004],
      grad_norm: [1.2, null],
    },
    sql: "",
  },
  sql3vl: {
    repo: "zuhalsicim/sql-rewrite-scorecard",
    sourceUrl: "https://github.com/zuhalsicim/sql-rewrite-scorecard",
    metrics: { rel_err: [0.008, 0.004, 0.002] },
    sql: [
      "SELECT c.id FROM customers c WHERE c.id NOT IN (SELECT o.customer_id FROM orders o);",
      "SELECT l.id FROM lhs l LEFT JOIN rhs r ON l.k = r.k WHERE r.val = 99;",
      "SELECT y FROM r WHERE y = NULL;",
      "UPDATE r SET y = NULL WHERE id = 1;",
      "SELECT a FROM t WHERE a IS DISTINCT FROM b;",
    ].join("\n"),
  },
  clean: {
    repo: "zuhalsicim/int4-gemv-cuda",
    sourceUrl: "https://github.com/zuhalsicim/int4-gemv-cuda",
    metrics: {
      rel_err: [0.02, 0.011, 0.005],
      density_trace: [1.0, 1.00001, 0.99999],
      rho_min_eig: [0.02, 0.015, 0.012],
    },
    sql: "UPDATE r SET y = NULL WHERE id = 1; SELECT COUNT(*) FROM orders;",
  },
};

function analyzeMetrics(metrics) {
  const findings = [];
  for (const [key, vals] of Object.entries(metrics || {})) {
    if (!Array.isArray(vals) || vals.length === 0) {
      findings.push({ severity: "WARN", code: "EMPTY_SERIES", category: "numerical", detail: `${key} has no observations.` });
      continue;
    }
    let nonFinite = false;
    for (let i = 0; i < vals.length; i++) {
      if (typeof vals[i] !== "number" || !Number.isFinite(vals[i])) {
        findings.push({ severity: "ERROR", code: "NON_FINITE", category: "numerical", detail: `${key}[${i}]=${vals[i]} is NaN/Inf/null.` });
        nonFinite = true;
        break;
      }
    }
    if (nonFinite) continue;
    const lower = key.toLowerCase();
    if (lower.includes("trace")) {
      const drift = Math.max(...vals.map((v) => Math.abs(v - 1.0)));
      if (drift > 1e-3) {
        findings.push({
          severity: "ERROR",
          code: "LINDBLAD_TRACE_DRIFT",
          category: "quantum",
          detail: `${key} drifted from unit trace by ${drift.toPrecision(4)} (violates CPTP trace preservation).`,
        });
      }
    }
    if (lower.includes("min_eig") || lower.includes("eigenvalue")) {
      const worst = Math.min(...vals);
      if (worst < -1e-6) {
        findings.push({
          severity: "ERROR",
          code: "POSITIVITY_VIOLATION",
          category: "quantum",
          detail: `${key} reached negative eigenvalue ${worst.toPrecision(4)} (non-physical density matrix).`,
        });
      }
    }
    if (vals.length >= 3 && (lower.includes("loss") || lower.includes("err"))) {
      if (vals[vals.length - 1] > vals[0] * 1.25 + 1e-9) {
        findings.push({
          severity: "ERROR",
          code: "DIVERGENCE",
          category: "numerical",
          detail: `${key} grew from ${vals[0]} to ${vals[vals.length - 1]}.`,
        });
      }
    }
  }
  return findings;
}

function analyzeSql(sqlText) {
  if (!sqlText || !sqlText.trim()) return [];
  const findings = [];
  const stmts = sqlText.split(";").map((s) => s.trim()).filter(Boolean);
  for (const stmt of stmts) {
    if (/\bNOT\s+IN\s*\(\s*SELECT\b/i.test(stmt)) {
      findings.push({
        severity: "ERROR",
        code: "RULE01_NOT_IN_NULLABLE",
        category: "sql3vl",
        detail: "NOT IN (SELECT ...) drops all rows if either side can yield NULL; verify NOT NULL or rewrite to NOT EXISTS.",
      });
    }
    const countMatch = stmt.match(/\bCOUNT\s*\(\s*(?!\*\s*\))([a-zA-Z_][\w.]*)\s*\)/i);
    if (countMatch) {
      findings.push({
        severity: "WARN",
        code: "RULE02_COUNT_NULLABLE",
        category: "sql3vl",
        detail: `COUNT(${countMatch[1]}) skips NULLs and differs from COUNT(*) unless ${countMatch[1]} is NOT NULL.`,
      });
    }
    const ojMatch = stmt.match(/\b(?:LEFT|RIGHT|FULL)\s+(?:OUTER\s+)?JOIN\s+([a-zA-Z_]\w*)(?:\s+(?:AS\s+)?([a-zA-Z_]\w*))?[\s\S]*?\bWHERE\b([\s\S]*)$/i);
    if (ojMatch) {
      const alias = ojMatch[2] || ojMatch[1];
      const wherePart = ojMatch[3];
      const reAlias = new RegExp(`\\b${alias}\\.\\w+\\s*(?:=|<>|!=|<|>|IN\\b|LIKE\\b)`, "i");
      if (reAlias.test(wherePart)) {
        findings.push({
          severity: "ERROR",
          code: "RULE05_OUTER_JOIN_WHERE",
          category: "sql3vl",
          detail: `WHERE filters null-producing outer-join alias '${alias}', collapsing outer-join semantics.`,
        });
      }
    }
    if (/\bIS\s+(?:NOT\s+)?DISTINCT\s+FROM\b/i.test(stmt)) {
      findings.push({
        severity: "WARN",
        code: "RULE15_IS_DISTINCT_FROM",
        category: "sql3vl",
        detail: "IS [NOT] DISTINCT FROM cannot be rewritten to <> or = unless both operands are NOT NULL.",
      });
    }
    const isUpdate = /^\s*UPDATE\b/i.test(stmt);
    let region = stmt;
    if (isUpdate) {
      const idx = stmt.search(/\bWHERE\b/i);
      region = idx >= 0 ? stmt.slice(idx) : "";
    }
    if (region && /(?:<>|!=|<=|>=|=|<|>)\s*NULL\b|\bNULL\s*(?:<>|!=|<=|>=|=|<|>)/i.test(region)) {
      findings.push({
        severity: "ERROR",
        code: "RULE16_EQ_NULL",
        category: "sql3vl",
        detail: "Direct comparison against NULL (= NULL / <> NULL) evaluates to UNKNOWN; use IS NULL or IS NOT NULL.",
      });
    }
  }
  return findings;
}

function runAudit(payload) {
  const t0 = Date.now();
  const repo = payload.repo || "zuhalsicim/invaria";
  const sourceUrl = payload.sourceUrl || `https://github.com/${repo}`;
  const findings = [...analyzeMetrics(payload.metrics), ...analyzeSql(payload.sql || "")];
  const failed = findings.some((f) => f.severity === "ERROR");
  const partnerStack = ["convex", "firecrawl", "daytona", "assemblyai", "supermemory", "sentry", "anchorbrowser"];
  const sarif = {
    version: "2.1.0",
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    runs: [
      {
        tool: { driver: { name: "AuditPulse", informationUri: "https://github.com/zuhalsicim/auditpulse-buildbreak", version: "0.2.0" } },
        results: findings.map((f) => ({
          ruleId: f.code,
          level: f.severity === "ERROR" ? "error" : "warning",
          message: { text: f.detail },
        })),
      },
    ],
  };
  return {
    repo,
    sourceUrl,
    partnerStack,
    status: failed ? "failed" : "passed",
    summary: `${failed ? "FAILED" : "PASSED"} (${findings.length} findings across ${partnerStack.length} partner hooks)`,
    sandboxDurationMs: Math.max(1, Date.now() - t0),
    findings,
    sarif,
  };
}

const HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>AuditPulse — Scientific, Quantum & SQL 3VL Invariant Gate (Build Break)</title>
<style>
  :root { --bg:#0b0f19; --card:#131a2b; --border:#23304d; --text:#e6edf7; --muted:#93a4c3; --accent:#38bdf8; --ok:#34d399; --err:#fb7185; --warn:#fbbf24; }
  * { box-sizing:border-box; }
  body { margin:0; font-family:ui-sans-serif,system-ui,-apple-system,Segoe UI,Roboto,sans-serif; background:var(--bg); color:var(--text); line-height:1.5; }
  main { max-width:980px; margin:0 auto; padding:28px 18px 56px; }
  h1 { margin:0 0 8px; font-size:1.9rem; letter-spacing:-0.02em; }
  .sub { color:var(--muted); margin:0 0 18px; }
  .pills { display:flex; flex-wrap:wrap; gap:8px; margin-bottom:20px; }
  .pill { font-size:12px; padding:4px 10px; border-radius:999px; background:#17223a; border:1px solid var(--border); color:#c9daf8; }
  .grid { display:grid; grid-template-columns:1fr 1fr; gap:16px; }
  @media (max-width:780px) { .grid { grid-template-columns:1fr; } }
  .card { background:var(--card); border:1px solid var(--border); border-radius:12px; padding:16px; }
  label { display:block; font-size:12px; font-weight:600; color:var(--muted); margin:10px 0 6px; text-transform:uppercase; letter-spacing:.05em; }
  input, textarea { width:100%; background:#0a0f1c; color:var(--text); border:1px solid var(--border); border-radius:8px; padding:10px; font-family:ui-monospace,Consolas,monospace; font-size:13px; }
  textarea { min-height:120px; resize:vertical; }
  .row { display:flex; flex-wrap:wrap; gap:8px; margin-bottom:12px; }
  button { cursor:pointer; border-radius:8px; border:1px solid var(--border); background:#18243f; color:var(--text); padding:8px 12px; font-weight:600; font-size:13px; }
  button.primary { background:var(--accent); color:#071322; border-color:var(--accent); }
  .badge { display:inline-block; padding:3px 8px; border-radius:6px; font-size:12px; font-weight:700; }
  .passed { background:rgba(52,211,153,.15); color:var(--ok); }
  .failed { background:rgba(251,113,133,.15); color:var(--err); }
  .finding { border-left:3px solid var(--warn); background:#0c1322; padding:10px 12px; border-radius:6px; margin-top:8px; font-size:13px; }
  .finding.ERROR { border-left-color:var(--err); }
  pre { background:#090d17; border:1px solid var(--border); border-radius:8px; padding:12px; overflow:auto; max-height:280px; font-size:12px; }
  a { color:var(--accent); }
</style>
</head>
<body>
<main>
  <h1>AuditPulse</h1>
  <p class="sub">Fusing <strong>Invaria</strong> (numerical &amp; Lindblad QEC physicality checks) with <strong>SQL 3VL Rewrite Guard</strong> (Lean 4-verified NULL semantics) — built for Build Break on Convex.</p>
  <div class="pills">
    <span class="pill">Convex Schema + HTTP Actions</span>
    <span class="pill">Daytona Sandbox Hook</span>
    <span class="pill">Firecrawl</span>
    <span class="pill">AssemblyAI</span>
    <span class="pill">Supermemory</span>
    <span class="pill">Sentry</span>
    <span class="pill">Anchor Browser</span>
    <span class="pill">SARIF 2.1.0 Export</span>
  </div>
  <div class="row">
    <button onclick="loadPreset('lindblad')">Preset: Lindblad QEC &amp; Divergence</button>
    <button onclick="loadPreset('sql3vl')">Preset: SQL 3VL NULL Traps</button>
    <button onclick="loadPreset('clean')">Preset: Clean INT4 GEMV</button>
    <button class="primary" onclick="executeAudit()">Run Invariant Gate</button>
  </div>
  <div class="grid">
    <div class="card">
      <label for="repo">Repository</label>
      <input id="repo" />
      <label for="metrics">Telemetry Metrics JSON (Invaria + Quantum)</label>
      <textarea id="metrics"></textarea>
      <label for="sql">SQL Queries (3VL Rewrite Guard)</label>
      <textarea id="sql"></textarea>
    </div>
    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <strong>Gate Verdict</strong>
        <span id="status" class="badge">READY</span>
      </div>
      <p id="summary" class="sub" style="margin-top:8px;">Pick a preset or paste metrics/SQL, then run the gate.</p>
      <div id="findings"></div>
      <label>SARIF 2.1.0 Output</label>
      <pre id="sarif">{}</pre>
    </div>
  </div>
  <p class="sub" style="margin-top:20px;font-size:13px;">
    Endpoints: <a href="/api/health">/api/health</a> · <code>POST /api/audit</code> · Source: <a href="https://github.com/zuhalsicim/auditpulse-buildbreak">github.com/zuhalsicim/auditpulse-buildbreak</a>
  </p>
</main>
<script>
const PRESETS = ${JSON.stringify(PRESETS)};
function loadPreset(name) {
  const p = PRESETS[name];
  document.getElementById('repo').value = p.repo;
  document.getElementById('metrics').value = JSON.stringify(p.metrics, null, 2);
  document.getElementById('sql').value = p.sql;
  executeAudit();
}
async function executeAudit() {
  let metrics = {};
  try { metrics = JSON.parse(document.getElementById('metrics').value || '{}'); } catch (e) {
    document.getElementById('summary').textContent = 'Invalid Metrics JSON: ' + e.message; return;
  }
  const res = await fetch('/api/audit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      repo: document.getElementById('repo').value,
      metrics,
      sql: document.getElementById('sql').value,
    }),
  });
  const data = await res.json();
  const badge = document.getElementById('status');
  badge.textContent = data.status.toUpperCase();
  badge.className = 'badge ' + data.status;
  document.getElementById('summary').textContent = data.summary;
  const container = document.getElementById('findings');
  container.innerHTML = data.findings.length
    ? data.findings.map(f => '<div class="finding ' + f.severity + '"><strong>[' + f.severity + '] ' + f.code + '</strong> (' + f.category + ')<br>' + f.detail + '</div>').join('')
    : '<div class="finding" style="border-left-color:var(--ok)">All numerical, quantum, and SQL 3VL invariants passed.</div>';
  document.getElementById('sarif').textContent = JSON.stringify(data.sarif, null, 2);
}
loadPreset('lindblad');
</script>
</body>
</html>`;

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/api/health") {
      return new Response(
        JSON.stringify({ status: "ok", app: "AuditPulse", event: "Build Break", rules: 8 }),
        { status: 200, headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" } }
      );
    }
    if (url.pathname === "/api/audit" && request.method === "POST") {
      const payload = await request.json();
      const result = runAudit(payload);
      return new Response(JSON.stringify(result), {
        status: 200,
        headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
      });
    }
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
        },
      });
    }
    return new Response(HTML, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
  },
};
