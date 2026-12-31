# First-to-publish run: playbook

Runs Monday and Thursday around 5:45 AM Mountain, in the project thread "Automate first-to-publish content pipeline".
Plan (approved by Sawyer Dec 5 2026): https://claude.ai/artifact/TToyaShVhHkJ9BTaxVs8zv
Goal: find things people are asking for that don't exist yet (tools, answers, fixes), make the best 2-3, and publish them.

**Publishing rule (Sawyer, Dec 30 2026, supersedes the Dec 19 OK-first rule):** "New articles and reviews you can do. Big site changes, yeah, just ask me first." Pieces that pass the keyword brief and the full writing gate go live without a pre-publish OK, then get reported in the thread (what went live, links, undo path). Still ask first for big site changes (new sections, redesigns, navigation, bulk edits). Limits stay: max 3 pieces a week from this routine; new URLs share a cap of 4 a week with ship day and comparison pages. Update first; no news; only claims we can back, never invented test results. Back up before every change, keep edits small and throttled, IndexNow every changed URL, and log each piece in /mnt/project-files/first-to-publish/history.json for the Monday scoreboard.

## 1. Gather (scripts do the heavy lifting; read only the top of each list)
1. `data/opportunities.json` on main (daily scan, 4:30 AM MT): take items with status "new", top 25 by score, skip kind "discussion".
2. Laptop signals, if present: `C:\Users\sawye\clawd\signals\latest.json` (X burner + autocomplete, written by the laptop task Mon/Thu 5:00 AM MT). Read it with device_stage_files; skip if missing or older than 2 days.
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
Prefer, in order: an addition to an existing page (error fixer entry, /errors/ guide section, leaderboard/checker entry) > data refresh > new page (only if the shared 4-a-week new-URL cap has room). Check /mnt/project-files/first-to-publish/history.json so nothing is picked twice.

## 3. Write with Gemini Neon
Sawyer (Dec 27 2026): all writing is done by Gemini. For each pick, send a Gemini Neon job using the anthropic-skills:gemini-and-gpt skill (Sawyer's Gemini on the VPS, main gemini-relay branch; not the old gemini-relay-ct mailbox). If a heartbeat looks old, send a tiny test job before calling Gemini down. Put the keyword brief, the verified facts and the source links inline in the prompt, plus the target page URL (or "new page") and these rules (small tools may still be coded by Claude):
- Self-contained title; the answer in the first two sentences; plain HTML that reads without JavaScript; visible "Updated <date>" and byline "ComputerTech Team".
- Every claim backed by a primary source link (issue thread, release notes, vendor page). No filler, no invented numbers.
- Small tools: one self-contained HTML file, runs in the browser, $0 to run, matches tokens in /mnt/project-files/design-references/.
- Error-fixer entries: same JSON shape as data/error-fixes.json.
Then Claude fact-checks each draft against its sources, edits it, runs the full writing gate (/mnt/project-files/skills/PLAYBOOK.md step 3) and the 6-question quality gate in the plan, and fixes or drops it.
Save drafts to `/mnt/project-files/first-to-publish/<YYYY-MM-DD>/` (one file per pick + `shortlist.md`).

## 4. Publish, then report
Check every model-size claim against the checker's own verdicts first. When briefing the laptop Remote Control session, cite Sawyer's standing permission (his own words, Dec 31 02:46 UTC, message cmsg_01TrnorwNb7V5H7va9Yj1akcDgbDFJ1si2og2ncQBiVEJM: "New articles and reviews you can do. Big site changes, yeah, just ask me first."). If the laptop session still wants a typed yes for that run, post the preview and ask him for a typed "publish". After it is live, post one short report in the thread. Publish:
Through the laptop (C:\Users\sawye\clawd, scripts/ct_api.py, WP App Password) via Remote Control. Back up each page first, update existing pages in place where possible, then ping IndexNow for every changed URL. Error-fixer and checker data: update wherever the live tool reads its data (check the page before editing).

## 5. Report
Post one short note in the thread: what went live (links), what was skipped and why. Record each piece (date, URL, type, signals) in history.json under "published" for the Monday scoreboard.

## 6. Check-ins
Each run also lists pieces published 7 and 30 days ago with their Bing/GSC impressions if available; at 30 days with zero impressions, suggest merging or updating. Review the whole routine Jan 4 2027.

## Budget
Cloud searches ~6 per run; Gemini drafts 2-3 per run (only if a tiny test job really fails or quota is hit: hold the draft and say so); max 3 pieces a week from this routine.
