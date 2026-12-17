// ComputerTech crowd API (Cloudflare Worker + D1, free tier). Stores coarse, anonymous measurements only.
import { GPUS, ERROR_IDS } from "./lists.js";
import { summarizeBench, summarizeFixes } from "./stats.js";

// Legacy checker test (no run nonce) plus the Local AI Lab ladder: quick, small, medium, heavy.
const LEGACY_MODELS = new Set(["SmolLM2-360M-Instruct-q4f16_1-MLC", "SmolLM2-360M-Instruct-q4f32_1-MLC"]);
const LAB_MODELS = ["Llama-3.2-1B-Instruct", "Llama-3.2-3B-Instruct", "Llama-3.1-8B-Instruct"].flatMap((m) => [m + "-q4f16_1-MLC", m + "-q4f32_1-MLC"]);
export const BENCH_MODELS = new Set([...LEGACY_MODELS, ...LAB_MODELS]);
const NONCE_MAX_AGE = 3 * 3600; // big models can take a while to download
const OS = new Set(["Windows", "macOS", "Linux", "ChromeOS", "Android", "iOS", "Other"]);
const BROWSERS = new Set(["Chrome", "Edge", "Firefox", "Safari", "Other"]);
const GPU_FAMILIES = new Set(["nvidia-rtx-50", "nvidia-rtx-40", "nvidia-rtx-30", "nvidia-rtx-20", "nvidia-gtx", "amd-rx-9000", "amd-rx-7000", "amd-rx-6000", "amd-older", "intel-arc", "intel-integrated", "apple-silicon", "none", "unknown"]);
const ORIGINS = new Set(["https://computertech.co", "https://www.computertech.co", "http://localhost:8080", "http://127.0.0.1:8080"]);
const LIMIT_PER_HOUR = 30, TPS_MIN = 0.5, TPS_MAX = 800;

const json = (o, status = 200, extra = {}) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", ...extra } });
const cors = (req) => { const o = req.headers.get("origin"); return o && ORIGINS.has(o) ? { "access-control-allow-origin": o, vary: "Origin" } : {}; };
const sha = async (s) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
const hmac = async (key, msg) => { const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg)))].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32); };
const num = (v, lo, hi) => (typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : null);

/** Returns a Response if the caller should be stopped, else null. Keys are salted hashes of IP, deleted after 2 days. */
async function guard(env, req, kind, dedupeKey, now) {
  const ip = req.headers.get("cf-connecting-ip") || "0";
  const hour = Math.floor(now / 3600), day = Math.floor(now / 86400);
  const rl = await sha(`${env.SALT}|rl|${hour}|${ip}`);
  const row = await env.DB.prepare("INSERT INTO seen (k, ts, n) VALUES (?, ?, 1) ON CONFLICT(k) DO UPDATE SET n = n + 1 RETURNING n").bind(rl, now).first();
  if (row && row.n > LIMIT_PER_HOUR) return json({ error: "rate_limited" }, 429);
  const dk = await sha(`${env.SALT}|${kind}|${day}|${ip}|${dedupeKey}`);
  const ins = await env.DB.prepare("INSERT OR IGNORE INTO seen (k, ts, n) VALUES (?, ?, 1)").bind(dk, now).run();
  if (ins.meta && ins.meta.changes === 0) return json({ error: "duplicate", note: "Already recorded today, thanks." }, 409);
  return null;
}

/** A run nonce is fetched when a test starts. It proves a real page session started a run at least as long ago as the run took. */
async function getNonce(url, env, now) {
  const model = url.searchParams.get("model") || "";
  if (!BENCH_MODELS.has(model)) return json({ error: "unknown_model" }, 422);
  const r = [...crypto.getRandomValues(new Uint8Array(9))].map((b) => b.toString(16).padStart(2, "0")).join("");
  return json({ nonce: `${now}.${r}.${await hmac(env.SALT, `nonce|${now}|${r}|${model}`)}` }, 200, { "cache-control": "no-store" });
}

/** Returns an error Response or null. Checks signature, age, single use and that tps matches tokens / decode time. */
async function checkRun(b, env, now) {
  const m = typeof b.nonce === "string" && /^(\d{9,11})\.([0-9a-f]{18})\.([0-9a-f]{32})$/.exec(b.nonce);
  if (!m) return json({ error: "nonce_required" }, 422);
  const t = Number(m[1]);
  if (m[3] !== (await hmac(env.SALT, `nonce|${t}|${m[2]}|${b.model}`))) return json({ error: "bad_nonce" }, 422);
  const tokens = Number.isInteger(b.tokens) && b.tokens >= 16 && b.tokens <= 4096 ? b.tokens : null;
  const e2e = num(b.e2e, 0.05, 3600), ttft = num(b.ttft, 0, 3600);
  if (tokens == null || e2e == null || ttft == null || e2e <= ttft) return json({ error: "bad_run_stats" }, 422);
  const age = now - t;
  if (age > NONCE_MAX_AGE || age + 2 < e2e) return json({ error: "nonce_expired" }, 422);
  const implied = tokens / (e2e - ttft);
  // Loose band: stream overhead makes implied speed a bit lower than the engine's own decode figure.
  if (b.tps > implied * 1.6 || b.tps < implied * 0.6) return json({ error: "inconsistent_run" }, 422);
  return null;
}

async function postBench(req, env, now) {
  const b = await req.json().catch(() => null);
  if (!b || typeof b !== "object") return json({ error: "bad_json" }, 400);
  const tps = num(b.tps, TPS_MIN, TPS_MAX), prefill = b.prefill == null ? null : num(b.prefill, 1, 100000);
  if (tps == null) return json({ error: "tps_out_of_range" }, 422);
  if (!GPUS.has(b.gpu)) return json({ error: "unknown_gpu" }, 422);
  if (!BENCH_MODELS.has(b.model)) return json({ error: "unknown_model" }, 422);
  if (!LEGACY_MODELS.has(b.model) || b.nonce != null) { const bad = await checkRun({ ...b, tps }, env, now); if (bad) return bad; }
  const src = b.gpuSource === "auto" || b.gpuSource === "manual" ? b.gpuSource : null;
  const os = OS.has(b.os) ? b.os : "Other", browser = BROWSERS.has(b.browser) ? b.browser : "Other";
  const clean = (s) => (typeof s === "string" && /^[a-z0-9 ._-]{1,32}$/i.test(s) ? s.toLowerCase() : null);
  // Outlier check against what other people measured on the same card and model.
  const prev = await env.DB.prepare("SELECT tps FROM bench WHERE gpu = ? AND model = ?").bind(b.gpu, b.model).all();
  const v = prev.results.map((r) => r.tps).sort((x, y) => x - y);
  if (v.length >= 5) { const m = v[v.length >> 1]; if (tps > m * 5 || tps < m / 8) return json({ error: "outlier", note: "Far from other results for this card, not recorded." }, 422); }
  const stop = await guard(env, req, "bench", `${b.gpu}|${b.model}`, now);
  if (stop) return stop;
  // Each nonce counts once (stored as a hash in the 2-day anti-spam table).
  if (b.nonce) { const u = await env.DB.prepare("INSERT OR IGNORE INTO seen (k, ts, n) VALUES (?, ?, 1)").bind(await sha(`nonce|${b.nonce}`), now).run(); if (u.meta && u.meta.changes === 0) return json({ error: "duplicate", note: "This run was already shared." }, 409); }
  await env.DB.prepare("INSERT INTO bench (ts, gpu, model, tps, prefill, os, browser, vendor, arch, src) VALUES (?,?,?,?,?,?,?,?,?,?)")
    .bind(now, b.gpu, b.model, Math.round(tps * 10) / 10, prefill && Math.round(prefill), os, browser, clean(b.vendor), clean(b.arch), src).run();
  return json({ ok: true });
}

async function postFix(req, env, now) {
  const b = await req.json().catch(() => null);
  if (!b || typeof b !== "object") return json({ error: "bad_json" }, 400);
  if (!ERROR_IDS.has(b.errorId)) return json({ error: "unknown_error" }, 422);
  if (typeof b.worked !== "boolean") return json({ error: "worked_must_be_boolean" }, 422);
  const os = OS.has(b.os) ? b.os : "Other", fam = GPU_FAMILIES.has(b.gpuFamily) ? b.gpuFamily : "unknown";
  const step = Number.isInteger(b.step) && b.step >= 1 && b.step <= 12 ? b.step : null;
  const source = b.source === "agent" ? "agent" : "web";
  const stop = await guard(env, req, "fix", b.errorId, now);
  if (stop) return stop;
  await env.DB.prepare("INSERT INTO fixfb (ts, error_id, worked, os, gpu_family, step, source) VALUES (?,?,?,?,?,?,?)").bind(now, b.errorId, b.worked ? 1 : 0, os, fam, step, source).run();
  return json({ ok: true });
}

async function exportAll(env, now) {
  const since = now - 365 * 86400;
  const [bn, fx] = await Promise.all([
    env.DB.prepare("SELECT ts, gpu, model, tps, prefill, os FROM bench WHERE ts > ? ORDER BY id DESC LIMIT 50000").bind(since).all(),
    env.DB.prepare("SELECT ts, error_id, worked, os, gpu_family, step, source FROM fixfb WHERE ts > ? ORDER BY id DESC LIMIT 50000").bind(since).all(),
  ]);
  return { updated: new Date(now * 1000).toISOString(), benchmarks: summarizeBench(bn.results), fixes: summarizeFixes(fx.results) };
}

export async function handle(req, env, now = Math.floor(Date.now() / 1000)) {
  const url = new URL(req.url), h = cors(req);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...h, "access-control-allow-methods": "POST, GET", "access-control-allow-headers": "content-type", "access-control-max-age": "86400" } });
  const wrap = async (p) => { const r = await p; Object.entries(h).forEach(([k, v]) => r.headers.set(k, v)); return r; };
  if (req.method === "POST" && (url.pathname === "/v1/bench" || url.pathname === "/v1/fix")) {
    if (Number(req.headers.get("content-length") || 0) > 2048) return json({ error: "too_large" }, 413);
    // Browser submissions must come from our site; non-browser clients (agents) may only report fixes.
    const origin = req.headers.get("origin");
    if (url.pathname === "/v1/bench" && !(origin && ORIGINS.has(origin))) return json({ error: "origin_not_allowed" }, 403);
    if (origin && !ORIGINS.has(origin)) return json({ error: "origin_not_allowed" }, 403);
    return wrap(url.pathname === "/v1/bench" ? postBench(req, env, now) : postFix(req, env, now));
  }
  if (req.method === "GET" && url.pathname === "/v1/nonce") return wrap(getNonce(url, env, now));
  if (req.method === "GET" && url.pathname === "/v1/export") return wrap(exportAll(env, now).then((o) => json(o, 200, { "cache-control": "public, max-age=3600" })));
  if (req.method === "GET" && url.pathname === "/") return json({ name: "computertech-crowd", docs: "https://github.com/sawyer7123/computertech-data" });
  return json({ error: "not_found" }, 404);
}

export default {
  fetch: (req, env) => handle(req, env),
  async scheduled(_e, env) { const cut = Math.floor(Date.now() / 1000) - 2 * 86400; await env.DB.prepare("DELETE FROM seen WHERE ts < ?").bind(cut).run(); },
};
