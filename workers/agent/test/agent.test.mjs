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
  const m = u.match(/\/main\/data\/([a-z0-9/-]+)\.json$/);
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

// D1 stand-in backed by real SQLite, so the upsert/RETURNING SQL is exercised.
import { DatabaseSync } from "node:sqlite";
import { mppVerify, b64urlEncode, b64Decode } from "../src/rails.js";
function makeDB() {
  const s = new DatabaseSync(":memory:");
  s.exec(readFileSync(new URL("../schema.sql", import.meta.url), "utf8"));
  return {
    prepare: (sql) => ({
      bind: (...a) => ({
        first: async () => s.prepare(sql).get(...a) ?? null,
        run: async () => { const r = s.prepare(sql).run(...a); return { meta: { changes: r.changes } }; },
      }),
    }),
  };
}
const fetchWithPrices = (u, o) => String(u).includes("mempool.space") ? Promise.resolve(new Response(JSON.stringify({ USD: 100000, CAD: 137000 }))) : fakeFetch(u, o);
const mkEnv = (extra = {}) => ({ LN_ADDRESS: "sawyer@wallet.test", L402_ROOT_KEY: KEY, BUNDLE_SATS: "21", BUNDLE_CALLS: "3", FREE_CALLS_PER_DAY: "2", DB: makeDB(), ...extra });
const getE = (env, path, headers = {}) => handle(new Request("https://ct-agent.test" + path, { headers: { "cf-connecting-ip": "1.2.3.4", ...headers } }), env, { now, fetchImpl: fetchWithPrices });

test("free tier: 2 free calls then 402 with L402 + MPP challenges", async () => {
  const env = mkEnv();
  const r1 = await getE(env, "/v1/models?sort=price");
  assert.equal(r1.status, 200);
  assert.equal(r1.headers.get("x-free-calls-left"), "1");
  assert.equal((await getE(env, "/v1/compare?in=1000&out=100")).status, 200);
  const r3 = await getE(env, "/v1/fix?q=abc");
  assert.equal(r3.status, 402);
  const www = r3.headers.get("www-authenticate");
  assert.match(www, /L402 macaroon="/);
  assert.match(www, /Payment id="[^"]+", realm="computertech.co", method="lightning", intent="charge"/);
  // a different client still has its free calls
  assert.equal((await getE(env, "/v1/models", { "cf-connecting-ip": "5.6.7.8" })).status, 200);
});

test("L402: pay once, bundle of calls, payment logged with CAD value", async () => {
  const env = mkEnv({ FREE_CALLS_PER_DAY: "0" });
  current = pair();
  const r1 = await getE(env, "/v1/fix?q=x");
  const mac = /macaroon="([^"]+)"/.exec(r1.headers.get("www-authenticate"))[1];
  const auth = { authorization: `L402 ${mac}:${current.pre}` };
  const r2 = await getE(env, "/v1/fix?q=" + encodeURIComponent("RuntimeError: CUDA out of memory. Tried to allocate 2 GiB"), auth);
  assert.equal(r2.status, 200);
  assert.equal((await r2.json()).matches[0].id, "gpu-cuda-out-of-memory");
  assert.equal(r2.headers.get("x-calls-left"), "2");
  assert.equal((await getE(env, "/v1/fit?gpu=RTX 3060&ram=32", auth)).status, 200);
  assert.equal((await getE(env, "/v1/pick?task=coding", auth)).status, 200);
  assert.equal((await getE(env, "/v1/pick?task=coding", auth)).status, 402); // bundle of 3 used
  const pay = await env.DB.prepare("SELECT * FROM payments").bind().first();
  assert.equal(pay.rail, "l402");
  assert.equal(pay.cad_value, 0.03); // 21 sats at C$137,000/BTC
  assert.equal((await getE(env, "/v1/pick", { authorization: `L402 ${mac}:${"ab".repeat(32)}` })).status, 401);
});

test("MPP: answer the Payment challenge, get a prepaid key, no double redeem", async () => {
  const env = mkEnv({ FREE_CALLS_PER_DAY: "0" });
  current = pair();
  const r1 = await getE(env, "/v1/models");
  const mppHeader = r1.headers.get("www-authenticate").slice(r1.headers.get("www-authenticate").indexOf("Payment "));
  const p = Object.fromEntries([...mppHeader.matchAll(/(\w+)="([^"]*)"/g)].filter(([, k]) => ["id", "realm", "method", "intent", "request", "expires"].includes(k)).map(([, k, v]) => [k, v]));
  assert.equal(JSON.parse(b64Decode(p.request)).methodDetails.paymentHash, current.hash);
  const cred = "Payment " + b64urlEncode(JSON.stringify({ challenge: p, payload: { preimage: current.pre } }));
  const r2 = await getE(env, "/v1/models", { authorization: cred });
  assert.equal(r2.status, 200);
  assert.ok(r2.headers.get("payment-receipt"));
  const key = r2.headers.get("x-ct-key");
  assert.match(key, /^ctk_[0-9a-f]{48}$/);
  assert.equal((await getE(env, "/v1/models", { authorization: cred })).status, 401); // replay
  const k1 = await getE(env, "/v1/status?id=anthropic", { authorization: `Bearer ${key}` });
  assert.equal(k1.status, 200);
  assert.equal(k1.headers.get("x-calls-left"), "1");
  assert.equal((await getE(env, "/v1/trust?q=github", { authorization: `Bearer ${key}` })).status, 200);
  assert.equal((await getE(env, "/v1/trust?q=github", { authorization: `Bearer ${key}` })).status, 402);
  // a tampered challenge fails the HMAC
  const bad = "Payment " + b64urlEncode(JSON.stringify({ challenge: { ...p, expires: "2099-01-01T00:00:00.000Z" }, payload: { preimage: current.pre } }));
  assert.equal((await mppVerify(KEY, bad, { realm: "computertech.co", nowMs: now })).reason, "bad_signature");
});

test("x402: 402 carries PAYMENT-REQUIRED; a settled payment returns a key", async () => {
  const payTo = "0x1111111111111111111111111111111111111111";
  const env = mkEnv({ FREE_CALLS_PER_DAY: "0", LN_ADDRESS: "", X402_PAY_TO: payTo, BUNDLE_USD_CENTS: "100" });
  const r1 = await getE(env, "/v1/models");
  assert.equal(r1.status, 402);
  const offer = JSON.parse(atob(r1.headers.get("payment-required")));
  assert.equal(offer.x402Version, 2);
  assert.equal(offer.accepts[0].network, "eip155:8453");
  assert.equal(offer.accepts[0].amount, "1000000");
  const wire = { x402Version: 2, accepted: offer.accepts[0], payload: { signature: "0xab", authorization: { from: "0x2222222222222222222222222222222222222222", to: payTo, value: "1000000", nonce: "0x" + "1".repeat(64), validAfter: "0", validBefore: "9999999999" } } };
  const sig = btoa(JSON.stringify(wire));
  const calls = [];
  const facil = (u, o) => {
    const s = String(u);
    if (s.endsWith("/verify")) { calls.push("verify"); return Promise.resolve(new Response(JSON.stringify({ isValid: true, payer: wire.payload.authorization.from }))); }
    if (s.endsWith("/settle")) { calls.push("settle"); return Promise.resolve(new Response(JSON.stringify({ success: true, transaction: "0xABC123", network: "eip155:8453", payer: wire.payload.authorization.from }))); }
    return fetchWithPrices(u, o);
  };
  const r2 = await handle(new Request("https://ct-agent.test/v1/models", { headers: { "payment-signature": sig } }), env, { now, fetchImpl: facil });
  assert.equal(r2.status, 200);
  assert.deepEqual(calls, ["verify", "settle"]);
  assert.match(r2.headers.get("x-ct-key"), /^ctk_/);
  assert.equal(JSON.parse(atob(r2.headers.get("payment-response"))).transaction, "0xabc123");
  const r3 = await handle(new Request("https://ct-agent.test/v1/models", { headers: { "payment-signature": sig } }), env, { now, fetchImpl: facil });
  assert.equal(r3.status, 401); // same tx cannot be redeemed twice
  const wrong = btoa(JSON.stringify({ ...wire, payload: { ...wire.payload, authorization: { ...wire.payload.authorization, value: "1" } } }));
  assert.equal((await handle(new Request("https://ct-agent.test/v1/models", { headers: { "payment-signature": wrong } }), env, { now, fetchImpl: facil })).status, 402);
});

test("no rails configured: free calls work, then a friendly 429", async () => {
  const env = mkEnv({ LN_ADDRESS: "", FREE_CALLS_PER_DAY: "1" });
  assert.equal((await getE(env, "/v1/lifecycle?model=gpt-4")).status, 200);
  const r = await getE(env, "/v1/lifecycle?model=gpt-4");
  assert.equal(r.status, 429);
  const d = await (await getE(env, "/")).json();
  assert.equal(d.payments.lightning, "coming_soon");
});

test("answers: ledger, compare, pick, fit, discovery files", async () => {
  const env = mkEnv({ FREE_CALLS_PER_DAY: "100" });
  const models = await (await getE(env, "/v1/models?max_price_out=10&sort=price")).json();
  assert.ok(models.models.length > 0 && models.models.every((m) => m.priceOutPerM <= 10));
  const cmp = await (await getE(env, "/v1/compare?in=10000&out=1000&calls=100")).json();
  assert.ok(cmp.models.length > 5 && cmp.models[0].costPerCallUSD <= cmp.models[1].costPerCallUSD);
  const pick = await (await getE(env, "/v1/pick?task=coding&max_price_out=20")).json();
  assert.ok(pick.best.length > 0 && pick.best.every((m) => m.priceOutPerM == null || m.priceOutPerM <= 20));
  const fit = await (await getE(env, "/v1/fit?vram=8")).json();
  assert.ok(fit.runs.every((m) => m.q4SizeGB * 1.2 <= 8));
  const hist = await (await getE(env, "/v1/history?model=deepseek-v4-1-flash")).json();
  assert.equal(hist.model, "deepseek-v4-1-flash");
  assert.ok(hist.changes.length >= 1 && hist.trackedSince);
  const st = await (await getE(env, "/v1/status?id=anthropic")).json();
  assert.equal(st.services[0].id, "anthropic");
  const oa = await (await getE(env, "/openapi.json")).json();
  assert.ok(oa.paths["/v1/compare"]);
  assert.match(await (await getE(env, "/llms.txt")).text(), /computertech.co agent API/);
});

const mcpCall = (env, body, headers = {}) => handle(new Request("https://ct-agent.test/mcp", { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "cf-connecting-ip": "5.6.7.8", ...headers }, body: JSON.stringify(body) }), env, { now, fetchImpl: fetchWithPrices });

test("remote MCP: initialize, list tools, call within free tier, then pay prompt", async () => {
  const env = mkEnv();
  const init = await (await mcpCall(env, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } })).json();
  assert.equal(init.result.protocolVersion, "2025-06-18");
  assert.ok(init.result.capabilities.tools);
  assert.equal((await mcpCall(env, { jsonrpc: "2.0", method: "notifications/initialized" })).status, 202);
  const list = await (await mcpCall(env, { jsonrpc: "2.0", id: 2, method: "tools/list" })).json();
  assert.ok(list.result.tools.length >= 8 && list.result.tools.length < 10);
  for (const t of list.result.tools) { assert.ok(t.annotations.readOnlyHint); assert.equal(t.inputSchema.type, "object"); }
  const call = (id, name, args) => mcpCall(env, { jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } });
  const r1 = await call(3, "compare_token_costs", { input_tokens: 10000, output_tokens: 500, calls: 100 });
  const b1 = await r1.json();
  assert.equal(b1.result.isError, undefined);
  assert.ok(b1.result.structuredContent);
  assert.equal(r1.headers.get("x-free-calls-left"), "1");
  const b2 = await (await call(4, "recommend_ai_model", { task: "coding" })).json();
  assert.ok(!b2.result.isError);
  const b3 = await (await call(5, "recommend_ai_model", { task: "coding" })).json();
  assert.equal(b3.result.isError, true);
  assert.match(b3.result.content[0].text, /\/v1\/buy/);
  assert.ok(b3.result.structuredContent.pay.lightning);
  const miss = await (await call(6, "find_error_fix", {})).json();
  assert.equal(miss.result.isError, true);
  const unknown = await (await call(7, "nope", {})).json();
  assert.equal(unknown.error.code, -32602);
  const bad = await (await mcpCall(env, { jsonrpc: "2.0", id: 8, method: "resources/list" })).json();
  assert.equal(bad.error.code, -32601);
  // Hardening: inherited names, bad args, foreign origins, old protocol, batches, no key in _meta
  assert.equal((await (await call(9, "constructor", {})).json()).error.code, -32602);
  assert.match((await (await call(10, "recommend_ai_model", { task: "coding", evil: 1 })).json()).result.content[0].text, /unknown argument/);
  assert.match((await (await call(11, "compare_token_costs", { input_tokens: -5 })).json()).result.content[0].text, /whole number/);
  assert.equal((await mcpCall(env, { jsonrpc: "2.0", id: 12, method: "tools/list" }, { origin: "https://evil.example" })).status, 403);
  assert.equal((await mcpCall(env, { jsonrpc: "2.0", id: 13, method: "tools/list" }, { origin: "https://computertech.co" })).status, 200);
  assert.equal((await mcpCall(env, { jsonrpc: "2.0", id: 14, method: "tools/list" }, { "mcp-protocol-version": "2024-01-01" })).status, 400);
  assert.equal((await mcpCall(env, [{ jsonrpc: "2.0", id: 15, method: "ping" }])).status, 400);
  assert.equal((await (await mcpCall(env, { jsonrpc: "2.0", id: 16, method: "tools/call", params: null })).json()).error.code, -32602);
  assert.deepEqual(Object.keys(b1.result._meta), ["computertech/free-calls-left"]);
});
