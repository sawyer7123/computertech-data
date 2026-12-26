#!/usr/bin/env python3
"""Site health watch for computertech.co. Stdlib only, no keys.

Checks, each run:
  - key pages (home, /tools/, /errors/, /local-ai-lab/, robots.txt, sitemap) plus every
    /tools/ and /errors/ page linked from them: status code, response time, title present,
    no accidental noindex on pages that should be indexed
  - a rotating sample of sitemap URLs (all of them get covered over a few days)
  - every /go/ affiliate link found on those pages: the redirect works and the merchant page
    is not 404/410/5xx (403/429 from merchants just means they block bots, so it is a warning)
  - TLS certificate days left
Writes data/site-health.json: current status, the problems, and a short history.
Exit code is 0 either way; the workflow opens or closes the alert issue from the JSON.
"""
import concurrent.futures as cf
import datetime
import http.client
import json
import os
import pathlib
import re
import socket
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

# Some affiliate targets (e.g. higgsfield.ai) send >100 response headers; stdlib's default
# limit raises HTTPException and looked like an outage. Browsers have no such cap.
http.client._MAXHEADERS = 1000

SITE = "https://computertech.co"
HOST = "computertech.co"
UA = "computertech-health-check-bot/1.0 (+https://computertech.co)"  # "bot" so the money hub flags our /go/ hits as bots
SLOW_MS = 4000          # a page slower than this (full HTML download) counts as slow
SAMPLE = 40             # sitemap URLs checked per run
KEY_PAGES = ["/", "/tools/", "/errors/", "/local-ai-lab/"]
NOINDEX_OK = ("/go/", "/wp-", "/feed", "/tag/", "/author/")
D = pathlib.Path(__file__).resolve().parent.parent / "data"
OUT = D / "site-health.json"


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None


NOREDIR = urllib.request.build_opener(NoRedirect)
CTX = ssl.create_default_context()


def fetch(url, follow=True, read=True, timeout=20):
    """Returns dict(code, ms, final, location, body)."""
    t = time.time()
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "text/html,*/*"})
    opener = urllib.request.build_opener() if follow else NOREDIR
    r = {"url": url, "code": 0, "ms": 0, "final": url, "location": None, "body": "", "err": None}
    try:
        resp = opener.open(req, timeout=timeout)
        r["code"] = resp.status
        r["final"] = resp.geturl()
        if read:
            r["body"] = resp.read(1_500_000).decode("utf-8", "replace")
    except urllib.error.HTTPError as x:
        r["code"] = x.code
        r["location"] = x.headers.get("Location")
    except Exception as x:  # DNS, timeout, TLS, reset
        r["err"] = type(x).__name__ + ": " + str(x)[:120]
    r["ms"] = int((time.time() - t) * 1000)
    return r


def star_blocks_all(robots):
    """True only if the "User-agent: *" group has "Disallow: /" (other bots' groups don't count)."""
    agents, in_rules, star = [], False, False
    for line in robots.splitlines():
        line = line.split("#", 1)[0].strip()
        if ":" not in line:
            continue
        k, v = (x.strip() for x in line.split(":", 1))
        k = k.lower()
        if k == "user-agent":
            if in_rules:
                agents, in_rules = [], False
            agents.append(v)
        elif k in ("disallow", "allow"):
            in_rules = True
            if k == "disallow" and v == "/" and "*" in agents:
                star = True
    return star


def polite_fetch(url):
    """For the bulk page checks: one retry after a pause on 429/503 (busy server, not broken)."""
    r = fetch(url)
    if r["code"] in (429, 503) or r["err"]:
        time.sleep(8)
        r = fetch(url)
    time.sleep(0.5)
    return r


def links(html, base):
    out = set()
    for h in re.findall(r'href=["\']([^"\'#]+)', html):
        u = urllib.parse.urljoin(base, h.strip())
        p = urllib.parse.urlparse(u)
        if p.netloc.replace("www.", "") == HOST:
            out.add(p._replace(query="", fragment="").geturl())
    return out


def page_problems(r, path):
    probs = []
    if r["err"]:
        return [f"{path} unreachable ({r['err']})"]
    if r["code"] >= 400:
        return [f"{path} returns HTTP {r['code']}"]
    if r["ms"] > SLOW_MS:
        probs.append(f"{path} slow ({r['ms']} ms)")
    b = r["body"]
    if "<html" in b[:3000].lower():
        if not re.search(r"<title>[^<]{3,}</title>", b, re.I):
            probs.append(f"{path} has no <title>")
        if not path.startswith(NOINDEX_OK) and re.search(
                r'<meta[^>]+name=["\']robots["\'][^>]+noindex', b, re.I):
            if path in KEY_PAGES or path.startswith(("/tools/", "/errors/")):
                probs.append(f"{path} is set to noindex")
    return probs


def sitemap_urls():
    urls = []
    idx = fetch(SITE + "/sitemap_index.xml")
    if idx["code"] != 200:
        return None, [f"sitemap_index.xml returns {idx['code'] or idx['err']}"]
    ns = {"s": "http://www.sitemaps.org/schemas/sitemap/0.9"}
    try:
        maps = [e.text for e in ET.fromstring(idx["body"]).findall("s:sitemap/s:loc", ns)]
        for m in maps[:20]:
            sm = fetch(m)
            if sm["code"] == 200:
                urls += [e.text for e in ET.fromstring(sm["body"]).findall("s:url/s:loc", ns)]
    except ET.ParseError as x:
        return None, [f"sitemap XML does not parse ({x})"]
    return sorted(set(urls)), []


def check_go(url):
    """/go/ link: must redirect; the merchant must not be dead."""
    first = fetch(url, follow=False, read=False)
    path = urllib.parse.urlparse(url).path
    if first["err"]:
        return url, "broken", f"{path} unreachable ({first['err']})", None
    if first["code"] not in (301, 302, 303, 307, 308) or not first["location"]:
        return url, "broken", f"{path} does not redirect (HTTP {first['code']})", None
    dest = urllib.parse.urljoin(url, first["location"])
    if urllib.parse.urlparse(dest).netloc.replace("www.", "") == HOST:
        return url, "broken", f"{path} redirects back to our own site ({dest})", dest
    m = fetch(dest, read=False)
    host = urllib.parse.urlparse(dest).netloc
    if m["err"]:
        return url, "broken", f"{path} -> {host} unreachable ({m['err']})", dest
    if m["code"] in (404, 410) or m["code"] >= 500:
        return url, "broken", f"{path} -> {host} returns HTTP {m['code']}", dest
    if m["code"] in (401, 403, 429, 999):
        return url, "blocked", f"{path} -> {host} blocks bots (HTTP {m['code']}), check by hand", dest
    return url, "ok", None, dest


def cert_days():
    try:
        with socket.create_connection((HOST, 443), timeout=10) as s:
            with CTX.wrap_socket(s, server_hostname=HOST) as t:
                exp = ssl.cert_time_to_seconds(t.getpeercert()["notAfter"])
        return int((exp - time.time()) / 86400)
    except Exception:
        return None


def main():
    now = datetime.datetime.now(datetime.timezone.utc)
    stamp = now.strftime("%Y-%m-%dT%H:%M:%SZ")
    problems, warnings = [], []

    pages = {p: fetch(SITE + p) for p in KEY_PAGES}
    for p, r in pages.items():
        problems += page_problems(r, p)
    for p in ("/robots.txt",):
        r = fetch(SITE + p)
        if r["code"] != 200:
            problems.append(f"{p} returns {r['code'] or r['err']}")
        elif star_blocks_all(r["body"]):
            problems.append("robots.txt blocks the whole site for all crawlers (User-agent: * / Disallow: /)")

    found = set()
    for p, r in pages.items():
        found |= links(r["body"], SITE + p)
    tool_pages = sorted(u for u in found if re.search(r"/(tools|errors)/[^/]+/?$", u))
    go = {u for u in found if "/go/" in u}

    smap, sm_probs = sitemap_urls()
    problems += sm_probs
    sample = []
    if smap:
        day = now.timetuple().tm_yday * 4 + now.hour // 6
        start = (day * SAMPLE) % len(smap)
        sample = (smap + smap)[start:start + min(SAMPLE, len(smap))]

    extra = [u for u in dict.fromkeys(tool_pages + sample) if urllib.parse.urlparse(u).path not in pages]
    with cf.ThreadPoolExecutor(2) as ex:   # WordPress has few PHP workers: stay gentle
        res = list(ex.map(polite_fetch, extra))
    slow, busy = [], []
    for r in res:
        path = urllib.parse.urlparse(r["url"]).path
        pp = page_problems(r, path)
        if r["code"] in (429, 503):
            busy.append(path)
            continue
        problems += [x for x in pp if "slow" not in x]
        slow += [x for x in pp if "slow" in x]
        go |= {u for u in links(r["body"], r["url"]) if "/go/" in u}
    for p, r in pages.items():
        slow += [x for x in page_problems(r, p) if "slow" in x]
    problems = [x for x in problems if "slow" not in x]
    if busy:
        msg = f"{len(busy)} of {len(res)} pages answered 503/429 (server busy) even after a retry, e.g. {busy[0]}"
        (problems if len(busy) > len(res) // 2 else warnings).append(msg)
    # one slow page is noise; several at once is a real problem
    (problems if len(slow) >= 3 else warnings).extend(slow)

    # /go/ links are checked once a day (the 6-12 UTC run, or a manual run) so the
    # click log is not padded; other runs carry the last result forward.
    old = json.loads(OUT.read_text()) if OUT.exists() else {}
    go_results = {}
    if not (now.hour // 6 == 1 or os.environ.get("CHECK_GO") == "1"):
        go_results = old.get("goLinks", {})
        for path, g in go_results.items():
            if g.get("state") == "broken":
                problems.append(f"{path} was broken at the last daily /go/ check")
        go = set()
    with cf.ThreadPoolExecutor(3) as ex:
        for url, state, msg, dest in ex.map(check_go, sorted(go)):
            go_results[urllib.parse.urlparse(url).path] = {"state": state, "dest": dest}
            if state == "broken":
                problems.append(msg)
            elif state == "blocked":
                warnings.append(msg)

    days = cert_days()
    if days is None:
        warnings.append("could not read the TLS certificate")
    elif days < 14:
        problems.append(f"TLS certificate expires in {days} days")

    home = pages["/"]
    hist = (old.get("history", []) + [{
        "t": stamp, "ok": not problems, "homeCode": home["code"], "homeMs": home["ms"],
        "problems": len(problems), "pagesChecked": len(pages) + len(extra), "goChecked": len(go)}])[-120:]
    out = {
        "updated": stamp,
        "status": "alert" if problems else "ok",
        "problems": sorted(set(problems)),
        "warnings": sorted(set(warnings)),
        "home": {"code": home["code"], "ms": home["ms"]},
        "certDaysLeft": days,
        "pagesChecked": len(pages) + len(extra),
        "sitemapUrls": len(smap or []),
        "goLinks": go_results,
        "history": hist,
    }
    OUT.write_text(json.dumps(out, indent=1))
    print(out["status"], len(problems), "problems,", len(warnings), "warnings,",
          out["pagesChecked"], "pages,", len(go), "/go/ links checked this run")
    for p in out["problems"]:
        print("PROBLEM:", p)


if __name__ == "__main__":
    main()
