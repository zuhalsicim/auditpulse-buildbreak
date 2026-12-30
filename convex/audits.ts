import { internalMutation, mutation, query } from "./_generated/server";
import { v } from "convex/values";

export const listRuns = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const cap = Math.min(args.limit ?? 25, 100);
    return await ctx.db.query("runs").withIndex("by_created").order("desc").take(cap);
  },
});

export const listSandboxRuns = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const cap = Math.min(args.limit ?? 15, 50);
    return await ctx.db.query("sandboxRuns").withIndex("by_created").order("desc").take(cap);
  },
});

export const listPartnerRuns = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const cap = Math.min(args.limit ?? 20, 50);
    return await ctx.db.query("partnerRuns").withIndex("by_created").order("desc").take(cap);
  },
});

export const listAudioBriefs = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const cap = Math.min(args.limit ?? 5, 20);
    const items = await ctx.db.query("audioBriefs").withIndex("by_created").order("desc").take(cap);
    return await Promise.all(
      items.map(async (item) => ({
        ...item,
        audioUrl: await ctx.storage.getUrl(item.storageId),
      })),
    );
  },
});

export const recordAuditRun = mutation({
  args: {
    repo: v.string(),
    sourceUrl: v.string(),
    partnerStack: v.array(v.string()),
    status: v.union(v.literal("passed"), v.literal("failed")),
    summary: v.string(),
    sandboxDurationMs: v.number(),
    findings: v.array(
      v.object({
        severity: v.union(v.literal("ERROR"), v.literal("WARN"), v.literal("INFO")),
        code: v.string(),
        detail: v.string(),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const runId = await ctx.db.insert("runs", {
      repo: args.repo,
      sourceUrl: args.sourceUrl,
      partnerStack: args.partnerStack,
      status: args.status,
      summary: args.summary,
      findingsCount: args.findings.length,
      sandboxDurationMs: args.sandboxDurationMs,
      createdAt: Date.now(),
    });
    for (const f of args.findings) {
      await ctx.db.insert("findings", { runId, ...f });
    }
    return runId;
  },
});

const sandboxRunArgs = {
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
};

export const recordSandboxRunInternal = internalMutation({
  args: sandboxRunArgs,
  handler: async (ctx, args) => {
    return await ctx.db.insert("sandboxRuns", {
      ...args,
      createdAt: Date.now(),
    });
  },
});

export const recordSandboxRun = mutation({
  args: sandboxRunArgs,
  handler: async (ctx, args) => {
    return await ctx.db.insert("sandboxRuns", {
      ...args,
      createdAt: Date.now(),
    });
  },
});

export const recordPartnerRunInternal = internalMutation({
  args: {
    repo: v.string(),
    partner: v.string(),
    action: v.string(),
    status: v.string(),
    elapsedMs: v.number(),
    note: v.string(),
    payloadJson: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    return await ctx.db.insert("partnerRuns", {
      ...args,
      createdAt: Date.now(),
    });
  },
});

export const recordAudioBriefInternal = internalMutation({
  args: {
    repo: v.string(),
    provider: v.string(),
    model: v.string(),
    storageId: v.id("_storage"),
    durationMs: v.number(),
    billedCharacters: v.number(),
    script: v.string(),
    status: v.string(),
    note: v.string(),
  },
  handler: async (ctx, args) => {
    return await ctx.db.insert("audioBriefs", {
      ...args,
      createdAt: Date.now(),
    });
  },
});
