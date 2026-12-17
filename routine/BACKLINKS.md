# Backlink routine: playbook

Plan (Dec 17 2026): https://claude.ai/artifact/BqvbkCdA4TrUG4ntJhGnne
Goal: earn real links to computertech.co tools, guides and reviews. No bought links, PBNs,
mass directory blasts or auto-posting. Link swaps max 1-2 a month, brand domains only.

## Monday: find (about 20 minutes of agent time)
1. Read `data/link-prospects.json` on main (written by the weekly Action, Monday 4 AM MT).
   Look at `watch` first: any swap partner whose status is not "live, dofollow" goes on the
   Thursday follow-up list. Note new `hn_mentions`.
2. Find 20-40 new seed pages with WebSearch (standard mode, ~8 searches). Rotate through:
   - "best AI presentation tools" / "Tome alternatives" / "AI tools list" pages that still name Tome
   - "best local LLM tools", "run LLM locally guide", "GPU for AI" roundups (Local AI Lab, checker)
   - "resources" / "useful links" pages for local AI, Ollama, WebGPU, AI for students
   - error pages: "CUDA out of memory" / "ollama connection refused" roundups and course pages (error guides)
   - `"computertech.co"` and `"ComputerTech" AI review` for unlinked mentions
   Skip: forums, Reddit, YouTube, Medium tag pages, sites selling guest posts, content farms.
3. Send them to the scanner (it fetches pages from GitHub's servers, which can reach any site):
   ```
   gh api -X POST repos/sawyer7123/computertech-data/actions/workflows/scan-link-prospects.yml/dispatches \
     -f ref=main -f 'inputs[seeds]=<one URL per line, "# note" optional>' -f 'inputs[skip_awesome]=true'
   ```
   Wait about 5 minutes (end the turn and schedule a check, don't sleep), then read the new
   `data/link-prospects.json`.
4. Pick the Thursday batch: top 10 pages by `score` that are not in the contacted log
   (`/mnt/project-files/backlinks/contacted.json`), plus up to 2 awesome-lists with
   `already_lists_us: false` and `has_contributing: true`. Save the batch to
   `/mnt/project-files/backlinks/<YYYY-MM-DD>-batch.json`.

## Thursday: pitch
Order of pitch types (best conversion first):
1. **Dead link**: "Your list links to <dead tool> (<reason>). Our <replacement> covers what replaced it."
2. **Unlinked mention**: "Thanks for mentioning ComputerTech. Would you link the name to <page>?"
3. **Resource fit**: one specific reason our free tool or guide helps their readers. One link, no attachments.
4. **Badge** (vendors we reviewed or ranked): "You're featured / ranked. Badge if you want it:
   https://sawyer7123.github.io/computertech-data/badges/" (prefill their review URL in the text).
Rules: under 120 words, one ask, written to the person, no flattery templates. Signature has
name, site, contact@computertech.co, the mailing address (CASL) and "Reply 'no thanks' and I won't
email again." One follow-up after 7 days, never a second. Never re-contact anyone in contacted.json.
Send from contact@ with the laptop script `C:\Users\sawye\clawd\scripts\ct_mail.py`.
**Until a mailing address is saved in project memory, cold pitches are drafts only** (CASL).
Awesome-list PRs go out from Sawyer's GitHub on the laptop (Remote Control) once he says yes.
Log every send in contacted.json: domain, url, type, date, follow_up_date, outcome.

## When a link goes live
Add the exact linking page to `data/link-watch.txt` (by PR) so the scanner tracks it weekly.
Report new, lost and pending links in the Monday summary to Sawyer.
