#!/usr/bin/env python3
"""Daily $0 OpenRouter auto-refresh for data/models.json and data/candidates.json."""

import json
import math
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

OPENROUTER_URL = "https://openrouter.ai/api/v1/models"
MODELS_PATH = Path("data/models.json")
CANDIDATES_PATH = Path("data/candidates.json")
BENCH_OVERRIDES_PATH = Path("data/bench-overrides.json")
# Lab prices checked by hand on the lab's own pricing page, for when OpenRouter lags or shows a promo.
PRICE_OVERRIDES_PATH = Path("data/price-overrides.json")

WATCHLIST_LABS = frozenset(
    {
        "openai",
        "anthropic",
        "google",
        "x-ai",
        "deepseek",
        "qwen",
        "meta-llama",
        "mistralai",
        "moonshotai",
        "z-ai",
        "minimax",
        "amazon",
        "nvidia",
        "xiaomi",
        "tencent",
    }
)
LAB_NAMES = {
    "openai": "OpenAI", "anthropic": "Anthropic", "google": "Google", "x-ai": "xAI", "deepseek": "DeepSeek",
    "qwen": "Alibaba", "meta-llama": "Meta", "mistralai": "Mistral AI", "moonshotai": "Moonshot AI",
    "z-ai": "Zhipu AI", "minimax": "MiniMax", "amazon": "Amazon", "nvidia": "NVIDIA", "xiaomi": "Xiaomi",
    "tencent": "Tencent",
}
AUTO_ADD_DAYS = 30  # new text models from these labs released in the last 30 days are added automatically
CANDIDATE_WINDOW_DAYS = 14
PRICE_CHANGE_THRESHOLD = 0.05
MAX_NEWS = 40
REQUEST_TIMEOUT_SECONDS = 30
# OpenRouter's top-level price is whichever provider is cheapest that day, so it jumps as resellers
# come and go. We show the lab's own (first-party) price when OpenRouter lists it, else the median
# of the live provider endpoints, else the top-level price.
ENDPOINTS_URL = "https://openrouter.ai/api/v1/models/{slug}/endpoints"
FIRST_PARTY = {
    "openai": ("openai", "azure"), "anthropic": ("anthropic",), "google": ("google",), "x-ai": ("xai",),
    "deepseek": ("deepseek",), "qwen": ("alibaba",), "meta-llama": ("meta",), "mistralai": ("mistral",),
    "moonshotai": ("moonshot",), "z-ai": ("zai", "zhipu"), "minimax": ("minimax",), "amazon": ("amazon",),
    "nvidia": ("nvidia",), "xiaomi": ("xiaomi",), "tencent": ("tencent",),
}


def fetch_openrouter_models() -> list[dict[str, Any]] | None:
    req = urllib.request.Request(
        OPENROUTER_URL,
        headers={
            "Accept": "application/json",
            "User-Agent": "ai-leaderboard-refresh/1.0",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=REQUEST_TIMEOUT_SECONDS) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
    except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
        print(f"OpenRouter unavailable ({exc}); keeping existing {MODELS_PATH}.")
        return None

    models = payload.get("data") if isinstance(payload, dict) else None
    if not isinstance(models, list):
        print(f"Unexpected OpenRouter response shape; keeping existing {MODELS_PATH}.")
        return None
    return [m for m in models if isinstance(m, dict)]


def fetch_endpoints(slug: str) -> list[dict[str, Any]] | None:
    req = urllib.request.Request(
        ENDPOINTS_URL.format(slug=slug),
        headers={"Accept": "application/json", "User-Agent": "ai-leaderboard-refresh/1.0"},
    )
    try:
        with urllib.request.urlopen(req, timeout=REQUEST_TIMEOUT_SECONDS) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
    except (urllib.error.URLError, TimeoutError, OSError, ValueError):
        return None
    data = payload.get("data") if isinstance(payload, dict) else None
    eps = data.get("endpoints") if isinstance(data, dict) else None
    return [e for e in eps if isinstance(e, dict)] if isinstance(eps, list) else None


def pick_price(slug: str, endpoints: list[dict[str, Any]] | None, fallback: dict[str, Any]) -> tuple[float | None, float | None, str]:
    """Return (priceIn, priceOut, source) per 1M tokens. source: first-party | median | openrouter."""
    priced = []
    for e in endpoints or []:
        pr = e.get("pricing") if isinstance(e.get("pricing"), dict) else {}
        p_in, p_out = parse_price_per_m(pr.get("prompt")), parse_price_per_m(pr.get("completion"))
        status = e.get("status")
        if p_in is None or p_out is None or (isinstance(status, (int, float)) and status < 0):
            continue
        priced.append((_norm(str(e.get("provider_name") or e.get("name") or "")), p_in, p_out))
    lab = slug.split("/", 1)[0]
    own = [(i, o) for name, i, o in priced if any(name.startswith(pre) for pre in FIRST_PARTY.get(lab, ()))]
    if own:
        return min(own, key=lambda t: (t[1], t[0])) + ("first-party",)
    if priced:
        ins = sorted(i for _, i, _ in priced)
        outs = sorted(o for _, _, o in priced)
        mid = lambda xs: xs[len(xs) // 2]  # a real price someone charges; with two, the higher one
        return mid(ins), mid(outs), "median"
    return parse_price_per_m(fallback.get("prompt")), parse_price_per_m(fallback.get("completion")), "openrouter"


def parse_price_per_m(raw: Any) -> float | None:
    if raw is None or isinstance(raw, bool):
        return None
    try:
        value = float(raw)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(value) or value < 0:
        return None
    return round(value * 1_000_000, 4)


def unix_to_iso_date(ts: Any) -> str | None:
    if not isinstance(ts, (int, float)) or isinstance(ts, bool) or ts <= 0:
        return None
    try:
        return datetime.fromtimestamp(ts, tz=timezone.utc).strftime("%Y-%m-%d")
    except (OverflowError, OSError, ValueError):
        return None


def price_moved_over_threshold(old: Any, new: float | None) -> bool:
    if new is None or old is None or isinstance(old, bool):
        return False
    try:
        old_val = float(old)
    except (TypeError, ValueError):
        return False
    if not math.isfinite(old_val) or old_val < 0:
        return False
    if old_val == 0:
        return new > 0
    return abs(new - old_val) / old_val > PRICE_CHANGE_THRESHOLD


def format_price(value: float) -> str:
    return f"${value:.4f}".rstrip("0").rstrip(".")


def build_price_news(
    model: dict[str, Any],
    slug: str,
    today_iso: str,
    old_in: Any,
    new_in: float | None,
    old_out: Any,
    new_out: float | None,
) -> dict[str, Any] | None:
    changes: list[str] = []
    deltas: list[float] = []

    for label, old_raw, new_val in (
        ("Input", old_in, new_in),
        ("Output", old_out, new_out),
    ):
        if not price_moved_over_threshold(old_raw, new_val) or new_val is None:
            continue
        old_val = float(old_raw)
        deltas.append(new_val - old_val)
        pct = f"{((new_val - old_val) / old_val) * 100:+.1f}%" if old_val > 0 else "from free"
        changes.append(f"{label} {format_price(old_val)} -> {format_price(new_val)}/1M ({pct})")

    if not changes:
        return None

    name = model.get("name") or slug
    if all(d < 0 for d in deltas):
        title = f"{name} price cut"
    elif all(d > 0 for d in deltas):
        title = f"{name} price increase"
    else:
        title = f"{name} pricing updated"

    return {
        "date": today_iso,
        "lab": model.get("lab") or slug.split("/", 1)[0],
        "type": "price",
        "title": title,
        "summary": "; ".join(changes),
        "model": model.get("id") or slug,
        "url": f"https://openrouter.ai/{slug}",
        "auto": True,
    }


def _norm(text: str) -> str:
    """Lowercase, drop the 'Lab: ' prefix OpenRouter puts on names, keep letters and digits."""
    text = text.split(":", 1)[-1] if ":" in text else text
    return "".join(ch for ch in text.lower() if ch.isalnum())


def auto_match_slugs(models: list[dict[str, Any]], or_models: list[dict[str, Any]]) -> None:
    """Fill a missing `openrouter` slug when exactly one OpenRouter model has the same normalised name."""
    by_name: dict[str, list[str]] = {}
    for om in or_models:
        if isinstance(om.get("id"), str) and isinstance(om.get("name"), str):
            by_name.setdefault(_norm(om["name"]), []).append(om["id"])
    for model in models:
        if not isinstance(model, dict) or model.get("openrouter"):
            continue
        hits = [s for s in by_name.get(_norm(str(model.get("name", ""))), []) if ":" not in s]
        if len(hits) == 1:
            model["openrouter"] = hits[0]
            print(f"Matched {model.get('name')} -> {hits[0]}")
        else:
            print(f"No unique OpenRouter match for {model.get('name')} ({len(hits)} hits); set its slug by hand.")


def _dated_base(slug: str) -> str:
    """Strip a trailing date/version stamp: deepseek-v4.1-flash-1214 -> deepseek-v4.1-flash."""
    import re
    return re.sub(r"-(\d{4}|\d{6}|\d{8}|\d{4}-\d{2}-\d{2})$", "", slug)


def _ctx_label(ctx: Any) -> str:
    if not isinstance(ctx, int) or ctx <= 0:
        return "unknown"
    return f"{ctx / 1_000_000:g}M" if ctx >= 1_000_000 else f"{round(ctx / 1000)}K"


def new_model_entry(om: dict[str, Any], today_iso: str) -> dict[str, Any] | None:
    """Build a models.json entry for a brand-new OpenRouter model, or None if it should not be added."""
    slug = om.get("id")
    if not isinstance(slug, str) or "/" not in slug or ":" in slug:
        return None
    lab_key = slug.split("/", 1)[0].lower()
    if lab_key not in LAB_NAMES:
        return None
    name = str(om.get("name") or slug).split(":", 1)[-1].strip()
    if "(free)" in name.lower() or slug.endswith("-free"):
        return None
    arch = om.get("architecture") if isinstance(om.get("architecture"), dict) else {}
    outs = arch.get("output_modalities") or []
    if (outs and "text" not in outs) or any(o in outs for o in ("image", "audio", "video")):
        return None  # image, audio or video generators (some list text output too)
    pricing = om.get("pricing") if isinstance(om.get("pricing"), dict) else {}
    p_in, p_out = parse_price_per_m(pricing.get("prompt")), parse_price_per_m(pricing.get("completion"))
    if not p_in or not p_out:
        return None  # free, router or unpriced listings
    ctx = om.get("context_length")
    top = om.get("top_provider") if isinstance(om.get("top_provider"), dict) else {}
    max_out = top.get("max_completion_tokens")
    params = om.get("supported_parameters") or []
    short = slug.split("/", 1)[1]
    mid = "".join(ch if ch.isalnum() else "-" for ch in short.lower()).strip("-")
    while "--" in mid:
        mid = mid.replace("--", "-")
    return {
        "id": mid,
        "name": name,
        "lab": LAB_NAMES[lab_key],
        "open": bool(om.get("hugging_face_id")),
        "released": unix_to_iso_date(om.get("created")),
        "context": ctx if isinstance(ctx, int) and ctx > 0 else None,
        "maxOutput": max_out if isinstance(max_out, int) and max_out > 0 else None,
        "priceIn": p_in,
        "priceOut": p_out,
        "modalities": [m for m in (arch.get("input_modalities") or ["text"]) if isinstance(m, str)],
        "reasoning": "reasoning" in params or "include_reasoning" in params,
        "bench": {"aaIndex": None, "gpqa": None, "hle": None, "swe": None, "arena": None},
        "notes": f"Added automatically from OpenRouter on {today_iso}. Quality score pending.",
        "sources": [f"https://openrouter.ai/{slug}"],
        "openrouter": slug,
        "uses": [],
        "auto": True,
    }


def write_json(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def main() -> int:
    if not MODELS_PATH.exists():
        print(f"Missing {MODELS_PATH}; nothing to refresh.")
        return 1

    or_models = fetch_openrouter_models()
    if or_models is None:
        return 0

    or_by_slug = {
        m["id"]: m
        for m in or_models
        if isinstance(m.get("id"), str) and m["id"]
    }

    data = json.loads(MODELS_PATH.read_text(encoding="utf-8"))
    models = data.get("models") if isinstance(data.get("models"), list) else []
    existing_news = data.get("news") if isinstance(data.get("news"), list) else []

    auto_match_slugs(models, or_models)
    price_overrides = {}
    if PRICE_OVERRIDES_PATH.exists():
        price_overrides = json.loads(PRICE_OVERRIDES_PATH.read_text(encoding="utf-8")).get("prices", {})

    now = datetime.now(timezone.utc)
    today_iso = now.date().isoformat()

    matched = 0
    new_news: list[dict[str, Any]] = []
    existing_slugs: set[str] = set()

    for model in models:
        if not isinstance(model, dict):
            continue
        slug = model.get("openrouter")
        if not isinstance(slug, str) or not slug:
            continue
        existing_slugs.add(slug)

        or_model = or_by_slug.get(slug)
        if or_model is None:
            continue
        matched += 1

        ctx = or_model.get("context_length")
        if isinstance(ctx, int) and not isinstance(ctx, bool) and ctx > 0:
            model["context"] = ctx

        pricing = or_model.get("pricing") if isinstance(or_model.get("pricing"), dict) else {}
        hold = model.get("priceHoldUntil")  # hand-set price for an announced change OpenRouter hasn't shown yet
        if isinstance(hold, str) and today_iso < hold:
            continue
        model.pop("priceHoldUntil", None)
        po = price_overrides.get(model.get("id"))
        if isinstance(po, dict) and isinstance(po.get("priceIn"), (int, float)) and isinstance(po.get("priceOut"), (int, float)):
            new_in, new_out, source = float(po["priceIn"]), float(po["priceOut"]), "lab-page"
        else:
            new_in, new_out, source = pick_price(slug, fetch_endpoints(slug), pricing)
        source_changed = model.get("priceSource") != source  # a switch of price source is not a real price move
        model["priceSource"] = source

        news_item = None if source_changed else build_price_news(
            model=model,
            slug=slug,
            today_iso=today_iso,
            old_in=model.get("priceIn"),
            new_in=new_in,
            old_out=model.get("priceOut"),
            new_out=new_out,
        )
        if news_item is not None:
            new_news.append(news_item)

        if new_in is not None:
            model["priceIn"] = new_in
        if new_out is not None:
            model["priceOut"] = new_out

        if model.get("released") is None:
            released = unix_to_iso_date(or_model.get("created"))
            if released is not None:
                model["released"] = released

    combined_news = new_news + existing_news
    combined_news.sort(key=lambda item: str(item.get("date") or ""), reverse=True)
    data["news"] = combined_news[:MAX_NEWS]
    data["updated"] = today_iso

    # Add brand-new models automatically so lists never miss a release.
    add_cutoff = (now - timedelta(days=AUTO_ADD_DAYS)).timestamp()
    known_ids = {m.get("id") for m in models if isinstance(m, dict)}
    known_bases = {_dated_base(s) for s in existing_slugs}
    added: list[str] = []
    for om in sorted(or_models, key=lambda m: m.get("created") or 0):
        slug = om.get("id")
        created = om.get("created")
        if not isinstance(slug, str) or slug in existing_slugs or not isinstance(created, (int, float)) or created < add_cutoff:
            continue
        if _dated_base(slug) in known_bases:
            continue  # a dated snapshot of a model we already track
        entry = new_model_entry(om, today_iso)
        if entry is None or entry["id"] in known_ids:
            continue
        models.append(entry)
        known_ids.add(entry["id"]); existing_slugs.add(slug); known_bases.add(_dated_base(slug))
        added.append(entry["name"])
        new_news.append({
            "date": today_iso, "lab": entry["lab"], "type": "new_model",
            "title": f"New model: {entry['name']}",
            "summary": f"{format_price(entry['priceIn'])} in / {format_price(entry['priceOut'])} out per 1M tokens, {_ctx_label(entry['context'])} context",
            "model": entry["id"], "url": f"https://openrouter.ai/{slug}", "auto": True,
        })
    if added:
        data["news"] = (new_news + existing_news)[:MAX_NEWS]
        print("Added new models: " + ", ".join(added))

    # Quality scores kept in data/bench-overrides.json win over stored ones (new models start with none).
    if BENCH_OVERRIDES_PATH.exists():
        scores = json.loads(BENCH_OVERRIDES_PATH.read_text(encoding="utf-8")).get("scores", {})
        for model in models:
            sc = scores.get(model.get("id")) if isinstance(model, dict) else None
            if isinstance(sc, dict) and "aaIndex" in sc and sc["aaIndex"] is None:
                model.setdefault("bench", {})["aaIndex"] = None  # explicit clear: score was wrong or not on the current index
                continue
            if isinstance(sc, dict) and isinstance(sc.get("aaIndex"), (int, float)):
                bench = model.setdefault("bench", {})
                bench["aaIndex"] = sc["aaIndex"]
                if model.get("auto") and "Quality score pending" in str(model.get("notes", "")):
                    model["notes"] = model["notes"].replace(" Quality score pending.", "")

    # Sanity check: flag quality scores that look wrong for the model's tier, hide them, and log them
    # in data/quality-flags.json for the daily quality-score task to fix with a sourced number.
    flags = []
    scored = [m for m in models if isinstance(m, dict) and isinstance((m.get("bench") or {}).get("aaIndex"), (int, float))]
    score_of = {id(m): m["bench"]["aaIndex"] for m in scored}  # read all scores before hiding any
    for m in scored:
        q = score_of[id(m)]
        out = m.get("priceOut") or 0
        peers = sorted(score_of[id(x)] for x in scored if x is not m and x.get("priceOut") and out and 0.33 <= x["priceOut"] / out <= 3)
        median = peers[len(peers) // 2] if peers else None
        reason = None
        if q < 10:
            reason = f"score {q} is below 10, lower than any current chat model"
        elif median is not None and len(peers) >= 3 and abs(q - median) > 25:
            reason = f"score {q} is {abs(q - median):.0f} points from the median ({median}) of models at a similar price"
        if reason:
            flags.append({"id": m["id"], "name": m.get("name"), "aaIndex": q, "reason": reason, "date": today_iso})
            m["bench"]["aaIndex"] = None
            print(f"Quality flag: {m['id']}: {reason}; hidden until a sourced score is added.")
    write_json(Path("data/quality-flags.json"), {"updated": today_iso, "flags": flags})

    cutoff_ts = (now - timedelta(days=CANDIDATE_WINDOW_DAYS)).timestamp()
    candidates: list[dict[str, Any]] = []
    for or_model in or_models:
        slug = or_model.get("id")
        if not isinstance(slug, str) or "/" not in slug or slug in existing_slugs:
            continue
        if slug.split("/", 1)[0].lower() not in WATCHLIST_LABS:
            continue

        created = or_model.get("created")
        if not isinstance(created, (int, float)) or isinstance(created, bool) or created < cutoff_ts:
            continue
        created_iso = unix_to_iso_date(created)
        if created_iso is None:
            continue

        pricing = or_model.get("pricing") if isinstance(or_model.get("pricing"), dict) else {}
        ctx = or_model.get("context_length")
        candidates.append(
            {
                "slug": slug,
                "name": or_model.get("name") or slug,
                "created": created_iso,
                "context": ctx if isinstance(ctx, int) and not isinstance(ctx, bool) and ctx > 0 else None,
                "prices": {
                    "in": parse_price_per_m(pricing.get("prompt")),
                    "out": parse_price_per_m(pricing.get("completion")),
                },
            }
        )

    candidates.sort(key=lambda c: c["slug"])
    candidates.sort(key=lambda c: c["created"], reverse=True)

    write_json(MODELS_PATH, data)
    write_json(CANDIDATES_PATH, candidates)

    print(
        f"Refreshed {matched}/{len(models)} models, "
        f"{len(new_news)} price changes, {len(candidates)} candidates ({today_iso})."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
