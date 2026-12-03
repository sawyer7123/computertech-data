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
