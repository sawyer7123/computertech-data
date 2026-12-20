# computertech-crowd (free Cloudflare Worker + D1)

Receives anonymous benchmark results and "did this fix work?" votes. Free tier is far above what this needs (100k writes/day).

## What it stores
- `bench`: GPU name (from the public list), speed, OS family, browser family, WebGPU vendor/architecture.
- `fixfb`: error id, worked yes/no, OS family, GPU family, optional step, source (web or agent).
- Never stored: IP address, user agent, cookies, accounts. A salted hash of the IP is kept in `seen` for at most 2 days to rate-limit (30 writes/hour) and stop duplicate votes (same card or error once per day).

## Checks
Local AI Lab tests (Llama 3.2 1B/3B, Llama 3.1 8B) need a run nonce from `GET /v1/nonce?model=<id>`: HMAC-signed, bound to the model, single use, at most 3 h old and older than the run itself, and the reported tok/s must match tokens / decode time. The legacy SmolLM2 checker test works without one.
Allow-listed GPU names, models, error ids and origins; speed must be 0.5 to 800 tok/s; once a card has 5+ results, a new one over 5x or under 1/8 of the median is rejected; aggregation trims outliers (modified z-score 3.5).

## Deploy (about 5 minutes, free)
1. Create a free account at https://dash.cloudflare.com/sign-up (no card needed).
2. In this folder: `npm install`, then `npx wrangler login`.
3. `npx wrangler d1 create ct-crowd`, then paste the printed `database_id` into `wrangler.toml`.
4. `npx wrangler d1 execute ct-crowd --remote --file=schema.sql`
5. `npx wrangler secret put SALT` and type any long random string.
6. `npx wrangler deploy`. Note the URL it prints (https://ct-crowd.<you>.workers.dev).
7. GitHub: repo Settings > Secrets and variables > Actions > Variables > new `CROWD_API_URL` = that URL. Also put it in `data/crowd.json` as `{"api": "<url>"}` so agents can report fixes.
8. In the two site pages set `const CT_API="<url>"`.

## Upgrading the live Worker (Dec 2026 Local AI Lab)
`npx wrangler d1 execute ct-crowd --remote --file=migrations-2026-12-17-lab.sql` once, then `npx wrangler deploy`.

## Develop
`npm test` runs the Worker against an in-memory SQLite. `npm run gen` regenerates the allow-lists after adding GPUs or errors (`data/gpus.json`, `data/error-fixes.json`).
