#!/usr/bin/env python3
"""Daily first-to-publish scanner for computertech.co.

Collects fresh signals from free, ToS-friendly sources (Hacker News Algolia API,
Reddit RSS, GitHub releases/issues, Hugging Face trending, OpenRouter models),
scores each one, marks what computertech.co already covers, and writes a ranked
list to data/opportunities.json. Nothing is published: this only feeds the
twice-weekly shortlist that Sawyer approves.

Standard library only. Every source is optional: a failing source is logged in
the output and skipped.
"""
import html
import json
import math
import os
import re
import sys
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
OUT = os.path.join(DATA, "opportunities.json")
STATE = os.path.join(DATA, "opportunities-state.json")
UA = "computertech-opportunity-scanner/1.0 (+https://computertech.co)"
NOW = time.time()
KEEP_DAYS = 7

# Projects whose new releases and fresh error reports we want first.
GITHUB_REPOS = [
    "ollama/ollama", "ggml-org/llama.cpp", "Comfy-Org/ComfyUI",
    "lmstudio-ai/lmstudio-bug-tracker", "pytorch/pytorch", "open-webui/open-webui",
    "vllm-project/vllm", "AUTOMATIC1111/stable-diffusion-webui", "huggingface/transformers",
    "openai/codex", "anthropics/claude-code", "google-gemini/gemini-cli",
]
SUBREDDITS = ["LocalLLaMA", "ollama", "StableDiffusion", "OpenAI", "ClaudeAI",
              "ChatGPT", "comfyui", "singularity"]
# "Doesn't exist yet" phrasing: people asking for a tool or answer nobody has made.
REQUEST_PHRASES = ["is there a tool", "is there an app", "i wish there was", "does anything exist",
                   "looking for a tool", "is there any way to", "someone should build", "why is there no"]
REQUEST_RE = re.compile("(" + "|".join(re.escape(p) for p in REQUEST_PHRASES) + ")", re.I)
HN_QUERIES = ["AI", "LLM", "GPT", "Claude", "Gemini", "Ollama", "local model", "open source model"]

ERROR_RE = re.compile(
    r"(error|exception|failed|failure|crash|not found|cannot|can't|unable|"
    r"0x[0-9a-f]{6,}|traceback|out of memory|oom|segfault|refused|invalid|"
    r"not working|broken|denied)", re.I)
QUESTION_RE = re.compile(r"(\?|^how |^why |^what |^is there |^can i |^does |^which |best way)", re.I)
LAUNCH_RE = re.compile(r"(launch|released?|introduc|announc|now available|open[- ]sourc|"
                       r"\bv\d+(\.\d+)+\b|new model|preview|beta)", re.I)
PRICE_RE = re.compile(r"(pric|per million|rate limit|usage limit|free tier|subscription|"
                      r"cheaper|plan |\$\d+(\.\d+)?\s*(/|per)\s*(m|1m|million|month|mo)\b)", re.I)
AI_RE = re.compile(r"(\bai\b|llm|gpt|claude|gemini|llama|mistral|qwen|deepseek|ollama|"
                   r"diffusion|comfy|cuda|gpu|vram|model|agent|copilot|cursor|whisper|"
                   r"openai|anthropic|hugging ?face|transformer|lora|gguf|mcp)", re.I)


def fetch(url, accept="application/json", token=None, timeout=25):
    headers = {"User-Agent": UA, "Accept": accept}
    if token:
        headers["Authorization"] = "Bearer " + token
    req = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def iso_to_ts(s):
    try:
        return datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp()
    except Exception:
        return NOW


def kind_of(title, default="discussion"):
    if REQUEST_RE.search(title):
        return "request"
    if ERROR_RE.search(title):
        return "error"
    if PRICE_RE.search(title):
        return "pricing"
    if LAUNCH_RE.search(title):
        return "launch"
    if QUESTION_RE.search(title):
        return "question"
    return default


def item(source, title, url, ts, engagement, kind=None, extra=None):
    d = {
        "id": re.sub(r"[^a-z0-9]+", "-", (source + "-" + url).lower())[-120:],
        "source": source,
        "title": " ".join(title.split())[:220],
        "url": url,
        "ts": int(ts),
        "engagement": max(0, int(engagement or 0)),  # Stack Exchange scores can be negative
        "kind": kind or kind_of(title),
    }
    if extra:
        d.update(extra)
    return d


# ---------------------------------------------------------------- sources

def src_hn(log):
    out, since = [], int(NOW - 2 * 86400)
    for q in HN_QUERIES:
        url = ("https://hn.algolia.com/api/v1/search_by_date?tags=story&hitsPerPage=50"
               f"&numericFilters=created_at_i>{since},points>15&query={urllib.parse.quote(q)}")
        for h in json.loads(fetch(url)).get("hits", []):
            title = h.get("title") or ""
            if not AI_RE.search(title):
                continue
            link = f"https://news.ycombinator.com/item?id={h['objectID']}"
            out.append(item("hn", title, link, h.get("created_at_i", NOW),
                            (h.get("points") or 0) + 2 * (h.get("num_comments") or 0),
                            extra={"ext_url": h.get("url")}))
    return out


def src_hn_requests(log):
    """HN comments where someone asks for a tool or answer that doesn't exist."""
    out, since = [], int(NOW - 3 * 86400)
    for phrase in REQUEST_PHRASES:
        url = ("https://hn.algolia.com/api/v1/search_by_date?tags=comment&hitsPerPage=40"
               f"&numericFilters=created_at_i>{since}&query={urllib.parse.quote(chr(34) + phrase + chr(34))}")
        for h in json.loads(fetch(url)).get("hits", []):
            text = html.unescape(re.sub(r"<[^>]+>", " ", h.get("comment_text") or ""))
            if not AI_RE.search(text):
                continue
            m = REQUEST_RE.search(text)
            snippet = text[max(0, m.start() - 40): m.start() + 160] if m else text[:200]
            out.append(item("hn-request", snippet, f"https://news.ycombinator.com/item?id={h['objectID']}",
                            h.get("created_at_i", NOW), 20, kind="request",
                            extra={"thread": h.get("story_title")}))
    return out


SE_SITES = {"superuser": ["gpu", "nvidia", "windows-11", "ai", "chatgpt"],
            "askubuntu": ["nvidia", "cuda", "python"],
            "ai": [None]}


def src_stackexchange(log):
    """New, well-voted, unanswered questions: people asking things nobody has answered yet."""
    out, since = [], int(NOW - 4 * 86400)
    for site, tags in SE_SITES.items():
        for tag in tags:
            q = f"https://api.stackexchange.com/2.3/questions/unanswered?order=desc&sort=votes&site={site}&fromdate={since}&pagesize=30"
            if tag:
                q += f"&tagged={urllib.parse.quote(tag)}"
            try:
                import gzip
                raw = fetch(q)
                if raw[:2] == b"\x1f\x8b":
                    raw = gzip.decompress(raw)
                for x in json.loads(raw).get("items", []):
                    title = html.unescape(x.get("title", ""))
                    if site != "ai" and not AI_RE.search(title + " " + " ".join(x.get("tags", []))):
                        continue
                    out.append(item(f"stackexchange/{site}", title, x.get("link"), x.get("creation_date", NOW),
                                    x.get("view_count", 0) // 5 + x.get("score", 0) * 10,
                                    kind="question" if not ERROR_RE.search(title) else "error"))
            except Exception as e:
                log.append(f"stackexchange {site}/{tag}: {e}")
            time.sleep(1)
    return out


def src_feature_requests(log):
    """Feature requests on popular AI tools: gaps a small tool or guide could fill."""
    out, token = [], os.environ.get("GITHUB_TOKEN")
    since = datetime.fromtimestamp(NOW - 7 * 86400, timezone.utc).strftime("%Y-%m-%d")
    q = urllib.parse.quote(f'is:issue is:open label:"feature request","enhancement" created:>{since} '
                           f'repo:ollama/ollama repo:open-webui/open-webui repo:Comfy-Org/ComfyUI '
                           f'repo:lmstudio-ai/lmstudio-bug-tracker repo:ggml-org/llama.cpp')
    res = json.loads(fetch(f"https://api.github.com/search/issues?q={q}&sort=reactions&per_page=30", token=token))
    for i in res.get("items", []):
        eng = (i.get("reactions", {}).get("total_count") or 0) * 3 + (i.get("comments") or 0) * 2
        if eng < 6:
            continue
        repo = i.get("repository_url", "").rsplit("/", 1)[-1]
        out.append(item("github-feature", f"[{repo}] wants: {i.get('title', '')}", i.get("html_url"),
                        iso_to_ts(i.get("created_at", "")), eng, kind="request"))
    return out


def src_reddit(log):
    out, ns = [], {"a": "http://www.w3.org/2005/Atom"}
    for sub in SUBREDDITS:
        try:
            raw = fetch(f"https://www.reddit.com/r/{sub}/top/.rss?t=day&limit=40",
                        accept="application/atom+xml")
        except Exception as e:
            log.append(f"reddit r/{sub}: {e}")
            if "429" in str(e):
                log.append("reddit: throttled from this IP, skipping the rest (Mon/Thu run covers Reddit)")
                break
            continue
        root = ET.fromstring(raw)
        entries = root.findall("a:entry", ns)
        for rank, en in enumerate(entries):
            title = en.findtext("a:title", "", ns)
            link = en.find("a:link", ns)
            href = link.get("href") if link is not None else ""
            ts = iso_to_ts(en.findtext("a:published", "", ns) or en.findtext("a:updated", "", ns))
            # RSS has no score; top-of-day rank is the engagement proxy.
            out.append(item(f"reddit/{sub}", title, href, ts, max(5, 120 - rank * 3)))
        time.sleep(6)
    return out


def src_github(log):
    out, token = [], os.environ.get("GITHUB_TOKEN")
    since = datetime.fromtimestamp(NOW - 2 * 86400, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    for repo in GITHUB_REPOS:
        try:
            rels = json.loads(fetch(f"https://api.github.com/repos/{repo}/releases?per_page=10",
                                    token=token))
            for r in [r for r in rels if not r.get("prerelease")][:1]:  # latest stable only
                ts = iso_to_ts(r.get("published_at") or "")
                if NOW - ts > 3 * 86400 or r.get("draft") or r.get("prerelease") or re.fullmatch(r"b\d+", r.get("tag_name") or ""):
                    continue
                out.append(item("github-release", f"{repo} {r.get('name') or r.get('tag_name')}",
                                r.get("html_url"), ts, 60, kind="launch"))
            q = urllib.parse.quote(f"repo:{repo} is:issue created:>{since[:10]}")
            res = json.loads(fetch(f"https://api.github.com/search/issues?q={q}&sort=reactions&per_page=30",
                                   token=token))
            for i in res.get("items", []):
                title = i.get("title", "")
                if not ERROR_RE.search(title):
                    continue
                eng = (i.get("comments") or 0) * 3 + (i.get("reactions", {}).get("total_count") or 0) * 2
                out.append(item("github-issue", f"[{repo.split('/')[1]}] {title}", i.get("html_url"),
                                iso_to_ts(i.get("created_at", "")), eng, kind="error"))
            time.sleep(2.5)  # search API: 30 req/min with token
        except Exception as e:
            log.append(f"github {repo}: {e}")
    return out


def src_huggingface(log):
    out, seen = [], set()
    data = json.loads(fetch("https://huggingface.co/api/models?sort=trendingScore&direction=-1&limit=40"))
    for m in data:
        created = iso_to_ts(m.get("createdAt") or "")
        if NOW - created > 21 * 86400:  # trending but old = not first-to-punch
            continue
        base = re.sub(r"(-(gguf|awq|gptq|mlx|fp8|int4|\d+bit|abliterated|uncensored|heretic))+$", "",
                      m["id"].split("/")[1], flags=re.I).lower()
        if re.search(r"abliterat|uncensor|heretic|nsfw", m["id"], re.I) or base in seen:
            continue
        seen.add(base)
        out.append(item("huggingface", f"New trending model: {m['id']}",
                        f"https://huggingface.co/{m['id']}", created,
                        (m.get("likes") or 0) + (m.get("trendingScore") or 0) * 3, kind="launch"))
    return out


def lab_baseline():
    """Tracked models' published prices (lab price since PR 27), keyed by OpenRouter slug."""
    try:
        models = json.load(open(os.path.join(DATA, "models.json"))).get("models", [])
    except (OSError, ValueError):
        return {}
    return {m["openrouter"]: [m.get("priceIn"), m.get("priceOut"), m.get("priceSource")]
            for m in models if isinstance(m, dict) and m.get("openrouter")}


def src_openrouter(log, state):
    # OpenRouter's top-level price is the cheapest reseller of the day, so it jumps without any real change.
    # A top-level move only marks a candidate; the item uses the lab's own price (else median provider,
    # else top-level), as refresh_models.pick_price does, and skips moves where only the source changed.
    sys.path.insert(0, ROOT)
    from refresh_models import fetch_endpoints, pick_price
    out = []
    data = json.loads(fetch("https://openrouter.ai/api/v1/models")).get("data", [])
    old_prices = state.get("openrouter_prices", {})
    lab_prices = state.get("openrouter_lab_prices", {})
    baseline = lab_baseline()
    # Models whose lab price we set by hand (data/price-overrides.json): OpenRouter lags there, so no items.
    try:
        ov = json.load(open(os.path.join(DATA, "price-overrides.json"))).get("prices", {})
        models = json.load(open(os.path.join(DATA, "models.json"))).get("models", [])
        overridden = {m.get("openrouter") for m in models if isinstance(m, dict) and m.get("id") in ov}
    except (OSError, ValueError):
        overridden = set()
    new_prices = {}
    for m in data:
        p = m.get("pricing") or {}
        try:
            price = [round(float(p.get("prompt") or 0) * 1e6, 4), round(float(p.get("completion") or 0) * 1e6, 4)]
        except ValueError:
            continue
        new_prices[m["id"]] = price
        created = m.get("created") or 0
        if NOW - created < 3 * 86400:
            out.append(item("openrouter", f"New on OpenRouter: {m.get('name') or m['id']}",
                            f"https://openrouter.ai/{m['id']}", created, 80, kind="launch",
                            extra={"price_per_m": price}))
        elif (m["id"] not in overridden and old_prices and m["id"] in old_prices and price != [0, 0]
              and any(abs(n - o) / max(o, 1e-9) >= 0.10 for n, o in zip(price, old_prices[m["id"]]))):
            p_in, p_out, src = pick_price(m["id"], fetch_endpoints(m["id"]), p)
            if p_in is None or p_out is None:
                continue
            old = lab_prices.get(m["id"]) or baseline.get(m["id"])
            lab_prices[m["id"]] = [round(p_in, 4), round(p_out, 4), src]
            if not old or old[2] != src or None in old[:2]:
                continue
            o_in, o_out = round(float(old[0]), 4), round(float(old[1]), 4)
            n_in, n_out = round(p_in, 4), round(p_out, 4)
            if not any(abs(n - o) / max(o, 1e-9) >= 0.10 for n, o in ((n_in, o_in), (n_out, o_out))):
                continue
            out.append(item("openrouter", f"Price change: {m.get('name') or m['id']} "
                            f"${o_in}/${o_out} -> ${n_in}/${n_out} per 1M ({src} price)",
                            f"https://openrouter.ai/{m['id']}", NOW, 70, kind="pricing"))
    state["openrouter_lab_prices"] = lab_prices
    state["openrouter_prices"] = new_prices
    # Provider prices wobble daily; keep only the 3 biggest relative moves, and only 30%+ swings.
    def move(i):
        nums = [float(x) for x in re.findall(r"\$([0-9.]+)", i["title"])]
        if len(nums) < 4:
            return 0
        return max(abs(nums[2] - nums[0]) / max(nums[0], 1e-9), abs(nums[3] - nums[1]) / max(nums[1], 1e-9))
    launches = [i for i in out if i["kind"] != "pricing"]
    prices = sorted([i for i in out if i["kind"] == "pricing" and move(i) >= 0.30], key=move, reverse=True)[:3]
    return launches + prices


# ---------------------------------------------------------------- scoring

def load_coverage():
    """Words/phrases computertech.co already has pages or entries for."""
    cov = []
    try:
        for e in json.load(open(os.path.join(DATA, "error-fixes.json"))):
            cov.append(e.get("code", "").lower())
            cov.extend(a.lower() for a in e.get("aliases", []))
    except Exception:
        pass
    models = []
    try:
        for m in json.load(open(os.path.join(DATA, "models.json")))["models"]:
            models.append(m["name"].lower())
            models.append(m["id"].lower())
    except Exception:
        pass
    return [c for c in cov if len(c) > 12], [m for m in models if len(m) > 4]


def score(it, errors_cov, models_cov):
    age_h = max(0.5, (NOW - it["ts"]) / 3600)
    freshness = math.exp(-age_h / 36)                     # half-ish life ~1 day
    velocity = math.log1p(it["engagement"]) / math.log1p(500)
    fit = {"request": 1.0, "error": 1.0, "launch": 0.9, "pricing": 0.85, "question": 0.7, "discussion": 0.4}[it["kind"]]
    t = it["title"].lower()
    covered = None
    if it["kind"] == "error" and any(c in t for c in errors_cov):
        covered = "error-fixer"
    elif any(m in t for m in models_cov) and it["kind"] == "launch":
        covered = "leaderboard"
    s = 100 * (0.40 * freshness + 0.35 * min(1, velocity) + 0.25 * fit)
    if covered:
        s *= 0.5
    it["score"] = round(s, 1)
    it["covered_by"] = covered
    it["action"] = {
        "error": "Add to error fixer + /errors/ guide",
        "launch": "Quick answer page or leaderboard/checker entry",
        "pricing": "Update leaderboard + cost calculator note",
        "question": "Answer-first section on an existing guide",
        "discussion": "Watch only, unless it turns into a how-to question",
        "request": "Build a small tool or answer page if 2+ people want it",
    }[it["kind"]]
    return it


def dedupe(items):
    seen, out = {}, []
    for it in sorted(items, key=lambda x: -x["score"]):
        key = re.sub(r"[^a-z0-9]+", " ", it["title"].lower()).strip()[:60]
        if key in seen:
            seen[key].setdefault("also_seen", []).append(it["url"])
            continue
        seen[key] = it
        out.append(it)
    return out


def main():
    log = []
    state = {}
    if os.path.exists(STATE):
        state = json.load(open(STATE))
    prev = []
    if os.path.exists(OUT):
        prev = [p for p in json.load(open(OUT)).get("items", []) if NOW - p.get("first_seen", NOW) < KEEP_DAYS * 86400]
    first_seen = {p["id"]: p.get("first_seen", NOW) for p in prev}
    status = {p["id"]: p.get("status", "new") for p in prev}

    items = []
    for name, fn in [("hn", src_hn), ("hn-requests", src_hn_requests), ("stackexchange", src_stackexchange),
                     ("feature-requests", src_feature_requests), ("reddit", src_reddit), ("github", src_github),
                     ("huggingface", src_huggingface)]:
        try:
            got = fn(log)
            log.append(f"{name}: {len(got)} items")
            items += got
        except Exception as e:
            log.append(f"{name}: FAILED {e}")
    try:
        got = src_openrouter(log, state)
        log.append(f"openrouter: {len(got)} items")
        items += got
    except Exception as e:
        log.append(f"openrouter: FAILED {e}")

    errors_cov, models_cov = load_coverage()
    items = [score(i, errors_cov, models_cov) for i in items]
    # Carry forward last week's items that did not reappear (rescored so they age out).
    ids = {i["id"] for i in items}
    items += [score(p, errors_cov, models_cov) for p in prev if p["id"] not in ids]
    for i in items:
        i["first_seen"] = int(first_seen.get(i["id"], NOW))
        i["status"] = status.get(i["id"], "new")
    items = dedupe(items)[:150]

    json.dump({"updated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
               "log": log, "items": items}, open(OUT, "w"), indent=1)
    json.dump(state, open(STATE, "w"))
    print("\n".join(log))
    print(f"wrote {len(items)} items; top 10:")
    for i in items[:10]:
        print(f"  {i['score']:5.1f} [{i['kind']}] {i['title'][:90]}")


if __name__ == "__main__":
    sys.exit(main())
