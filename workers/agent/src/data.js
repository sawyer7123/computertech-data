// Answers built from the public computertech-data feeds.
const RAW = "https://raw.githubusercontent.com/sawyer7123/computertech-data/main/data/";
const memo = new Map();

export async function load(name, fetchImpl = fetch) {
  const hit = memo.get(name);
  if (hit && Date.now() - hit.at < 3600_000) return hit.data;
  const r = await fetchImpl(RAW + name + ".json", { cf: { cacheTtl: 3600 } });
  if (!r.ok) throw new Error(`data ${name}: ${r.status}`);
  const data = await r.json();
  memo.set(name, { at: Date.now(), data });
  return data;
}

const norm = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
const words = (s) => new Set(norm(s).split(/[^a-z0-9_.]+/).filter((w) => w.length > 2));

export function fixAnswer(q, fixes, feedback) {
  const nq = norm(q);
  if (nq.length < 3) return { error: "q_required", hint: "Pass the error message as ?q=" };
  const qw = words(q);
  const scored = fixes.map((f) => {
    let score = 0;
    for (const s of [f.code, ...(f.aliases || []), f.title]) {
      const ns = norm(s);
      if (!ns) continue;
      if (nq.includes(ns) || (ns.includes(nq) && nq.length > 12)) score = Math.max(score, 0.6 + Math.min(ns.length, 80) / 200);
      const sw = words(s);
      let inter = 0;
      for (const w of sw) if (qw.has(w)) inter++;
      if (sw.size) score = Math.max(score, (0.55 * inter) / Math.max(sw.size, Math.min(qw.size, 12)));
    }
    return { f, score };
  }).filter((x) => x.score >= 0.2).sort((a, b) => b.score - a.score).slice(0, 3);
  const fb = new Map(((feedback && feedback.fixes) || []).map((x) => [x.id || x.error, x]));
  return {
    query: q,
    matches: scored.map(({ f, score }) => ({
      id: f.id, title: f.title, tool: f.tool, confidence: Math.round(score * 100) / 100,
      cause: f.cause, fixes: f.fixes, command: f.cmd || null,
      reportedSuccess: fb.get(f.id) || null,
      guide: `https://computertech.co/tools/error-code-fixer/#${f.id}`,
    })),
    feedback: "Tell us if a fix worked: POST https://ct-crowd.sawyer7123.workers.dev/v1/fix",
  };
}

export function fitAnswer(params, gpus, models, speeds) {
  let gpu = null;
  if (params.gpu) {
    const ng = norm(params.gpu).replace(/^(nvidia|amd|intel|geforce|radeon)\s+/g, "");
    gpu = gpus.gpus.find((g) => norm(g.name) === ng) || gpus.gpus.find((g) => norm(g.name).includes(ng) || ng.includes(norm(g.name)));
  }
  const vram = Number(params.vram) || (gpu && gpu.vramGB) || 0;
  const ram = Number(params.ram) || 0;
  if (!vram) return { error: "gpu_or_vram_required", hint: "Pass ?gpu=RTX 3060 or ?vram=12 (GB), optionally &ram=32" };
  const bw = gpu && gpu.bandwidthGBs;
  const measured = gpu ? (speeds.benchmarks || []).filter((b) => norm(b.gpu) === norm(gpu.name)) : [];
  const rows = models.models.filter((m) => !params.category || m.category === params.category).map((m) => {
    const size = m.q4SizeGB;
    const need = size * 1.2;
    const fit = need <= vram ? "full_gpu" : ram && need <= vram + ram * 0.5 ? "partial_offload" : "no";
    const est = bw && fit === "full_gpu" && ["chat", "coding"].includes(m.category)
      ? Math.round((bw / size) * 0.55 * (m.totalParamsB && m.activeParamsB ? m.totalParamsB / m.activeParamsB : 1))
      : null;
    return { name: m.name, category: m.category, q4SizeGB: size, fit, estTokensPerSec: est, note: m.note || null };
  });
  const order = { full_gpu: 0, partial_offload: 1, no: 2 };
  rows.sort((a, b) => order[a.fit] - order[b.fit] || b.q4SizeGB - a.q4SizeGB);
  return {
    gpu: gpu ? { name: gpu.name, vramGB: gpu.vramGB, bandwidthGBs: gpu.bandwidthGBs } : null,
    vramGB: vram, ramGB: ram || null,
    runs: rows.filter((r) => r.fit !== "no"),
    tooBig: rows.filter((r) => r.fit === "no").map((r) => r.name),
    measuredInBrowsers: measured,
    method: "Fits if Q4 size x1.2 <= VRAM. Speed estimate = memory bandwidth / model size x 0.55 (MoE scaled by active params). Real runs: https://computertech.co/local-ai-lab/",
  };
}

export function pickAnswer(params, data) {
  const task = norm(params.task || "any");
  const maxOut = params.max_price_out != null ? Number(params.max_price_out) : Infinity;
  const pool = data.models.filter((m) =>
    (task === "any" || (m.uses || []).includes(task)) &&
    (params.open == null || String(m.open) === String(params.open === "1" || params.open === "true")) &&
    (m.priceOut == null || m.priceOut <= maxOut));
  const q = (m) => (m.bench && (m.bench.aaIndex || (m.bench.arena ? (m.bench.arena - 1000) / 8 : 0))) || 0;
  const blended = (m) => (m.priceIn || 0) * 0.75 + (m.priceOut || 0) * 0.25;
  const view = (m) => ({ id: m.id, name: m.name, lab: m.lab, open: m.open, priceInPerM: m.priceIn, priceOutPerM: m.priceOut, context: m.context, quality: q(m), openrouter: m.openrouter || null });
  const best = [...pool].sort((a, b) => q(b) - q(a)).slice(0, 3).map(view);
  const value = pool.filter((m) => blended(m) > 0 && q(m) > 0).sort((a, b) => q(b) / blended(b) - q(a) / blended(a)).slice(0, 3).map(view);
  return { task, maxPriceOutPerM: Number.isFinite(maxOut) ? maxOut : null, best, bestValue: value, updated: data.updated, leaderboard: "https://computertech.co/tools/ai-model-leaderboard/" };
}
