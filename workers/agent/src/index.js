// computertech.co agent API: answers for AI agents from computertech.co's own data.
// Free to start (daily allowance), then pay once by Lightning (L402 or MPP) or USDC on Base (x402)
// for a bundle of calls. No account needed.
import { decodeBolt11 } from "./bolt11.js";
import { mintMacaroon, verifyAuthorization } from "./l402.js";
import { mppChallenge, mppVerify, mppReceipt, x402Offer, x402Header, x402Settle, x402Response } from "./rails.js";
import { useFree, newKey, createKey, spendKey, recordPayment, paymentKey } from "./ledger.js";
import { mcp } from "./mcp.js";
import { load, fixAnswer, fitAnswer, pickAnswer, modelsAnswer, compareAnswer, lifecycleAnswer, statusAnswer, trustAnswer, historyAnswer } from "./data.js";

const SERVICE = "ctapi";
const REALM = "computertech.co";
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type, payment-signature, x-payment, mcp-protocol-version, mcp-session-id",
  "access-control-expose-headers": "www-authenticate, payment-required, payment-response, payment-receipt, x-ct-key, x-calls-left, x-free-calls-left",
};
const json = (o, status = 200, h = {}) => {
  const headers = new Headers({ "content-type": "application/json; charset=utf-8", ...CORS });
  for (const [k, v] of Object.entries(h)) for (const x of [].concat(v)) headers.append(k, x);
  return new Response(JSON.stringify(o, null, 2), { status, headers });
};

export const ENDPOINTS = {
  "/v1/models": { about: "AI model price and capability ledger: price per 1M tokens, context, quality, release date. Filter by lab, open, reasoning, max price, min context.", example: "/v1/models?max_price_out=10&min_context=200000&sort=quality" },
  "/v1/compare": { about: "Token cost calculator: what a call (or N calls) costs on every model, cheapest first.", example: "/v1/compare?in=12000&out=800&calls=1000" },
  "/v1/history": { about: "Price and capability history of an AI model: every dated change since we started tracking.", example: "/v1/history?model=deepseek-v4-1-flash" },
  "/v1/pick": { about: "Best and best-value hosted AI model for a task and budget.", example: "/v1/pick?task=coding&max_price_out=15" },
  "/v1/lifecycle": { about: "AI model deprecations and shutdown dates with the suggested replacement.", example: "/v1/lifecycle?model=gpt-4" },
  "/v1/status": { about: "Is an AI or developer API reachable right now: status, latency, uptime from our probes.", example: "/v1/status?id=anthropic" },
  "/v1/trust": { about: "Trust grade for an MCP server before you install it: publisher, activity, licence, permissions.", example: "/v1/trust?q=github" },
  "/v1/fit": { about: "Which local AI models run on a GPU, with estimated tokens/sec and real browser benchmarks.", example: "/v1/fit?gpu=RTX 3060&ram=32" },
  "/v1/fix": { about: "Verified fix for an error message (GPU/CUDA, Ollama, Python, Windows, AI APIs).", example: "/v1/fix?q=CUDA out of memory. Tried to allocate" },
};

function cfg(env) {
  return {
    free: Number(env.FREE_CALLS_PER_DAY ?? 25),
    calls: Number(env.BUNDLE_CALLS || 1000),
    sats: Number(env.BUNDLE_SATS || 1000),
    cents: Number(env.BUNDLE_USD_CENTS || 100),
    days: Number(env.TOKEN_DAYS || 365),
    address: (env.LN_ADDRESS || "").trim(),
    payTo: (env.X402_PAY_TO || "").trim(),
    facilitator: (env.X402_FACILITATOR || "https://facilitator.payai.network").trim(),
    origin: (env.PUBLIC_ORIGIN || "https://ct-agent.sawyer7123.workers.dev").replace(/\/+$/, ""),
    secret: env.L402_ROOT_KEY || "",
  };
}

function docs(env) {
  const c = cfg(env);
  return {
    name: "computertech.co agent API",
    about: "Fresh answers for AI agents from computertech.co's own data: model prices, token costs, deprecations, API status, MCP trust grades, local GPU fit, verified error fixes.",
    start: `Free: ${c.free} calls a day, no key, no account. Just call an endpoint.`,
    then: `One payment buys ${c.calls} calls (valid ${c.days} days): ${c.sats} sats over Lightning or $${(c.cents / 100).toFixed(2)} USDC on Base.`,
    payments: { lightning: c.address ? "enabled" : "coming_soon", usdc_base: c.payTo ? "enabled" : "coming_soon", card: "coming_soon" },
    howToPay: [
      "When the free calls run out you get HTTP 402 listing every way to pay.",
      "Lightning, L402: pay the invoice, retry with Authorization: L402 <macaroon>:<preimage> and reuse it for the bundle.",
      "Lightning, MPP: answer the WWW-Authenticate: Payment challenge (Stripe mppx, Alby, Aperture). The response carries X-CT-Key.",
      "USDC on Base, x402: sign the PAYMENT-REQUIRED terms and retry with PAYMENT-SIGNATURE. The response carries X-CT-Key.",
      "Then send Authorization: Bearer <X-CT-Key> on later calls. Buy a key directly at /v1/buy.",
    ],
    endpoints: ENDPOINTS,
    mcp: { url: c.origin + "/mcp", transport: "streamable-http", note: "Same tools and allowance as the REST endpoints. Add Authorization: Bearer <key> for paid calls." },
    free: { data: "https://sawyer7123.github.io/computertech-data/ (raw JSON feeds)", localMcp: "npx computertech-mcp" },
    openapi: c.origin + "/openapi.json",
    site: "https://computertech.co",
  };
}

async function invoice(env, fetchImpl) {
  const c = cfg(env);
  const [user, domain] = c.address.split("@");
  if (!user || !domain) throw new Error("LN_ADDRESS not set");
  const meta = await (await fetchImpl(`https://${domain}/.well-known/lnurlp/${user}`)).json();
  if (meta.tag !== "payRequest" || !meta.callback) throw new Error("lightning address did not return a payRequest");
  const msat = c.sats * 1000;
  if (msat < meta.minSendable || msat > meta.maxSendable) throw new Error("price outside wallet limits");
  const u = new URL(meta.callback);
  u.searchParams.set("amount", String(msat));
  if ((meta.commentAllowed || 0) >= 20) u.searchParams.set("comment", "computertech.co agent API");
  const res = await (await fetchImpl(u.toString())).json();
  if (!res.pr) throw new Error(res.reason || "wallet returned no invoice");
  const { paymentHash, amountMsat } = decodeBolt11(res.pr);
  if (amountMsat != null && amountMsat !== msat) throw new Error("invoice amount mismatch");
  return { pr: res.pr, paymentHash };
}

async function challenge(env, path, now, fetchImpl, reason) {
  const c = cfg(env);
  const headers = {};
  const body = {
    error: "payment_required", reason,
    free: `${c.free} free calls a day per client; resets 00:00 UTC.`,
    offer: { calls: c.calls, validDays: c.days, sats: c.sats, usd: c.cents / 100 },
    pay: {}, docs: c.origin + "/",
  };
  if (c.address && c.secret) {
    try {
      const inv = await invoice(env, fetchImpl);
      const until = Math.floor(now / 1000) + c.days * 86400;
      const mac = await mintMacaroon(c.secret, inv.paymentHash, [`services=${SERVICE}:0`, `${SERVICE}_capabilities=all`, `${SERVICE}_valid_until=${until}`]);
      const mpp = await mppChallenge(c.secret, { realm: REALM, invoice: inv.pr, paymentHash: inv.paymentHash, sats: c.sats, resource: path, expiresAt: now + 900_000 });
      headers["www-authenticate"] = [`L402 macaroon="${mac}", invoice="${inv.pr}"`, mpp.header];
      body.pay.lightning = { invoice: inv.pr, sats: c.sats, l402: { macaroon: mac }, mpp: { challengeId: mpp.id } };
    } catch (e) {
      body.pay.lightning = { error: "invoice_failed", detail: String(e.message || e) };
    }
  }
  if (c.payTo) {
    const offer = x402Offer({ payTo: c.payTo, cents: c.cents, url: c.origin + path, description: `${c.calls} calls to the computertech.co agent API` });
    headers["payment-required"] = x402Header(offer);
    body.pay.usdc_base = offer;
  }
  if (!Object.keys(body.pay).length) return json({ ...body, error: "payments_not_configured_yet", note: "Free calls reset daily." }, 429);
  return json(body, 402, headers);
}

async function useL402Token(env, tokenId, now) {
  const row = await env.DB.prepare(
    "INSERT INTO tokens (id, calls, created) VALUES (?1, 1, ?2) ON CONFLICT(id) DO UPDATE SET calls = calls + 1 RETURNING calls",
  ).bind(tokenId, Math.floor(now / 1000)).first();
  return row ? row.calls : 1;
}

export async function answer(path, url, fetchImpl) {
  const p = Object.fromEntries(url.searchParams);
  switch (path) {
    case "/v1/fix": return fixAnswer(p.q, await load("error-fixes", fetchImpl), await load("fix-feedback", fetchImpl).catch(() => null));
    case "/v1/fit": return fitAnswer(p, await load("gpus", fetchImpl), await load("local-models", fetchImpl), await load("measured-speeds", fetchImpl));
    case "/v1/pick": return pickAnswer(p, await load("models", fetchImpl));
    case "/v1/models": return modelsAnswer(p, await load("models", fetchImpl));
    case "/v1/compare": return compareAnswer(p, await load("models", fetchImpl));
    case "/v1/lifecycle": return lifecycleAnswer(p, await load("model-lifecycle", fetchImpl));
    case "/v1/status": return statusAnswer(p, await load("directory", fetchImpl), await load("directory-health", fetchImpl));
    case "/v1/trust": return trustAnswer(p, await load("trust", fetchImpl));
    case "/v1/history": return historyAnswer(p, await load("history/models-changes", fetchImpl));
  }
}

async function serve(path, url, fetchImpl, headers = {}) {
  if (path === "/v1/buy") return json({ ok: true, key: headers["x-ct-key"], note: "Send Authorization: Bearer <key> on your calls." }, 200, headers);
  try {
    return json(await answer(path, url, fetchImpl), 200, headers);
  } catch (e) {
    // Keep the payment headers (a new X-CT-Key) even when the data fetch fails, so a buyer never loses a key.
    return json({ error: "upstream_data_unavailable", detail: String(e.message || e), ...(headers["x-ct-key"] ? { key: headers["x-ct-key"] } : {}) }, 502, headers);
  }
}

function openapi(env) {
  const c = cfg(env);
  const paths = {};
  for (const [p, e] of Object.entries(ENDPOINTS)) paths[p] = { get: { summary: e.about, description: `Example: ${e.example}. Free ${c.free}/day, then 402 payment.`, responses: { 200: { description: "JSON answer" }, 402: { description: "Payment required: Lightning (L402/MPP) or USDC on Base (x402)" } } } };
  return { openapi: "3.1.0", info: { title: "computertech.co agent API", version: "2.0.0", description: docs(env).about }, servers: [{ url: c.origin }], paths };
}

function llms(env) {
  const c = cfg(env);
  return `# computertech.co agent API\n\n> ${docs(env).about}\n\nFree: ${c.free} calls/day, no key. Then ${c.calls} calls for ${c.sats} sats (Lightning L402 or MPP) or $${(c.cents / 100).toFixed(2)} USDC on Base (x402).\n\n## Endpoints\n` +
    Object.entries(ENDPOINTS).map(([p, e]) => `- [${p}](${c.origin}${e.example}): ${e.about}`).join("\n") + `\n\n## MCP\nRemote MCP server (streamable HTTP): ${c.origin}/mcp (same free allowance; add Authorization: Bearer <key> for paid calls).\n\n## More\n- [OpenAPI](${c.origin}/openapi.json)\n- [Local MCP server](https://www.npmjs.com/package/computertech-mcp)\n- [Site](https://computertech.co)\n`;
}

export async function handle(req, env, { now = Date.now(), fetchImpl = fetch } = {}) {
  const url = new URL(req.url);
  const c = cfg(env);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...CORS, "access-control-allow-methods": "GET, POST, OPTIONS" } });
  if (path === "/mcp") return mcp(req, env, { now, fetchImpl, meter, answer, json, origin: c.origin, cfg: c });
  if (req.method !== "GET") return json({ error: "method_not_allowed" }, 405);
  if (path === "/") return json(docs(env), 200, { "cache-control": "public, max-age=300" });
  if (path === "/openapi.json") return json(openapi(env), 200, { "cache-control": "public, max-age=3600" });
  if (path === "/llms.txt") return new Response(llms(env), { headers: { "content-type": "text/plain; charset=utf-8", ...CORS } });
  if (path === "/.well-known/x402") return json({ x402Version: 2, resources: Object.keys(ENDPOINTS).map((p) => c.origin + p), payTo: c.payTo || null });
  if (!ENDPOINTS[path] && path !== "/v1/buy") return json({ error: "not_found", docs: "/" }, 404);

  const m = await meter(req, env, path, now, fetchImpl);
  if (m.response) return m.response;
  return serve(path, url, fetchImpl, m.headers);
}

// Decide who pays for one call: prepaid key, L402, MPP, x402, or the free allowance.
// Returns { headers } to serve the call, or { response } (a 402/401/429) to send instead.
export async function meter(req, env, path, now, fetchImpl) {
  const c = cfg(env);
  const auth = req.headers.get("authorization") || "";
  const country = (req.cf && req.cf.country) || null;
  const ok = (headers) => ({ headers });
  const stop = async (r) => ({ response: await r });

  // 1. Prepaid key
  const bearer = /^Bearer\s+(ctk_[0-9a-f]{48})\s*$/i.exec(auth);
  if (bearer) {
    if (path === "/v1/buy") return stop(challenge(env, path, now, fetchImpl, "buy_more"));
    const left = await spendKey(env, bearer[1]);
    if (left < 0) return stop(challenge(env, path, now, fetchImpl, "key_empty_or_unknown"));
    return ok({ "x-calls-left": String(left) });
  }

  // 2. L402 macaroon + preimage
  if (/^\s*(L402|LSAT)\s/i.test(auth)) {
    const v = await verifyAuthorization(auth, c.secret, SERVICE, Math.floor(now / 1000));
    if (!v.ok) return stop(v.reason === "malformed" ? challenge(env, path, now, fetchImpl, "malformed_token") : json({ error: "invalid_token", reason: v.reason }, 401));
    // Claim the payment atomically (primary key on the payment hash), then check who owns it.
    await recordPayment(env, { id: v.paymentHash, rail: "l402", amount: c.sats, unit: "sat", keyId: "l402:" + v.tokenId, country }, fetchImpl, now);
    if ((await paymentKey(env, v.paymentHash)) !== "l402:" + v.tokenId) return stop(json({ error: "payment_already_redeemed" }, 401));
    const left = c.calls - (await useL402Token(env, v.tokenId, now));
    if (left < 0) return stop(challenge(env, path, now, fetchImpl, "token_used_up"));
    return ok({ "x-calls-left": String(left) });
  }

  // 3. MPP Lightning charge
  if (/^Payment\s/i.test(auth)) {
    const v = await mppVerify(c.secret, auth, { realm: REALM, nowMs: now });
    if (!v.ok) return stop(json({ error: "invalid_payment", reason: v.reason }, 401));
    if (v.sats < c.sats) return stop(json({ error: "underpaid" }, 402));
    const key = newKey();
    if (!(await recordPayment(env, { id: v.paymentHash, rail: "mpp-lightning", amount: v.sats, unit: "sat", keyId: key, country }, fetchImpl, now))) return stop(json({ error: "payment_already_redeemed" }, 401));
    await createKey(env, key, c.calls - 1, "mpp-lightning", now);
    return ok({ "payment-receipt": mppReceipt(v.paymentHash, v.challengeId), "x-ct-key": key, "x-calls-left": String(c.calls - 1) });
  }

  // 4. x402 USDC on Base
  const sig = req.headers.get("payment-signature");
  if (sig && c.payTo) {
    const offer = x402Offer({ payTo: c.payTo, cents: c.cents, url: c.origin + path, description: `${c.calls} calls to the computertech.co agent API` });
    const r = await x402Settle(sig, offer, c.facilitator, fetchImpl);
    if (!r.ok) return stop(json({ error: "invalid_payment", reason: r.reason }, 402, { "payment-required": x402Header(offer) }));
    const key = newKey();
    if (!(await recordPayment(env, { id: r.tx, rail: "x402-base", amount: c.cents, unit: "usd_cents", keyId: key, country }, fetchImpl, now))) return stop(json({ error: "payment_already_redeemed" }, 401));
    await createKey(env, key, c.calls - 1, "x402-base", now);
    return ok({ "payment-response": x402Response(r, offer.accepts[0].amount), "x-ct-key": key, "x-calls-left": String(c.calls - 1) });
  }

  // 5. Free daily allowance
  if (path === "/v1/buy") return stop(challenge(env, path, now, fetchImpl, "buy"));
  const f = await useFree(env, c.secret || "free", req.headers.get("cf-connecting-ip"), now, c.free);
  if (f.ok) return ok({ "x-free-calls-left": String(f.left) });
  return stop(challenge(env, path, now, fetchImpl, "free_calls_used_up"));
}

export default {
  fetch: (req, env) => handle(req, env),
  async scheduled(_e, env) {
    const old = Math.floor(Date.now() / 1000) - 400 * 86400;
    await env.DB.prepare("DELETE FROM tokens WHERE created < ?1").bind(old).run();
    await env.DB.prepare("DELETE FROM free_usage WHERE day < ?1").bind(new Date(Date.now() - 2 * 86400_000).toISOString().slice(0, 10)).run();
  },
};
