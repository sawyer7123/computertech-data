# ct-agent: the computertech.co agent API (free to start, pay with Lightning or USDC)

A free Cloudflare Worker that answers AI agents from computertech.co's own data. Every client gets free calls each day with no key. After that, one payment buys a bundle of calls, by Lightning (L402 or MPP) or USDC on Base (x402). No accounts, no card fees, no wallet keys on the server.

| Endpoint | Answer |
|---|---|
| `GET /v1/models` | AI model price and capability ledger (filters: `lab`, `open`, `reasoning`, `max_price_in`, `max_price_out`, `min_context`, `sort=quality|price|context|newest`) |
| `GET /v1/compare?in=12000&out=800&calls=1000` | Cost of a call (or N calls) on every model, cheapest first |
| `GET /v1/pick?task=coding&max_price_out=15` | Best and best-value hosted model for a task and budget |
| `GET /v1/lifecycle?model=gpt-4` | Deprecations, shutdown dates, replacements |
| `GET /v1/status?id=anthropic` | Reachability, latency and uptime of AI and developer APIs |
| `GET /v1/trust?q=github` | Trust grade for an MCP server before installing it |
| `GET /v1/fit?gpu=RTX 3060&ram=32` | Local models that fit a GPU, estimated tokens/sec, real browser benchmarks |
| `GET /v1/fix?q=<error text>` | Verified fix for an error message |
| `GET /v1/buy` | Buy a prepaid key without making a data call |
| `GET /`, `/openapi.json`, `/llms.txt`, `/.well-known/x402` | Free docs and discovery files |

## Pricing (all in `wrangler.toml [vars]`)

- `FREE_CALLS_PER_DAY` (25): per client per day, counted on a keyed, daily-rotating IP hash (no raw IPs stored). Writes stop once the allowance is used, so floods cost reads only.
- One payment = `BUNDLE_CALLS` (1000) calls for `TOKEN_DAYS` (365): `BUNDLE_SATS` (1000) or `BUNDLE_USD_CENTS` (100).

## How payment works

When the free calls run out, one HTTP 402 offers every rail that is switched on:

1. **L402 Lightning** (`LN_ADDRESS` set): `WWW-Authenticate: L402 macaroon="…", invoice="…"`. Pay, retry with `Authorization: L402 <macaroon>:<preimage>`, reuse for the bundle. Clients: `lnget`, Alby, NWC agents.
2. **MPP Lightning** (same invoice): a second `WWW-Authenticate: Payment id=…, method="lightning", intent="charge"` challenge, HMAC-bound and stateless. Answer with `Authorization: Payment <base64url credential with the preimage>`. The response carries `Payment-Receipt` and `X-CT-Key`.
3. **x402 USDC on Base** (`X402_PAY_TO` set): `PAYMENT-REQUIRED` header (x402 v2, `exact`, `eip155:8453`). Retry with `PAYMENT-SIGNATURE`; the Worker verifies and settles through `X402_FACILITATOR` (PayAI by default, no signup), then returns `PAYMENT-RESPONSE` and `X-CT-Key`.
4. **Prepaid key**: `Authorization: Bearer ctk_…` spends one call per request.

One invoice serves L402 and MPP, but a payment can only be redeemed once: every payment hash or transaction hash goes into the `payments` table first. Each row also stores the Canadian-dollar value at receipt (mempool.space price) and the buyer's country, for CRA records.

## Deploy (laptop, wrangler already logged in)

```
cd workers/agent
npx wrangler d1 execute ct-agent --remote --file schema.sql   # adds the new tables; existing data stays
npx wrangler secret put L402_ROOT_KEY      # only if not set already; never rotate it
# set LN_ADDRESS and/or X402_PAY_TO in wrangler.toml [vars]
npx wrangler deploy
```

With neither rail set, the free calls still work and the paid step answers 429 with a "coming soon" note.

Tests: `npm test` (BOLT11 spec vector, macaroons, free tier, L402, MPP, x402 with a mocked facilitator, replay protection, CAD logging) against a real SQLite database standing in for D1.

## Remote MCP server

`POST /mcp` speaks MCP over streamable HTTP (stateless, JSON responses; protocol 2025-06-18 and 2025-11-25; browser Origins limited to computertech.co).
Nine read-only tools: `compare_token_costs`, `recommend_ai_model`, `list_models`, `model_price_history`,
`check_model_deprecation`, `check_api_status`, `mcp_trust_check`, `local_gpu_fit`, `find_error_fix`.
`initialize` and `tools/list` are free. Each `tools/call` uses the same allowance as a REST call:
free calls first, then a prepaid key sent as `Authorization: Bearer ctk_...` on the MCP connection.
When the allowance runs out the tool returns `isError` with buy instructions and the full payment offer
in `structuredContent`. Listed as a remote in `packages/mcp-server/server.json` (version 0.2.0).

Connect from Claude Code: `claude mcp add --transport http computertech https://ct-agent.sawyer7123.workers.dev/mcp`
