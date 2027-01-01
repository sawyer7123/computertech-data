#!/usr/bin/env python3
"""Free SEO toolkit: keyword research, rank tracking and backlinks at $0.

Sources (every number in the output is labelled with one of these):
  bing_demand   MEASURED  Bing Webmaster API: weekly Bing impressions for a phrase
  bing_site     MEASURED  Bing Webmaster API: our own queries, clicks, positions, links
  gsc           MEASURED  Google Search Console: our own queries, clicks, positions
  kp_range      MEASURED  Google Keyword Planner ranges, looked up earlier (--planner FILE)
  autocomplete  SIGNAL    phrase is suggested by Google (interest exists, no volume)

Bing demand is NOT Google volume. Never convert one into the other.

  ct_seo.py check                     which sources are connected
  ct_seo.py keywords "a" "b" [--ideas]
  ct_seo.py rankings [--no-save]      our queries vs the last snapshot
  ct_seo.py links [--no-save]         who links to us vs the last snapshot
  ct_seo.py gaps                      pages/queries closest to more clicks
Add --json for machine output. Config: see README.md. Keys are never printed.
"""
import argparse, datetime as dt, json, os, re, sys, time
import urllib.error, urllib.parse, urllib.request
from pathlib import Path

BING = "https://ssl.bing.com/webmaster/api.svc/json/"
SUGGEST = "https://suggestqueries.google.com/complete/search"
SITE = os.environ.get("CT_SEO_SITE", "https://computertech.co/")
HOME = Path(os.environ.get("CT_SEO_HOME", Path(__file__).resolve().parent))


class SourceError(Exception):
    """A data source failed. Reported as unavailable, never as zero."""


# ---------- sources ----------

def bing_key():
    key = os.environ.get("BING_WEBMASTER_API_KEY", "").strip()
    path = os.environ.get("CT_BING_KEY_FILE")
    if not key and path and Path(path).is_file():
        key = Path(path).read_text(encoding="utf-8-sig").strip()
    if not key:
        raise SourceError("no Bing API key saved")
    return key


def http_json(url, headers=None):
    req = urllib.request.Request(url, headers=headers or {"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode("utf-8", "replace"))


_last = [0.0]


def bing(method, **params):
    params["apikey"] = bing_key()
    time.sleep(max(0, 1.0 - (time.time() - _last[0])))
    _last[0] = time.time()
    try:
        data = http_json(BING + method + "?" + urllib.parse.urlencode(params))
    except urllib.error.HTTPError as e:
        # Do not include the URL: it carries the key.
        body = e.read().decode("utf-8", "replace")[:200]
        raise SourceError(f"Bing {method}: HTTP {e.code} {body}") from None
    except (OSError, ValueError) as e:
        raise SourceError(f"Bing {method}: {type(e).__name__}") from None
    if not isinstance(data, dict) or "d" not in data:
        msg = data.get("Message", "") if isinstance(data, dict) else ""
        raise SourceError(f"Bing {method}: unexpected answer {msg}")
    return data["d"]


def bing_date(value):
    """'/Date(1735542000000-0800)/' -> '2024-12-30' in the offset Bing sent."""
    m = re.match(r"/Date\((-?\d+)([+-]\d{4})?\)/", value or "")
    if not m:
        return None
    off = m.group(2) or "+0000"
    mins = int(off[1:3]) * 60 + int(off[3:])
    t = dt.datetime(1970, 1, 1) + dt.timedelta(
        milliseconds=int(m.group(1)), minutes=mins if off[0] == "+" else -mins)
    return t.date().isoformat()


def bing_demand(phrase, country, lang):
    rows = bing("GetKeywordStats", q=phrase, country=country, language=lang) or []
    weeks = sorted(({"week": bing_date(r.get("Date")), "exact": r.get("Impressions", 0),
                     "broad": r.get("BroadImpressions", 0)} for r in rows),
                   key=lambda w: w["week"] or "")
    if not weeks:
        return {"weeks": 0}  # Bing withheld or has no data: not the same as zero
    recent, before = weeks[-4:], weeks[-8:-4]
    out = {"weeks": len(weeks), "latest_week": weeks[-1]["week"],
           "exact_4wk": sum(w["exact"] for w in recent),
           "broad_4wk": sum(w["broad"] for w in recent)}
    if len(before) == 4 and sum(w["exact"] for w in before):
        prev = sum(w["exact"] for w in before)
        out["change_vs_prior_4wk_pct"] = round(100 * (out["exact_4wk"] - prev) / prev)
    return out


def bing_related(phrase, country, lang, limit=15):
    end = dt.date.today()
    rows = bing("GetRelatedKeywords", q=phrase, country=country, language=lang,
                startDate=(end - dt.timedelta(days=28)).isoformat(), endDate=end.isoformat()) or []
    out = [{"phrase": r.get("Query"), "exact": r.get("Impressions", 0),
            "broad": r.get("BroadImpressions", 0)} for r in rows]
    return sorted(out, key=lambda r: -r["exact"])[:limit]


def bing_queries():
    """Our Bing queries over the 4 weeks up to Bing's newest report (top ~100 queries a week)."""
    rows = bing("GetQueryStats", siteUrl=SITE) or []
    dates = sorted({bing_date(r.get("Date")) for r in rows} - {None})
    if dates:  # Bing has gaps of months, so go by date and not by number of reports
        start = (dt.date.fromisoformat(dates[-1]) - dt.timedelta(days=21)).isoformat()
        dates = [d for d in dates if d >= start]
    agg = {}
    for r in rows:
        if bing_date(r.get("Date")) not in dates or "site:" in r["Query"]:
            continue
        a = agg.setdefault(r["Query"], {"impressions": 0, "clicks": 0, "_p": 0})
        n = r.get("Impressions", 0)
        a["impressions"] += n
        a["clicks"] += r.get("Clicks", 0)
        a["_p"] += n * r.get("AvgImpressionPosition", 0)
    for a in agg.values():
        p = a.pop("_p")
        a["position"] = round(p / a["impressions"], 1) if a["impressions"] else None
    return {"from": dates[0] if dates else None, "to": dates[-1] if dates else None, "rows": agg}


def gsc_service():
    path = os.environ.get("CT_GSC_KEY_FILE")
    if not path or not Path(path).is_file():
        raise SourceError("no Search Console key file configured")
    try:
        from google.auth.transport.requests import AuthorizedSession
        from google.oauth2 import service_account
    except ImportError:
        raise SourceError("google-auth and requests are not installed") from None
    creds = service_account.Credentials.from_service_account_file(
        path, scopes=["https://www.googleapis.com/auth/webmasters.readonly"])
    return AuthorizedSession(creds)


def gsc_rows(dimensions, days=28):
    prop = os.environ.get("CT_GSC_PROPERTY", SITE)
    end = dt.date.today() - dt.timedelta(days=2)
    start = end - dt.timedelta(days=days - 1)
    url = ("https://searchconsole.googleapis.com/webmasters/v3/sites/"
           + urllib.parse.quote(prop, safe="") + "/searchAnalytics/query")
    rows, session = [], gsc_service()
    while True:
        try:
            r = session.post(url, timeout=60, json={
                "startDate": start.isoformat(), "endDate": end.isoformat(),
                "dimensions": dimensions, "rowLimit": 25000, "startRow": len(rows)})
        except Exception as e:
            raise SourceError(f"Search Console: {type(e).__name__}") from None
        if r.status_code != 200:
            raise SourceError(f"Search Console: HTTP {r.status_code}")
        page = r.json().get("rows", [])
        rows += page
        if len(page) < 25000:
            return {"from": start.isoformat(), "to": end.isoformat(), "rows": rows}


def gsc_queries():
    d = gsc_rows(["query"])
    d["rows"] = {r["keys"][0]: {"impressions": r["impressions"], "clicks": r["clicks"],
                                "position": round(r["position"], 1)} for r in d["rows"]
                 if "site:" not in r["keys"][0]}  # someone inspecting the site, not a reader
    return d


def autocomplete(phrase):
    try:
        data = http_json(SUGGEST + "?" + urllib.parse.urlencode({"client": "firefox", "q": phrase}))
        time.sleep(1.2)
        return data[1]
    except (OSError, ValueError, IndexError) as e:
        raise SourceError(f"Google autocomplete: {type(e).__name__}") from None


def planner_ranges(path):
    """Keyword Planner ranges from niche-shortlist.json; 'a / b' keys cover both phrases."""
    if not path or not Path(path).is_file():
        return {}
    out = {}
    for n in json.loads(Path(path).read_text(encoding="utf-8")).get("niches", []):
        for k, v in (n.get("monthly_volume_us") or {}).items():
            if re.match(r"^[\d.]+K?-[\d.]+[KM]?\b", str(v)):
                for part in k.split(" / "):
                    # "lennox / trane furnace codes": the range is not for bare "lennox"
                    if " / " in k and " " not in part.strip():
                        continue
                    out[part.strip().lower()] = str(v)
    return out


# ---------- commands ----------

def attempt(fn, *a):
    try:
        return fn(*a)
    except SourceError as e:
        return {"unavailable": str(e)}


def cmd_check(args):
    out = {}
    try:
        sites = bing("GetUserSites") or []
        urls = [s.get("Url") for s in sites]
        ours = [s for s in sites if (s.get("Url") or "").rstrip("/") == SITE.rstrip("/")]
        out["bing"] = "ok" if ours and ours[0].get("IsVerified") else f"key works, but {SITE} is not a verified site ({urls})"
    except SourceError as e:
        out["bing"] = str(e)
    g = attempt(gsc_rows, ["date"], 7)
    out["google_search_console"] = g.get("unavailable", "ok")
    a = attempt(autocomplete, "ai tools")
    out["google_autocomplete"] = a["unavailable"] if isinstance(a, dict) else "ok"
    return out


def cmd_keywords(args):
    kp = planner_ranges(args.planner)
    own_g, own_b = attempt(gsc_queries), attempt(bing_queries)
    out = []
    for p in args.phrases:
        k = p.strip().lower()
        row = {"phrase": k, "bing_demand": attempt(bing_demand, k, args.country, args.lang),
               "kp_range_monthly": kp.get(k)}
        for name, own in (("our_google", own_g), ("our_bing", own_b)):
            row[name] = own if "unavailable" in own else own["rows"].get(k)
        s = attempt(autocomplete, k)
        row["autocomplete"] = s if isinstance(s, dict) else {"suggested": k in s, "ideas": s}
        if args.ideas:
            row["bing_related"] = attempt(bing_related, k, args.country, args.lang)
        out.append(row)
    return {"country": args.country, "keywords": out}


def snapshot(kind, data, save):
    """Return the previous snapshot and optionally store today's. Failed pulls are never stored."""
    d = HOME / "history"
    today = dt.date.today().isoformat()
    old = [f for f in sorted(d.glob(f"{kind}-*.json")) if f.stem[len(kind) + 1:] < today] if d.is_dir() else []
    prev = json.loads(old[-1].read_text(encoding="utf-8")) if old else None
    if save and "unavailable" not in data:
        d.mkdir(parents=True, exist_ok=True)
        (d / f"{kind}-{today}.json").write_text(json.dumps(data), encoding="utf-8")
    return prev


def cmd_rankings(args):
    out = {}
    for kind, fn in (("google", gsc_queries), ("bing", bing_queries)):
        cur = attempt(fn)
        prev = snapshot("rank-" + kind, cur, not args.no_save)
        if "unavailable" in cur:
            out[kind] = cur
            continue
        rows = []
        for q, r in cur["rows"].items():
            old = (prev or {"rows": {}})["rows"].get(q)
            change = None
            if old and old.get("position") and r.get("position"):
                change = round(old["position"] - r["position"], 1)  # + = moved up
            rows.append({"query": q, **r, "moved_up": change, "new": bool(prev) and not old})
        rows.sort(key=lambda r: (-r["impressions"], r["query"]))
        out[kind] = {"from": cur["from"], "to": cur["to"], "queries": len(rows),
                     "impressions": sum(r["impressions"] for r in rows),
                     "clicks": sum(r["clicks"] for r in rows),
                     "compared_with": prev and prev["to"], "rows": rows[:args.limit],
                     "lost": sorted(set(prev["rows"]) - set(cur["rows"]))[:args.limit] if prev else []}
    return out


def bing_links(max_targets=60):
    pages, page = [], 0
    while True:
        d = bing("GetLinkCounts", siteUrl=SITE, page=page) or {}
        pages += d.get("Links") or []
        page += 1
        if page >= min(d.get("TotalPages") or 0, 20):
            break
    if not pages:
        raise SourceError("Bing returned no link list (this does not mean we have no links)")
    own = urllib.parse.urlsplit(SITE).hostname
    links = {}
    for t in pages[:max_targets]:
        p = 0
        while True:
            d = bing("GetUrlLinks", siteUrl=SITE, link=t["Url"], page=p) or {}
            for x in d.get("Details") or []:
                host = (urllib.parse.urlsplit(x.get("Url") or "").hostname or "").removeprefix("www.")
                if host and host != own:
                    links[x["Url"] + " -> " + t["Url"]] = {
                        "domain": host, "from": x["Url"], "to": t["Url"], "anchor": x.get("AnchorText")}
            p += 1
            if p >= min(d.get("TotalPages") or 0, 5):
                break
    return {"to": dt.date.today().isoformat(), "target_pages": len(pages),
            "targets_read": min(len(pages), max_targets), "links": links}


def cmd_links(args):
    cur = attempt(bing_links)
    prev = snapshot("links", cur, not args.no_save)
    if "unavailable" in cur:
        return cur
    domains = {}
    for l in cur["links"].values():
        domains.setdefault(l["domain"], []).append(l)
    old = {l["domain"] for l in prev["links"].values()} if prev else set()
    return {"links": len(cur["links"]), "domains": len(domains),
            "target_pages": cur["target_pages"], "targets_read": cur["targets_read"],
            "compared_with": prev and prev["to"],
            "new_domains": sorted(set(domains) - old) if prev else [],
            "lost_domains": sorted(old - set(domains)),
            "by_domain": [{"domain": d, "links": len(v), "example": v[0]["from"], "to": v[0]["to"],
                           "anchor": v[0]["anchor"]}
                          for d, v in sorted(domains.items(), key=lambda x: (-len(x[1]), x[0]))][:args.limit]}


def cmd_gaps(args):
    """Queries we already show for at positions 4-20: the cheapest wins."""
    out = {}
    for kind, fn in (("google", gsc_queries), ("bing", bing_queries)):
        cur = attempt(fn)
        if "unavailable" in cur:
            out[kind] = cur
            continue
        out[kind] = sorted(
            ({"query": q, **r} for q, r in cur["rows"].items()
             if r["position"] and 4 <= r["position"] <= 20 and r["impressions"] >= args.min_impressions),
            key=lambda r: -r["impressions"])[:args.limit]
    return out


# ---------- output ----------

def show(value, depth=0):
    pad = "  " * depth
    if isinstance(value, dict):
        for k, v in value.items():
            if isinstance(v, (dict, list)) and v:
                print(f"{pad}{k}:")
                show(v, depth + 1)
            else:
                print(f"{pad}{k}: {'none' if v in (None, [], {}) else v}")
    else:
        for v in value:
            if isinstance(v, dict):
                print(pad + "- " + " | ".join(f"{k}={x}" for k, x in v.items() if x not in (None, False)))
            else:
                print(f"{pad}- {v}")


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    common = argparse.ArgumentParser(add_help=False)
    common.add_argument("--json", action="store_true")
    common.add_argument("--limit", type=int, default=30)
    common.add_argument("--no-save", action="store_true")
    sub = ap.add_subparsers(dest="cmd", required=True)
    for name, fn in (("check", cmd_check), ("keywords", cmd_keywords), ("rankings", cmd_rankings),
                     ("links", cmd_links), ("gaps", cmd_gaps)):
        p = sub.add_parser(name, parents=[common])
        p.set_defaults(fn=fn)
        if name == "keywords":
            p.add_argument("phrases", nargs="+")
            p.add_argument("--ideas", action="store_true")
            p.add_argument("--country", default="us")
            p.add_argument("--lang", default="en-US")
            p.add_argument("--planner", default=os.environ.get("CT_PLANNER_FILE", str(HOME / "niche-shortlist.json")))
        if name == "gaps":
            p.add_argument("--min-impressions", type=int, default=5)
    args = ap.parse_args(argv)
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    cfg = HOME / "config.json"  # {"CT_BING_KEY_FILE": "...", "CT_GSC_KEY_FILE": "...", ...}: paths only
    if cfg.is_file():
        for k, v in json.loads(cfg.read_text(encoding="utf-8-sig")).items():
            os.environ.setdefault(k, v)
    out = args.fn(args)
    if args.json:
        print(json.dumps(out, indent=1, ensure_ascii=False))
    elif args.cmd == "keywords":
        for r in out["keywords"]:
            show(r)
            print()
    else:
        show(out)


if __name__ == "__main__":
    main()
