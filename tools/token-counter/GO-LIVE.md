# AI Token Counter and Cost Checker: go-live (laptop Remote Control)

Target URL: https://computertech.co/tools/token-counter/ (canonical already set). One new URL.
Sawyer, Dec 20: building and adding tools to the site needs no ask (keep publishing light for Google).

1. Back up first: `C:\Users\sawye\ctwork\backup\2026-12-20-token-counter\` (list of uploads, page id once made).
2. Upload `vendor/*.js` to `/var/www/wordpress/wp-content/uploads/ct-tools/token-counter/` on the droplet (SFTP via ctwork/ssh1.py), chown www-data. Only o200k.js loads on page open.
3. Create the WP page (slug `token-counter`, parent = the /tools/ page) the same way as the other /tools/ pages (ct_tool_page.py pattern): page body = the `<div class="ctt">…</div>` block + the `<style>` + the final `<script>`; JSON-LD in the head (or Rank Math schema off for this page so FAQ isn't doubled). Before the script add:
   `<script>window.CT_TOKEN_VENDOR="/wp-content/uploads/ct-tools/token-counter/";</script>`
   Prices load live from jsDelivr (models.json) and price history from data/history/models-changes.json; a snapshot is built in as fallback.
4. Rank Math title/description from the page's <title>/<meta description>. Add a card to the /tools/ hub, a link from /tools/ai-cost-calculator/ and the leaderboard page, a line in llms.txt. IndexNow ping for the new URL.
5. Check on phone and desktop: page loads, counting works, "Model you use now" shows a savings line, no console errors. Report the URL and the undo steps.
Undo: trash the page, delete the uploads folder, revert hub/link edits from the backup.
