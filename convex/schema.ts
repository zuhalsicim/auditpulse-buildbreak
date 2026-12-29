import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

// Convex schema for AuditPulse (Build Break)
export default defineSchema({
  runs: defineTable({
    repo: v.string(),
    sourceUrl: v.string(),
    partnerStack: v.array(v.string()),
    status: v.union(v.literal("queued"), v.literal("running"), v.literal("passed"), v.literal("failed")),
    summary: v.string(),
    findingsCount: v.number(),
    sandboxDurationMs: v.number(),
    createdAt: v.number(),
  })
    .index("by_created", ["createdAt"])
    .index("by_repo", ["repo"]),

  findings: defineTable({
    runId: v.id("runs"),
    severity: v.union(v.literal("ERROR"), v.literal("WARN"), v.literal("INFO")),
    code: v.string(),
    detail: v.string(),
  }).index("by_run", ["runId"]),

  sandboxRuns: defineTable({
    repo: v.string(),
    sandboxId: v.optional(v.string()),
    region: v.string(),
    engineVersion: v.string(),
    status: v.union(
      v.literal("passed"),
      v.literal("failed"),
      v.literal("diverged"),
      v.literal("not_configured"),
      v.literal("sandbox_error"),
    ),
    traceDrift: v.number(),
    minEigenvalue: v.number(),
    sqlDiverged: v.boolean(),
    originalRows: v.number(),
    rewriteRows: v.number(),
    elapsedMs: v.number(),
    note: v.string(),
    createdAt: v.number(),
  }).index("by_created", ["createdAt"]),
});
