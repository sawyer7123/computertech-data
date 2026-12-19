# computertech-data

Public data feeds for the free tools on [computertech.co](https://computertech.co/).

## AI model leaderboard ("Which AI is smartest for the money?")

- `data/models.json`: chat models (scores, API prices, context, release dates, use tags), image/video/voice models (`media`), and a news log.
- Live pages load it from jsDelivr: `https://cdn.jsdelivr.net/gh/sawyer7123/computertech-data@main/data/models.json` (free, cached up to ~12 hours).
- `refresh_models.py` runs daily at 09:00 UTC via `.github/workflows/refresh-models.yml` (GitHub Actions, no keys). It:
  - matches each model to the public OpenRouter catalogue (fills the `openrouter` slug when the name matches exactly once; otherwise set the slug by hand),
  - updates prices and context, and logs price moves over 5% into `news`,
  - writes brand-new models from major labs to `data/candidates.json` for a human to approve.
- Benchmark scores, notes, use tags and the media lists are curated by hand (weekly) and never overwritten by the script.

Run it by hand: Actions → Refresh Models → Run workflow.

## Packages and agent access (by computertech.co)

- `data/directory.json` + `directory-health.json`: directory of AI APIs and MCP servers; `scripts/check_directory.py` health-checks it daily via `.github/workflows/check-directory.yml`.
- `data/gpus.json`, `data/local-models.json`: 100+ GPUs and local AI model VRAM needs (powers the "Can my PC run it?" checker).
- `packages/data` (`computertech-ai-data`): the JSON plus helper functions.
- `packages/mcp-server` (`computertech-mcp`): MCP server so AI assistants can query pricing, leaderboard and GPU data. `npx -y computertech-mcp`
- `packages/can-i-run-it` (`can-i-run-it`): CLI, `npx can-i-run-it gpu "RTX 3060"`.
- `site/llms.txt` and `site/api/`: published to GitHub Pages by `.github/workflows/pages.yml`; copy `llms.txt` to the root of computertech.co too.
- Publishing steps for beginners: `docs/PUBLISHING-FOR-BEGINNERS.md`.
- After editing anything in `data/`, run `node scripts/sync-data.mjs` (CI does this for the site copy).

## Crowdsourced data: measured GPU speeds and verified fixes

Two datasets that only exist because people (and agents) report back from real machines:

- `data/measured-speeds.json`: real tokens/sec from the in-browser "Benchmark my GPU" on the [checker](https://computertech.co/tools/can-my-pc-run-it/) (WebGPU, small fixed model, per GPU and OS, outliers rejected).
- `data/fix-feedback.json`: "did this fix work?" votes from the [error fixer](https://computertech.co/tools/error-code-fixer/) and from agents, as success rates per error, OS and GPU family. The fixes themselves are in `data/error-fixes.json`.
- Writes go to a free Cloudflare Worker + D1 database (`workers/crowd`, see its README). Only coarse, anonymous fields are stored; no IP, account or device ID. `scripts/crowd-export.mjs` publishes aggregates daily via `.github/workflows/crowd-export.yml` (needs repo variable `CROWD_API_URL`).
- MCP tools: `measured_speed`, `fix_success_rate`, `report_fix_result`.

## Paid agent API (Lightning, L402)

`workers/agent` (`ct-agent`): computed answers for AI agents (error fix lookup, which local models fit a GPU, best model for a task and budget), paid per token in sats over Lightning with L402. No accounts or keys. See `workers/agent/README.md`. The raw data and the MCP server stay free.
