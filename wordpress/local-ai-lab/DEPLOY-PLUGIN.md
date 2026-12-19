# Deploy ct-ai-lab.php (Local AI Lab auto pages)

## Install
1. Upload `ct-ai-lab.php` to `wp-content/mu-plugins/ct-ai-lab.php` (a single file, so no loader is needed). Must-use plugins load automatically and cannot be switched off from wp-admin.
2. One-time step: nothing is required. On the first request the plugin flushes rewrite rules once and records `ctlab_rewrite_version`. If the URLs 404 anyway, go to **Settings > Permalinks** and click **Save** once.
3. Optional: upload any 1200x630 PNG to `wp-content/uploads/ct-ai-lab-og-default.png`. It is only used if PHP GD is missing (or define `CTLAB_OG_FALLBACK` in wp-config.php).
4. Optional sharper OG fonts: put `Anton-Regular.ttf`, `SchibstedGrotesk-Bold.ttf` and `IBMPlexMono-Medium.ttf` in `wp-content/uploads/ct-ai-lab/fonts/`. Otherwise it uses DejaVu/Liberation if the server has them, else GD's built-in bitmap font scaled up.

## What it serves
- `/local-ai-lab/gpu/<slug>/` and `/local-ai-lab/model/<slug>/`: rendered inside Astra (get_header/get_footer). A page exists only with >= 5 trimmed samples; otherwise a real 404 with the theme's 404 template. The `/local-ai-lab/` WordPress page itself is untouched (only sub-paths are matched).
- `/local-ai-lab/og/<gpu|model>/<slug>.png`: GD image, cached in `wp-content/uploads/ct-ai-lab/og/`, rebuilt when the data hash changes.
- `/local-ai-lab/pages.json`: `{updated, minSamples, count, pages:[{type,slug,name,url,samples}]}` for the hub tool.
- `/local-ai-lab-sitemap.xml`: plugin-served sitemap. It is added to Rank Math's `/sitemap_index.xml` through the `rank_math/sitemap/index` filter (simplest robust option: no Rank Math provider class needed).

## Data and side effects
- Fetches `ct-crowd.../v1/export` (fallback: jsDelivr `measured-speeds.json`) and jsDelivr `gpus.json`. Transient 6 h; last good copy kept in options `ctlab_lastgood_export` / `ctlab_lastgood_gpus`, so pages survive a failed fetch (failed fetch retries after 30 min).
- An hourly WP-Cron event `ctlab_cron_refresh` refreshes when the transient has expired.
- On new data: newly qualifying URLs plus the hub are sent with `ct_indexnow_submit()` (known list in option `ctlab_known_urls`); WP Super Cache entries for the affected URLs are purged (`wpsc_delete_url_cache`, or `prune_super_cache`, or a full `wp_cache_clear_cache()` only when pages appear or vanish on old WPSC versions).
- On these pages Rank Math's title, description, canonical and robots are replaced via its `rank_math/frontend/*` filters, its OG/Twitter output and JSON-LD are removed, and the plugin prints its own OG, Twitter (summary_large_image), Dataset and BreadcrumbList JSON-LD.

## Verify
1. `curl -sI https://computertech.co/local-ai-lab/` -> 200 (hub still works).
2. `curl -s https://computertech.co/local-ai-lab/pages.json` -> list of qualifying pages.
3. Open one listed URL: 200, dark `.ctlab` block, view source shows one `<title>`, one canonical, `og:image` pointing at `/local-ai-lab/og/...png`.
4. `curl -sI https://computertech.co/local-ai-lab/gpu/not-a-card/` -> 404.
5. Open the og:image URL -> 1200x630 PNG.
6. `https://computertech.co/sitemap_index.xml` lists `local-ai-lab-sitemap.xml`, which lists the pages.
7. Test with the Rich Results Test / Facebook Sharing Debugger on one GPU page.
8. To force a refresh: `wp transient delete ctlab_export` (WP-CLI) and reload a page.

## Undo
1. Delete `wp-content/mu-plugins/ct-ai-lab.php`.
2. Settings > Permalinks > Save (drops the rewrite rules).
3. Optional cleanup: `wp option delete ctlab_lastgood_export ctlab_lastgood_gpus ctlab_known_urls ctlab_data_hash ctlab_data_changed ctlab_rewrite_version`, `wp transient delete ctlab_export ctlab_gpus`, `wp cron event unschedule ctlab_cron_refresh`, remove `wp-content/uploads/ct-ai-lab/`, then clear WP Super Cache.
