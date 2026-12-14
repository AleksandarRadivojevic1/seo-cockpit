"""GA4 Data API fetch and normalization for the seocockpit collector.

Mirrors ``gsc``: this module fetches and reshapes, and writes nothing. Rows
come back as plain dicts whose keys match the ``ga4_*`` tables in
``seocockpit.db`` (minus ``site``, which ``db.write_ga4`` adds).

It uses the REST discovery client the collector already depends on
(``analyticsdata v1beta``, shipped as a static discovery document inside
google-api-python-client) rather than the gRPC ``google-analytics-data``
package, so the Pi's arm64 image needs no new native dependency.

Three things shape the code below:

- GA4 returns no row for a day without sessions. ``zero_fill_daily`` writes
  those days back as explicit zeros, because the fetch DID cover them; a
  date outside every successful fetch simply has no row and reads as "not
  collected". The two must never look alike.
- Asking runReport for a custom dimension that is not registered fails the
  whole report, so ``lead_source`` is requested only when ``getMetadata``
  lists it.
- Landing pages are stored as paths with no query string or fragment, so no
  email, token or UTM value from a URL ever reaches the database.
"""

from __future__ import annotations

import datetime
from dataclasses import dataclass, field
from typing import Any, Iterable
from urllib.parse import urlsplit

from google.oauth2.service_account import Credentials
from googleapiclient.discovery import build

from .gsc import _execute_with_retry

SCOPES = ["https://www.googleapis.com/auth/analytics.readonly"]

# Rows per runReport page. The API's default is 10,000 and its maximum
# 250,000; pages are followed with ``offset`` until ``rowCount`` is reached.
PAGE_SIZE = 10_000

LEAD_SOURCE_DIMENSION = "customEvent:lead_source"

# Breakdown name (stored in ga4_breakdown_daily.dimension) -> GA4 dimension.
BREAKDOWNS: dict[str, str] = {
    "channel": "sessionDefaultChannelGroup",
    "source_medium": "sessionSourceMedium",
    "campaign": "sessionCampaignName",
    "landing_page": "landingPage",
    "device": "deviceCategory",
    "country": "country",
}

# GA4 metric -> ga4_daily column. Every one is additive across days.
_DAILY_METRICS: dict[str, str] = {
    "sessions": "sessions",
    "newUsers": "new_users",
    "engagedSessions": "engaged_sessions",
    "screenPageViews": "page_views",
    "keyEvents": "key_events",
    "userEngagementDuration": "engagement_seconds",
}

_BREAKDOWN_METRICS: dict[str, str] = {
    "sessions": "sessions",
    "engagedSessions": "engaged_sessions",
    "keyEvents": "key_events",
}

_EVENT_METRICS: dict[str, str] = {
    "eventCount": "event_count",
    "keyEvents": "key_events",
}

# Columns stored as REAL; every other metric column is an INTEGER count.
_REAL_COLUMNS = frozenset({"engagement_seconds"})

NOT_SET = "(not set)"


@dataclass(frozen=True)
class Ga4Data:
    """DB-ready GA4 rows for one site over one inclusive date range."""

    daily: list[dict] = field(default_factory=list)
    breakdowns: list[dict] = field(default_factory=list)
    events: list[dict] = field(default_factory=list)
    # Whether lead_source was registered and requested on this fetch.
    lead_source_available: bool = False


def build_service(service_account_path: str):
    """Build an authenticated GA4 Data API client.

    Its own credentials with the read-only Analytics scope: the Search
    Console client keeps its own scope and is unaffected. Not exercised by
    unit tests (no network or credentials there).
    """
    creds = Credentials.from_service_account_file(service_account_path, scopes=SCOPES)
    return build("analyticsdata", "v1beta", credentials=creds, cache_discovery=False)


def host_filter_values(host: str) -> list[str]:
    """The ``hostName`` values a site's traffic may arrive on: apex and www."""
    bare = host.strip().lower()
    if bare.startswith("www."):
        bare = bare[4:]
    return [bare, f"www.{bare}"]


def clean_path(value: str) -> str:
    """A landing page as a bare path: no scheme, host, query or fragment.

    GA4's ``landingPage`` is already a path, but a tagged or malformed URL can
    still carry ``?`` or ``#`` parts, and those are where emails, tokens and
    campaign values live. ``(not set)`` and other GA4 placeholders pass
    through unchanged.
    """
    if not value or value == NOT_SET:
        return value or NOT_SET
    path = urlsplit(value).path if "://" in value else value.split("?", 1)[0].split("#", 1)[0]
    return path or "/"


def iso_date(ga4_date: str) -> str:
    """``20261201`` (GA4's ``date`` dimension) -> ``2026-12-01``."""
    return f"{ga4_date[0:4]}-{ga4_date[4:6]}-{ga4_date[6:8]}"


def _date_range(start: str, end: str) -> Iterable[str]:
    day = datetime.date.fromisoformat(start)
    last = datetime.date.fromisoformat(end)
    while day <= last:
        yield day.isoformat()
        day += datetime.timedelta(days=1)


def _number(raw: str | None, column: str) -> float | int:
    value = float(raw) if raw not in (None, "") else 0.0
    return value if column in _REAL_COLUMNS else int(round(value))


def lead_source_registered(service, property_id: str) -> bool:
    """Whether ``customEvent:lead_source`` exists on the property."""
    request = service.properties().getMetadata(name=f"properties/{property_id}/metadata")
    metadata = _execute_with_retry(request)
    return any(
        dim.get("apiName") == LEAD_SOURCE_DIMENSION for dim in metadata.get("dimensions", [])
    )


def _run_report(service, property_id: str, body: dict) -> list[dict[str, Any]]:
    """Run one report, following ``offset`` pages until every row is read.

    Returns rows as ``{"dims": [...], "metrics": [...]}`` with raw string
    values, in header order.
    """
    rows: list[dict[str, Any]] = []
    offset = 0
    while True:
        page_body = {**body, "limit": PAGE_SIZE, "offset": offset}
        request = service.properties().runReport(
            property=f"properties/{property_id}", body=page_body
        )
        response = _execute_with_retry(request)
        page = response.get("rows", [])
        for row in page:
            rows.append(
                {
                    "dims": [v.get("value", "") for v in row.get("dimensionValues", [])],
                    "metrics": [v.get("value") for v in row.get("metricValues", [])],
                }
            )
        offset += len(page)
        total = int(response.get("rowCount", 0) or 0)
        if not page or offset >= total:
            return rows


def _body(start: str, end: str, host: str, dimensions: list[str], metrics: list[str]) -> dict:
    return {
        "dateRanges": [{"startDate": start, "endDate": end}],
        "dimensions": [{"name": d} for d in dimensions],
        "metrics": [{"name": m} for m in metrics],
        "dimensionFilter": {
            "filter": {
                "fieldName": "hostName",
                "inListFilter": {"values": host_filter_values(host), "caseSensitive": False},
            }
        },
    }


def zero_fill_daily(daily: list[dict], start: str, end: str) -> list[dict]:
    """Add an explicit zero row for every date in the range GA4 left out.

    Only call this for a fetch that succeeded: the zeros claim "measured, and
    there was nothing", which is false for a range that was never fetched.
    """
    have = {row["date"] for row in daily}
    zeros = [
        {"date": date, **{column: 0 for column in _DAILY_METRICS.values()}}
        for date in _date_range(start, end)
        if date not in have
    ]
    for row in zeros:
        row["engagement_seconds"] = 0.0
    return sorted(daily + zeros, key=lambda row: row["date"])


def _aggregate(rows: Iterable[dict], keys: tuple[str, ...], columns: Iterable[str]) -> list[dict]:
    """Sum rows that share ``keys``.

    Two GA4 rows can collapse to one stored key once values are cleaned (two
    landing pages that differ only after ``?``, or ``(not set)`` and an empty
    lead_source), and the primary key would reject the second.
    """
    columns = tuple(columns)
    merged: dict[tuple, dict] = {}
    for row in rows:
        key = tuple(row[k] for k in keys)
        if key in merged:
            for column in columns:
                merged[key][column] += row[column]
        else:
            merged[key] = dict(row)
    return list(merged.values())


def fetch_ga4(service, property_id: str, host: str, start: str, end: str) -> Ga4Data:
    """Fetch one site's GA4 data for ``start``..``end`` (inclusive ISO dates).

    Dates are the GA4 property's own calendar days. Makes one ``getMetadata``
    call and eight small ``runReport`` calls (headline, six breakdowns,
    events), each filtered to the site's production host.
    """
    daily_rows = _run_report(
        service, property_id, _body(start, end, host, ["date"], list(_DAILY_METRICS))
    )
    daily = []
    for row in daily_rows:
        out = {"date": iso_date(row["dims"][0])}
        for column, raw in zip(_DAILY_METRICS.values(), row["metrics"]):
            out[column] = _number(raw, column)
        daily.append(out)
    daily = zero_fill_daily(daily, start, end)

    breakdowns: list[dict] = []
    for name, dimension in BREAKDOWNS.items():
        rows = _run_report(
            service,
            property_id,
            _body(start, end, host, ["date", dimension], list(_BREAKDOWN_METRICS)),
        )
        normalized = []
        for row in rows:
            value = row["dims"][1] or NOT_SET
            if name == "landing_page":
                value = clean_path(value)
            out = {"date": iso_date(row["dims"][0]), "dimension": name, "value": value}
            for column, raw in zip(_BREAKDOWN_METRICS.values(), row["metrics"]):
                out[column] = _number(raw, column)
            normalized.append(out)
        breakdowns.extend(
            _aggregate(normalized, ("date", "dimension", "value"), _BREAKDOWN_METRICS.values())
        )

    with_lead_source = lead_source_registered(service, property_id)
    event_dims = ["date", "eventName"] + ([LEAD_SOURCE_DIMENSION] if with_lead_source else [])
    event_rows = _run_report(
        service, property_id, _body(start, end, host, event_dims, list(_EVENT_METRICS))
    )
    events = []
    for row in event_rows:
        lead_source = row["dims"][2] if with_lead_source else ""
        if lead_source == NOT_SET:
            lead_source = ""
        out = {
            "date": iso_date(row["dims"][0]),
            "event_name": row["dims"][1],
            "lead_source": lead_source,
        }
        for column, raw in zip(_EVENT_METRICS.values(), row["metrics"]):
            out[column] = _number(raw, column)
        events.append(out)
    events = _aggregate(events, ("date", "event_name", "lead_source"), _EVENT_METRICS.values())

    return Ga4Data(
        daily=daily,
        breakdowns=breakdowns,
        events=events,
        lead_source_available=with_lead_source,
    )


def ga4_window(
    latest: str | None, today: datetime.date, *, backfill_days: int, force_backfill: bool = False
) -> tuple[str, str]:
    """The ``(start, end)`` dates to fetch for one site.

    ``end`` is yesterday. With no history (or a forced backfill) ``start`` is
    ``backfill_days`` before that. Otherwise it is 3 days before the newest
    stored date, capped at the backfill depth: the overlap absorbs GA4's
    processing delay, and starting from the stored data rather than from
    today means an outage of any length refills on the next run.
    """
    end = today - datetime.timedelta(days=1)
    floor = end - datetime.timedelta(days=backfill_days)
    if latest is None or force_backfill:
        return floor.isoformat(), end.isoformat()
    start = datetime.date.fromisoformat(latest) - datetime.timedelta(days=3)
    start = max(start, floor)
    start = min(start, end)
    return start.isoformat(), end.isoformat()


def build_admin_service(service_account_path: str):
    """Build an authenticated GA4 Admin API client (read-only scope)."""
    creds = Credentials.from_service_account_file(service_account_path, scopes=SCOPES)
    return build("analyticsadmin", "v1beta", credentials=creds, cache_discovery=False)


def list_properties(admin_service) -> list[str]:
    """Every GA4 property id the service account can read, as digit strings.

    Uses ``accountSummaries.list``, which returns exactly the properties the
    account was granted access to, across all GA4 accounts, paging until done.
    """
    ids: list[str] = []
    page_token = None
    while True:
        kwargs = {"pageSize": 200}
        if page_token:
            kwargs["pageToken"] = page_token
        response = _execute_with_retry(admin_service.accountSummaries().list(**kwargs))
        for account in response.get("accountSummaries", []):
            for prop in account.get("propertySummaries", []):
                name = prop.get("property", "")
                if name.startswith("properties/"):
                    ids.append(name[len("properties/") :])
        page_token = response.get("nextPageToken")
        if not page_token:
            return ids
