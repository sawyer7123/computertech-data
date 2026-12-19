// Free daily allowance, prepaid keys and the payment log (with CAD value for CRA records).
import { hmacB64url } from "./rails.js";

const day = (now) => new Date(now).toISOString().slice(0, 10);

// Counts a free call. Writes stop once the allowance is used up, so unpaid floods cost reads only.
export async function useFree(env, secret, ip, now, limit) {
  if (!limit) return { ok: false, left: 0 };
  const id = (await hmacB64url(secret, "free|" + day(now) + "|" + (ip || "unknown"))).slice(0, 32);
  const row = await env.DB.prepare(
    "INSERT INTO free_usage (id, day, calls) VALUES (?1, ?2, 1) ON CONFLICT(id) DO UPDATE SET calls = calls + 1 WHERE calls < ?3 RETURNING calls",
  ).bind(id, day(now), limit).first();
  return row ? { ok: true, left: limit - row.calls } : { ok: false, left: 0 };
}

export function newKey() {
  const b = crypto.getRandomValues(new Uint8Array(24));
  return "ctk_" + [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
}

export async function createKey(env, key, calls, rail, now) {
  await env.DB.prepare("INSERT INTO keys (id, calls_left, rail, created) VALUES (?1, ?2, ?3, ?4)").bind(key, calls, rail, Math.floor(now / 1000)).run();
}

// Spends one call from a key. Returns calls left, or -1 when empty or unknown.
export async function spendKey(env, key) {
  const row = await env.DB.prepare("UPDATE keys SET calls_left = calls_left - 1 WHERE id = ?1 AND calls_left > 0 RETURNING calls_left").bind(key).first();
  return row ? row.calls_left : -1;
}

let priceMemo = null;
export async function cadRates(fetchImpl, now) {
  if (priceMemo && now - priceMemo.at < 300_000) return priceMemo.p;
  try {
    const p = await (await fetchImpl("https://mempool.space/api/v1/prices", { cf: { cacheTtl: 300 } })).json();
    if (p && p.CAD && p.USD) { priceMemo = { at: now, p }; return p; }
  } catch {}
  return null;
}

// Records a payment once. Returns false if this payment id was already redeemed.
export async function recordPayment(env, { id, rail, amount, unit, keyId, country }, fetchImpl, now) {
  const p = await cadRates(fetchImpl, now);
  const cad = !p ? null : unit === "sat" ? (amount / 1e8) * p.CAD : unit === "usd_cents" ? (amount / 100) * (p.CAD / p.USD) : null;
  const r = await env.DB.prepare(
    "INSERT INTO payments (id, rail, amount, unit, cad_value, key_id, country, created) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8) ON CONFLICT(id) DO NOTHING",
  ).bind(id, rail, amount, unit, cad == null ? null : Math.round(cad * 100) / 100, keyId, country || null, Math.floor(now / 1000)).run();
  return !!(r.meta && r.meta.changes);
}

export async function paymentKey(env, id) {
  const row = await env.DB.prepare("SELECT key_id FROM payments WHERE id = ?1").bind(id).first();
  return row ? row.key_id : null;
}
