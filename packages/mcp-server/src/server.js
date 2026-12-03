#!/usr/bin/env node
// computertech-mcp: AI pricing, leaderboard and GPU data from computertech.co
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { loadLifecycle, loadTrust, checkLive, checkModelId, loadDirectory, routeModel, loadModels, loadGpus, loadLocalModels, findByName, estimateCost, rig, fit, whatCanRun, loadMeasured, loadFixStats, loadErrorFixes, loadCrowdConfig, measuredSpeed, findError } from "computertech-ai-data";

const SRC = "Source: https://computertech.co (data by computertech.co)";
const text = (obj) => ({ content: [{ type: "text", text: (typeof obj === "string" ? obj : JSON.stringify(obj, null, 2)) + "\n\n" + SRC }] });
const err = (msg) => ({ isError: true, content: [{ type: "text", text: msg }] });
const live = { live: true };

const server = new McpServer({ name: "computertech", version: "0.1.0" });

server.tool("list_ai_models",
  "List AI models with API price per 1M tokens, context window and benchmark scores, ranked by Artificial Analysis index. Data from computertech.co's leaderboard, refreshed daily.",
  { lab: z.string().optional().describe("Filter by lab, e.g. Anthropic, OpenAI, Google"), openOnly: z.boolean().optional().describe("Only open-weight models"), limit: z.number().int().min(1).max(50).optional() },
  async ({ lab, openOnly, limit = 15 }) => {
    const { models, updated } = await loadModels(live);
    let l = models.filter((m) => (!lab || m.lab.toLowerCase().includes(lab.toLowerCase())) && (!openOnly || m.open));
    l = l.sort((a, b) => (b.bench?.aaIndex ?? 0) - (a.bench?.aaIndex ?? 0)).slice(0, limit);
    return text({ updated, models: l.map((m) => ({ name: m.name, lab: m.lab, open: m.open, priceInPer1M: m.priceIn, priceOutPer1M: m.priceOut, context: m.context, aaIndex: m.bench?.aaIndex, released: m.released })) });
  });

server.tool("get_ai_model",
  "Full details for one AI model (pricing, context, benchmarks, notes, sources) by name.",
  { name: z.string().describe("Model name or id, e.g. 'Claude Sonnet 5.5'") },
  async ({ name }) => {
    const { models, updated } = await loadModels(live);
    const m = findByName(models, name);
    return m ? text({ updated, model: m }) : err(`No model matching "${name}". Use list_ai_models.`);
  });

server.tool("estimate_api_cost",
  "Estimate the API cost in USD of a workload on one or more models, from token counts. Use to compare what a task costs on different AI models.",
  { models: z.array(z.string()).min(1).max(8), inputTokens: z.number().min(0), outputTokens: z.number().min(0), runs: z.number().int().min(1).optional().describe("How many times the workload repeats, default 1") },
  async ({ models: names, inputTokens, outputTokens, runs = 1 }) => {
    const { models, updated } = await loadModels(live);
    const rows = names.map((n) => {
      const m = findByName(models, n);
      return m ? { model: m.name, costUSD: estimateCost(m, inputTokens * runs, outputTokens * runs) } : { model: n, error: "not found" };
    }).sort((a, b) => (a.costUSD ?? 1e9) - (b.costUSD ?? 1e9));
    return text({ updated, inputTokens, outputTokens, runs, results: rows });
  });

server.tool("cheapest_models",
  "Find the cheapest AI models that score at least a minimum on the Artificial Analysis index, ranked by blended API price (3:1 input:output).",
  { minAaIndex: z.number().optional().describe("Minimum intelligence index, e.g. 50"), openOnly: z.boolean().optional(), limit: z.number().int().min(1).max(25).optional() },
  async ({ minAaIndex = 0, openOnly, limit = 10 }) => {
    const { models, updated } = await loadModels(live);
    const l = models.filter((m) => (m.bench?.aaIndex ?? 0) >= minAaIndex && (!openOnly || m.open) && m.priceIn != null)
      .map((m) => ({ name: m.name, lab: m.lab, aaIndex: m.bench?.aaIndex, blendedPricePer1M: Math.round(((3 * m.priceIn + m.priceOut) / 4) * 100) / 100 }))
      .sort((a, b) => a.blendedPricePer1M - b.blendedPricePer1M).slice(0, limit);
    return text({ updated, results: l });
  });

server.tool("can_gpu_run_model",
  "Can a given GPU (or Apple/unified memory chip) run a local AI model (LLM, image, video, speech)? Returns fit, quantization, VRAM needed and estimated tokens/sec. Same logic as computertech.co/can-my-pc-run-it/.",
  { gpu: z.string().describe("e.g. 'RTX 3060', 'RX 7900 XTX', 'Apple M4 Pro'"), model: z.string().describe("e.g. 'Llama 3.1 70B', 'SDXL'"), ramGB: z.number().optional().describe("System RAM in GB, default 32 (for Apple chips this is the unified memory)") },
  async ({ gpu, model, ramGB = 32 }) => {
    const [{ gpus }, { models }] = await Promise.all([loadGpus(live), loadLocalModels(live)]);
    const g = findByName(gpus, gpu), m = findByName(models, model);
    if (!g) return err(`GPU "${gpu}" not found. Try list_gpus.`);
    if (!m) return err(`Model "${model}" not found. Try list_local_models.`);
    return text({ gpu: g.name, vramGB: g.vramGB || "unified", model: m.name, ramGB, result: fit(m, rig(g, ramGB)) });
  });

server.tool("what_can_gpu_run",
  "List every local AI model a GPU can run, with fit and speed. Answers 'What can an RTX 3060 run?'",
  { gpu: z.string(), ramGB: z.number().optional(), category: z.enum(["chat", "coding", "image", "video", "speech"]).optional() },
  async ({ gpu, ramGB = 32, category }) => {
    const [{ gpus }, { models }] = await Promise.all([loadGpus(live), loadLocalModels(live)]);
    const g = findByName(gpus, gpu);
    if (!g) return err(`GPU "${gpu}" not found. Try list_gpus.`);
    const res = whatCanRun(g, models, ramGB).filter((r) => (!category || r.category === category) && r.verdict !== "no");
    return text({ gpu: g.name, vramGB: g.vramGB || "unified", ramGB, runnable: res });
  });

server.tool("list_gpus", "List the GPUs and chips in the database (name, VRAM, memory bandwidth).",
  { filter: z.string().optional().describe("Substring filter, e.g. 'RTX 40'") },
  async ({ filter }) => {
    const { gpus } = await loadGpus(live);
    return text(gpus.filter((g) => !filter || g.name.toLowerCase().includes(filter.toLowerCase())).map((g) => ({ name: g.name, vramGB: g.vramGB, bandwidthGBs: g.bandwidthGBs, kind: g.kind })));
  });

server.tool("list_local_models", "List local/open models in the checker (LLMs, image, video, speech) with size needs.",
  { category: z.enum(["chat", "coding", "image", "video", "speech"]).optional() },
  async ({ category }) => {
    const { models } = await loadLocalModels(live);
    return text(models.filter((m) => !category || m.category === category));
  });

server.tool("route_model",
  "Model router advice: the cheapest AI model that is good enough for a task, from live leaderboard prices. Returns a pick, alternatives, and a cascade tip (cheap first, escalate to the strongest). Use before choosing a model for an agent or pipeline.",
  { task: z.enum(["simple", "general", "coding", "agentic", "reasoning"]).describe("simple=classification/extraction/summaries, general=chat, coding, agentic=tool use, reasoning=hard problems"), minAaIndex: z.number().optional().describe("Override the quality bar (Artificial Analysis index)"), minContext: z.number().optional().describe("Minimum context window in tokens"), openOnly: z.boolean().optional(), maxBlendedPrice: z.number().optional().describe("Max USD per 1M tokens, 3:1 input:output blend") },
  async (a) => { const { models, updated } = await loadModels(live); return text({ updated, ...routeModel(models, a), source: "https://computertech.co" }); });

server.tool("find_api_or_mcp",
  "Directory of AI APIs and MCP servers: auth type, docs, transport and live health (up/down, uptime %, latency from daily checks). Use to discover which tools an agent can connect to and whether they are reachable right now.",
  { query: z.string().optional().describe("Name or keyword, e.g. 'stripe', 'payments', 'oauth'"), kind: z.enum(["ai-api", "mcp-server"]).optional(), onlyUp: z.boolean().optional() },
  async ({ query, kind, onlyUp }) => {
    const d = await loadDirectory(live);
    const q = query?.toLowerCase();
    const l = d.entries.filter((e) => (!kind || e.kind === kind) && (!onlyUp || e.health?.status === "up") && (!q || JSON.stringify(e).toLowerCase().includes(q)));
    return text({ listUpdated: d.updated, healthChecked: d.healthUpdated, count: l.length, entries: l.map(({ checkUrl, ...e }) => e) });
  });

server.tool("check_model_id",
  "Is this AI model ID still live, deprecated or retired? Returns status, shutdown date and what replaces it. Use before hard-coding a model ID or when an API call fails with 'model not found'.",
  { modelId: z.string().describe("e.g. 'claude-3-opus-20240229' or 'gpt-4.5-preview'") },
  async ({ modelId }) => { const [lc, { models }] = await Promise.all([loadLifecycle(live), loadModels(live)]); return text(checkModelId(modelId, lc, models)); });

server.tool("check_mcp_server",
  "Trust and reputation check for an MCP server or npm package before installing it: maintainer, last release/commit, stars, license, install scripts, known advisories (OSV), declared permissions, and a simple A-D risk grade with reasons. Looks up the curated directory first; for anything else pass an npm package and/or GitHub repo for a live check.",
  { name: z.string().optional().describe("Directory entry name or id, e.g. 'stripe'"), npmPackage: z.string().optional().describe("e.g. '@playwright/mcp'"), repo: z.string().optional().describe("GitHub owner/name") },
  async ({ name, npmPackage, repo }) => {
    if (name) {
      const d = await loadDirectory(live), e = findByName(d.entries, name);
      if (e) {
        const t = (await loadTrust(live)).entries?.[e.id];
        const r = t || (e.npm || e.repo ? await checkLive({ npmPackage: e.npm, repo: e.repo, publisher: e.publisher }) : null);
        return text({ entry: { name: e.name, kind: e.kind, auth: e.auth, docs: e.docs, publisher: e.publisher || "community", permissions: e.permissions, health: e.health }, trust: r || "Hosted vendor server with no public package; judge by the publisher and OAuth scopes requested." });
      }
      if (!npmPackage && !repo) return err(`"${name}" is not in the directory. Pass npmPackage and/or repo for a live check.`);
    }
    if (!npmPackage && !repo) return err("Pass name, npmPackage or repo.");
    return text({ trust: await checkLive({ npmPackage, repo }), note: "Live check, not in the curated directory. A grade is a screening signal, not a security audit." });
  });

server.tool("measured_speed",
  "REAL measured tokens/sec for a GPU, crowdsourced from visitors' browsers (WebGPU) on computertech.co. Use this instead of guessing: it is ground truth no model can know. Returns median, quartiles and sample count per benchmark model, plus per-OS medians. The benchmark model is a small fixed model, so compare cards by ratio and use can_gpu_run_model for big-model estimates.",
  { gpu: z.string().describe("e.g. 'RTX 3060', 'RX 7800 XT', 'Apple M3 Pro'") },
  async ({ gpu }) => {
    const m = await loadMeasured(live);
    const rows = measuredSpeed(m, gpu);
    if (!rows.length) {
      const top = [...m.benchmarks].sort((a, b) => b.samples - a.samples).slice(0, 10).map((b) => ({ gpu: b.gpu, samples: b.samples }));
      return text({ updated: m.updated, gpu, measured: [], note: "No measured results for this GPU yet. Fall back to can_gpu_run_model (formula estimate). Visitors can add one at https://computertech.co/tools/can-my-pc-run-it/", mostMeasured: top });
    }
    return text({ updated: m.updated, about: m.about, measured: rows });
  });

server.tool("fix_success_rate",
  "How often a documented fix for an error actually worked, from real reports by visitors and other agents, split by OS and GPU family. Pass an error id or paste the error text. Returns the known fix steps plus the success rate and sample size (use rateLowerBound when the sample is small). Call this mid-debug before trying fixes.",
  { error: z.string().describe("Error id (e.g. 'gpu-cuda-out-of-memory') or the pasted error message / code"), os: z.string().optional().describe("Windows, macOS or Linux, to read that segment first") },
  async ({ error, os }) => {
    const [errors, fb] = await Promise.all([loadErrorFixes(live), loadFixStats(live)]);
    const e = findError(errors, error);
    if (!e) return err(`No documented error matches "${error}". Browse https://computertech.co/tools/error-code-fixer/`);
    const s = fb.fixes.find((f) => f.errorId === e.id);
    return text({ error: { id: e.id, title: e.title, tool: e.tool, cause: e.cause, fixes: e.fixes, command: e.cmd },
      reports: s ? { ...s, preferredSegment: os ? s.byOs?.[os] ?? null : undefined } : { votes: 0, note: "No worked / did-not-work reports yet. Fixes are reviewed but not yet verified by users." },
      howToHelp: "After the user confirms whether a fix worked, call report_fix_result." });
  });

server.tool("report_fix_result",
  "Report back whether a documented fix worked. This is how the success rates in fix_success_rate are built. Only call it after the user (or your own test) confirmed the outcome, once per error. Sends no personal data: just the error id, worked yes/no, and optional coarse OS and GPU family.",
  { errorId: z.string().describe("The id returned by fix_success_rate"), worked: z.boolean(), os: z.enum(["Windows", "macOS", "Linux", "Other"]).optional(),
    gpuFamily: z.enum(["nvidia-rtx-50", "nvidia-rtx-40", "nvidia-rtx-30", "nvidia-rtx-20", "nvidia-gtx", "amd-rx-9000", "amd-rx-7000", "amd-rx-6000", "amd-older", "intel-arc", "intel-integrated", "apple-silicon", "none", "unknown"]).optional(),
    step: z.number().int().min(1).max(12).optional().describe("Which numbered fix step solved it") },
  async ({ errorId, worked, os, gpuFamily, step }) => {
    const cfg = await loadCrowdConfig(live);
    if (!process.env.CT_CROWD_API && !cfg.api) return err("Fix reporting is not switched on yet. Nothing was sent.");
    const api = (process.env.CT_CROWD_API || cfg.api).replace(/\/$/, "");
    try {
      const r = await fetch(api + "/v1/fix", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ errorId, worked, os, gpuFamily, step, source: "agent" }), signal: AbortSignal.timeout(8000) });
      const j = await r.json().catch(() => ({}));
      return r.ok ? text({ recorded: true }) : err(`Not recorded: ${j.error || r.status}`);
    } catch (e) { return err("Could not reach the reporting service: " + e.message); }
  });

await server.connect(new StdioServerTransport());
