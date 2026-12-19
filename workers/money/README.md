# ComputerTech affiliate money

A Cloudflare Worker and D1 database for affiliate clicks, commissions,
CAD conversion and daily link checks. WordPress keeps control of redirects.

## Setup

1. Use Node 22.13+ or Node 24. From `workers/money`, run:

   ```sh
   npm install
   npm test
   npx wrangler login
   npx wrangler d1 create ct-money
   ```

2. Copy the returned database UUID into `wrangler.toml`, replacing the
   database ID marker. Create the tables and deploy:

   ```sh
   npx wrangler d1 execute ct-money --remote --file=schema.sql
   npm run deploy
   ```

3. Generate three independent random secrets in a password manager.
   Enter each at the interactive prompt:

   ```sh
   npx wrangler secret put CLICK_KEY
   npx wrangler secret put DASH_TOKEN
   npx wrangler secret put ADMIN_TOKEN
   ```

   CLICK_KEY is for WordPress. DASH_TOKEN reads summaries and exports.
   ADMIN_TOKEN writes commissions. Missing credentials fail closed.

4. Add collector secrets as accounts become available using
   `npx wrangler secret put NAME`.

   | Network | Secret names |
   | --- | --- |
   | Awin | AWIN_TOKEN, AWIN_PUBLISHER_ID |
   | Impact | IMPACT_SID, IMPACT_TOKEN |
   | PartnerStack | PARTNERSTACK_KEY |
   | FirstPromoter | FIRSTPROMOTER_KEYS |

   FIRSTPROMOTER_KEYS is a JSON object mapping registry slugs to affiliate
   keys. AWIN_ADVERTISERS is an optional JSON object mapping advertiser ID
   strings to registry brand names. Store both with Wrangler secrets.

5. In private `wp-config.php`, define CT_MONEY_URL as the deployed HTTPS
   workers.dev origin and CT_MONEY_KEY as CLICK_KEY. Copy `wp/ct-money.php`
   into `wp-content/mu-plugins/`. Create that directory if necessary.
   No DNS changes are required.

6. Open a live `/go/` link from a review page and confirm the click appears
   in the authenticated summary. The cron runs daily at 11:23 UTC.

## API

Use the deployed origin in MONEY_URL and keep tokens in private environment
variables. Never commit credentials, revenue, CSV exports or local databases.

```sh
curl -fsS "$MONEY_URL/admin/summary" -H "Authorization: Bearer $DASH_TOKEN"
curl -fsS "$MONEY_URL/admin/export.csv" -H "Authorization: Bearer $DASH_TOKEN" -o "$HOME/ct-money.csv"
curl -fsS "$MONEY_URL/admin/earning" -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H 'Content-Type: application/json' --data-binary @"$HOME/ct-earnings.json"
```

The earnings body accepts one object or up to 200 objects. Use network,
program, external_id, ts (Unix seconds), amount (major units), currency
(uppercase ISO code) and status (pending, approved, paid or reversed).
Optional fields are page, source (manual, email or api) and note.

Use the same network and external ID for every update to an event.
FirstPromoter IDs use `program-slug:commission-id`. Match API identifiers
when entering email commissions to prevent double counting.

The public registry is available at GET /v1/links. The click endpoint
accepts POST /v1/click with x-ct-key and a maximum 1 KB request body.

## Accounting and operations

- Event dates determine earnings periods. Month and year boundaries use
  Edmonton time. FX uses the UTC event day and the latest available Bank
  of Canada observation through that day.
- Totals include pending, approved and paid commissions. Reversed rows are
  retained for exports and excluded from totals. Paid and pending are
  all-time status totals. Record a reversal by updating its original row.
- Missing FX leaves CAD null. Those rows are excluded from CAD sums and
  flagged in the summary until conversion succeeds. Each fill processes
  up to ten distinct currency/day pairs.
- Collectors refresh the last 30 days. Reconcile older status changes
  through email or manual imports. Rewardful and direct programs use
  email/manual ingestion until an affiliate API is available.
- Page attribution uses the same normalized 60-character tag as WordPress.
  Similar paths can share a tag. Programs without sub-ID support retain
  click counts but cannot automatically attribute sales to pages.
- Clicks expire after 400 days. Earnings persist. The latest 200 run
  records remain available. Link checks are best-effort destination checks.
- Designed for small volumes on Cloudflare Free. Monitor D1 reads/writes,
  Worker subrequests and CPU as pagination, FX volume and link counts grow.
  Free-tier limits can interrupt a run. Repeated imports are idempotent.

## Adding a program

Append one object to `links.json` following an existing entry and deploy.
Use the ThirstyAffiliates slug, real destination and verified sub-ID parameter.
Keep the parameter null when unsupported. Set status to live once ready.
WordPress caches the registry for 12 hours. Delete the `ct_money_links_v1`
transient to refresh immediately. Configure account secrets independently.

## Dashboard

Open `dashboard/index.html#demo` for synthetic sample data. The file makes
no API requests. A trusted private host must obtain the authenticated
summary server-side and call `window.renderDashboard(data)`. Keep tokens
out of browser code. Set `data-theme="light"` on html for the light theme.

Remove the mu-plugin file to roll back WordPress integration.
