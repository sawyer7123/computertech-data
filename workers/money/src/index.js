import links from "../links.json" with { type: "json" };
import { collectAwin, collectImpact, collectPartnerStack, collectFirstPromoter } from "./collectors.js";
import { fillCAD } from "./fx.js";
import { checkLinks } from "./linkcheck.js";
import { summary } from "./summary.js";

const json = (body, status = 200, cache = "no-store") =>
  Response.json(body, { status, headers: { "Cache-Control": cache } });
const slugRE = /^[a-z0-9-]{1,60}$/;
const validText = (x, max) => typeof x === "string" && x.trim().length > 0 && x.length <= max;

async function equal(actual, secret) {
  if (!actual || !secret) return false;
  const digest = s => crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  const [a, b] = await Promise.all([digest(actual), digest(secret)]);
  if (crypto.subtle.timingSafeEqual) return crypto.subtle.timingSafeEqual(a, b);
  const x = new Uint8Array(a), y = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

async function body(req, cap) {
  if (Number(req.headers.get("content-length")) > cap) throw 413;
  if (!req.body) throw 400;
  const reader = req.body.getReader(), chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > cap) { await reader.cancel(); throw 413; }
    chunks.push(value);
  }
  try { return JSON.parse(await new Blob(chunks).text()); }
  catch { throw 400; }
}

function valid(r) {
  return r && validText(r.network, 40) && /^[a-z0-9-]+$/.test(r.network) &&
    validText(r.program, 150) && validText(r.external_id, 200) &&
    Number.isSafeInteger(r.ts) && r.ts > 0 && r.ts < 253402300800 &&
    Number.isFinite(r.amount) && typeof r.currency === "string" &&
    /^[A-Z]{3}$/.test(r.currency) &&
    ["pending", "approved", "paid", "reversed"].includes(r.status) &&
    (r.page == null || validText(r.page, 200)) &&
    (r.note == null || validText(r.note, 1000)) &&
    (r.source == null || ["api", "email", "manual"].includes(r.source));
}

async function upsert(db, rows, ts, source) {
  if (!rows.every(valid)) throw 400;
  const sql = `INSERT INTO earnings
    (network,program,external_id,ts,amount,currency,status,page,source,note,updated,fx_rate,amount_cad)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,CASE WHEN ?='CAD' THEN 1 END,CASE WHEN ?='CAD' THEN round(?,2) END)
    ON CONFLICT(network,external_id) DO UPDATE SET
      program=excluded.program,ts=excluded.ts,amount=excluded.amount,currency=excluded.currency,
      status=excluded.status,page=coalesce(excluded.page,earnings.page),
      source=excluded.source,note=coalesce(excluded.note,earnings.note),updated=excluded.updated,
      fx_rate=CASE WHEN earnings.currency=excluded.currency AND earnings.ts=excluded.ts
        THEN coalesce(earnings.fx_rate,excluded.fx_rate) ELSE excluded.fx_rate END,
      amount_cad=CASE WHEN earnings.currency=excluded.currency AND earnings.ts=excluded.ts
        AND earnings.fx_rate IS NOT NULL THEN round(excluded.amount*earnings.fx_rate,2)
        ELSE excluded.amount_cad END`;
  for (let i = 0; i < rows.length; i += 50) {
    const statements = rows.slice(i, i + 50).map(r => db.prepare(sql).bind(
      r.network, r.program, r.external_id, r.ts, r.amount, r.currency, r.status,
      r.page ?? null, source ?? r.source ?? "manual", r.note ?? null, ts,
      r.currency, r.currency, r.amount));
    if (db.batch) await db.batch(statements);
    else for (const st of statements) await st.run();
  }
}

const columns = ["id","network","program","external_id","ts","amount","currency",
  "amount_cad","fx_rate","status","page","source","note","updated"];

function csvCell(value) {
  let s = String(value ?? "");
  if (typeof value === "string" && /^[\s]*[=+\-@]|^[\t\r\n]/.test(s)) s = "'" + s;
  return `"${s.replaceAll('"', '""')}"`;
}

function exportCSV(db) {
  let id = 0, started = false;
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async pull(controller) {
      if (!started) {
        controller.enqueue(encoder.encode(columns.join(",") + "\r\n"));
        started = true;
        return;
      }
      const { results } = await db.prepare("SELECT * FROM earnings WHERE id>? ORDER BY id LIMIT 500")
        .bind(id).all();
      if (!results.length) return controller.close();
      id = results.at(-1).id;
      controller.enqueue(encoder.encode(results.map(r =>
        columns.map(k => csvCell(r[k])).join(",") + "\r\n").join("")));
      if (results.length < 500) controller.close();
    }
  });
  return new Response(stream, { headers: {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": 'attachment; filename="ct-money.csv"',
    "Cache-Control": "no-store"
  } });
}

export async function handle(req, env, now = Date.now()) {
  const route = `${req.method} ${new URL(req.url).pathname}`;
  const ts = Math.floor(now / 1000), db = env.DB;
  try {
    if (route === "GET /v1/links") return json(links, 200, "public, max-age=3600");
    if (route === "POST /v1/click") {
      if (!await equal(req.headers.get("x-ct-key"), env.CLICK_KEY)) return json({ error: "Unauthorized" }, 401);
      const r = await body(req, 1024);
      if (!r || typeof r.slug !== "string" || !slugRE.test(r.slug) ||
          typeof r.page !== "string" || !r.page.startsWith("/") ||
          (r.placement != null && !validText(r.placement, 80)) ||
          (r.bot != null && ![0, 1, true, false].includes(r.bot)) ||
          (r.verified != null && ![0, 1, true, false].includes(r.verified)) ||
          (r.country != null && (typeof r.country !== "string" || !/^[A-Z]{2}$/.test(r.country)))) throw 400;
      const page = r.page.split(/[?#]/, 1)[0].slice(0, 200);
      await db.prepare(`INSERT INTO clicks(ts,slug,page,placement,bot,country,verified) VALUES(?,?,?,?,?,?,?)`)
        .bind(ts, r.slug, page, r.placement ?? null, Number(!!r.bot), r.country ?? null, Number(!!r.verified && !r.bot)).run();
      return new Response(null, { status: 204 });
    }

    const write = route === "POST /admin/earning";
    if (!write && route !== "GET /admin/summary" && route !== "GET /admin/export.csv")
      return json({ error: "Not found" }, 404);
    const token = write ? env.ADMIN_TOKEN : env.DASH_TOKEN;
    if (!token || !await equal(req.headers.get("authorization"), `Bearer ${token}`))
      return json({ error: "Unauthorized" }, 401);
    if (write) {
      const input = await body(req, 256 * 1024);
      const rows = Array.isArray(input) ? input : [input];
      if (!rows.length || rows.length > 200) throw 400;
      await upsert(db, rows, ts);
      const fx = await fillCAD(db);
      return json({ upserted: rows.length, fx });
    }
    if (route === "GET /admin/export.csv") return exportCSV(db);
    return json(await summary(db, now));
  } catch (e) {
    if (e === 400 || e === 413) return json({ error: e === 400 ? "Invalid input" : "Body too large" }, e);
    return json({ error: "Internal error" }, 500);
  }
}

export async function runScheduled(env, now = Date.now()) {
  const db = env.DB, ts = Math.floor(now / 1000);
  async function job(name, fn) {
    let ok = 1, detail;
    try { detail = await fn(); }
    catch { ok = 0; detail = "Failed: check credentials, API response or database"; }
    try {
      await db.prepare("INSERT INTO runs(ts,job,ok,detail) VALUES(?,?,?,?)")
        .bind(ts, name, ok, detail).run();
    } catch { /* Continue independent jobs if logging is unavailable. */ }
  }
  const collector = (name, enabled, fetchRows) => job(name, async () => {
    if (!enabled) return "skipped: no key";
    const rows = await fetchRows();
    await upsert(db, rows, ts, "api");
    return `${rows.length} upserted`;
  });

  await collector("awin", env.AWIN_TOKEN && env.AWIN_PUBLISHER_ID, () => collectAwin(env, now));
  await collector("impact", env.IMPACT_SID && env.IMPACT_TOKEN, () => collectImpact(env, now));
  await collector("partnerstack", env.PARTNERSTACK_KEY, () => collectPartnerStack(env, now));
  let keys;
  try {
    keys = JSON.parse(env.FIRSTPROMOTER_KEYS || "{}");
    if (!keys || typeof keys !== "object" || Array.isArray(keys)) throw 400;
    if (!Object.entries(keys).every(([k, v]) => slugRE.test(k) && validText(v, 1000))) throw 400;
  } catch {
    keys = null;
    await job("firstpromoter", () => { throw 400; });
  }
  if (keys && !Object.keys(keys).length) await collector("firstpromoter", false);
  for (const [program, key] of Object.entries(keys ?? {}))
    await collector(`firstpromoter:${program}`, true, () => collectFirstPromoter(key, program, now));

  await job("fx", async () => {
    const { filled, failed } = await fillCAD(db);
    if (failed) throw 500;
    return `${filled} converted`;
  });
  await job("linkcheck", () => checkLinks(db, ts));
  await job("prune", async () => {
    const r = await db.prepare("DELETE FROM clicks WHERE ts<?").bind(ts - 400 * 86400).run();
    await db.prepare("DELETE FROM runs WHERE id NOT IN (SELECT id FROM runs ORDER BY id DESC LIMIT 199)")
      .bind().run();
    return `${r.meta.changes} clicks removed`;
  });
}

export default {
  fetch: (req, env) => handle(req, env),
  async scheduled(e, env, ctx) {
    const task = runScheduled(env, e.scheduledTime ?? Date.now());
    if (ctx?.waitUntil) ctx.waitUntil(task);
    await task;
  }
};
