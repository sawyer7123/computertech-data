// Robust aggregation shared by the Worker and tests.
export const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export const quantile = (a, q) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), p = (s.length - 1) * q, lo = Math.floor(p), hi = Math.ceil(p); return s[lo] + (s[hi] - s[lo]) * (p - lo); };
const r1 = (n) => (n == null ? null : Math.round(n * 10) / 10);

/** Drop values with modified z-score > 3.5 (needs 5+ samples). */
export function trim(a) {
  if (a.length < 5) return a;
  const m = median(a), mad = median(a.map((x) => Math.abs(x - m)));
  if (!mad) return a.filter((x) => Math.abs(x - m) <= m * 0.5);
  return a.filter((x) => (0.6745 * Math.abs(x - m)) / mad <= 3.5);
}

export function summarizeBench(rows) {
  const g = new Map();
  for (const r of rows) { const k = r.gpu + "\u0000" + r.model; (g.get(k) || g.set(k, []).get(k)).push(r); }
  const out = [];
  for (const [k, rs] of g) {
    const [gpu, model] = k.split("\u0000");
    const t = trim(rs.map((r) => r.tps));
    const by = {};
    for (const r of rs) { if (!t.includes(r.tps)) continue; (by[r.os] ||= []).push(r.tps); }
    out.push({
      gpu, model, samples: t.length, rejectedOutliers: rs.length - t.length,
      tokensPerSec: { median: r1(median(t)), p25: r1(quantile(t, 0.25)), p75: r1(quantile(t, 0.75)), min: r1(Math.min(...t)), max: r1(Math.max(...t)) },
      prefillTokensPerSec: r1(median(rs.map((r) => r.prefill).filter((x) => x != null))),
      byOs: Object.fromEntries(Object.entries(by).map(([o, v]) => [o, { samples: v.length, median: r1(median(v)) }])),
      confidence: t.length >= 10 ? "high" : t.length >= 3 ? "medium" : "low",
      lastSeen: new Date(Math.max(...rs.map((r) => r.ts)) * 1000).toISOString().slice(0, 10),
    });
  }
  return out.sort((a, b) => b.samples - a.samples || a.gpu.localeCompare(b.gpu));
}

/** Wilson lower bound so 2 of 2 does not outrank 80 of 90. */
export const wilson = (w, n) => { if (!n) return 0; const z = 1.96, p = w / n, d = 1 + (z * z) / n; return (p + (z * z) / (2 * n) - z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d; };

export function summarizeFixes(rows) {
  const g = new Map();
  for (const r of rows) (g.get(r.error_id) || g.set(r.error_id, []).get(r.error_id)).push(r);
  const grp = (rs, key) => { const o = {}; for (const r of rs) { const x = (o[r[key]] ||= { votes: 0, worked: 0 }); x.votes++; x.worked += r.worked; } for (const v of Object.values(o)) v.rate = Math.round((v.worked / v.votes) * 100) / 100; return o; };
  const out = [];
  for (const [errorId, rs] of g) {
    const worked = rs.reduce((s, r) => s + r.worked, 0), steps = {};
    for (const r of rs) if (r.step) { const x = (steps[r.step] ||= { votes: 0, worked: 0 }); x.votes++; x.worked += r.worked; }
    out.push({
      errorId, votes: rs.length, worked, rate: Math.round((worked / rs.length) * 100) / 100,
      rateLowerBound: Math.round(wilson(worked, rs.length) * 100) / 100,
      confidence: rs.length >= 20 ? "high" : rs.length >= 5 ? "medium" : "low",
      byOs: grp(rs, "os"), byGpuFamily: grp(rs, "gpu_family"), bySource: grp(rs, "source"), byStep: steps,
      lastSeen: new Date(Math.max(...rs.map((r) => r.ts)) * 1000).toISOString().slice(0, 10),
    });
  }
  return out.sort((a, b) => b.votes - a.votes);
}
