// L402 (bLIP-0026) with Aperture-compatible macaroons, built on WebCrypto.
// Identifier = uint16 version 0 | payment hash (32) | token id (32).
import { toHex } from "./bolt11.js";

const enc = new TextEncoder();

async function hmac(key, data) {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, data));
}

export async function sha256Hex(bytes) {
  return toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));
}

export function hexToBytes(hex) {
  if (!/^[0-9a-f]*$/i.test(hex) || hex.length % 2) throw new Error("bad hex");
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}

function concat(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

function varint(n) {
  const out = [];
  while (n >= 0x80) { out.push((n & 0x7f) | 0x80); n >>>= 7; }
  out.push(n);
  return Uint8Array.from(out);
}

const field = (type, data) => concat(Uint8Array.of(type), varint(data.length), data);

async function rootSig(rootKey, id, caveats) {
  // Same derivation as gopkg.in/macaroon.v2
  const derived = await hmac(enc.encode("macaroons-key-generator"), enc.encode(rootKey));
  let sig = await hmac(derived, id);
  for (const c of caveats) sig = await hmac(sig, enc.encode(c));
  return sig;
}

export async function mintMacaroon(rootKey, paymentHashHex, caveats, location = "computertech.co") {
  const tokenId = crypto.getRandomValues(new Uint8Array(32));
  const id = concat(Uint8Array.of(0, 0), hexToBytes(paymentHashHex), tokenId);
  const sig = await rootSig(rootKey, id, caveats);
  const parts = [Uint8Array.of(2), field(1, enc.encode(location)), field(2, id), Uint8Array.of(0)];
  for (const c of caveats) parts.push(field(2, enc.encode(c)), Uint8Array.of(0));
  parts.push(Uint8Array.of(0), field(6, sig));
  return btoa(String.fromCharCode(...concat(...parts)));
}

function b64ToBytes(s) {
  let t = s.trim().replace(/-/g, "+").replace(/_/g, "/");
  while (t.length % 4) t += "=";
  return Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
}

export function parseMacaroon(b64) {
  const b = b64ToBytes(b64);
  if (b[0] !== 2) throw new Error("not a v2 macaroon");
  let p = 1;
  const readField = () => {
    const type = b[p++];
    if (type === 0) return { type: 0 };
    let len = 0, shift = 0, byte;
    do { byte = b[p++]; len |= (byte & 0x7f) << shift; shift += 7; } while (byte & 0x80);
    const data = b.slice(p, p + len);
    p += len;
    if (p > b.length) throw new Error("truncated macaroon");
    return { type, data };
  };
  let id = null;
  for (let f = readField(); f.type !== 0; f = readField()) if (f.type === 2) id = f.data;
  const caveats = [];
  for (;;) {
    let f = readField();
    if (f.type === 0) break;
    let cid = null;
    for (; f.type !== 0; f = readField()) if (f.type === 2) cid = new TextDecoder().decode(f.data);
    caveats.push(cid);
  }
  const sigField = readField();
  if (sigField.type !== 6) throw new Error("no signature");
  if (!id || id.length !== 66) throw new Error("bad identifier");
  return { id, caveats, sig: sigField.data, paymentHash: toHex(id.slice(2, 34)), tokenId: toHex(id.slice(34)) };
}

// Returns { ok, tokenId, reason }
export async function verifyAuthorization(header, rootKey, service, nowSec) {
  const m = /^\s*(?:L402|LSAT)\s+([^\s:]+):([0-9a-fA-F]{64})\s*$/.exec(header || "");
  if (!m) return { ok: false, reason: "malformed" };
  const [macB64, preimage] = [m[1].split(",")[0], m[2].toLowerCase()];
  let mac;
  try { mac = parseMacaroon(macB64); } catch (e) { return { ok: false, reason: "bad_macaroon" }; }
  const expect = await rootSig(rootKey, mac.id, mac.caveats);
  if (toHex(expect) !== toHex(mac.sig)) return { ok: false, reason: "bad_signature" };
  if ((await sha256Hex(hexToBytes(preimage))) !== mac.paymentHash) return { ok: false, reason: "bad_preimage" };
  for (const c of mac.caveats) {
    const [k, v] = c.split("=");
    if (k === `${service}_valid_until` && Number(v) < nowSec) return { ok: false, reason: "expired" };
  }
  return { ok: true, tokenId: mac.tokenId, paymentHash: mac.paymentHash };
}
