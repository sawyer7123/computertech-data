#!/usr/bin/env python3
"""Daily health check for data/directory.json. Stdlib only, no keys.
up = any HTTP response below 500 (401/403/405 mean 'reachable, auth required'); down = network error or 5xx.
Writes data/directory-health.json (current status + last 30 checks per entry)."""
import json, time, urllib.request, urllib.error, datetime, concurrent.futures as cf, pathlib
D = pathlib.Path(__file__).resolve().parent.parent / "data"
entries = json.loads((D / "directory.json").read_text())["entries"]
hp = D / "directory-health.json"
old = json.loads(hp.read_text()) if hp.exists() else {"entries": {}}

def check(e):
    t = time.time()
    req = urllib.request.Request(e["checkUrl"], headers={"User-Agent": "computertech-health-check/1.0 (+https://computertech.co)"})
    try:
        code = urllib.request.urlopen(req, timeout=12).status
    except urllib.error.HTTPError as x:
        code = x.code
    except Exception:
        code = 0
    ms = int((time.time() - t) * 1000)
    return e["id"], {"code": code, "ok": 0 < code < 500, "ms": ms}

now = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
with cf.ThreadPoolExecutor(8) as ex:
    res = dict(ex.map(check, entries))
out = {}
for id, r in res.items():
    hist = (old["entries"].get(id, {}).get("history", []) + [{"t": now, **r}])[-30:]
    up = sum(h["ok"] for h in hist)
    out[id] = {"status": "up" if r["ok"] else "down", "httpCode": r["code"], "latencyMs": r["ms"], "lastChecked": now,
               "uptimePct": round(100 * up / len(hist), 1), "checks": len(hist), "history": hist}
hp.write_text(json.dumps({"updated": now, "entries": out}, indent=1))
print(sum(v["status"] == "up" for v in out.values()), "up of", len(out))
