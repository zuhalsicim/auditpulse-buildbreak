import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

// Convex schema for AuditPulse (Build Break Hackathon: Mac mini + $500 + $20k weekly prizes)
export default defineSchema({
  runs: defineTable({
    repo: v.string(),
    sourceUrl: v.string(),
    partnerStack: v.array(v.string()), // ["daytona", "anchor_browser", "firecrawl", "assemblyai", "sentry"]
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
});
