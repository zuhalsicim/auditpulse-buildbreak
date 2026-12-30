import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { api } from "./_generated/api";

const http = httpRouter();

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...CORS_HEADERS },
  });
}

http.route({
  path: "/api/health",
  method: "GET",
  handler: httpAction(async () => {
    return jsonResponse({
      status: "ok",
      app: "AuditPulse",
      event: "Build Break",
      backend: "convex",
      partners: ["convex", "daytona", "firecrawl", "anchorbrowser", "assemblyai", "supermemory", "treg", "gitcafe", "revyl", "entire"],
    });
  }),
});

http.route({
  path: "/api/runs",
  method: "GET",
  handler: httpAction(async (ctx) => {
    const [runs, sandboxRuns, partnerRuns, audioBriefs] = await Promise.all([
      ctx.runQuery(api.audits.listRuns, { limit: 20 }),
      ctx.runQuery(api.audits.listSandboxRuns, { limit: 10 }),
      ctx.runQuery(api.audits.listPartnerRuns, { limit: 15 }),
      ctx.runQuery(api.audits.listAudioBriefs, { limit: 3 }),
    ]);
    return jsonResponse({ runs, sandboxRuns, partnerRuns, audioBriefs });
  }),
});

http.route({
  path: "/api/audit",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const body = await request.json();
    const runId = await ctx.runMutation(api.audits.recordAuditRun, body);
    return jsonResponse({ ok: true, runId });
  }),
});

http.route({
  path: "/api/daytona",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const body = (await request.json().catch(() => ({}))) as {
      repo?: string;
      densityTrace?: number[];
      minEigenvalues?: number[];
      hasSql?: boolean;
    };
    const res = await ctx.runAction(api.daytonaAudit.verifyInDaytona, {
      repo: body.repo || "zuhalsicim/qec-lindblad-audit",
      densityTrace: Array.isArray(body.densityTrace) ? body.densityTrace : undefined,
      minEigenvalues: Array.isArray(body.minEigenvalues) ? body.minEigenvalues : undefined,
      hasSql: typeof body.hasSql === "boolean" ? body.hasSql : true,
    });
    return jsonResponse(res);
  }),
});

http.route({
  path: "/api/partners/firecrawl",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const body = (await request.json().catch(() => ({}))) as { repo?: string; url?: string };
    const res = await ctx.runAction(api.partners.scrapeWithFirecrawl, {
      repo: body.repo || "zuhalsicim/auditpulse-buildbreak",
      url: body.url || "https://github.com/zuhalsicim/auditpulse-buildbreak/blob/main/README.md",
    });
    return jsonResponse(res);
  }),
});

http.route({
  path: "/api/partners/anchor",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const body = (await request.json().catch(() => ({}))) as { repo?: string; url?: string };
    const res = await ctx.runAction(api.partners.renderWithAnchorBrowser, {
      repo: body.repo || "zuhalsicim/auditpulse-buildbreak",
      url: body.url || "https://github.com/zuhalsicim/auditpulse-buildbreak/blob/main/README.md",
    });
    return jsonResponse(res);
  }),
});

http.route({
  path: "/api/partners/gitcafe",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const body = (await request.json().catch(() => ({}))) as { repo?: string; url?: string };
    const res = await ctx.runAction(api.partners.importFromGitCafe, {
      repo: body.repo || "zuhalsicim/auditpulse-buildbreak",
      url: body.url || "https://git.cafe/theo/t3code/llms.txt",
    });
    return jsonResponse(res);
  }),
});

http.route({
  path: "/api/partners/assemblyai",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const body = (await request.json().catch(() => ({}))) as {
      repo?: string;
      status?: string;
      summary?: string;
      findingCodes?: string[];
    };
    const res = await ctx.runAction(api.partners.generateAudioBrief, {
      repo: body.repo || "zuhalsicim/qec-lindblad-audit",
      status: body.status || "failed",
      summary: body.summary || "FAILED (4 findings persisted to Convex)",
      findingCodes: Array.isArray(body.findingCodes) ? body.findingCodes : ["LINDBLAD_TRACE_DRIFT", "POSITIVITY_VIOLATION"],
    });
    return jsonResponse(res);
  }),
});

http.route({
  path: "/api/partners/supermemory",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const body = (await request.json().catch(() => ({}))) as {
      repo?: string;
      summary?: string;
      findingCodes?: string[];
      mode?: "remember" | "recall";
    };
    const res = await ctx.runAction(api.partners.syncSupermemory, {
      repo: body.repo || "zuhalsicim/qec-lindblad-audit",
      summary: body.summary || "FAILED (Lindblad trace drift + SQL 3VL trap)",
      findingCodes: Array.isArray(body.findingCodes) ? body.findingCodes : ["LINDBLAD_TRACE_DRIFT", "RULE01_NOT_IN_NULLABLE"],
      mode: body.mode === "remember" ? "remember" : "recall",
    });
    return jsonResponse(res);
  }),
});

http.route({
  path: "/api/partners/treg",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const body = (await request.json().catch(() => ({}))) as { repo?: string; findingCodes?: string[] };
    const res = await ctx.runAction(api.partners.citeDocsWithTreg, {
      repo: body.repo || "zuhalsicim/qec-lindblad-audit",
      findingCodes: Array.isArray(body.findingCodes) ? body.findingCodes : ["LINDBLAD_TRACE_DRIFT", "POSITIVITY_VIOLATION"],
    });
    return jsonResponse(res);
  }),
});

for (const path of [
  "/api/health",
  "/api/runs",
  "/api/audit",
  "/api/daytona",
  "/api/partners/firecrawl",
  "/api/partners/anchor",
  "/api/partners/gitcafe",
  "/api/partners/assemblyai",
  "/api/partners/supermemory",
  "/api/partners/treg",
]) {
  http.route({
    path,
    method: "OPTIONS",
    handler: httpAction(async () => new Response(null, { status: 204, headers: CORS_HEADERS })),
  });
}

export default http;
