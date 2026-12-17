// computertech.co agent API: paid answers for AI agents over Lightning (L402).
import { decodeBolt11 } from "./bolt11.js";
import { mintMacaroon, verifyAuthorization } from "./l402.js";
import { load, fixAnswer, fitAnswer, pickAnswer } from "./data.js";

const SERVICE = "ctapi";
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type",
  "access-control-expose-headers": "www-authenticate",
};
const json = (o, status = 200, h = {}) =>
  new Response(JSON.stringify(o, null, 2), { status, headers: { "content-type": "application/json; charset=utf-8", ...CORS, ...h } });

const ENDPOINTS = {
  "/v1/fix": { about: "Fix for an error message (269 verified errors: GPU/CUDA, Ollama, Python, Windows, AI APIs)", example: "/v1/fix?q=CUDA out of memory. Tried to allocate" },
  "/v1/fit": { about: "Which local AI models run on a GPU, with estimated tokens/sec and real browser benchmarks", example: "/v1/fit?gpu=RTX 3060&ram=32" },
  "/v1/pick": { about: "Best and best-value hosted AI model for a task and budget (prices per 1M tokens)", example: "/v1/pick?task=coding&max_price_out=15" },
};

function cfg(env) {
  return {
    price: Number(env.PRICE_SATS || 21),
    calls: Number(env.CALLS_PER_TOKEN || 50),
    days: Number(env.TOKEN_DAYS || 30),
    address: (env.LN_ADDRESS || "").trim(),
  };
}

function docs(env) {
  const c = cfg(env);
  return {
    name: "computertech.co agent API",
    about: "Answers for AI agents from computertech.co's own data. Pay with Bitcoin over Lightning (L402). No account, no API key.",
    payments: c.address ? "enabled" : "not_configured_yet",
    price: { sats: c.price, gets: `${c.calls} calls to any endpoint, valid ${c.days} days` },
    howToPay: [
      "Call an endpoint. You get HTTP 402 with header WWW-Authenticate: L402 macaroon=\"...\", invoice=\"...\".",
      "Pay the Lightning invoice and keep the preimage.",
      "Retry with header Authorization: L402 <macaroon>:<preimage>. Reuse it for the next calls.",
      "Clients that do this automatically: lnget (Lightning Agent Tools), Pi402, Alby/NWC-based agents.",
    ],
    endpoints: ENDPOINTS,
    free: {
      data: "https://sawyer7123.github.io/computertech-data/ (raw JSON feeds, free)",
      mcp: "npx computertech-mcp (free MCP server)",
    },
    site: "https://computertech.co",
  };
}

async function invoice(env, fetchImpl) {
  const c = cfg(env);
  const [user, domain] = c.address.split("@");
  if (!user || !domain) throw new Error("LN_ADDRESS not set");
  const meta = await (await fetchImpl(`https://${domain}/.well-known/lnurlp/${user}`)).json();
  if (meta.tag !== "payRequest" || !meta.callback) throw new Error("lightning address did not return a payRequest");
  const msat = c.price * 1000;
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

async function challenge(env, now, fetchImpl, reason) {
  const c = cfg(env);
  if (!c.address || !env.L402_ROOT_KEY) return json({ error: "payments_not_configured", docs: "/" }, 503);
  let inv;
  try { inv = await invoice(env, fetchImpl); } catch (e) { return json({ error: "invoice_failed", detail: String(e.message || e) }, 502); }
  const until = Math.floor(now / 1000) + c.days * 86400;
  const mac = await mintMacaroon(env.L402_ROOT_KEY, inv.paymentHash, [
    `services=${SERVICE}:0`,
    `${SERVICE}_capabilities=fix,fit,pick`,
    `${SERVICE}_valid_until=${until}`,
  ]);
  return json(
    { error: "payment_required", reason, price: { sats: c.price, gets: `${c.calls} calls, valid ${c.days} days` }, invoice: inv.pr, macaroon: mac, docs: "https://ct-agent.sawyer7123.workers.dev/" },
    402,
    { "www-authenticate": `L402 macaroon="${mac}", invoice="${inv.pr}"` },
  );
}

async function useToken(env, tokenId, now) {
  const row = await env.DB.prepare(
    "INSERT INTO tokens (id, calls, created) VALUES (?1, 1, ?2) ON CONFLICT(id) DO UPDATE SET calls = calls + 1 RETURNING calls",
  ).bind(tokenId, Math.floor(now / 1000)).first();
  return row ? row.calls : 1;
}

async function answer(path, url, fetchImpl) {
  const p = Object.fromEntries(url.searchParams);
  if (path === "/v1/fix") return fixAnswer(p.q, await load("error-fixes", fetchImpl), await load("fix-feedback", fetchImpl).catch(() => null));
  if (path === "/v1/fit") return fitAnswer(p, await load("gpus", fetchImpl), await load("local-models", fetchImpl), await load("measured-speeds", fetchImpl));
  return pickAnswer(p, await load("models", fetchImpl));
}

export async function handle(req, env, { now = Date.now(), fetchImpl = fetch } = {}) {
  const url = new URL(req.url);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...CORS, "access-control-allow-methods": "GET, OPTIONS" } });
  if (req.method !== "GET") return json({ error: "method_not_allowed" }, 405);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  if (path === "/") return json(docs(env), 200, { "cache-control": "public, max-age=300" });
  if (!ENDPOINTS[path]) return json({ error: "not_found", docs: "/" }, 404);

  const auth = req.headers.get("authorization");
  if (!auth) return challenge(env, now, fetchImpl, "no_token");
  const v = await verifyAuthorization(auth, env.L402_ROOT_KEY || "", SERVICE, Math.floor(now / 1000));
  if (!v.ok) return v.reason === "malformed" ? challenge(env, now, fetchImpl, "malformed_token") : json({ error: "invalid_token", reason: v.reason }, 401);
  const used = await useToken(env, v.tokenId, now);
  const left = cfg(env).calls - used;
  if (left < 0) return challenge(env, now, fetchImpl, "token_used_up");
  try {
    return json(await answer(path, url, fetchImpl), 200, { "x-calls-left": String(left) });
  } catch (e) {
    return json({ error: "upstream_data_unavailable", detail: String(e.message || e) }, 502);
  }
}

export default {
  fetch: (req, env) => handle(req, env),
  async scheduled(_e, env) {
    await env.DB.prepare("DELETE FROM tokens WHERE created < ?1").bind(Math.floor(Date.now() / 1000) - 120 * 86400).run();
  },
};
