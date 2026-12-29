import { describe, expect, it } from "vitest";
import { analyzeMetrics, analyzeSql, runAudit } from "./worker.js";

describe("AuditPulse Worker Invariant Engine", () => {
  it("flags Lindblad trace drift, negative eigenvalues, NaN/null, and loss divergence", () => {
    const findings = analyzeMetrics({
      val_loss: [0.42, 0.51, 0.94],
      density_trace: [1.0, 1.0002, 0.981],
      rho_min_eig: [0.01, -0.004],
      grad_norm: [1.2, null],
    });
    const codes = new Set(findings.map((f) => f.code));
    expect(codes.has("DIVERGENCE")).toBe(true);
    expect(codes.has("LINDBLAD_TRACE_DRIFT")).toBe(true);
    expect(codes.has("POSITIVITY_VIOLATION")).toBe(true);
    expect(codes.has("NON_FINITE")).toBe(true);
  });

  it("catches SQL 3VL traps while skipping UPDATE ... SET col = NULL", () => {
    const findings = analyzeSql([
      "SELECT c.id FROM customers c WHERE c.id NOT IN (SELECT o.customer_id FROM orders o);",
      "SELECT l.id FROM lhs l LEFT JOIN rhs r ON l.k = r.k WHERE r.val = 99;",
      "SELECT y FROM r WHERE y = NULL;",
      "UPDATE r SET y = NULL WHERE id = 1;",
      "SELECT a FROM t WHERE a IS DISTINCT FROM b;",
    ].join("\n"));
    const codes = findings.map((f) => f.code);
    expect(codes).toContain("RULE01_NOT_IN_NULLABLE");
    expect(codes).toContain("RULE05_OUTER_JOIN_WHERE");
    expect(codes).toContain("RULE15_IS_DISTINCT_FROM");
    expect(codes.filter((c) => c === "RULE16_EQ_NULL")).toHaveLength(1);
  });

  it("passes clean metrics and emits SARIF 2.1.0 with Convex cloud URL", () => {
    const res = runAudit({
      repo: "zuhalsicim/int4-gemv-cuda",
      metrics: { rel_err: [0.02, 0.01, 0.005], density_trace: [1.0, 1.00001], rho_min_eig: [0.02, 0.01] },
      sql: "UPDATE r SET y = NULL WHERE id = 1; SELECT COUNT(*) FROM orders;",
    });
    expect(res.status).toBe("passed");
    expect(res.findings).toHaveLength(0);
    expect(res.sarif.version).toBe("2.1.0");
    expect(res.convexCloudUrl).toBe("https://beaming-monitor-642.convex.cloud");
  });
});
