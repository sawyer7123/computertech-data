"""Keep a dated history of AI model prices and capabilities.

Writes data/history/models/YYYY-MM-DD.json (one compact snapshot per day) and
data/history/models-index.json (dates available). Run after refresh_models.py.
`--backfill` rebuilds past days from the git history of data/models.json.
"""
import json, subprocess, sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "history" / "models"
FIELDS = ("priceIn", "priceOut", "context", "maxOutput", "reasoning")


def compact(data):
    rows = {}
    for m in data.get("models", []):
        b = m.get("bench") or {}
        q = b.get("aaIndex") or (round((b["arena"] - 1000) / 8) if b.get("arena") else None)
        rows[m["id"]] = {**{k: m.get(k) for k in FIELDS}, "quality": q}
    return rows


def write(day, data):
    OUT.mkdir(parents=True, exist_ok=True)
    snap = {"date": day, "source": "https://github.com/sawyer7123/computertech-data/blob/main/data/models.json", "models": compact(data)}
    (OUT / f"{day}.json").write_text(json.dumps(snap, separators=(",", ":"), sort_keys=True) + "\n")


def index():
    days = sorted(p.stem for p in OUT.glob("*.json"))
    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    (OUT.parent / "models-index.json").write_text(json.dumps({"updated": now, "dates": days}, indent=1) + "\n")
    # One file of changes per model: a point is kept only when something changed.
    series = {}
    for day in days:
        for mid, row in json.loads((OUT / f"{day}.json").read_text())["models"].items():
            pts = series.setdefault(mid, [])
            if not pts or {k: v for k, v in pts[-1].items() if k != "date"} != row:
                pts.append({"date": day, **row})
    (OUT.parent / "models-changes.json").write_text(json.dumps({"updated": now, "firstDate": days[0] if days else None, "models": series}, separators=(",", ":"), sort_keys=True) + "\n")


def backfill():
    log = subprocess.run(["git", "-C", str(ROOT), "log", "--format=%H %cs", "--", "data/models.json"], capture_output=True, text=True, check=True).stdout.split("\n")
    seen = set()
    for line in log:  # newest first: keep the last version of each day
        if not line.strip():
            continue
        sha, day = line.split()
        if day in seen or (OUT / f"{day}.json").exists():
            seen.add(day)
            continue
        seen.add(day)
        blob = subprocess.run(["git", "-C", str(ROOT), "show", f"{sha}:data/models.json"], capture_output=True, text=True)
        if blob.returncode == 0:
            write(day, json.loads(blob.stdout))


if __name__ == "__main__":
    if "--backfill" in sys.argv:
        backfill()
    write(datetime.now(timezone.utc).date().isoformat(), json.loads((ROOT / "data" / "models.json").read_text()))
    index()
