# First-to-publish run: playbook

Runs Monday and Thursday around 5:45 AM Mountain, in the project thread "Automate first-to-publish content pipeline".
Plan (approved by Sawyer Dec 5 2026): https://claude.ai/artifact/TToyaShVhHkJ9BTaxVs8zv
Goal: find things people are asking for that don't exist yet (tools, answers, fixes), make the best 2-3, and let Sawyer approve. Nothing publishes without his OK.

## 1. Gather (scripts do the heavy lifting; read only the top of each list)
1. `data/opportunities.json` on main (daily scan, 4:30 AM MT): take items with status "new", top 25 by score, skip kind "discussion".
2. Laptop signals, if present: `C:\Users\sawye\clawd\signals\latest.json` (X burner + Reddit + autocomplete, written by the laptop task Mon/Thu 5:00 AM MT). Read it with device_stage_files; skip if missing or older than 2 days.
3. Cloud X and Reddit lane (always, ~6 searches total, standard mode):
   - WebSearch with allowed_domains ["x.com","twitter.com"]: `"is there a tool" AI`, `"I wish there was" AI app`, `"how do I fix" ollama OR cuda OR comfyui`.
   - WebSearch with allowed_domains ["reddit.com"]: `"is there a tool" OR "is there an app" AI this week`, `"error" ollama OR llama.cpp OR comfyui`, `new model "can I run" VRAM`.
   - Never send x.com links to WebFetch. Tag every X item: claim / rumour / reported / confirmed.

## 2. Pick 3 candidates
Keep an item only if all are true:
- Kind is request, error, launch with a hardware angle, pricing, or how-to question (no news, opinion, drama).
- The same need shows up in 2+ independent places (two posts, an issue plus a thread, etc.).
- Low competition: one WebSearch of the exact wording finds no good, specific answer page in the top results (forums and issue threads don't count as competition).
- We can add something unique: tested steps, our tool's output, or our own data.
Prefer, in order: an addition to an existing page (error fixer entry, /errors/ guide section, leaderboard/checker entry) > data refresh > new page (max 1 new URL a week, 4 a month).

## 3. Build with Sonnet
For each pick, spawn an Agent with model "sonnet" and give it: the signal links, the target page URL (or "new page"), and these rules:
- Self-contained title; the answer in the first two sentences; plain HTML that reads without JavaScript; visible "Updated <date>" and author "Sawyer, computertech.co".
- Every claim backed by a primary source link (issue thread, release notes, vendor page). No filler, no invented numbers.
- Small tools: one self-contained HTML file, runs in the browser, $0 to run, matches tokens in /mnt/project-files/design-references/.
- Error-fixer entries: same JSON shape as data/error-fixes.json.
Then Claude checks each draft against its sources and the 6-question quality gate in the plan, and fixes or drops it.
Save drafts to `/mnt/project-files/first-to-publish/<YYYY-MM-DD>/` (one file per pick + `shortlist.md`).

## 4. Shortlist to Sawyer
Post in the thread: for each pick, one line on the need (with 2 signal links), where it goes (existing page or new URL), and the draft attached. Ask: "Reply like 'publish 1 and 3'." Mark the used items' status in data/opportunities.json to "shortlisted" (commit to main), and "skipped" for reviewed rejects so they don't come back.

## 5. Publish (only after Sawyer's reply in the thread)
Through the laptop (C:\Users\sawye\clawd, scripts/ct_api.py, WP App Password). Remote Control needs Sawyer's typed OK in the RC thread. Update existing pages in place where possible, then ping IndexNow. Back up any page before changing it.

## 6. Check-ins
Each run also lists pieces published 7 and 30 days ago with their Bing/GSC impressions if available; at 30 days with zero impressions, suggest merging or updating. Review the whole routine Jan 4 2027.

## Budget
Cloud searches ~6 per run; Sonnet drafts 2-3 per run; max 3 pieces a week. If any run would need more, ask Sawyer first.
