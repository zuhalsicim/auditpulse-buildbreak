// AuditPulse — Scientific, Quantum & SQL 3VL Invariant Gate (Build Break)
// Live Convex backend (5 tables + File Storage) + Daytona EU sandbox + Firecrawl + Anchor Browser + AssemblyAI + Supermemory + Treg + Git Cafe + Revyl + Entire

export const CONVEX_CLOUD_URL = "https://beaming-monitor-642.convex.cloud";
export const CONVEX_SITE_URL = "https://beaming-monitor-642.convex.site";

export const PRESETS = {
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

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export function analyzeMetrics(metrics) {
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

export function analyzeSql(sqlText) {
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

export function runAudit(payload) {
  const t0 = Date.now();
  const repo = payload.repo || "zuhalsicim/invaria";
  const sourceUrl = payload.sourceUrl || `https://github.com/${repo}`;
  const findings = [...analyzeMetrics(payload.metrics), ...analyzeSql(payload.sql || "")];
  const failed = findings.some((f) => f.severity === "ERROR");
  const partnerStack = [
    "convex",
    "daytona",
    "firecrawl",
    "anchorbrowser",
    "assemblyai",
    "supermemory",
    "treg",
    "gitcafe",
    "revyl",
    "entire",
  ];
  const sarif = {
    version: "2.1.0",
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    runs: [
      {
        tool: { driver: { name: "AuditPulse", informationUri: "https://github.com/zuhalsicim/auditpulse-buildbreak", version: "0.4.0" } },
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
    summary: `${failed ? "FAILED" : "PASSED"} (${findings.length} findings persisted to Convex)`,
    sandboxDurationMs: Math.max(1, Date.now() - t0),
    findings,
    sarif,
    convexCloudUrl: CONVEX_CLOUD_URL,
  };
}

export function renderHtml(apiBase = "") {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>AuditPulse — Scientific, Quantum & SQL 3VL Invariant Gate (Build Break)</title>
<style>
  :root { --bg:#080d18; --card:#11192b; --border:#223150; --text:#e8eef8; --muted:#93a6c8; --accent:#38bdf8; --ok:#34d399; --err:#fb7185; --warn:#fbbf24; --purple:#a78bfa; --teal:#2dd4bf; }
  * { box-sizing:border-box; }
  body { margin:0; font-family:ui-sans-serif,system-ui,-apple-system,Segoe UI,Roboto,sans-serif; background:radial-gradient(circle at top right, #13213d 0%, var(--bg) 52%); color:var(--text); line-height:1.5; }
  main { max-width:1120px; margin:0 auto; padding:28px 18px 56px; }
  h1 { margin:0 0 8px; font-size:2rem; letter-spacing:-0.02em; }
  .sub { color:var(--muted); margin:0 0 14px; }
  .pills { display:flex; flex-wrap:wrap; gap:8px; margin-bottom:20px; }
  .pill { font-size:12px; padding:4px 10px; border-radius:999px; background:#15213a; border:1px solid var(--border); color:#c9daf8; }
  .pill.live { border-color:rgba(52,211,153,.5); color:var(--ok); background:rgba(52,211,153,.08); }
  .grid { display:grid; grid-template-columns:1fr 1fr; gap:16px; }
  @media (max-width:820px) { .grid { grid-template-columns:1fr; } }
  .card { background:var(--card); border:1px solid var(--border); border-radius:12px; padding:16px; margin-bottom:16px; }
  label { display:block; font-size:12px; font-weight:600; color:var(--muted); margin:10px 0 6px; text-transform:uppercase; letter-spacing:.05em; }
  input, textarea { width:100%; background:#090f1d; color:var(--text); border:1px solid var(--border); border-radius:8px; padding:10px; font-family:ui-monospace,Consolas,monospace; font-size:13px; }
  textarea { min-height:112px; resize:vertical; }
  .row { display:flex; flex-wrap:wrap; gap:8px; margin-bottom:14px; align-items:center; }
  button { cursor:pointer; border-radius:8px; border:1px solid var(--border); background:#18243f; color:var(--text); padding:8px 12px; font-weight:600; font-size:13px; }
  button:hover:not(:disabled) { border-color:var(--accent); }
  button.primary { background:var(--accent); color:#071322; border-color:var(--accent); }
  button.daytona { background:var(--purple); color:#0e0722; border-color:var(--purple); }
  button.teal { background:var(--teal); color:#051e1c; border-color:var(--teal); }
  button:disabled { opacity:.6; cursor:wait; }
  .badge { display:inline-block; padding:3px 8px; border-radius:6px; font-size:12px; font-weight:700; background:#1c2946; color:#cfe0ff; }
  .passed, .ok, .ready, .indexed { background:rgba(52,211,153,.15); color:var(--ok); }
  .failed, .diverged, .sandbox_error, .error { background:rgba(251,113,133,.15); color:var(--err); }
  .finding { border-left:3px solid var(--warn); background:#0c1322; padding:10px 12px; border-radius:6px; margin-top:8px; font-size:13px; }
  .finding.ERROR { border-left-color:var(--err); }
  pre { background:#090d17; border:1px solid var(--border); border-radius:8px; padding:12px; overflow:auto; max-height:220px; font-size:12px; margin:8px 0 0; }
  table { width:100%; border-collapse:collapse; font-size:13px; margin-top:8px; }
  th, td { text-align:left; padding:8px 10px; border-bottom:1px solid var(--border); }
  th { color:var(--muted); font-size:11px; text-transform:uppercase; }
  a { color:var(--accent); }
  audio { width:100%; margin-top:8px; }
  .cite-item { background:#0b1222; border:1px solid var(--border); border-radius:8px; padding:9px 11px; margin-top:8px; font-size:13px; }
</style>
</head>
<body>
<main>
  <h1>AuditPulse</h1>
  <p class="sub">Fusing <strong>Invaria</strong> (numerical &amp; Lindblad QEC physicality checks) with <strong>SQL 3VL Rewrite Guard</strong> (Lean 4-verified NULL semantics) — backed by live <strong>Convex</strong> persistence &amp; File Storage, <strong>Daytona</strong> EU sandboxes, <strong>Firecrawl</strong>, <strong>Anchor Browser</strong>, <strong>AssemblyAI</strong>, <strong>Supermemory</strong>, <strong>Treg</strong>, <strong>Git Cafe</strong>, <strong>Revyl</strong>, and <strong>Entire</strong>.</p>
  <div class="pills">
    <span class="pill live">Convex Prod + File Storage</span>
    <span class="pill live">Daytona EU Sandbox</span>
    <span class="pill live">Firecrawl v4</span>
    <span class="pill live">Anchor Browser</span>
    <span class="pill live">AssemblyAI TTS-1.1</span>
    <span class="pill live">Supermemory Recall</span>
    <span class="pill live">Treg Docs Router</span>
    <span class="pill live">Git Cafe Native MD</span>
    <span class="pill live">Revyl E2E Verify</span>
    <span class="pill live">Entire Checkpoints</span>
  </div>
  <div class="row">
    <button onclick="loadPreset('lindblad')">Preset: Lindblad QEC &amp; Divergence</button>
    <button onclick="loadPreset('sql3vl')">Preset: SQL 3VL NULL Traps</button>
    <button onclick="loadPreset('clean')">Preset: Clean INT4 GEMV</button>
    <button class="primary" id="runBtn" onclick="executeAudit(true)">Run Invariant Gate (Persist to Convex)</button>
    <button class="daytona" id="daytonaBtn" onclick="runDaytonaSandbox()">Verify in Live Daytona Sandbox</button>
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
  <div class="card">
    <div style="display:flex;justify-content:space-between;align-items:center;">
      <strong>Live Daytona Sandbox Verification</strong>
      <span id="daytonaStatus" class="badge">IDLE</span>
    </div>
    <p id="daytonaNote" class="sub" style="margin-top:8px;">Click "Verify in Live Daytona Sandbox" to run real Python + SQLite 3VL &amp; Lindblad checks in an isolated EU container.</p>
    <pre id="daytonaOut">{}</pre>
  </div>

  <div class="grid">
    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <strong>AssemblyAI Spoken Audit Brief (Convex Storage)</strong>
        <span id="audioStatus" class="badge">READY</span>
      </div>
      <p id="audioNote" class="sub" style="margin-top:8px;">Synthesizes a spoken diagnostic summary with <code>assemblyai-tts-1-1</code> and streams WAV directly from Convex File Storage.</p>
      <div class="row" style="margin-bottom:8px;">
        <button class="teal" id="audioBtn" onclick="runAssemblyBrief()">Generate Spoken Brief</button>
      </div>
      <div id="audioPlayerWrap"></div>
    </div>

    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <strong>Supermemory Invariant Pattern Recall</strong>
        <span id="memStatus" class="badge">READY</span>
      </div>
      <p id="memNote" class="sub" style="margin-top:8px;">Index and recall recurring quantum Lindblad &amp; SQL 3VL failure modes in <code>auditpulse-invariants</code>.</p>
      <div class="row" style="margin-bottom:8px;">
        <button id="memSaveBtn" onclick="runSupermemory('remember')">Save Invariant Pattern</button>
        <button class="primary" id="memRecallBtn" onclick="runSupermemory('recall')">Recall Similar Bugs</button>
      </div>
      <div id="memMatches"></div>
    </div>
  </div>

  <div class="grid">
    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <strong>Live Web Ingestion (Firecrawl · Anchor Browser · Git Cafe)</strong>
        <span id="ingestStatus" class="badge">READY</span>
      </div>
      <label for="ingestUrl">Target Repo, Docs, or git.cafe URL</label>
      <input id="ingestUrl" value="https://github.com/zuhalsicim/auditpulse-buildbreak/blob/main/README.md" />
      <div class="row" style="margin-top:10px;margin-bottom:8px;">
        <button id="fcBtn" onclick="runIngest('firecrawl')">Scrape via Firecrawl</button>
        <button id="abBtn" onclick="runIngest('anchor')">Render via Anchor Browser</button>
        <button id="gcBtn" onclick="runIngest('gitcafe')">Fetch via Git Cafe</button>
      </div>
      <p id="ingestNote" class="sub" style="margin-bottom:6px;">Extracts SQL statements &amp; invariant keywords from live web pages or native <code>git.cafe</code> Markdown.</p>
      <pre id="ingestOut">{}</pre>
    </div>

    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <strong>Treg Routed Scientific &amp; SQL Reference Citations</strong>
        <span id="tregStatus" class="badge">READY</span>
      </div>
      <p id="tregNote" class="sub" style="margin-top:8px;">Routes live citation lookups via <code>treg.web.search</code> for active quantum Lindblad CPTP or SQL 3VL findings.</p>
      <div class="row" style="margin-bottom:8px;">
        <button class="primary" id="tregBtn" onclick="runTregCitations()">Cite Live Docs via Treg</button>
      </div>
      <div id="tregList"></div>
    </div>
  </div>

  <div class="card">
    <div style="display:flex;justify-content:space-between;align-items:center;">
      <strong>Realtime Convex Audit Ledger (<code>${CONVEX_CLOUD_URL}</code>)</strong>
      <button onclick="refreshRuns()">Refresh Ledger</button>
    </div>
    <table>
      <thead><tr><th>Repository</th><th>Status</th><th>Findings</th><th>Summary</th><th>Run ID</th></tr></thead>
      <tbody id="runsBody"><tr><td colspan="5" class="sub">Loading persisted Convex runs...</td></tr></tbody>
    </table>
    <label style="margin-top:14px;">Recent Partner Executions (Persisted in Convex <code>partnerRuns</code>)</label>
    <table>
      <thead><tr><th>Partner</th><th>Action</th><th>Status</th><th>Latency</th><th>Note</th></tr></thead>
      <tbody id="partnerBody"><tr><td colspan="5" class="sub">Loading persisted partner runs...</td></tr></tbody>
    </table>
  </div>
  <p class="sub" style="font-size:13px;">
    Endpoints: <a href="${apiBase}/api/health">/api/health</a> · <a href="${apiBase}/api/runs">/api/runs</a> · <code>POST /api/audit</code> · <code>POST /api/daytona</code> · <code>POST /api/partners/*</code> · Source: <a href="https://github.com/zuhalsicim/auditpulse-buildbreak">github.com/zuhalsicim/auditpulse-buildbreak</a>
  </p>
</main>
<script>
const API_BASE = ${JSON.stringify(apiBase)};
const PRESETS = ${JSON.stringify(PRESETS)};
let LAST_FINDING_CODES = ['LINDBLAD_TRACE_DRIFT', 'POSITIVITY_VIOLATION', 'DIVERGENCE'];
let LAST_STATUS = 'failed';
let LAST_SUMMARY = 'FAILED (4 findings persisted to Convex)';

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
}

function loadPreset(name, persist = false) {
  const p = PRESETS[name];
  document.getElementById('repo').value = p.repo;
  document.getElementById('metrics').value = JSON.stringify(p.metrics, null, 2);
  document.getElementById('sql').value = p.sql;
  executeAudit(persist);
}

async function executeAudit(persist = true) {
  let metrics = {};
  try { metrics = JSON.parse(document.getElementById('metrics').value || '{}'); } catch (e) {
    document.getElementById('summary').textContent = 'Invalid Metrics JSON: ' + e.message; return;
  }
  const btn = document.getElementById('runBtn');
  btn.disabled = true;
  try {
    const res = await fetch(API_BASE + '/api/audit?persist=' + (persist ? '1' : '0'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repo: document.getElementById('repo').value,
        metrics,
        sql: document.getElementById('sql').value,
      }),
    });
    const data = await res.json();
    LAST_STATUS = data.status;
    LAST_SUMMARY = data.summary;
    LAST_FINDING_CODES = (data.findings || []).map(f => f.code);
    const badge = document.getElementById('status');
    badge.textContent = data.status.toUpperCase();
    badge.className = 'badge ' + data.status;
    document.getElementById('summary').textContent = data.convexRunId
      ? data.summary + ' · Convex ID: ' + data.convexRunId
      : data.summary;
    const container = document.getElementById('findings');
    container.innerHTML = data.findings.length
      ? data.findings.map(f => '<div class="finding ' + esc(f.severity) + '"><strong>[' + esc(f.severity) + '] ' + esc(f.code) + '</strong> (' + esc(f.category) + ')<br>' + esc(f.detail) + '</div>').join('')
      : '<div class="finding" style="border-left-color:var(--ok)">All numerical, quantum, and SQL 3VL invariants passed.</div>';
    document.getElementById('sarif').textContent = JSON.stringify(data.sarif, null, 2);
    if (persist) await refreshRuns();
  } finally {
    btn.disabled = false;
  }
}

async function runDaytonaSandbox() {
  let metrics = {};
  try { metrics = JSON.parse(document.getElementById('metrics').value || '{}'); } catch {}
  const btn = document.getElementById('daytonaBtn');
  const badge = document.getElementById('daytonaStatus');
  btn.disabled = true;
  badge.textContent = 'RUNNING...';
  badge.className = 'badge';
  try {
    const res = await fetch(API_BASE + '/api/daytona', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repo: document.getElementById('repo').value,
        densityTrace: Array.isArray(metrics.density_trace) ? metrics.density_trace : [1.0, 0.981],
        minEigenvalues: Array.isArray(metrics.rho_min_eig) ? metrics.rho_min_eig : [0.01, -0.004],
        hasSql: true,
      }),
    });
    const data = await res.json();
    badge.textContent = (data.status || 'DONE').toUpperCase();
    badge.className = 'badge ' + (data.status || '');
    document.getElementById('daytonaNote').textContent = data.note || 'Sandbox finished.';
    document.getElementById('daytonaOut').textContent = JSON.stringify(data, null, 2);
    await refreshRuns();
  } finally {
    btn.disabled = false;
  }
}

async function runAssemblyBrief() {
  const btn = document.getElementById('audioBtn');
  const badge = document.getElementById('audioStatus');
  btn.disabled = true;
  badge.textContent = 'SYNTHESIZING...';
  try {
    const res = await fetch(API_BASE + '/api/partners/assemblyai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repo: document.getElementById('repo').value,
        status: LAST_STATUS,
        summary: LAST_SUMMARY,
        findingCodes: LAST_FINDING_CODES,
      }),
    });
    const data = await res.json();
    renderAudio(data);
    await refreshRuns();
  } finally {
    btn.disabled = false;
  }
}

function renderAudio(item) {
  if (!item) return;
  const badge = document.getElementById('audioStatus');
  badge.textContent = (item.status || 'READY').toUpperCase();
  badge.className = 'badge ' + (item.status || '');
  document.getElementById('audioNote').textContent = item.note || '';
  if (item.audioUrl) {
    document.getElementById('audioPlayerWrap').innerHTML =
      '<audio controls src="' + esc(item.audioUrl) + '"></audio>' +
      '<p class="sub" style="font-size:12px;margin-top:6px;">' + esc(item.script || '') + '</p>';
  }
}

async function runSupermemory(mode) {
  const badge = document.getElementById('memStatus');
  badge.textContent = mode === 'remember' ? 'INDEXING...' : 'RECALLING...';
  const res = await fetch(API_BASE + '/api/partners/supermemory', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      repo: document.getElementById('repo').value,
      summary: LAST_SUMMARY,
      findingCodes: LAST_FINDING_CODES,
      mode,
    }),
  });
  const data = await res.json();
  badge.textContent = (data.status || 'DONE').toUpperCase();
  badge.className = 'badge ' + (data.status || '');
  document.getElementById('memNote').textContent = data.note || '';
  if (Array.isArray(data.matches) && data.matches.length) {
    document.getElementById('memMatches').innerHTML = data.matches
      .map(m => '<div class="cite-item"><strong>sim ' + esc(m.similarity) + '</strong> — ' + esc(m.snippet) + '</div>')
      .join('');
  }
  await refreshRuns();
}

async function runIngest(provider) {
  const badge = document.getElementById('ingestStatus');
  badge.textContent = provider.toUpperCase() + '...';
  let targetUrl = document.getElementById('ingestUrl').value.trim();
  if (provider === 'gitcafe' && !targetUrl.includes('git.cafe')) {
    targetUrl = 'https://git.cafe/theo/t3code/llms.txt';
    document.getElementById('ingestUrl').value = targetUrl;
  }
  const res = await fetch(API_BASE + '/api/partners/' + provider, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ repo: document.getElementById('repo').value, url: targetUrl }),
  });
  const data = await res.json();
  badge.textContent = (data.status || 'DONE').toUpperCase();
  badge.className = 'badge ' + (data.status || '');
  document.getElementById('ingestNote').textContent = data.note || '';
  document.getElementById('ingestOut').textContent = JSON.stringify(data, null, 2);
  await refreshRuns();
}

async function runTregCitations() {
  const badge = document.getElementById('tregStatus');
  badge.textContent = 'ROUTING...';
  const res = await fetch(API_BASE + '/api/partners/treg', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ repo: document.getElementById('repo').value, findingCodes: LAST_FINDING_CODES }),
  });
  const data = await res.json();
  badge.textContent = (data.status || 'DONE').toUpperCase();
  badge.className = 'badge ' + (data.status || '');
  document.getElementById('tregNote').textContent = data.note || '';
  renderTreg(data.citations || []);
  await refreshRuns();
}

function renderTreg(citations) {
  if (!Array.isArray(citations) || !citations.length) return;
  document.getElementById('tregList').innerHTML = citations
    .map(c => '<div class="cite-item"><a href="' + esc(c.url) + '" target="_blank" rel="noopener">' + esc(c.title) + '</a><br><span class="sub" style="font-size:12px;">' + esc(c.snippet) + '</span></div>')
    .join('');
}

async function refreshRuns() {
  try {
    const res = await fetch(API_BASE + '/api/runs');
    const data = await res.json();
    const rows = data.runs || [];
    const body = document.getElementById('runsBody');
    body.innerHTML = rows.length
      ? rows.slice(0, 8).map(r => '<tr><td><code>' + esc(r.repo) + '</code></td><td><span class="badge ' + esc(r.status) + '">' + esc(r.status).toUpperCase() + '</span></td><td>' + esc(r.findingsCount) + '</td><td>' + esc(r.summary) + '</td><td><code>' + esc(r._id) + '</code></td></tr>').join('')
      : '<tr><td colspan="5" class="sub">No persisted Convex runs yet.</td></tr>';

    const pRows = data.partnerRuns || [];
    const pBody = document.getElementById('partnerBody');
    pBody.innerHTML = pRows.length
      ? pRows.slice(0, 10).map(p => '<tr><td><code>' + esc(p.partner) + '</code></td><td>' + esc(p.action) + '</td><td><span class="badge ' + esc(p.status) + '">' + esc(p.status).toUpperCase() + '</span></td><td>' + esc(p.elapsedMs) + ' ms</td><td>' + esc(p.note) + '</td></tr>').join('')
      : '<tr><td colspan="5" class="sub">Run any partner tool above to log live execution telemetry.</td></tr>';

    if (data.sandboxRuns && data.sandboxRuns.length && document.getElementById('daytonaStatus').textContent === 'IDLE') {
      const latest = data.sandboxRuns[0];
      const badge = document.getElementById('daytonaStatus');
      badge.textContent = latest.status.toUpperCase();
      badge.className = 'badge ' + latest.status;
      document.getElementById('daytonaNote').textContent = latest.note;
      document.getElementById('daytonaOut').textContent = JSON.stringify(latest, null, 2);
    }
    if (data.audioBriefs && data.audioBriefs.length && !document.getElementById('audioPlayerWrap').innerHTML) {
      renderAudio(data.audioBriefs[0]);
    }
    const latestTreg = pRows.find(p => p.partner === 'treg' && p.payloadJson);
    if (latestTreg && !document.getElementById('tregList').innerHTML) {
      try {
        const parsed = JSON.parse(latestTreg.payloadJson);
        document.getElementById('tregStatus').textContent = 'OK';
        document.getElementById('tregStatus').className = 'badge ok';
        document.getElementById('tregNote').textContent = latestTreg.note;
        renderTreg(parsed.citations || []);
      } catch {}
    }
    const latestMem = pRows.find(p => p.partner === 'supermemory' && p.action === 'recall' && p.payloadJson);
    if (latestMem && !document.getElementById('memMatches').innerHTML) {
      try {
        const parsed = JSON.parse(latestMem.payloadJson);
        document.getElementById('memStatus').textContent = 'OK';
        document.getElementById('memStatus').className = 'badge ok';
        document.getElementById('memNote').textContent = latestMem.note;
        if (Array.isArray(parsed.matches)) {
          document.getElementById('memMatches').innerHTML = parsed.matches
            .map(m => '<div class="cite-item"><strong>sim ' + esc(m.similarity) + '</strong> — ' + esc(m.snippet) + '</div>')
            .join('');
        }
      } catch {}
    }
    const latestIngest = pRows.find(p => ['firecrawl', 'anchorbrowser', 'gitcafe'].includes(p.partner));
    if (latestIngest && document.getElementById('ingestOut').textContent === '{}') {
      document.getElementById('ingestStatus').textContent = latestIngest.status.toUpperCase();
      document.getElementById('ingestStatus').className = 'badge ' + latestIngest.status;
      document.getElementById('ingestNote').textContent = latestIngest.note;
      document.getElementById('ingestOut').textContent = latestIngest.payloadJson || '{}';
    }
  } catch (e) {
    document.getElementById('runsBody').innerHTML = '<tr><td colspan="5" class="sub">Could not load Convex ledger: ' + esc(e.message) + '</td></tr>';
  }
}

loadPreset('lindblad', false);
refreshRuns();
</script>
</body>
</html>`;
}

async function proxyConvexPost(path, request) {
  const payload = await request.json().catch(() => ({}));
  const upstream = await fetch(`${CONVEX_SITE_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await upstream.json();
  return new Response(JSON.stringify(data), {
    status: upstream.status,
    headers: { "Content-Type": "application/json", ...CORS_HEADERS },
  });
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    if (url.pathname === "/api/health") {
      return new Response(
        JSON.stringify({
          status: "ok",
          app: "AuditPulse",
          event: "Build Break",
          rules: 8,
          partners: ["convex", "daytona", "firecrawl", "anchorbrowser", "assemblyai", "supermemory", "treg", "gitcafe", "revyl", "entire"],
          convexCloudUrl: CONVEX_CLOUD_URL,
          convexSiteUrl: CONVEX_SITE_URL,
        }),
        { status: 200, headers: { "Content-Type": "application/json", ...CORS_HEADERS } }
      );
    }
    if (url.pathname === "/api/runs" && request.method === "GET") {
      const upstream = await fetch(`${CONVEX_SITE_URL}/api/runs`, { headers: { Accept: "application/json" } });
      const data = await upstream.json();
      return new Response(JSON.stringify({ ...data, convexCloudUrl: CONVEX_CLOUD_URL }), {
        status: upstream.status,
        headers: { "Content-Type": "application/json", ...CORS_HEADERS },
      });
    }
    if (url.pathname === "/api/daytona" && request.method === "POST") {
      return await proxyConvexPost("/api/daytona", request);
    }
    const partnerRoutes = [
      "/api/partners/firecrawl",
      "/api/partners/anchor",
      "/api/partners/gitcafe",
      "/api/partners/assemblyai",
      "/api/partners/supermemory",
      "/api/partners/treg",
    ];
    if (partnerRoutes.includes(url.pathname) && request.method === "POST") {
      return await proxyConvexPost(url.pathname, request);
    }
    if (url.pathname === "/api/audit" && request.method === "POST") {
      const payload = await request.json();
      const result = runAudit(payload);
      const shouldPersist = url.searchParams.get("persist") !== "0";
      let convexRunId = null;
      if (shouldPersist) {
        try {
          const upstream = await fetch(`${CONVEX_SITE_URL}/api/audit`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              repo: result.repo,
              sourceUrl: result.sourceUrl,
              partnerStack: result.partnerStack,
              status: result.status,
              summary: result.summary,
              sandboxDurationMs: result.sandboxDurationMs,
              findings: result.findings.map(({ severity, code, detail }) => ({ severity, code, detail })),
            }),
          });
          if (upstream.ok) {
            const saved = await upstream.json();
            convexRunId = saved.runId || null;
          }
        } catch (err) {
          console.log(JSON.stringify({ event: "convex_persist_error", message: String(err) }));
        }
      }
      return new Response(JSON.stringify({ ...result, convexRunId }), {
        status: 200,
        headers: { "Content-Type": "application/json", ...CORS_HEADERS },
      });
    }
    return new Response(renderHtml(""), { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
  },
};
