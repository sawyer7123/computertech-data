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
    }
)
CANDIDATE_WINDOW_DAYS = 14
PRICE_CHANGE_THRESHOLD = 0.05
MAX_NEWS = 40
REQUEST_TIMEOUT_SECONDS = 30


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
        new_in = parse_price_per_m(pricing.get("prompt"))
        new_out = parse_price_per_m(pricing.get("completion"))

        news_item = build_price_news(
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
