"""GA4 fetch/normalize, window maths and storage. No network: a fake client
serves the recorded responses in fixture_ga4_responses.json."""

import datetime
import json
from pathlib import Path

import pytest

from seocockpit import db, ga4
from seocockpit.ga4 import Ga4Data, clean_path, fetch_ga4, ga4_window, host_filter_values

FIXTURES = json.loads(
    (Path(__file__).resolve().parent / "fixture_ga4_responses.json").read_text(encoding="utf-8")
)
SITE = "sc-domain:deimos.agency"
START, END = "2026-12-01", "2026-12-04"


class _Request:
    def __init__(self, response):
        self._response = response

    def execute(self):
        return self._response


class FakeGa4:
    """Stands in for ``build("analyticsdata", "v1beta")``.

    Serves a fixture response chosen by the report's second dimension (or
    ``headline`` for a date-only report), and records every request body.
    """

    def __init__(self, *, lead_source=True, pages=None):
        self.lead_source = lead_source
        self.pages = pages or {}
        self.bodies: list[dict] = []
        self.metadata_calls = 0

    def properties(self):
        return self

    def getMetadata(self, name):
        self.metadata_calls += 1
        key = "metadata_with_lead_source" if self.lead_source else "metadata_without_lead_source"
        return _Request(FIXTURES[key])

    def runReport(self, property, body):
        assert property == "properties/553749505"
        self.bodies.append(body)
        dims = [d["name"] for d in body["dimensions"]]
        if dims == ["date"]:
            key = "headline"
        elif dims[1] == "eventName":
            key = "events_with_lead_source" if len(dims) == 3 else "events_without_lead_source"
        elif dims[1] == "landingPage":
            key = "landing_page"
        elif dims[1] == "sessionDefaultChannelGroup":
            key = "channel"
        else:
            key = "empty"
        if key in self.pages:
            return _Request(self.pages[key][body["offset"]])
        return _Request(FIXTURES[key])


def _fetch(**kwargs):
    return fetch_ga4(FakeGa4(**kwargs), "553749505", "deimos.agency", START, END)


def test_daily_rows_are_iso_dated_and_typed():
    data = _fetch()
    first = data.daily[0]
    assert first == {
        "date": "2026-12-01",
        "sessions": 4,
        "new_users": 3,
        "engaged_sessions": 2,
        "page_views": 9,
        "key_events": 1,
        "engagement_seconds": 185.5,
    }


def test_day_omitted_by_ga4_inside_the_fetch_becomes_an_explicit_zero_row():
    data = _fetch()
    by_date = {row["date"]: row for row in data.daily}
    assert sorted(by_date) == ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"]
    assert by_date["2026-12-03"]["sessions"] == 0
    assert by_date["2026-12-03"]["engagement_seconds"] == 0.0


def test_every_report_is_filtered_to_the_site_host_and_its_www_form():
    fake = FakeGa4()
    fetch_ga4(fake, "553749505", "deimos.agency", START, END)
    # Headline + six breakdowns + events.
    assert len(fake.bodies) == 8
    for body in fake.bodies:
        flt = body["dimensionFilter"]["filter"]
        assert flt["fieldName"] == "hostName"
        assert flt["inListFilter"]["values"] == ["deimos.agency", "www.deimos.agency"]
        assert body["dateRanges"] == [{"startDate": START, "endDate": END}]


def test_landing_pages_lose_query_strings_and_fragments_and_merge():
    data = _fetch()
    pages = {
        (row["date"], row["value"]): row
        for row in data.breakdowns
        if row["dimension"] == "landing_page"
    }
    assert set(pages) == {
        ("2026-12-01", "/"),
        ("2026-12-01", "/kontakt"),
        ("2026-12-02", "(not set)"),
    }
    # The two /kontakt variants are summed, not dropped.
    assert pages[("2026-12-01", "/kontakt")]["sessions"] == 2
    assert pages[("2026-12-01", "/kontakt")]["key_events"] == 1
    assert not any("@" in row["value"] for row in data.breakdowns)


def test_channels_are_stored_by_name():
    data = _fetch()
    channels = {
        (row["date"], row["value"]): row["sessions"]
        for row in data.breakdowns
        if row["dimension"] == "channel"
    }
    assert channels == {
        ("2026-12-01", "Organic Search"): 3,
        ("2026-12-01", "Direct"): 1,
        ("2026-12-02", "Email"): 2,
    }


def test_lead_source_is_requested_only_when_registered():
    with_ls = FakeGa4(lead_source=True)
    data = fetch_ga4(with_ls, "553749505", "deimos.agency", START, END)
    assert data.lead_source_available is True
    events = {(row["event_name"], row["lead_source"]): row for row in data.events}
    # GA4's "(not set)" becomes the empty string the table defaults to.
    assert set(events) == {("page_view", ""), ("generate_lead", "contact_form")}
    assert events[("generate_lead", "contact_form")]["key_events"] == 1

    without = FakeGa4(lead_source=False)
    data = fetch_ga4(without, "553749505", "deimos.agency", START, END)
    assert data.lead_source_available is False
    event_body = [b for b in without.bodies if b["dimensions"][1:2] == [{"name": "eventName"}]][0]
    assert {"name": ga4.LEAD_SOURCE_DIMENSION} not in event_body["dimensions"]
    assert {row["lead_source"] for row in data.events} == {""}


def test_reports_past_one_page_are_followed_with_offset():
    row = FIXTURES["channel"]["rows"][0]
    second = {**row, "dimensionValues": [{"value": "20261202"}, {"value": "Organic Search"}]}
    pages = {
        "channel": {
            0: {"rows": [row], "rowCount": 2},
            1: {"rows": [second], "rowCount": 2},
        }
    }
    fake = FakeGa4(pages=pages)
    data = fetch_ga4(fake, "553749505", "deimos.agency", START, END)
    channel_offsets = [
        b["offset"] for b in fake.bodies if b["dimensions"][1:] == [{"name": "sessionDefaultChannelGroup"}]
    ]
    assert channel_offsets == [0, 1]
    assert len([r for r in data.breakdowns if r["dimension"] == "channel"]) == 2


@pytest.mark.parametrize(
    "value, expected",
    [
        ("/", "/"),
        ("/a?utm_source=x", "/a"),
        ("/a#b", "/a"),
        ("https://deimos.agency/x?token=1", "/x"),
        ("(not set)", "(not set)"),
        ("", "(not set)"),
    ],
)
def test_clean_path(value, expected):
    assert clean_path(value) == expected


def test_host_filter_values_accepts_www_input():
    assert host_filter_values("WWW.Skedio.rs") == ["skedio.rs", "www.skedio.rs"]


# --- window -----------------------------------------------------------------

TODAY = datetime.date(2026, 12, 14)


def test_window_without_history_backfills_to_yesterday():
    assert ga4_window(None, TODAY, backfill_days=90) == ("2026-09-14", "2026-12-13")


def test_window_with_history_starts_three_days_before_latest():
    assert ga4_window("2026-12-12", TODAY, backfill_days=90) == ("2026-12-09", "2026-12-13")


def test_window_after_an_outage_reaches_back_to_the_stored_data():
    # Ten days down: the next run refills the whole hole, unlike a fixed
    # trailing window.
    assert ga4_window("2026-12-02", TODAY, backfill_days=90) == ("2026-11-29", "2026-12-13")


def test_window_is_capped_at_the_backfill_depth():
    assert ga4_window("2025-01-01", TODAY, backfill_days=90) == ("2026-09-14", "2026-12-13")


def test_forced_backfill_ignores_history():
    assert ga4_window("2026-12-12", TODAY, backfill_days=90, force_backfill=True) == (
        "2026-09-14",
        "2026-12-13",
    )


# --- storage ----------------------------------------------------------------


def test_write_is_idempotent_and_keeps_gap_distinct_from_zero(tmp_path):
    conn = db.init_db(tmp_path / "seo.db")
    data = _fetch()
    db.write_ga4(conn, SITE, data, START, END)
    db.write_ga4(conn, SITE, data, START, END)

    rows = dict(conn.execute("SELECT date, sessions FROM ga4_daily WHERE site = ?", (SITE,)))
    # 12-03: measured zero (inside the fetch). 11-30: never fetched, no row.
    assert rows == {"2026-12-01": 4, "2026-12-02": 2, "2026-12-03": 0, "2026-12-04": 1}
    assert "2026-11-30" not in rows
    count = conn.execute("SELECT COUNT(*) FROM ga4_breakdown_daily").fetchone()[0]
    assert count == len(data.breakdowns)
    assert db.latest_ga4_date(conn, SITE) == "2026-12-04"


def test_refetch_replaces_breakdowns_inside_its_range_only(tmp_path):
    conn = db.init_db(tmp_path / "seo.db")
    db.write_ga4(conn, SITE, _fetch(), START, END)
    # A later fetch of 12-02..12-04 where the Email visit was reattributed.
    later = Ga4Data(
        daily=[],
        breakdowns=[
            {
                "date": "2026-12-02",
                "dimension": "channel",
                "value": "Referral",
                "sessions": 2,
                "engaged_sessions": 1,
                "key_events": 0,
            }
        ],
        events=[],
    )
    db.write_ga4(conn, SITE, later, "2026-12-02", "2026-12-04")
    channels = set(
        conn.execute(
            "SELECT date, value FROM ga4_breakdown_daily WHERE dimension = 'channel'"
        ).fetchall()
    )
    assert channels == {
        ("2026-12-01", "Organic Search"),
        ("2026-12-01", "Direct"),
        ("2026-12-02", "Referral"),
    }
    # Events for 12-01 sat outside the second range and survive.
    assert conn.execute("SELECT COUNT(*) FROM ga4_event_daily").fetchone()[0] == 2


def test_sites_table_gains_ga4_enabled_on_an_old_database(tmp_path):
    import sqlite3

    path = tmp_path / "old.db"
    old = sqlite3.connect(path)
    old.execute(
        "CREATE TABLE sites (property TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE,"
        " display_name TEXT NOT NULL, brand_token TEXT NOT NULL, updated_at TEXT NOT NULL)"
    )
    old.execute("INSERT INTO sites VALUES ('p', 's', 'S', 's', 'now')")
    old.commit()
    old.close()

    conn = db.init_db(path)
    assert conn.execute("SELECT ga4_enabled FROM sites").fetchone() == (0,)


class _FakeAdmin:
    def __init__(self, pages):
        self.pages = pages
        self.tokens = []

    def accountSummaries(self):
        return self

    def list(self, pageSize, pageToken=None):
        self.tokens.append(pageToken)
        return _Request(self.pages[pageToken])


def test_list_properties_reads_every_account_and_page():
    admin = _FakeAdmin(
        {
            None: {
                "accountSummaries": [
                    {"propertySummaries": [{"property": "properties/402864736"}]}
                ],
                "nextPageToken": "p2",
            },
            "p2": {
                "accountSummaries": [
                    {"propertySummaries": [{"property": "properties/553749505"}]},
                    {"account": "accounts/1"},
                ]
            },
        }
    )
    assert ga4.list_properties(admin) == ["402864736", "553749505"]
    assert admin.tokens == [None, "p2"]
