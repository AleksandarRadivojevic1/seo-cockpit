"""Microsoft Clarity Data Export API: fetch, guard and parse.

Clarity allows 10 requests per project per day and only ever returns the
last 24, 48 or 72 hours, rolling from the moment of the call. A pull that is
missed or wasted can never be repeated, so this module is built around three
rules:

* Every call is recorded (``clarity_calls``), and every successful body is
  kept verbatim (``clarity_raw``), so a parsing mistake is fixed by
  re-reading stored bodies rather than by new calls.
* ``plan_requests`` decides what to call: a request type already pulled
  successfully in the last ``MIN_HOURS_BETWEEN`` hours is skipped, and no
  site makes more than ``MAX_CALLS_PER_DAY`` calls in any 24 hours, failures
  included. The run-now button therefore cannot burn the quota.
* A failed call writes no data rows, only its call record: "could not look"
  never reads as "looked and found nothing". A successful pull with no
  sessions writes an explicit zero row.

Response shape (verified against a live call on 2026-12-14 for the totals
request; per-URL rows follow the same fields plus a ``Url`` key, as read by
several public clients, and are matched case-insensitively until a real one
is seen):

    [{"metricName": "Traffic", "information": [{"totalSessionCount": 0, ...}]},
     {"metricName": "Device", "information": [{"name": "PC", "sessionsCount": "3"}]},
     {"metricName": "PopularPages", "information": [{"url": "...", "visitsCount": "2"}]},
     ...]

Numbers arrive as ints, floats or numeric strings, and as ``null`` when there
were no sessions; ``_num`` accepts all of them.

The token is never logged, stored or put in an error message.
"""

from __future__ import annotations

import datetime
import json
import logging
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable

logger = logging.getLogger(__name__)

ENDPOINT = "https://www.clarity.ms/export-data/api/v1/project-live-insights"
TOKENS_FILENAME = "clarity-tokens.json"
TIMEOUT_SECONDS = 60

# The 24 hours before the call. Run once a day, consecutive pulls tile time.
NUM_DAYS = 1
# Request label -> dimension1 (None for the site-wide request).
REQUESTS: tuple[tuple[str, str | None], ...] = (("totals", None), ("url", "URL"))
# A request type pulled successfully this recently is not pulled again. Below
# 24 so a run that drifts a little earlier the next day still collects.
MIN_HOURS_BETWEEN = 20
# Hard cap per site in any 24 hours, failed calls included. Clarity allows
# 10; the rest stays free for a manual check from Clarity's own tooling.
MAX_CALLS_PER_DAY = 6

# Session-share behaviour metrics: Clarity name -> stored name.
FRICTION_METRICS = {
    "DeadClickCount": "dead_click",
    "RageClickCount": "rage_click",
    "QuickbackClick": "quickback",
    "ExcessiveScroll": "excessive_scroll",
    "ScriptErrorCount": "script_error",
    "ErrorClickCount": "error_click",
}

# Site-wide distributions in the totals response: Clarity name ->
# (stored dimension, label key, count key).
DISTRIBUTIONS = {
    "Browser": ("browser", "name", "sessionscount"),
    "Device": ("device", "name", "sessionscount"),
    "OS": ("os", "name", "sessionscount"),
    "Country": ("country", "name", "sessionscount"),
    "PageTitle": ("page_title", "name", "sessionscount"),
    "ReferrerUrl": ("referrer", "name", "sessionscount"),
    "PopularPages": ("page", "url", "visitscount"),
}

# Statuses after which nothing else should be tried this run: a bad token is
# bad for every request, and a 429 means the day's quota is gone.
STOP_STATUSES = {401, 403, 429}


class ClarityError(Exception):
    """A failed Clarity call. ``status`` is the HTTP status, or None."""

    def __init__(self, message: str, status: int | None = None):
        super().__init__(message)
        self.status = status


@dataclass
class ClarityPull:
    """Parsed rows from one successful call (window_end is the call time)."""

    totals: dict | None = None
    pages: list[dict] = field(default_factory=list)
    friction: list[dict] = field(default_factory=list)
    distributions: list[dict] = field(default_factory=list)


def load_tokens(path: str | Path) -> dict[str, str]:
    """Read ``{slug: token}`` from the tokens file. Never raises.

    A missing file means no site has Clarity. A malformed file is logged
    (never its contents) and treated as empty, so it cannot stop a run.
    """
    p = Path(path)
    if not p.exists():
        return {}
    try:
        raw = json.loads(p.read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        logger.warning("could not read %s (%s); Clarity disabled", p.name, type(e).__name__)
        return {}
    if not isinstance(raw, Mapping):
        logger.warning("%s is not a JSON object; Clarity disabled", p.name)
        return {}
    tokens = {}
    for slug, token in raw.items():
        if isinstance(token, str) and token.strip():
            tokens[str(slug)] = token.strip()
        else:
            logger.warning("%s: empty or non-string token for %s; ignoring it", p.name, slug)
    return tokens


def tokens_path_for(service_account_path: str | Path) -> Path:
    """The tokens file lives beside the service account key, in secrets/."""
    return Path(service_account_path).parent / TOKENS_FILENAME


def _http_get(url: str, token: str) -> tuple[int, str]:
    request = urllib.request.Request(
        url,
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS) as response:
            return response.status, response.read().decode("utf-8")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", errors="replace")


def fetch(
    token: str,
    dimension: str | None,
    *,
    http_get: Callable[[str, str], tuple[int, str]] = _http_get,
) -> str:
    """One Data Export call; returns the raw body or raises ``ClarityError``.

    The error carries the HTTP status and a short slice of the response body,
    never the token or the request headers.
    """
    params = {"numOfDays": str(NUM_DAYS)}
    if dimension:
        params["dimension1"] = dimension
    url = f"{ENDPOINT}?{urllib.parse.urlencode(params)}"
    try:
        status, body = http_get(url, token)
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        raise ClarityError(f"network error: {type(e).__name__}") from None
    if status != 200:
        detail = " ".join(body.split())[:120]
        raise ClarityError(f"HTTP {status}: {detail}" if detail else f"HTTP {status}", status)
    try:
        data = json.loads(body)
    except ValueError:
        raise ClarityError("response is not JSON", status) from None
    if not isinstance(data, list):
        raise ClarityError("response is not a list of metrics", status)
    return body


def plan_requests(
    calls: Iterable[Mapping], now: datetime.datetime
) -> tuple[list[tuple[str, str | None]], str | None]:
    """Which requests to make now, given this site's recent call records.

    ``calls`` are ``{"called_at": iso, "request": str, "ok": bool}`` rows.
    Returns ``(requests, note)``: ``note`` explains a skip forced by the call
    cap (worth reporting), and is None for the ordinary "pulled recently".
    """
    recent_cutoff = now - datetime.timedelta(hours=MIN_HOURS_BETWEEN)
    day_cutoff = now - datetime.timedelta(hours=24)
    pulled_recently: set[str] = set()
    calls_today = 0
    for call in calls:
        at = datetime.datetime.fromisoformat(call["called_at"])
        if at > day_cutoff:
            calls_today += 1
        if call["ok"] and at > recent_cutoff:
            pulled_recently.add(call["request"])
    wanted = [r for r in REQUESTS if r[0] not in pulled_recently]
    allowed = max(0, MAX_CALLS_PER_DAY - calls_today)
    if len(wanted) > allowed:
        skipped = ", ".join(label for label, _ in wanted[allowed:])
        note = f"call cap reached ({calls_today} calls in 24 h); skipped {skipped}"
        return wanted[:allowed], note
    return wanted, None


# --- parsing ---------------------------------------------------------------


def _num(value) -> float | None:
    """A Clarity number (int, float or numeric string) or None."""
    if value is None or value == "":
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _int(value) -> int | None:
    n = _num(value)
    return None if n is None else int(round(n))


def _lower(row: Mapping) -> dict:
    return {str(k).lower(): v for k, v in row.items()}


def _metrics(body: str) -> dict[str, list[dict]]:
    """metricName -> list of rows with lower-cased keys."""
    out: dict[str, list[dict]] = {}
    for metric in json.loads(body):
        if not isinstance(metric, Mapping):
            continue
        name = str(metric.get("metricName") or "")
        rows = metric.get("information") or []
        out[name] = [_lower(r) for r in rows if isinstance(r, Mapping)]
    return out


def clean_path(url: str | None) -> str | None:
    """A page URL as its path only: no host, query string or fragment."""
    if not url:
        return None
    parts = urllib.parse.urlsplit(str(url).strip())
    path = parts.path or "/"
    return path if path.startswith("/") else "/" + path


def referrer_host(url: str | None) -> str:
    """A referrer as host only; no referrer is direct traffic."""
    if not url:
        return "(direct)"
    host = urllib.parse.urlsplit(str(url).strip()).hostname
    return host or "(direct)"


def _first(rows: list[dict]) -> dict:
    return rows[0] if rows else {}


def _friction_row(row: Mapping) -> dict:
    return {
        "sessions": _int(row.get("sessionscount")),
        "sessions_pct": _num(row.get("sessionswithmetricpercentage")),
        "page_views": _int(row.get("pagesviews")),
        "events": _int(row.get("subtotal")),
    }


def parse_totals(body: str) -> ClarityPull:
    """Parse the site-wide (no dimension) response."""
    m = _metrics(body)
    traffic = _first(m.get("Traffic", []))
    scroll = _first(m.get("ScrollDepth", []))
    engagement = _first(m.get("EngagementTime", []))
    totals = {
        # A successful pull with no Traffic row still means zero sessions.
        "sessions": _int(traffic.get("totalsessioncount")) or 0,
        "bot_sessions": _int(traffic.get("totalbotsessioncount")) or 0,
        "distinct_users": _int(traffic.get("distinctusercount")) or 0,
        "pages_per_session": _num(traffic.get("pagespersessionpercentage")),
        "avg_scroll_depth": _num(scroll.get("averagescrolldepth")),
        "avg_total_seconds": _num(engagement.get("totaltime")),
        "avg_active_seconds": _num(engagement.get("activetime")),
    }
    friction = []
    for clarity_name, metric in FRICTION_METRICS.items():
        rows = m.get(clarity_name)
        if rows:
            friction.append({"path": "", "metric": metric, **_friction_row(rows[0])})

    distributions: dict[tuple[str, str], int] = {}
    for clarity_name, (dimension, label_key, count_key) in DISTRIBUTIONS.items():
        for row in m.get(clarity_name, []):
            label = row.get(label_key)
            if dimension == "page":
                value = clean_path(label)
            elif dimension == "referrer":
                value = referrer_host(label)
            else:
                value = str(label).strip() if label not in (None, "") else "(not set)"
            count = _int(row.get(count_key))
            if value is None or count is None:
                continue
            key = (dimension, value)
            distributions[key] = distributions.get(key, 0) + count
    return ClarityPull(
        totals=totals,
        friction=friction,
        distributions=[
            {"dimension": d, "value": v, "sessions": n} for (d, v), n in distributions.items()
        ],
    )


def parse_pages(body: str) -> ClarityPull:
    """Parse a ``dimension1=URL`` response into per-path rows.

    URLs that clean to the same path are merged: counts are summed, friction
    percentages are weighted by sessions, and scroll depth and engagement
    time (whose rows carry no session count) are plain means.
    """
    m = _metrics(body)
    pages: dict[str, dict] = {}

    def page(path: str) -> dict:
        return pages.setdefault(
            path, {"sessions": 0, "_scroll": [], "_active": [], "_total": []}
        )

    for row in m.get("Traffic", []):
        path = clean_path(row.get("url"))
        if path:
            page(path)["sessions"] += _int(row.get("totalsessioncount")) or 0
    for row in m.get("ScrollDepth", []):
        path = clean_path(row.get("url"))
        if path:
            page(path)["_scroll"].append(_num(row.get("averagescrolldepth")))
    for row in m.get("EngagementTime", []):
        path = clean_path(row.get("url"))
        if path:
            page(path)["_active"].append(_num(row.get("activetime")))
            page(path)["_total"].append(_num(row.get("totaltime")))

    friction: dict[tuple[str, str], dict] = {}
    for clarity_name, metric in FRICTION_METRICS.items():
        for row in m.get(clarity_name, []):
            path = clean_path(row.get("url"))
            if not path:
                continue
            parsed = _friction_row(row)
            entry = friction.setdefault(
                (path, metric),
                {"path": path, "metric": metric, "sessions": 0, "page_views": 0,
                 "events": 0, "_pct_weighted": 0.0},
            )
            sessions = parsed["sessions"] or 0
            entry["sessions"] += sessions
            entry["page_views"] += parsed["page_views"] or 0
            entry["events"] += parsed["events"] or 0
            entry["_pct_weighted"] += (parsed["sessions_pct"] or 0.0) * sessions

    def mean(values: list) -> float | None:
        present = [v for v in values if v is not None]
        return sum(present) / len(present) if present else None

    page_rows = [
        {
            "path": path,
            "sessions": p["sessions"],
            "avg_scroll_depth": mean(p["_scroll"]),
            "avg_active_seconds": mean(p["_active"]),
            "avg_total_seconds": mean(p["_total"]),
        }
        for path, p in pages.items()
    ]
    friction_rows = []
    for entry in friction.values():
        weighted = entry.pop("_pct_weighted")
        entry["sessions_pct"] = weighted / entry["sessions"] if entry["sessions"] else 0.0
        friction_rows.append(entry)
    return ClarityPull(pages=page_rows, friction=friction_rows)


PARSERS: dict[str, Callable[[str], ClarityPull]] = {"totals": parse_totals, "url": parse_pages}
