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
