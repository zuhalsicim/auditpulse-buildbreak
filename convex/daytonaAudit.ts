"use node";

import { v } from "convex/values";
import { Daytona } from "@daytona/sdk";
import { action } from "./_generated/server";
import { internal } from "./_generated/api";

function buildAuditSandboxScript(payload: {
  repo: string;
  densityTrace: number[];
  minEigenvalues: number[];
  hasSql: boolean;
}): string {
  const safeJson = JSON.stringify(payload);
  return `import json, math, platform, sqlite3

payload = json.loads(${JSON.stringify(safeJson)})
traces = [float(x) for x in payload.get("densityTrace", [1.0]) if x is not None and math.isfinite(float(x))]
eigs = [float(x) for x in payload.get("minEigenvalues", [0.01]) if x is not None and math.isfinite(float(x))]

trace_drift = max((abs(t - 1.0) for t in traces), default=0.0)
min_eig = min(eigs, default=0.0)

conn = sqlite3.connect(":memory:")
cur = conn.cursor()
cur.execute("CREATE TABLE customers (id INTEGER NOT NULL)")
cur.execute("CREATE TABLE orders (customer_id INTEGER)")
cur.executemany("INSERT INTO customers VALUES (?)", [(1,), (2,)])
cur.executemany("INSERT INTO orders VALUES (?)", [(1,), (None,)])

orig = cur.execute(
    "SELECT c.id FROM customers c WHERE c.id NOT IN (SELECT o.customer_id FROM orders o)"
).fetchall()
rewr = cur.execute(
    "SELECT c.id FROM customers c WHERE NOT EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id)"
).fetchall()
conn.close()

out = {
    "ok": True,
    "pythonVersion": platform.python_version(),
    "sqliteVersion": sqlite3.sqlite_version,
    "traceDrift": round(trace_drift, 8),
    "minEigenvalue": round(min_eig, 8),
    "physicalityOk": trace_drift <= 1e-3 and min_eig >= -1e-6,
    "sqlDiverged": orig != rewr,
    "originalRows": len(orig),
    "rewriteRows": len(rewr),
}
print("AUDITPULSE_DAYTONA_JSON=" + json.dumps(out))
`;
}

export const verifyInDaytona = action({
  args: {
    repo: v.string(),
    densityTrace: v.optional(v.array(v.number())),
    minEigenvalues: v.optional(v.array(v.number())),
    hasSql: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const apiKey = process.env.DAYTONA_API_KEY?.trim();
    const region = process.env.DAYTONA_TARGET?.trim() || "eu";

    if (!apiKey) {
      const note =
        "DAYTONA_API_KEY is not configured on this Convex deployment. Set DAYTONA_API_KEY to verify invariants in a live Daytona sandbox.";
      await ctx.runMutation(internal.audits.recordSandboxRunInternal, {
        repo: args.repo,
        region,
        engineVersion: "unconfigured",
        status: "not_configured",
        traceDrift: 0,
        minEigenvalue: 0,
        sqlDiverged: false,
        originalRows: 0,
        rewriteRows: 0,
        elapsedMs: 0,
        note,
      });
      return {
        status: "not_configured" as const,
        provider: "daytona" as const,
        region,
        engineVersion: "unconfigured",
        traceDrift: 0,
        minEigenvalue: 0,
        sqlDiverged: false,
        originalRows: 0,
        rewriteRows: 0,
        elapsedMs: 0,
        note,
      };
    }

    const script = buildAuditSandboxScript({
      repo: args.repo,
      densityTrace: args.densityTrace && args.densityTrace.length > 0 ? args.densityTrace : [1.0, 0.981],
      minEigenvalues: args.minEigenvalues && args.minEigenvalues.length > 0 ? args.minEigenvalues : [0.01, -0.004],
      hasSql: args.hasSql ?? true,
    });

    const t0 = Date.now();
    const daytona = new Daytona({ apiKey });
    let sandboxId: string | undefined;
    let sandbox: Awaited<ReturnType<typeof daytona.v0.create>> | undefined;

    try {
      sandbox = await daytona.v0.create(
        {
          language: "python",
          target: region,
          ephemeral: true,
          autoStopInterval: 5,
          networkBlockAll: true,
          labels: { app: "auditpulse", purpose: "invariant-verify" },
        },
        { timeout: 60 },
      );
      sandboxId = sandbox.id;

      const execRes = await sandbox.process.codeRun(script, undefined, 30);
      const elapsedMs = Date.now() - t0;
      const rawOutput = execRes.artifacts?.stdout || execRes.result || "";
      const markerLine = rawOutput
        .split("\n")
        .map((l) => l.trim())
        .find((l) => l.startsWith("AUDITPULSE_DAYTONA_JSON="));

      if (!markerLine) {
        throw new Error(`Unexpected sandbox stdout: ${rawOutput.slice(0, 200)}`);
      }

      const parsed = JSON.parse(markerLine.slice("AUDITPULSE_DAYTONA_JSON=".length)) as {
        pythonVersion: string;
        sqliteVersion: string;
        traceDrift: number;
        minEigenvalue: number;
        physicalityOk: boolean;
        sqlDiverged: boolean;
        originalRows: number;
        rewriteRows: number;
      };

      const engineVersion = `Python ${parsed.pythonVersion} + SQLite ${parsed.sqliteVersion}`;
      const status =
        !parsed.physicalityOk ? "failed" : parsed.sqlDiverged && (args.hasSql ?? true) ? "diverged" : "passed";
      const note =
        `Daytona (${region}) ${engineVersion}: traceDrift=${parsed.traceDrift}, minEig=${parsed.minEigenvalue}; ` +
        `SQLite 3VL witness NOT IN (${parsed.originalRows} rows) vs NOT EXISTS (${parsed.rewriteRows} rows).`;

      await ctx.runMutation(internal.audits.recordSandboxRunInternal, {
        repo: args.repo,
        sandboxId,
        region,
        engineVersion,
        status,
        traceDrift: parsed.traceDrift,
        minEigenvalue: parsed.minEigenvalue,
        sqlDiverged: parsed.sqlDiverged,
        originalRows: parsed.originalRows,
        rewriteRows: parsed.rewriteRows,
        elapsedMs,
        note,
      });

      return {
        status,
        provider: "daytona" as const,
        sandboxId,
        region,
        engineVersion,
        traceDrift: parsed.traceDrift,
        minEigenvalue: parsed.minEigenvalue,
        sqlDiverged: parsed.sqlDiverged,
        originalRows: parsed.originalRows,
        rewriteRows: parsed.rewriteRows,
        elapsedMs,
        note,
      };
    } catch (err) {
      const elapsedMs = Date.now() - t0;
      const msg = err instanceof Error ? err.message : String(err);
      await ctx.runMutation(internal.audits.recordSandboxRunInternal, {
        repo: args.repo,
        sandboxId,
        region,
        engineVersion: "daytona-sandbox",
        status: "sandbox_error",
        traceDrift: 0,
        minEigenvalue: 0,
        sqlDiverged: false,
        originalRows: 0,
        rewriteRows: 0,
        elapsedMs,
        note: msg,
      });
      return {
        status: "sandbox_error" as const,
        provider: "daytona" as const,
        sandboxId,
        region,
        engineVersion: "daytona-sandbox",
        traceDrift: 0,
        minEigenvalue: 0,
        sqlDiverged: false,
        originalRows: 0,
        rewriteRows: 0,
        elapsedMs,
        note: `Daytona sandbox error: ${msg}`,
      };
    } finally {
      if (sandbox) {
        await sandbox.delete().catch(() => {});
      }
      await daytona.close().catch(() => {});
    }
  },
});
