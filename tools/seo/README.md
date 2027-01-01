# Free SEO toolkit

Keyword research, rank tracking and backlink checks at $0. One Python file, no paid APIs.

| Command | What it does | Source |
|---|---|---|
| `check` | Shows which sources are connected | all |
| `keywords "phrase" ... [--ideas]` | Demand, trend, related phrases, our own position | Bing API, Search Console, Keyword Planner ranges, Google autocomplete |
| `rankings` | Our queries and how they moved since the last snapshot | Search Console, Bing |
| `gaps` | Queries at positions 4 to 20, the cheapest wins | Search Console, Bing |
| `links` | Who links to us, new and lost domains | Bing |

Bing demand is measured **Bing** impressions, not Google volume. An empty answer means "no data", never zero.
Bing often returns an empty backlink list, and its related phrases drift off topic for rare phrases.
There are no difficulty scores and no competitor data: no free source provides them.

## Setup
Put a `config.json` next to the script. It holds **file paths only**, never keys:

    {"CT_BING_KEY_FILE": "...", "CT_GSC_KEY_FILE": "...", "CT_GSC_PROPERTY": "https://example.com/", "CT_PLANNER_FILE": "..."}

- Bing key: Bing Webmaster Tools > Settings > API access.
- Search Console: a service account with access to the property (needs `google-auth` and `requests`).
- `CT_SEO_SITE` changes the site. Snapshots go to `history/` next to the script.

Tests: `python3 test_ct_seo.py`
