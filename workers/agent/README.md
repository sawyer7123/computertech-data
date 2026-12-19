# ct-agent: paid answers for AI agents over Lightning (L402)

A free Cloudflare Worker that sells three computed answers to AI agents, paid in sats with [L402](https://github.com/lightning/blips/blob/master/blip-0026.md). No accounts, no API keys, no card fees. Payments go straight to a Lightning address.

| Endpoint | Answer |
|---|---|
| `GET /v1/fix?q=<error text>` | Best-matching fix from 269 verified errors, with commands and reported success rates |
| `GET /v1/fit?gpu=RTX 3060&ram=32` (or `vram=12`) | Local models that fit, estimated tokens/sec, real browser benchmarks |
| `GET /v1/pick?task=coding&max_price_out=15` | Best and best-value hosted model for a task and budget |
| `GET /` | Free docs and price (JSON) |

Price: `PRICE_SATS` (21) buys a token good for `CALLS_PER_TOKEN` (50) calls over `TOKEN_DAYS` (30) days.

## How payment works

1. No `Authorization` header: HTTP 402 with `WWW-Authenticate: L402 macaroon="…", invoice="…"`. The invoice is fetched from the Lightning address over LNURL-pay, so the Worker holds no wallet keys.
2. The agent pays and retries with `Authorization: L402 <macaroon>:<preimage>` (`LSAT` also accepted).
3. The Worker checks the macaroon signature (Aperture-compatible v2 macaroon, identifier = version | payment hash | token id), checks `sha256(preimage) == payment hash`, and counts calls per token in D1.

Clients that do this automatically: `lnget` (Lightning Agent Tools), Pi402, NWC/Alby agent wallets.

## Deploy (laptop, wrangler already logged in)

```
cd workers/agent
npx wrangler d1 create ct-agent            # paste database_id into wrangler.toml
npx wrangler d1 execute ct-agent --remote --file schema.sql
npx wrangler secret put L402_ROOT_KEY      # any long random string; keep it secret
# set LN_ADDRESS in wrangler.toml [vars] (e.g. name@wallet.com)
npx wrangler deploy
```

Without `LN_ADDRESS` the paid endpoints answer 503 `payments_not_configured`; docs stay up. Rotating `L402_ROOT_KEY` invalidates every sold token, so don't.

Tests: `npm test` (BOLT11 spec vector, macaroon mint/verify, full 402 → pay → answer flow with a mocked wallet). Macaroons were also checked against the `pymacaroons` reference library.
