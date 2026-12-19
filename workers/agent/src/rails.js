// Extra payment rails next to L402: MPP Lightning charge (IETF draft-httpauth-payment)
// and x402 v2 "exact" USDC on Base through a facilitator. Both settle into a prepaid key.
import { sha256Hex, hexToBytes } from "./l402.js";

const enc = new TextEncoder();

export function b64urlEncode(str) {
  return btoa(String.fromCharCode(...enc.encode(str))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function b64Decode(s) {
  let t = String(s).trim().replace(/-/g, "+").replace(/_/g, "/");
  while (t.length % 4) t += "=";
  return new TextDecoder().decode(Uint8Array.from(atob(t), (c) => c.charCodeAt(0)));
}
const b64Encode = (str) => btoa(String.fromCharCode(...enc.encode(str)));

export function canonical(v) {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return "[" + v.map(canonical).join(",") + "]";
  return "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + canonical(v[k])).join(",") + "}";
}

export async function hmacB64url(secret, input) {
  const k = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(input)));
  return btoa(String.fromCharCode(...sig)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// ---------- MPP Lightning charge ----------
const slots = (p) => [p.realm, p.method, p.intent, p.request, p.expires ?? "", p.digest ?? "", p.opaque ?? ""].join("|");

export async function mppChallenge(secret, { realm, invoice, paymentHash, sats, resource, expiresAt }) {
  const request = b64urlEncode(canonical({ amount: String(sats), currency: "sat", resource, methodDetails: { invoice, paymentHash, network: "mainnet" } }));
  const params = { realm, method: "lightning", intent: "charge", request, expires: new Date(expiresAt).toISOString() };
  const id = await hmacB64url(secret, slots(params));
  const header = "Payment " + Object.entries({ id, ...params }).map(([k, v]) => `${k}="${String(v).replace(/["\\]/g, "\\$&")}"`).join(", ");
  return { id, header };
}

// Returns { ok, paymentHash, sats, challengeId, reason }
export async function mppVerify(secret, authHeader, { realm, nowMs }) {
  const token = String(authHeader).replace(/^Payment\s+/i, "").trim();
  let cred;
  try { cred = JSON.parse(b64Decode(token)); } catch { return { ok: false, reason: "malformed" }; }
  const c = cred && cred.challenge;
  if (!c || c.realm !== realm || c.method !== "lightning" || c.intent !== "charge" || typeof c.request !== "string" || typeof c.id !== "string") return { ok: false, reason: "bad_challenge" };
  if ((await hmacB64url(secret, slots(c))) !== c.id) return { ok: false, reason: "bad_signature" };
  if (!c.expires || !(Date.parse(c.expires) > nowMs)) return { ok: false, reason: "expired" };
  let req;
  try { req = JSON.parse(b64Decode(c.request)); } catch { return { ok: false, reason: "bad_request" }; }
  const hash = req.methodDetails && req.methodDetails.paymentHash;
  const pre = cred.payload && cred.payload.preimage;
  if (!hash || req.currency !== "sat" || typeof pre !== "string" || !/^[0-9a-f]{64}$/.test(pre)) return { ok: false, reason: "bad_payload" };
  if ((await sha256Hex(hexToBytes(pre))) !== hash) return { ok: false, reason: "bad_preimage" };
  return { ok: true, paymentHash: hash, sats: Number(req.amount), challengeId: c.id };
}

export function mppReceipt(paymentHash, challengeId) {
  return b64urlEncode(JSON.stringify({ status: "success", method: "lightning", timestamp: new Date().toISOString(), reference: paymentHash, challengeId }));
}

// ---------- x402 v2 exact, USDC on Base ----------
export const BASE_USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";

export function x402Offer({ payTo, cents, url, description }) {
  return {
    x402Version: 2,
    error: "payment_required",
    resource: { url, description, mimeType: "application/json" },
    accepts: [{ scheme: "exact", network: "eip155:8453", amount: String(cents * 10000), asset: BASE_USDC, payTo, maxTimeoutSeconds: 300, extra: { name: "USD Coin", version: "2" } }],
  };
}
export const x402Header = (offer) => b64Encode(JSON.stringify(offer));

// Returns { ok, tx, payer, reason }
export async function x402Settle(signatureHeader, offer, facilitator, fetchImpl) {
  let wire;
  try { wire = JSON.parse(b64Decode(signatureHeader)); } catch { return { ok: false, reason: "malformed" }; }
  const req = offer.accepts[0];
  if (!wire || wire.x402Version !== 2 || canonical(wire.accepted) !== canonical(req)) return { ok: false, reason: "terms_mismatch" };
  const auth = wire.payload && wire.payload.authorization;
  if (!auth || String(auth.to).toLowerCase() !== req.payTo.toLowerCase() || String(auth.value) !== req.amount) return { ok: false, reason: "amount_or_recipient_mismatch" };
  const body = JSON.stringify({ x402Version: 2, paymentPayload: wire, paymentRequirements: req });
  const post = (p) => fetchImpl(facilitator.replace(/\/+$/, "") + p, { method: "POST", headers: { "content-type": "application/json" }, body }).then((r) => r.json());
  try {
    const v = await post("/verify");
    if (!v || v.isValid !== true) return { ok: false, reason: "verify_failed:" + ((v && v.invalidReason) || "unknown") };
    const s = await post("/settle");
    if (!s || s.success !== true || !s.transaction) return { ok: false, reason: "settle_failed:" + ((s && s.errorReason) || "unknown") };
    return { ok: true, tx: String(s.transaction).toLowerCase(), payer: s.payer || auth.from, network: s.network || req.network };
  } catch (e) {
    return { ok: false, reason: "facilitator_unreachable" };
  }
}
export const x402Response = (r, amount) => b64Encode(JSON.stringify({ success: true, transaction: r.tx, network: r.network, payer: r.payer, amount }));
