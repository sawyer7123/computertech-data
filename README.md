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
