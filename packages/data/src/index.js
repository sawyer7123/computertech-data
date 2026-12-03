// computertech-ai-data: data + helpers by computertech.co (https://computertech.co)
import { readFileSync } from "node:fs";
const local = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), "utf8"));
const CDN = "https://cdn.jsdelivr.net/gh/sawyer7123/computertech-data@main/data/";

/** Load a dataset. live=true tries the freshest copy from jsDelivr, falls back to the bundled snapshot. */
export async function load(name, { live = false } = {}) {
  if (live) {
    try {
      const r = await fetch(CDN + name, { signal: AbortSignal.timeout(4000) });
      if (r.ok) return await r.json();
    } catch {}
  }
  return local(name);
}
export const loadModels = (o) => load("models.json", o);
export const loadGpus = (o) => load("gpus.json", o);
export const loadLocalModels = (o) => load("local-models.json", o);
/** Directory of AI APIs and MCP servers, merged with the latest daily health check. */
export async function loadDirectory(o) {
  const [d, h] = await Promise.all([load("directory.json", o), load("directory-health.json", o)]);
  return { updated: d.updated, healthUpdated: h.updated, entries: d.entries.map((e) => ({ ...e, health: h.entries?.[e.id] ? { ...h.entries[e.id], history: undefined } : null })) };
}

const TIERS = { simple: 40, general: 50, coding: 55, agentic: 58, reasoning: 62 };
/** Cheapest models that clear the quality bar for a task. Blended price assumes 3:1 input:output. */
export function routeModel(models, { task = "general", minAaIndex, minContext = 0, openOnly = false, maxBlendedPrice } = {}) {
  const bar = minAaIndex ?? TIERS[task] ?? 50;
  const blend = (m) => (3 * m.priceIn + m.priceOut) / 4;
  const ok = models.filter((m) => m.priceIn != null && (m.bench?.aaIndex ?? 0) >= bar && (m.context ?? 0) >= minContext && (!openOnly || m.open) && (maxBlendedPrice == null || blend(m) <= maxBlendedPrice))
    .sort((a, b) => blend(a) - blend(b) || b.bench.aaIndex - a.bench.aaIndex);
  const best = [...models].filter((m) => m.priceIn != null && m.bench?.aaIndex).sort((a, b) => b.bench.aaIndex - a.bench.aaIndex)[0];
  const fmt = (m) => m && { name: m.name, lab: m.lab, aaIndex: m.bench.aaIndex, blendedPricePer1M: Math.round(blend(m) * 100) / 100, priceInPer1M: m.priceIn, priceOutPer1M: m.priceOut, context: m.context };
  return { qualityBar: bar, pick: fmt(ok[0]), alternatives: ok.slice(1, 4).map(fmt), strongestAvailable: fmt(best), cascadeTip: ok[0] && best && best.id !== ok[0].id ? `Try ${ok[0].name} first and escalate to ${best.name} only on failure or low confidence.` : undefined };
}

export const loadLifecycle = (o) => load("model-lifecycle.json", o);
export const loadTrust = (o) => load("trust.json", o);
export { checkLive } from "./trust.js";

const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9.]+/g, " ").trim();
export function findByName(list, q, key = "name") {
  const n = norm(q);
  return list.find((x) => norm(x[key]) === n || (x.id && norm(x.id) === n)) ||
    list.find((x) => norm(x[key]).includes(n)) ||
    list.find((x) => n.split(" ").every((w) => norm(x[key] + " " + (x.id || "")).includes(w)));
}

/** Cost in USD for a token workload. Prices are USD per 1M tokens. */
export function estimateCost(model, inputTokens, outputTokens) {
  const cost = (inputTokens / 1e6) * model.priceIn + (outputTokens / 1e6) * model.priceOut;
  return Math.round(cost * 1e6) / 1e6;
}

const QUANTS = [["Q8", 8.5], ["Q6_K", 6.6], ["Q5_K_M", 5.7], ["Q4_K_M", 4.8], ["Q3_K_M", 3.9]];
const OVH = 1.2, EFF = 0.6, RAMBW = 60;

/** Same estimate logic as the checker at computertech.co/can-my-pc-run-it/ */
export function rig(gpu, ramGB, vramOverride) {
  const uni = gpu.kind === "unified-memory", cpu = gpu.kind === "cpu-only";
  let vram = vramOverride ?? gpu.vramGB, bw = gpu.bandwidthGBs;
  if (uni) vram = Math.floor(ramGB * (ramGB >= 64 ? 0.75 : 0.67));
  if (cpu) { vram = 0; bw = 0; }
  return { gpu, ramGB, vram, bw, uni, cpu, old: gpu.kind === "desktop-legacy", spill: uni ? 0 : Math.max(0, ramGB - 6) * 0.8 };
}

/** Can this model run on this rig? Returns { verdict: 'gpu'|'offload'|'no', quant, neededGB, tokensPerSec?, note? } */
export function fit(model, r) {
  if (model.q4SizeGB) {
    for (const [q, b] of QUANTS) {
      const need = (model.q4SizeGB * b) / 4.8 + OVH;
      if (need <= r.vram) return { verdict: "gpu", quant: q, neededGB: round(need), tokensPerSec: Math.round((EFF * r.bw) / (need * model.activeParamsB / model.totalParamsB)) };
    }
    const need = model.q4SizeGB + OVH;
    if (need <= r.vram + r.spill) {
      const f = r.vram / need, act = (need * model.activeParamsB) / model.totalParamsB;
      return { verdict: "offload", quant: "Q4_K_M", neededGB: round(need), tokensPerSec: Math.round(EFF / ((act * f) / (r.bw || 1) + (act * (1 - f)) / RAMBW)), note: "spills into system RAM, slower" };
    }
    return { verdict: "no", neededGB: round(need) };
  }
  const t = model.vramTiersGB, names = ["Minimum", "Good", "Best"];
  if (r.cpu) return model.cpuOk ? { verdict: "offload", quant: "CPU", neededGB: t[0], note: "slower than real time" } : { verdict: "no", neededGB: t[0], note: "needs a GPU" };
  const vr = r.uni ? r.vram * 0.9 : r.vram;
  for (let i = 2; i >= 0; i--) if (vr >= t[i]) return { verdict: r.old && !model.cpuOk ? "offload" : "gpu", quant: names[i], neededGB: t[i], note: model.tierSpeed?.[i] || model.tierSpeed?.[0] };
  return { verdict: "no", neededGB: t[0] };
}
const round = (n) => Math.round(n * 10) / 10;

/** What can this GPU run? */
export function whatCanRun(gpu, localModels, ramGB = 32) {
  const r = rig(gpu, ramGB);
  return localModels.map((m) => ({ model: m.name, category: m.category, ...fit(m, r) }));
}

/** Is this model ID live, deprecated or retired? Looks in the curated lifecycle list, then the leaderboard. */
export function checkModelId(id, lifecycle, models) {
  const q = norm(id.replace(/^[a-z0-9-]+\//, ""));
  const hit = lifecycle.models.find((e) => [e.id, e.openrouterId?.replace(/^[^/]+\//, ""), ...(e.aliases || [])].some((x) => x && norm(x) === q));
  if (hit) return { id, status: hit.status, shutdownDate: hit.shutdownDate, replacement: hit.replacement, provider: hit.provider, listedOnOpenRouter: hit.listed ?? null, source: hit.source, confidence: hit.confidence, lastVerified: hit.lastVerified };
  const m = findByName(models, id);
  if (m) return { id, status: "live", matched: m.name, provider: m.lab, confidence: "high", note: "Listed on the computertech.co leaderboard, which is refreshed daily." };
  return { id, status: "unknown", note: "Not in the lifecycle list or the leaderboard. It may be a typo, a very old ID, or too new. Check the provider's deprecation page.", sources: ["https://docs.anthropic.com/en/docs/about-claude/model-deprecations", "https://platform.openai.com/docs/deprecations", "https://ai.google.dev/gemini-api/docs/deprecations"] };
}

// ---- Crowdsourced data: measured GPU speeds and fix success rates ----
export const loadMeasured = (o) => load("measured-speeds.json", o);
export const loadFixStats = (o) => load("fix-feedback.json", o);
export const loadErrorFixes = (o) => load("error-fixes.json", o);
export const loadCrowdConfig = (o) => load("crowd.json", o);

/** Measured tokens/sec for a GPU from real browser runs. */
export function measuredSpeed(measured, gpuName) {
  const n = norm(gpuName);
  const rows = measured.benchmarks.filter((b) => norm(b.gpu) === n);
  const near = rows.length ? rows : measured.benchmarks.filter((b) => norm(b.gpu).includes(n) || n.split(" ").every((w) => norm(b.gpu).includes(w)));
  return near;
}

/** Find a documented error by id or by pasted error text. */
export function findError(errors, q) {
  const id = errors.find((e) => e.id === q);
  if (id) return id;
  const nq = norm(q);
  let best = null, bs = 0;
  for (const e of errors) {
    let s = 0;
    for (const a of [e.code, ...(e.aliases || [])]) { const na = norm(a); if (na.length > 4 && (nq.includes(na) || na.includes(nq))) s += 10; }
    for (const t of new Set(nq.split(" ").filter((t) => t.length > 3))) if (norm(e.code + " " + e.title + " " + (e.aliases || []).join(" ")).includes(t)) s += 1;
    if (s > bs) { bs = s; best = e; }
  }
  return bs >= 3 ? best : null;
}
