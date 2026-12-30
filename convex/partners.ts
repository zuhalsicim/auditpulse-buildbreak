"use node";

import { v } from "convex/values";
import Firecrawl from "@mendable/firecrawl-js";
import { AssemblyAI } from "assemblyai";
import { Supermemory } from "supermemory";
import { action } from "./_generated/server";
import { internal } from "./_generated/api";

const ANCHOR_WEB_UNLOCKER_URL = "https://api.anchorbrowser.io/v1/tools/fetch/webpage";
const TREG_TOOL_ID = "treg.web.search";
const SUPERMEMORY_NAMESPACE = "auditpulse-invariants";

function pcm16ToWav(pcm: Uint8Array, sampleRate = 24000, channels = 1): Uint8Array {
  const bitsPerSample = 16;
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  const wav = new Uint8Array(44 + pcm.byteLength);
  const view = new DataView(wav.buffer);
  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };
  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + pcm.byteLength, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(36, "data");
  view.setUint32(40, pcm.byteLength, true);
  wav.set(pcm, 44);
  return wav;
}

function extractAuditSnippets(text: string): { sqlStatements: string[]; detectedTerms: string[] } {
  const cleaned = text.replace(/<[^>]+>/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
  const sqlMatches = cleaned.match(/\b(?:SELECT|CREATE\s+TABLE|UPDATE)\b[^;]{10,240};/gi) ?? [];
  const sqlStatements = Array.from(new Set(sqlMatches.map((s) => s.replace(/\s+/g, " ").trim()))).slice(0, 6);
  const keywords = [
    "NOT IN",
    "NOT EXISTS",
    "LEFT JOIN",
    "IS DISTINCT FROM",
    "Lindblad",
    "eigenvalue",
    "density_trace",
    "SARIF",
    "NULL",
  ];
  const detectedTerms = keywords.filter((kw) => new RegExp(kw.replace(/\s+/g, "\\s+"), "i").test(cleaned));
  return { sqlStatements, detectedTerms };
}

function normalizeGitCafeUrl(input: string): { fetchUrl: string; kind: string } {
  const parsed = new URL(input.trim());
  if (parsed.hostname !== "git.cafe" && parsed.hostname !== "www.git.cafe") {
    throw new Error("Git Cafe requires a https://git.cafe/<owner>/<repo>... URL.");
  }
  const pathname = parsed.pathname.replace(/\/+$/, "");
  const segments = pathname.split("/").filter(Boolean);
  if (segments.length < 2) throw new Error("Expected https://git.cafe/<owner>/<repo>.");
  if (pathname.endsWith("/llms.txt")) return { fetchUrl: `https://git.cafe${pathname}`, kind: "llms_txt" };
  if (pathname.endsWith("/diffs.md")) return { fetchUrl: `https://git.cafe${pathname}`, kind: "pr_diff" };
  if (segments.length >= 4 && segments[2] === "pull") {
    return { fetchUrl: `https://git.cafe/${segments[0]}/${segments[1]}/pull/${segments[3]}/diffs.md`, kind: "pr_diff" };
  }
  if (segments.length === 2) {
    return { fetchUrl: `https://git.cafe/${segments[0]}/${segments[1]}/llms.txt`, kind: "llms_txt" };
  }
  const url = new URL(`https://git.cafe${pathname}`);
  url.searchParams.set("format", "markdown");
  return { fetchUrl: url.toString(), kind: "file_markdown" };
}

export const scrapeWithFirecrawl = action({
  args: {
    repo: v.string(),
    url: v.string(),
  },
  handler: async (ctx, args) => {
    const t0 = Date.now();
    const trimmed = args.url.trim();
    if (!/^https?:\/\//i.test(trimmed)) {
      return { partner: "firecrawl", status: "invalid_url", elapsedMs: 0, note: "URL must start with http:// or https://." };
    }
    const apiKey = process.env.FIRECRAWL_API_KEY?.trim();
    if (!apiKey) {
      return { partner: "firecrawl", status: "not_configured", elapsedMs: 0, note: "FIRECRAWL_API_KEY not configured." };
    }
    try {
      const app = new Firecrawl({ apiKey });
      const res = (await app.scrape(trimmed, { formats: ["markdown"], maxAge: 0 })) as {
        markdown?: string;
        data?: { markdown?: string };
      };
      const markdown = res?.markdown ?? res?.data?.markdown ?? "";
      const elapsedMs = Date.now() - t0;
      const { sqlStatements, detectedTerms } = extractAuditSnippets(markdown);
      const note = `Firecrawl v4 scraped ${markdown.length.toLocaleString()} chars in ${elapsedMs} ms (${sqlStatements.length} SQL statements, ${detectedTerms.length} invariant terms).`;
      const payload = { url: trimmed, bytes: markdown.length, sqlStatements, detectedTerms };
      await ctx.runMutation(internal.audits.recordPartnerRunInternal, {
        repo: args.repo,
        partner: "firecrawl",
        action: "scrape",
        status: "ok",
        elapsedMs,
        note,
        payloadJson: JSON.stringify(payload).slice(0, 4000),
      });
      return { partner: "firecrawl", status: "ok", elapsedMs, note, ...payload };
    } catch (err) {
      const elapsedMs = Date.now() - t0;
      const note = `Firecrawl error: ${err instanceof Error ? err.message : String(err)}`;
      await ctx.runMutation(internal.audits.recordPartnerRunInternal, {
        repo: args.repo,
        partner: "firecrawl",
        action: "scrape",
        status: "error",
        elapsedMs,
        note,
      });
      return { partner: "firecrawl", status: "error", elapsedMs, note };
    }
  },
});

export const renderWithAnchorBrowser = action({
  args: {
    repo: v.string(),
    url: v.string(),
  },
  handler: async (ctx, args) => {
    const t0 = Date.now();
    const trimmed = args.url.trim();
    if (!/^https?:\/\//i.test(trimmed)) {
      return { partner: "anchorbrowser", status: "invalid_url", elapsedMs: 0, note: "URL must start with http:// or https://." };
    }
    const apiKey = process.env.ANCHORBROWSER_API_KEY?.trim();
    if (!apiKey) {
      return { partner: "anchorbrowser", status: "not_configured", elapsedMs: 0, note: "ANCHORBROWSER_API_KEY not configured." };
    }
    try {
      const resp = await fetch(ANCHOR_WEB_UNLOCKER_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", "anchor-api-key": apiKey },
        body: JSON.stringify({ url: trimmed }),
      });
      const bodyText = await resp.text();
      const elapsedMs = Date.now() - t0;
      if (!resp.ok) {
        const note = `Anchor Browser HTTP ${resp.status}: ${bodyText.slice(0, 140)}`;
        await ctx.runMutation(internal.audits.recordPartnerRunInternal, {
          repo: args.repo,
          partner: "anchorbrowser",
          action: "render",
          status: "error",
          elapsedMs,
          note,
        });
        return { partner: "anchorbrowser", status: "error", elapsedMs, note };
      }
      const { sqlStatements, detectedTerms } = extractAuditSnippets(bodyText);
      const note = `Anchor Browser rendered ${bodyText.length.toLocaleString()} bytes in ${elapsedMs} ms (${sqlStatements.length} SQL statements, ${detectedTerms.length} invariant terms).`;
      const payload = { url: trimmed, bytes: bodyText.length, sqlStatements, detectedTerms };
      await ctx.runMutation(internal.audits.recordPartnerRunInternal, {
        repo: args.repo,
        partner: "anchorbrowser",
        action: "render",
        status: "ok",
        elapsedMs,
        note,
        payloadJson: JSON.stringify(payload).slice(0, 4000),
      });
      return { partner: "anchorbrowser", status: "ok", elapsedMs, note, ...payload };
    } catch (err) {
      const elapsedMs = Date.now() - t0;
      const note = `Anchor Browser error: ${err instanceof Error ? err.message : String(err)}`;
      return { partner: "anchorbrowser", status: "error", elapsedMs, note };
    }
  },
});

export const importFromGitCafe = action({
  args: {
    repo: v.string(),
    url: v.string(),
  },
  handler: async (ctx, args) => {
    const t0 = Date.now();
    try {
      const { fetchUrl, kind } = normalizeGitCafeUrl(args.url);
      const resp = await fetch(fetchUrl, { headers: { Accept: "text/markdown, text/plain;q=0.9, */*;q=0.8" } });
      const text = await resp.text();
      const elapsedMs = Date.now() - t0;
      if (!resp.ok) {
        const note = `Git Cafe HTTP ${resp.status} for ${fetchUrl}`;
        return { partner: "gitcafe", status: "error", elapsedMs, note };
      }
      const { sqlStatements, detectedTerms } = extractAuditSnippets(text);
      const note = `Git Cafe fetched ${text.length.toLocaleString()} chars (${kind}) in ${elapsedMs} ms (${detectedTerms.length} invariant terms).`;
      const payload = { fetchUrl, kind, bytes: text.length, sqlStatements, detectedTerms };
      await ctx.runMutation(internal.audits.recordPartnerRunInternal, {
        repo: args.repo,
        partner: "gitcafe",
        action: kind,
        status: "ok",
        elapsedMs,
        note,
        payloadJson: JSON.stringify(payload).slice(0, 4000),
      });
      return { partner: "gitcafe", status: "ok", elapsedMs, note, ...payload };
    } catch (err) {
      const elapsedMs = Date.now() - t0;
      return { partner: "gitcafe", status: "error", elapsedMs, note: err instanceof Error ? err.message : String(err) };
    }
  },
});

export const generateAudioBrief = action({
  args: {
    repo: v.string(),
    status: v.string(),
    summary: v.string(),
    findingCodes: v.array(v.string()),
  },
  handler: async (ctx, args) => {
    const apiKey = process.env.ASSEMBLYAI_API_KEY?.trim();
    if (!apiKey) {
      return { partner: "assemblyai", status: "not_configured", note: "ASSEMBLYAI_API_KEY not configured." };
    }
    const codesText = args.findingCodes.length > 0 ? args.findingCodes.slice(0, 4).join(", ") : "no invariant violations";
    const script =
      `AuditPulse invariant report for ${args.repo}. Gate status: ${args.status}. ${args.summary}. ` +
      `Detected checks: ${codesText}. Verified via Convex production ledger and Daytona isolated sandbox.`.slice(0, 400);

    const t0 = Date.now();
    try {
      const client = new AssemblyAI({ apiKey });
      const tts = await client.tts.synthesize({ text: script });
      const pcmBytes = tts.audio instanceof Uint8Array ? tts.audio : new Uint8Array(tts.audio as ArrayBuffer);
      const wavBytes = pcm16ToWav(pcmBytes, tts.sampleRate || 24000, 1);
      const blob = new Blob([wavBytes.buffer as ArrayBuffer], { type: "audio/wav" });
      const storageId = await ctx.storage.store(blob);
      const audioUrl = await ctx.storage.getUrl(storageId);
      const elapsedMs = Date.now() - t0;
      const durationMs = typeof tts.audioDurationMs === "number" ? tts.audioDurationMs : 0;
      const billedCharacters = typeof tts.billedCharacters === "number" ? tts.billedCharacters : script.length;
      const model = tts.model || "assemblyai-tts-1-1";
      const note = `Synthesized ${(durationMs / 1000).toFixed(1)}s spoken audit briefing via AssemblyAI (${model}) and stored WAV in Convex File Storage in ${elapsedMs} ms.`;

      await ctx.runMutation(internal.audits.recordAudioBriefInternal, {
        repo: args.repo,
        provider: "assemblyai",
        model,
        storageId,
        durationMs,
        billedCharacters,
        script,
        status: "ready",
        note,
      });

      return { partner: "assemblyai", status: "ready", model, durationMs, billedCharacters, audioUrl, script, elapsedMs, note };
    } catch (err) {
      const elapsedMs = Date.now() - t0;
      return { partner: "assemblyai", status: "error", elapsedMs, note: `AssemblyAI error: ${err instanceof Error ? err.message : String(err)}` };
    }
  },
});

export const syncSupermemory = action({
  args: {
    repo: v.string(),
    summary: v.string(),
    findingCodes: v.array(v.string()),
    mode: v.optional(v.union(v.literal("remember"), v.literal("recall"))),
  },
  handler: async (ctx, args) => {
    const apiKey = process.env.SUPERMEMORY_API_KEY?.trim();
    if (!apiKey) {
      return { partner: "supermemory", status: "not_configured", matches: [], note: "SUPERMEMORY_API_KEY not configured." };
    }
    const mode = args.mode ?? "recall";
    const sm = new Supermemory({ apiKey });
    const t0 = Date.now();
    try {
      if (mode === "remember") {
        const content =
          `AuditPulse Invariant Gate (${args.repo}): ${args.summary}. ` +
          `Rules triggered: ${args.findingCodes.join(", ") || "CLEAN"}. ` +
          `Guard quantum Lindblad density matrices (trace=1, min_eig>=0) and SQL 3VL NULL rewrites (NOT EXISTS vs NOT IN).`;
        const added = await sm.add(SUPERMEMORY_NAMESPACE, {
          content,
          metadata: { repo: args.repo, rules: args.findingCodes.join(",") || "clean" },
        });
        const elapsedMs = Date.now() - t0;
        const documentId = typeof added?.id === "string" ? added.id : "indexed";
        const note = `Indexed invariant signature for ${args.repo} into Supermemory (${SUPERMEMORY_NAMESPACE}, doc ${documentId}) in ${elapsedMs} ms.`;
        await ctx.runMutation(internal.audits.recordPartnerRunInternal, {
          repo: args.repo,
          partner: "supermemory",
          action: "remember",
          status: "indexed",
          elapsedMs,
          note,
          payloadJson: JSON.stringify({ documentId, namespace: SUPERMEMORY_NAMESPACE }),
        });
        return { partner: "supermemory", status: "indexed", documentId, namespace: SUPERMEMORY_NAMESPACE, elapsedMs, note };
      }

      const queryText = `AuditPulse invariant violation ${args.findingCodes.join(" ") || "Lindblad trace drift SQL 3VL NOT IN NULL"}`;
      const searchRes = (await sm.search(SUPERMEMORY_NAMESPACE, {
        query: queryText,
        limit: 4,
      })) as {
        results?: Array<{ id?: string; chunk?: string; similarity?: number }>;
      };
      const matches = (searchRes?.results ?? []).map((r, idx) => ({
        id: r.id ?? `match-${idx}`,
        similarity: typeof r.similarity === "number" ? Number(r.similarity.toFixed(3)) : 0,
        snippet: (r.chunk ?? "").slice(0, 240),
      }));
      const elapsedMs = Date.now() - t0;
      const topSim = matches[0]?.similarity ?? 0;
      const note = `Supermemory recalled ${matches.length} invariant pattern(s) from ${SUPERMEMORY_NAMESPACE} (top similarity ${topSim.toFixed(2)}) in ${elapsedMs} ms.`;
      await ctx.runMutation(internal.audits.recordPartnerRunInternal, {
        repo: args.repo,
        partner: "supermemory",
        action: "recall",
        status: "ok",
        elapsedMs,
        note,
        payloadJson: JSON.stringify({ matches }).slice(0, 4000),
      });
      return { partner: "supermemory", status: "ok", namespace: SUPERMEMORY_NAMESPACE, matches, elapsedMs, note };
    } catch (err) {
      const elapsedMs = Date.now() - t0;
      return { partner: "supermemory", status: "error", matches: [], elapsedMs, note: `Supermemory error: ${err instanceof Error ? err.message : String(err)}` };
    }
  },
});

export const citeDocsWithTreg = action({
  args: {
    repo: v.string(),
    findingCodes: v.array(v.string()),
  },
  handler: async (ctx, args) => {
    const token = process.env.TREG_TOKEN?.trim();
    if (!token) {
      return { partner: "treg", status: "not_configured", citations: [], elapsedMs: 0, note: "TREG_TOKEN not configured." };
    }
    const hasQuantum = args.findingCodes.some((c) => c.includes("LINDBLAD") || c.includes("POSITIVITY"));
    const query = hasQuantum
      ? "Lindblad master equation density matrix trace preservation positivity CPTP numerical stability"
      : "SQL three-valued logic NULL NOT IN vs NOT EXISTS LEFT JOIN WHERE semantics";

    const t0 = Date.now();
    try {
      const res = await fetch(`https://treg.to/call/${TREG_TOOL_ID}`, {
        method: "POST",
        headers: {
          "X-Treg-Token": token,
          "X-Treg-Route-Max-Cost": "0.01",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ q: query, num: 4 }),
      });
      const elapsedMs = Date.now() - t0;
      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        return { partner: "treg", status: "error", citations: [], elapsedMs, note: `Treg HTTP ${res.status}: ${errText.slice(0, 120)}` };
      }
      const payload = (await res.json()) as {
        output?: { results?: Array<{ title?: string; url?: string; snippet?: string }> };
        results?: Array<{ title?: string; url?: string; snippet?: string }>;
      };
      const raw = payload.output?.results ?? payload.results ?? [];
      const citations = raw
        .filter((r) => r.url && r.title)
        .slice(0, 4)
        .map((r) => ({
          title: String(r.title).slice(0, 130),
          url: String(r.url),
          snippet: String(r.snippet ?? "").slice(0, 200),
        }));
      const note = `Treg (${TREG_TOOL_ID}) returned ${citations.length} authoritative reference citation(s) in ${elapsedMs} ms.`;
      await ctx.runMutation(internal.audits.recordPartnerRunInternal, {
        repo: args.repo,
        partner: "treg",
        action: TREG_TOOL_ID,
        status: "ok",
        elapsedMs,
        note,
        payloadJson: JSON.stringify({ query, citations }).slice(0, 4000),
      });
      return { partner: "treg", status: "ok", toolId: TREG_TOOL_ID, query, citations, elapsedMs, note };
    } catch (err) {
      const elapsedMs = Date.now() - t0;
      return { partner: "treg", status: "error", citations: [], elapsedMs, note: `Treg error: ${err instanceof Error ? err.message : String(err)}` };
    }
  },
});
