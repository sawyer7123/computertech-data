#!/usr/bin/env python3
"""Weekly link-prospect scanner for computertech.co.

Finds places that could reasonably link to computertech.co and checks them
from GitHub Actions (which can reach any site). Writes a ranked list to
data/link-prospects.json. Nothing is sent from here: the Thursday outreach
routine reads the list, writes pitches and keeps its own do-not-recontact log.

Sources (all free, standard library only, each one optional):
  1. GitHub awesome-lists that fit our tools (GitHub search API).
  2. Mentions of computertech.co on Hacker News (Algolia API), for the tracker.
  3. Seed pages: "best AI tools" listicles and resource pages that the cloud
     routine found with web search, passed in with --seeds or the
     LINK_SEEDS env var (one URL per line, optional "  # note" after it).
     Each page is fetched and checked for:
       - whether it already links to computertech.co,
       - a ComputerTech mention without a link (unlinked mention),
       - outbound links to dead tools/sites (broken-link pitches),
       - a contact route (mailto, contact/about/write-for-us page),
       - which of our pages fits it best (from our sitemap).
"""
import argparse
import base64
import html
import json
import os
import re
import socket
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
OUT = os.path.join(DATA, "link-prospects.json")
STATE = os.path.join(DATA, "link-prospects-state.json")
SITE = "https://computertech.co"
OUR_HOSTS = {"computertech.co", "www.computertech.co"}
UA = "Mozilla/5.0 (compatible; computertech-link-checker/1.0; +https://computertech.co)"
NOW = datetime.now(timezone.utc)
TIMEOUT = 15

# Tools we know are gone, and the page of ours that replaces them in a pitch.
KNOWN_DEAD = {
    "tome.app": {"note": "Tome shut down its presentation app",
                 "replacement": "/best-ai-presentation-tools/"},
}
# Big platforms: never probed as "dead", never treated as the page's own outbound tools.
SKIP_PROBE = re.compile(
    r"(^|\.)(google|youtube|facebook|twitter|x|linkedin|instagram|pinterest|reddit|github|"
    r"medium|wikipedia|amazon|apple|microsoft|openai|anthropic|cloudflare|wordpress|"
    r"tiktok|t|bit|gravatar|w3|schema|gstatic|googleapis|doubleclick|disqus|"
    r"feedburner|creativecommons|substack|bsky|threads|whatsapp|telegram|discord)\.[a-z.]+$", re.I)

AWESOME_QUERIES = [
    ("awesome local llm", "local AI"),
    ("awesome llm tools", "local AI"),
    ("awesome webgpu", "WebGPU"),
    ("awesome ollama", "local AI"),
    ("awesome mcp servers", "MCP"),
    ("awesome ai tools", "AI tools"),
    ("awesome generative ai", "AI tools"),
    ("awesome transformers.js", "browser AI"),
]
# What we would ask each kind of list to add.
OUR_ENTRIES = {
    "local AI": [("Local AI Lab", "/local-ai-lab/", "in-browser WebGPU benchmark: tokens/sec for your GPU, crowd results per GPU and model"),
                 ("Can my PC run it?", "/tools/can-my-pc-run-it/", "checks which local LLMs fit your GPU's VRAM")],
    "WebGPU": [("Local AI Lab", "/local-ai-lab/", "WebGPU LLM speed test that runs fully in the browser")],
    "browser AI": [("Local AI Lab", "/local-ai-lab/", "WebGPU LLM speed test that runs fully in the browser")],
    "MCP": [("computertech-mcp", "https://github.com/sawyer7123/computertech-data", "MCP server: AI model prices, local model fit, error fixes")],
    "AI tools": [("ComputerTech", "/", "hands-on AI tool reviews plus free in-browser AI tools")],
}

RELEVANT_RE = re.compile(r"(llm|local|ollama|webgpu|gpu|mcp|ai tool|ai-tool|aitools|generative|"
                         r"self-hosted|selfhosted|inference|transformers|chatgpt|gpt|open source ai)", re.I)
IRRELEVANT_RE = re.compile(r"(finance|blender|trading|medical|healthcare|chinese|-zh|course|paper|research)", re.I)

STOP = set("the a an and or for of to in on with your you best top free tools tool ai app apps "
           "software review reviews vs alternatives guide how what is are 2024 2025 2026 2027 "
           "using use new list".split())


def log(*a):
    print(*a, file=sys.stderr, flush=True)


def fetch(url, accept="text/html", method="GET", limit=1_500_000, headers=None):
    h = {"User-Agent": UA, "Accept": accept}
    h.update(headers or {})
    req = urllib.request.Request(url, headers=h, method=method)
    with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
        body = r.read(limit) if method == "GET" else b""
        return r.status, r.geturl(), body.decode(r.headers.get_content_charset() or "utf-8", "replace")


def get_json(url, headers=None):
    return json.loads(fetch(url, accept="application/json", headers=headers)[2])


def host_of(url):
    h = (urllib.parse.urlsplit(url).hostname or "").lower()
    return h[4:] if h.startswith("www.") else h


# ---------- our own pages, for matching a prospect to the best target ----------

def our_pages():
    pages = []
    try:
        _, _, idx = fetch(SITE + "/sitemap_index.xml", accept="application/xml")
        maps = re.findall(r"<loc>([^<]+)</loc>", idx) or [SITE + "/sitemap_index.xml"]
        for m in maps[:12]:
            try:
                _, _, xml = fetch(m, accept="application/xml")
                pages += re.findall(r"<loc>([^<]+)</loc>", xml)
            except Exception as e:  # noqa: BLE001
                log("sitemap part failed", m, e)
    except Exception as e:  # noqa: BLE001
        log("sitemap failed", e)
    pages = [p for p in pages if host_of(p) in {"computertech.co"} and not p.endswith(".xml")]
    return sorted(set(pages))


def words(text):
    return {w for w in re.findall(r"[a-z0-9]+", text.lower()) if len(w) > 2 and w not in STOP}


def best_target(title_and_heads, pages):
    tw = words(title_and_heads)
    best, score = None, 0
    for p in pages:
        slug = urllib.parse.urlsplit(p).path.strip("/")
        sw = words(slug.replace("-", " "))
        if not sw:
            continue
        s = len(tw & sw) / len(sw)
        if slug.startswith("best-") or slug.startswith("tools/") or "local-ai-lab" in slug:
            s += 0.15  # roundups and tools are what people link to
        if s > score:
            best, score = p, s
    return (best, round(score, 2)) if score >= 0.5 else (None, 0)


# ---------- 1. GitHub awesome-lists ----------

def scan_awesome():
    out, seen = [], set()
    tok = os.environ.get("GITHUB_TOKEN")
    hdr = {"Authorization": f"Bearer {tok}"} if tok else {}
    cutoff = (NOW.replace(year=NOW.year - 1)).strftime("%Y-%m-%d")
    for q, kind in AWESOME_QUERIES:
        query = urllib.parse.quote(f"{q} in:name,description stars:>50 pushed:>{cutoff}")
        try:
            res = get_json(f"https://api.github.com/search/repositories?q={query}&sort=stars&per_page=8", hdr)
        except Exception as e:  # noqa: BLE001
            log("github search failed", q, e)
            continue
        for r in res.get("items", []):
            fn = r["full_name"]
            blob = (fn + " " + (r.get("description") or "")).lower()
            if not RELEVANT_RE.search(blob) or IRRELEVANT_RE.search(blob):
                continue
            if fn in seen or r.get("archived") or fn.startswith("sawyer7123/"):
                continue
            seen.add(fn)
            readme, contributing = "", False
            try:
                rd = get_json(f"https://api.github.com/repos/{fn}/readme", hdr)
                readme = base64.b64decode(rd.get("content", "")).decode("utf-8", "replace")
            except Exception:  # noqa: BLE001
                pass
            try:
                get_json(f"https://api.github.com/repos/{fn}/contents/CONTRIBUTING.md", hdr)
                contributing = True
            except Exception:  # noqa: BLE001
                pass
            low = readme.lower()
            out.append({
                "repo": fn, "url": r["html_url"], "stars": r["stargazers_count"],
                "pushed_at": r["pushed_at"], "kind": kind,
                "already_lists_us": "computertech.co" in low or "sawyer7123/computertech" in low,
                "has_contributing": contributing,
                "open_issues": r.get("open_issues_count", 0),
                "suggest": [{"name": n, "url": u if u.startswith("http") else SITE + u, "blurb": b}
                            for n, u, b in OUR_ENTRIES.get(kind, [])],
            })
            time.sleep(1)
    out.sort(key=lambda x: (x["already_lists_us"], -x["stars"]))
    return out


# ---------- 2. Mentions on Hacker News ----------

def scan_hn():
    out = []
    try:
        res = get_json("https://hn.algolia.com/api/v1/search_by_date?query=computertech.co&hitsPerPage=50")
        for h in res.get("hits", []):
            out.append({"id": h["objectID"], "type": "comment" if h.get("comment_text") else "story",
                        "author": h.get("author"), "created_at": h.get("created_at"),
                        "url": f"https://news.ycombinator.com/item?id={h['objectID']}"})
    except Exception as e:  # noqa: BLE001
        log("hn failed", e)
    return out


# ---------- 3. Seed pages ----------

A_TAG_RE = re.compile(r"<a\b([^>]*)>", re.I)
LINK_RE = re.compile(r"<a\b[^>]*?href\s*=\s*[\"']([^\"'#]+)[\"'][^>]*>(.*?)</a>", re.I | re.S)
TAG_RE = re.compile(r"<[^>]+>")
CONTACT_RE = re.compile(r"(/contact|/about|write-for-us|/contribute|contact us|about us)", re.I)


def probe(url):
    """Return None if alive, else a short reason."""
    host = host_of(url)
    try:
        socket.getaddrinfo(urllib.parse.urlsplit(url).hostname, 443)
    except Exception:  # noqa: BLE001
        return "domain does not resolve"
    for method in ("HEAD", "GET"):
        try:
            st, final, _ = fetch(url, method=method, limit=2048)
            if host_of(final) != host and host_of(final).endswith(("godaddy.com", "sedo.com", "dan.com", "afternic.com", "hugedomains.com")):
                return "domain parked / for sale"
            return f"HTTP {st}" if st in (404, 410) else None
        except urllib.error.HTTPError as e:
            if method == "HEAD" and e.code in (403, 405, 429, 501):
                continue
            # only "gone" codes count as dead; 4xx/5xx like 403/406/429/503 are bot blocks or blips
            return f"HTTP {e.code}" if e.code in (404, 410) else None
        except Exception as e:  # noqa: BLE001
            if method == "GET":
                return f"unreachable ({type(e).__name__})"
    return None


def check_seed(url, note, pages, probe_budget):
    rec = {"url": url, "note": note, "domain": host_of(url)}
    try:
        st, final, body = fetch(url)
    except urllib.error.HTTPError as e:
        rec["error"] = f"HTTP {e.code}"
        return rec
    except Exception as e:  # noqa: BLE001
        rec["error"] = type(e).__name__
        return rec
    rec["final_url"] = final
    m = re.search(r"<title[^>]*>(.*?)</title>", body, re.I | re.S)
    title = html.unescape(TAG_RE.sub("", m.group(1))).strip()[:200] if m else ""
    heads = " ".join(html.unescape(TAG_RE.sub("", h)) for h in re.findall(r"<h[1-3][^>]*>(.*?)</h[1-3]>", body, re.I | re.S)[:40])
    rec["title"] = title
    text = html.unescape(TAG_RE.sub(" ", re.sub(r"<(script|style)\b.*?</\1>", " ", body, flags=re.I | re.S)))
    rec["words"] = len(text.split())

    links = [(urllib.parse.urljoin(final, h.strip()), TAG_RE.sub("", t).strip()[:80]) for h, t in LINK_RE.findall(body)]
    ext = [(u, t) for u, t in links if u.startswith("http") and host_of(u) and host_of(u) != host_of(final)]
    rec["links_us"] = any(host_of(u) in OUR_HOSTS for u, _ in ext)
    rels = []
    for attrs in A_TAG_RE.findall(body):
        hm = re.search(r"href\s*=\s*[\"']([^\"']+)", attrs, re.I)
        if hm and host_of(urllib.parse.urljoin(final, hm.group(1))) in OUR_HOSTS:
            rm = re.search(r"rel\s*=\s*[\"']([^\"']*)", attrs, re.I)
            rels.append({"href": hm.group(1), "rel": rm.group(1) if rm else ""})
    rec["our_links"] = rels[:10]
    rec["dofollow"] = any(not re.search(r"nofollow|sponsored|ugc", r["rel"], re.I) for r in rels)
    rec["unlinked_mention"] = bool(re.search(r"computer\s?tech(\.co)?\b", text, re.I)) and not rec["links_us"]

    # dead outbound links: known-dead first, then probe unknown tool domains (one per domain)
    dead, probed = [], set()
    for u, t in ext:
        h = host_of(u)
        if h in KNOWN_DEAD and h not in probed:
            probed.add(h)
            dead.append({"url": u, "anchor": t, "reason": KNOWN_DEAD[h]["note"],
                         "replacement": SITE + KNOWN_DEAD[h]["replacement"]})
    for u, t in ext:
        h = host_of(u)
        if h in probed or h in OUR_HOSTS or SKIP_PROBE.search(h) or probe_budget[0] <= 0:
            continue
        probed.add(h)
        probe_budget[0] -= 1
        why = probe(u)
        if why:
            dead.append({"url": u, "anchor": t, "reason": why, "replacement": None})
    rec["dead_links"] = dead

    emails = sorted({e for e in re.findall(r"mailto:([^\"'?>\s]+)", body, re.I)})[:5]
    contact = next((u for u, t in links if host_of(u) == host_of(final) and CONTACT_RE.search(u + " " + t)), None)
    rec["contact"] = {"emails": emails, "page": contact}

    tgt, fit = best_target(title + " " + heads, pages)
    for d in dead:
        if not d["replacement"] and tgt:
            d["replacement"] = tgt
    rec["suggested_target"] = tgt
    rec["fit"] = fit

    score = 0
    if rec["links_us"]:
        score = -100
    else:
        score += 40 if dead else 0
        score += 30 if rec["unlinked_mention"] else 0
        score += int(fit * 30)
        score += 10 if (emails or contact) else -10
        score += 5 if rec["words"] > 1200 else 0
    rec["score"] = score
    return rec


def read_seeds(path):
    raw = os.environ.get("LINK_SEEDS", "")
    if path and os.path.exists(path):
        raw += "\n" + open(path, encoding="utf-8").read()
    seeds = {}
    for line in raw.splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        url, _, note = line.partition("#")
        url = url.strip()
        if url.startswith("http") and host_of(url) not in OUR_HOSTS:
            seeds[url] = note.strip()
    return seeds


def read_watch():
    """data/link-watch.txt: pages that promised (or gave) us a link. Re-checked every run."""
    path = os.path.join(DATA, "link-watch.txt")
    if not os.path.exists(path):
        return {}
    out = {}
    for line in open(path, encoding="utf-8"):
        line = line.strip()
        if line and not line.startswith("#"):
            url, _, note = line.partition("#")
            out[url.strip()] = note.strip()
    return out


def check_watch(url, note):
    rec = {"url": url, "note": note, "checked_at": NOW.isoformat(timespec="seconds")}
    try:
        _, final, body = fetch(url)
    except Exception as e:  # noqa: BLE001
        rec["status"] = f"page error: {getattr(e, 'code', type(e).__name__)}"
        return rec
    rels = []
    for attrs in A_TAG_RE.findall(body):
        hm = re.search(r"href\s*=\s*[\"']([^\"']+)", attrs, re.I)
        if hm and host_of(urllib.parse.urljoin(final, hm.group(1))) in OUR_HOSTS:
            rm = re.search(r"rel\s*=\s*[\"']([^\"']*)", attrs, re.I)
            rels.append({"href": hm.group(1), "rel": rm.group(1) if rm else ""})
    rec["our_links"] = rels[:10]
    if not rels:
        rec["status"] = "no link to us"
    elif any(not re.search(r"nofollow|sponsored|ugc", r["rel"], re.I) for r in rels):
        rec["status"] = "live, dofollow"
    else:
        rec["status"] = "live, nofollow/sponsored"
    return rec


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--seeds", help="file with one URL per line")
    ap.add_argument("--probe-budget", type=int, default=250, help="max outbound domains to probe in total")
    ap.add_argument("--skip-awesome", action="store_true")
    a = ap.parse_args()

    state = json.load(open(STATE)) if os.path.exists(STATE) else {"first_seen": {}}
    prev = json.load(open(OUT)) if os.path.exists(OUT) else {}
    seeds = read_seeds(a.seeds)
    pages = our_pages() if seeds else []
    log(f"{len(seeds)} seeds, {len(pages)} of our pages")

    budget = [a.probe_budget]
    checked = [check_seed(u, n, pages, budget) for u, n in seeds.items()]
    # keep earlier seed results that weren't re-checked this run (last 60 days)
    keep = {p["url"]: p for p in prev.get("pages", [])}
    for r in checked:
        keep[r["url"]] = r
    today = NOW.strftime("%Y-%m-%d")
    for u in keep:
        state["first_seen"].setdefault(u, today)
    cutoff = (NOW.timestamp() - 60 * 86400)
    pages_out = [dict(p, first_seen=state["first_seen"][p["url"]]) for p in keep.values()
                 if datetime.strptime(state["first_seen"][p["url"]], "%Y-%m-%d").replace(tzinfo=timezone.utc).timestamp() >= cutoff]
    pages_out.sort(key=lambda p: -p.get("score", -999))

    awesome = prev.get("awesome_lists", []) if a.skip_awesome else scan_awesome()
    out = {
        "generated_at": NOW.isoformat(timespec="seconds"),
        "summary": {
            "pages": len(pages_out),
            "pages_with_dead_links": sum(1 for p in pages_out if p.get("dead_links")),
            "unlinked_mentions": sum(1 for p in pages_out if p.get("unlinked_mention")),
            "already_link_us": sum(1 for p in pages_out if p.get("links_us")),
            "awesome_lists": len(awesome),
            "awesome_lists_missing_us": sum(1 for x in awesome if not x["already_lists_us"]),
        },
        "pages": pages_out,
        "awesome_lists": awesome,
        "watch": [check_watch(u, n) for u, n in read_watch().items()],
        "hn_mentions": scan_hn(),
    }
    os.makedirs(DATA, exist_ok=True)
    json.dump(out, open(OUT, "w"), indent=1)
    json.dump(state, open(STATE, "w"), indent=1)
    log(json.dumps(out["summary"]))


if __name__ == "__main__":
    main()
