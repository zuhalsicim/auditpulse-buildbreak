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
    return jsonResponse({ status: "ok", app: "AuditPulse", event: "Build Break", backend: "convex" });
  }),
});

http.route({
  path: "/api/runs",
  method: "GET",
  handler: httpAction(async (ctx) => {
    const [runs, sandboxRuns] = await Promise.all([
      ctx.runQuery(api.audits.listRuns, { limit: 20 }),
      ctx.runQuery(api.audits.listSandboxRuns, { limit: 10 }),
    ]);
    return jsonResponse({ runs, sandboxRuns });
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

for (const path of ["/api/health", "/api/runs", "/api/audit", "/api/daytona"]) {
  http.route({
    path,
    method: "OPTIONS",
    handler: httpAction(async () => new Response(null, { status: 204, headers: CORS_HEADERS })),
  });
}

export default http;
