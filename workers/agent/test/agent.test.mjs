import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { decodeBolt11 } from "../src/bolt11.js";
import { mintMacaroon, verifyAuthorization, parseMacaroon } from "../src/l402.js";
import { handle } from "../src/index.js";

// BOLT11 spec test vector
const SPEC_INVOICE = "lnbc2500u1pvjluezsp5zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zygspp5qqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqypqdq5xysxxatsyp3k7enxv4jsxqzpu9qrsgquk0rl77nj30yxdy8j9vdx85fkpmdla2087ne0xh8nhedh8w27kyke0lp53ut353s06fv3qfegext0eh0ymjpf39tuven09sam30g4vgpfna3rh";

test("bolt11: payment hash and amount from spec vector", () => {
  const d = decodeBolt11(SPEC_INVOICE);
  assert.equal(d.paymentHash, "0001020304050607080900010203040506070809000102030405060708090102");
  assert.equal(d.amountMsat, 250000000);
});

const KEY = "test-root-key";
const now = 1797600000000;

function pair() {
  const pre = randomBytes(32);
  return { pre: pre.toString("hex"), hash: createHash("sha256").update(pre).digest("hex") };
}

test("macaroon: mint, parse, verify, reject tampering", async () => {
  const { pre, hash } = pair();
  const mac = await mintMacaroon(KEY, hash, ["services=ctapi:0", "ctapi_valid_until=" + (now / 1000 + 60)]);
  const p = parseMacaroon(mac);
  assert.equal(p.paymentHash, hash);
  assert.equal(p.caveats.length, 2);
  assert.ok((await verifyAuthorization(`L402 ${mac}:${pre}`, KEY, "ctapi", now / 1000)).ok);
  assert.ok((await verifyAuthorization(`LSAT ${mac}:${pre}`, KEY, "ctapi", now / 1000)).ok);
  assert.equal((await verifyAuthorization(`L402 ${mac}:${"00".repeat(32)}`, KEY, "ctapi", now / 1000)).reason, "bad_preimage");
  assert.equal((await verifyAuthorization(`L402 ${mac}:${pre}`, "other-key", "ctapi", now / 1000)).reason, "bad_signature");
  assert.equal((await verifyAuthorization(`L402 ${mac}:${pre}`, KEY, "ctapi", now / 1000 + 120)).reason, "expired");
});

// --- end-to-end with mocked wallet, data and D1 ---
const data = (n) => JSON.parse(readFileSync(new URL(`../../../data/${n}.json`, import.meta.url)));
let current = pair();
function fakeFetch(url) {
  const u = String(url);
  const ok = (o) => Promise.resolve(new Response(JSON.stringify(o)));
  if (u.includes("/.well-known/lnurlp/")) return ok({ tag: "payRequest", callback: "https://wallet.test/cb", minSendable: 1000, maxSendable: 1e9, commentAllowed: 100 });
  if (u.startsWith("https://wallet.test/cb")) return ok({ pr: fakeInvoice(current.hash) });
  const m = u.match(/data\/([a-z-]+)\.json$/);
  if (m) return ok(data(m[1]));
  return Promise.resolve(new Response("nope", { status: 404 }));
}
// Build a structurally valid invoice carrying our payment hash (checksum/signature are not checked by the reader).
function fakeInvoice(hashHex) {
  const C = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
  const bytes = Buffer.from(hashHex, "hex");
  const words = []; let acc = 0, bits = 0;
  for (const b of bytes) { acc = (acc << 8) | b; bits += 8; while (bits >= 5) { bits -= 5; words.push((acc >> bits) & 31); } }
  if (bits) words.push((acc << (5 - bits)) & 31);
  const data = [...Array(7).fill(0), 1, 1, 20, ...words, ...Array(104).fill(0), ...Array(6).fill(0)];
  return "lnbc210n1" + data.map((w) => C[w]).join("");
}
const db = new Map();
const env = {
  LN_ADDRESS: "sawyer@wallet.test", L402_ROOT_KEY: KEY, PRICE_SATS: "21", CALLS_PER_TOKEN: "2", TOKEN_DAYS: "30",
  DB: { prepare: () => ({ bind: (id) => ({ first: async () => { db.set(id, (db.get(id) || 0) + 1); return { calls: db.get(id) }; } }) }) },
};
const get = (path, auth) => handle(new Request("https://ct-agent.test" + path, { headers: auth ? { authorization: auth } : {} }), env, { now, fetchImpl: fakeFetch });

test("e2e: 402 challenge, pay, answer, token runs out", async () => {
  const r1 = await get("/v1/fix?q=" + encodeURIComponent("RuntimeError: CUDA out of memory. Tried to allocate 2 GiB"));
  assert.equal(r1.status, 402);
  const h = r1.headers.get("www-authenticate");
  const mac = /macaroon="([^"]+)"/.exec(h)[1];
  assert.match(h, /invoice="lnbc210n1/);
  const auth = `L402 ${mac}:${current.pre}`;
  const r2 = await get("/v1/fix?q=" + encodeURIComponent("RuntimeError: CUDA out of memory. Tried to allocate 2 GiB"), auth);
  assert.equal(r2.status, 200);
  const body = await r2.json();
  assert.equal(body.matches[0].id, "gpu-cuda-out-of-memory");
  const r3 = await get("/v1/fit?gpu=RTX 3060&ram=32", auth);
  const fit = await r3.json();
  assert.equal(r3.status, 200);
  assert.ok(fit.gpu && fit.runs.length > 0);
  assert.equal((await get("/v1/pick?task=coding", auth)).status, 402); // 2 calls per token in this test
});

test("e2e: bad preimage is 401, docs are free, unconfigured is 503", async () => {
  const r1 = await get("/v1/pick?task=coding");
  const mac = /macaroon="([^"]+)"/.exec(r1.headers.get("www-authenticate"))[1];
  assert.equal((await get("/v1/pick?task=coding", `L402 ${mac}:${"ab".repeat(32)}`)).status, 401);
  const d = await get("/");
  assert.equal(d.status, 200);
  assert.equal((await d.json()).payments, "enabled");
  const r = await handle(new Request("https://x/v1/fix?q=abc"), { ...env, LN_ADDRESS: "" }, { now, fetchImpl: fakeFetch });
  assert.equal(r.status, 503);
});

test("answers: pick and fit make sense", async () => {
  current = pair();
  const r1 = await get("/v1/pick?task=coding&max_price_out=20");
  const mac = /macaroon="([^"]+)"/.exec(r1.headers.get("www-authenticate"))[1];
  const pick = await (await get("/v1/pick?task=coding&max_price_out=20", `L402 ${mac}:${current.pre}`)).json();
  assert.ok(pick.best.length > 0 && pick.best.every((m) => m.priceOutPerM == null || m.priceOutPerM <= 20));
  const fit = await (await get("/v1/fit?vram=8", `L402 ${mac}:${current.pre}`)).json();
  assert.ok(fit.runs.every((m) => m.q4SizeGB * 1.2 <= 8));
});
