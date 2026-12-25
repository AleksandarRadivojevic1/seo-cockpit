import datetime

import pytest

from seocockpit.collect import (
    BACKFILL_DAYS,
    INCREMENTAL_WINDOW_DAYS,
    LAG_DAYS,
    _date_range,
    _homepage_url,
    collect_once,
)
from seocockpit.config import Config, Site
from seocockpit.cwv import CwvSnapshot, fetch_cwv
from seocockpit.db import init_db, upsert_totals
from seocockpit.gsc import SearchAnalytics

SITE_A = "sc-domain:alexrad.dev"
SITE_B = "https://skedio.rs/"


def _config(tmp_path, sites=None):
    if sites is None:
        sites = [
            Site(property=SITE_A, slug="alexrad", display_name="Alexrad", brand_token="alexrad"),
            Site(property=SITE_B, slug="skedio", display_name="Skedio", brand_token="skedio"),
        ]
    return Config(
        sites=sites,
        db_path=str(tmp_path / "seo.db"),
        service_account_path="unused/service-account.json",
    )


def _sa(site: str, day: str) -> SearchAnalytics:
    return SearchAnalytics(
        totals=[
            {
                "site": site,
                "date": day,
                "clicks": 10,
                "impressions": 100,
                "ctr": 0.1,
                "position": 5.0,
            }
        ],
        by_query=[
            {
                "site": site,
                "date": day,
                "query": "seo cockpit",
                "clicks": 5,
                "impressions": 50,
                "ctr": 0.1,
                "position": 3.0,
            }
        ],
        by_page=[
            {
                "site": site,
                "date": day,
                "page": f"{site}/",
                "clicks": 5,
                "impressions": 50,
                "ctr": 0.1,
                "position": 4.0,
            }
        ],
        by_country=[
            {
                "site": site,
                "date": day,
                "country": "srb",
                "clicks": 9,
                "impressions": 90,
                "ctr": 0.1,
                "position": 5.0,
            }
        ],
    )


# One SearchAnalytics row per dimension: totals + query + page + country.
GSC_ROWS_PER_SITE = 4


@pytest.fixture()
def conn(tmp_path):
    return init_db(tmp_path / "seo.db")


# ---------------------------------------------------------------------------
# Core guarantee: one site's failure doesn't abort the others.
# ---------------------------------------------------------------------------


def test_one_site_failing_does_not_abort_others(tmp_path, conn):
    config = _config(tmp_path)

    def fetch_analytics(service, property, start, end):
        if property == SITE_A:
            raise RuntimeError("boom: GSC API error")
        return _sa(property, "2026-07-15")

    def fetch_cwv_fn(url):
        return None

    results = collect_once(
        config,
        mode="incremental",
        conn=conn,
        service=object(),
        fetch_analytics=fetch_analytics,
        fetch_cwv_fn=fetch_cwv_fn,
        fetch_query_page_fn=lambda *a: [],
        today=datetime.date(2026, 7, 24),
    )

    # Return value reflects both outcomes.
    by_site = {r["site"]: r for r in results}
    assert by_site[SITE_A]["status"] == "failed"
    assert by_site[SITE_A]["error"] is not None
    assert by_site[SITE_B]["status"] == "success"

    # Failed site: a failed collection_runs row with a non-null error.
    failed_run = conn.execute(
        "SELECT status, error FROM collection_runs WHERE site=?", (SITE_A,)
    ).fetchone()
    assert failed_run[0] == "failed"
    assert failed_run[1] is not None

    # Failed site: no data actually written.
    count_a = conn.execute(
        "SELECT COUNT(*) FROM totals_daily WHERE site=?", (SITE_A,)
    ).fetchone()[0]
    assert count_a == 0

    # Successful site: run recorded as success.
    success_run = conn.execute(
        "SELECT status, error FROM collection_runs WHERE site=?", (SITE_B,)
    ).fetchone()
    assert success_run[0] == "success"
    assert success_run[1] is None

    # Successful site: rows actually present in every table.
    assert (
        conn.execute(
            "SELECT clicks, impressions FROM totals_daily WHERE site=?", (SITE_B,)
        ).fetchone()
        == (10, 100)
    )
    assert (
        conn.execute(
            "SELECT COUNT(*) FROM query_daily WHERE site=?", (SITE_B,)
        ).fetchone()[0]
        == 1
    )
    assert (
        conn.execute(
            "SELECT COUNT(*) FROM page_daily WHERE site=?", (SITE_B,)
        ).fetchone()[0]
        == 1
    )


def test_mid_write_failure_isolates_and_leaves_partial_rows(tmp_path, conn):
    """If a later upsert raises after earlier ones committed, the site is
    marked failed (rows=0) while the already-committed rows remain -- benign
    and self-healing, since the next successful run overwrites by key. Other
    sites are still collected. This pins the partial-write path the single
    fetch-level failure test doesn't exercise.

    ``totals_daily`` is written last because the next run resumes from its
    newest date: had it been written, that run would start after the hole.
    """
    config = _config(tmp_path)

    def fetch_analytics(service, property, start, end):
        if property == SITE_A:
            # A valid by_query, but a by_page row missing the NOT NULL
            # ``page`` key -> upsert_page_daily raises AFTER the query rows
            # have already self-committed.
            sa = _sa(property, "2026-07-15")
            broken_page = dict(sa.by_page[0])
            del broken_page["page"]
            return SearchAnalytics(
                totals=sa.totals,
                by_query=sa.by_query,
                by_page=[broken_page],
                by_country=sa.by_country,
            )
        return _sa(property, "2026-07-15")

    def fetch_cwv_fn(url):
        return None

    results = collect_once(
        config,
        mode="incremental",
        conn=conn,
        service=object(),
        fetch_analytics=fetch_analytics,
        fetch_cwv_fn=fetch_cwv_fn,
        today=datetime.date(2026, 7, 24),
    )

    by_site = {r["site"]: r for r in results}
    # Failed site: recorded failed with rows=0, despite partial writes.
    assert by_site[SITE_A]["status"] == "failed"
    assert by_site[SITE_A]["rows"] == 0
    failed_run = conn.execute(
        "SELECT status, rows_written FROM collection_runs WHERE site=?", (SITE_A,)
    ).fetchone()
    assert failed_run == ("failed", 0)

    # Partial rows from the earlier upsert DID commit and remain in place.
    assert conn.execute(
        "SELECT COUNT(*) FROM query_daily WHERE site=?", (SITE_A,)
    ).fetchone()[0] == 1
    # No totals row, so the site still counts as not collected for that day.
    assert conn.execute(
        "SELECT COUNT(*) FROM totals_daily WHERE site=?", (SITE_A,)
    ).fetchone()[0] == 0
    # The write that raised left no page rows.
    assert conn.execute(
        "SELECT COUNT(*) FROM page_daily WHERE site=?", (SITE_A,)
    ).fetchone()[0] == 0

    # Isolation holds even for a mid-write failure: SITE_B fully collected.
    assert by_site[SITE_B]["status"] == "success"
    assert conn.execute(
        "SELECT COUNT(*) FROM page_daily WHERE site=?", (SITE_B,)
    ).fetchone()[0] == 1


# ---------------------------------------------------------------------------
# Site config plumbing: upsert_sites is called once, up front, for every
# configured site (regardless of that site's later collection outcome).
# ---------------------------------------------------------------------------


def test_collect_once_upserts_site_config_for_every_site(tmp_path, conn):
    config = _config(tmp_path)

    def fetch_analytics(service, property, start, end):
        if property == SITE_A:
            raise RuntimeError("boom: GSC API error")
        return _sa(property, "2026-07-15")

    def fetch_cwv_fn(url):
        return None

    collect_once(
        config,
        mode="incremental",
        conn=conn,
        service=object(),
        fetch_analytics=fetch_analytics,
        fetch_cwv_fn=fetch_cwv_fn,
        today=datetime.date(2026, 7, 24),
    )

    # captured_at for today=2026-07-24 is midnight UTC on that date.
    expected_updated_at = "2026-07-24T00:00:00+00:00"

    rows = {
        row[0]: row
        for row in conn.execute(
            "SELECT property, slug, display_name, brand_token, updated_at FROM sites"
        ).fetchall()
    }
    # Both sites' config rows are written up front, even though SITE_A's
    # collection itself fails later in the run.
    assert rows[SITE_A] == (SITE_A, "alexrad", "Alexrad", "alexrad", expected_updated_at)
    assert rows[SITE_B] == (SITE_B, "skedio", "Skedio", "skedio", expected_updated_at)


# ---------------------------------------------------------------------------
# Date window
# ---------------------------------------------------------------------------


def test_date_range_incremental():
    today = datetime.date(2026, 7, 24)
    start, end = _date_range("incremental", today)

    expected_end = today - datetime.timedelta(days=LAG_DAYS)
    expected_start = expected_end - datetime.timedelta(days=INCREMENTAL_WINDOW_DAYS)

    assert end == expected_end.isoformat()
    assert start == expected_start.isoformat()
    assert start == "2026-07-16"
    assert end == "2026-07-21"


def test_date_range_backfill():
    today = datetime.date(2026, 7, 24)
    start, end = _date_range("backfill", today)

    expected_end = today - datetime.timedelta(days=LAG_DAYS)
    expected_start = expected_end - datetime.timedelta(days=BACKFILL_DAYS)

    assert end == expected_end.isoformat()
    assert start == expected_start.isoformat()
    assert end == "2026-07-21"
    assert start == "2026-04-22"


def test_date_range_incremental_resumes_from_the_last_stored_day_after_an_outage():
    """A run after a long outage must cover the whole hole. The fixed five-day
    window left Sep 20-28 2026 empty until someone ran a backfill by hand.
    """
    today = datetime.date(2026, 7, 24)
    assert _date_range("incremental", today, "2026-07-02") == ("2026-07-02", "2026-07-21")


@pytest.mark.parametrize("latest", ["2026-07-16", "2026-07-20", "2026-07-21"])
def test_date_range_incremental_keeps_the_usual_overlap_when_up_to_date(latest):
    today = datetime.date(2026, 7, 24)
    assert _date_range("incremental", today, latest) == ("2026-07-16", "2026-07-21")


def test_date_range_incremental_never_reaches_past_the_backfill_depth():
    today = datetime.date(2026, 7, 24)
    assert _date_range("incremental", today, "2025-01-01") == _date_range("backfill", today)


# ---------------------------------------------------------------------------
# Homepage derivation
# ---------------------------------------------------------------------------


def test_homepage_url_sc_domain_property():
    assert _homepage_url("sc-domain:alexrad.dev") == "https://alexrad.dev/"


def test_homepage_url_url_prefix_property_passthrough():
    assert _homepage_url("https://skedio.rs/") == "https://skedio.rs/"


# ---------------------------------------------------------------------------
# CWV handling
# ---------------------------------------------------------------------------


def test_cwv_none_means_no_row_and_run_still_succeeds(tmp_path, conn):
    config = _config(tmp_path, sites=[Site(property=SITE_A, slug="site-a", display_name="A", brand_token="a")])

    def fetch_analytics(service, property, start, end):
        return _sa(property, "2026-07-15")

    def fetch_cwv_fn(url):
        return None

    results = collect_once(
        config,
        mode="incremental",
        conn=conn,
        service=object(),
        fetch_analytics=fetch_analytics,
        fetch_cwv_fn=fetch_cwv_fn,
        today=datetime.date(2026, 7, 24),
    )

    assert results[0]["status"] == "success"
    cwv_count = conn.execute("SELECT COUNT(*) FROM cwv_snapshots").fetchone()[0]
    assert cwv_count == 0

    # rows count excludes cwv: 1 totals + 1 query + 1 page + 1 country = 4
    assert results[0]["rows"] == GSC_ROWS_PER_SITE
    run_row = conn.execute(
        "SELECT rows_written FROM collection_runs WHERE site=?", (SITE_A,)
    ).fetchone()
    assert run_row[0] == GSC_ROWS_PER_SITE


def test_cwv_present_writes_one_row_with_site(tmp_path, conn):
    config = _config(tmp_path, sites=[Site(property=SITE_A, slug="site-a", display_name="A", brand_token="a")])

    def fetch_analytics(service, property, start, end):
        return _sa(property, "2026-07-15")

    snap = CwvSnapshot(
        url="https://alexrad.dev/",
        lcp_p75=2000.0,
        inp_p75=150.0,
        cls_p75=0.02,
        source="crux",
        form_factor="PHONE",
        lh_performance=0.0,
        lh_accessibility=None,
        lh_best_practices=99.0,
        lh_seo=91.0,
    )

    def fetch_cwv_fn(url):
        assert url == "https://alexrad.dev/"
        return snap

    results = collect_once(
        config,
        mode="incremental",
        conn=conn,
        service=object(),
        fetch_analytics=fetch_analytics,
        fetch_cwv_fn=fetch_cwv_fn,
        today=datetime.date(2026, 7, 24),
    )

    assert results[0]["status"] == "success"
    assert results[0]["rows"] == GSC_ROWS_PER_SITE + 1

    row = conn.execute(
        "SELECT site, url, lcp_p75, source, "
        "lh_performance, lh_accessibility, lh_best_practices, lh_seo "
        "FROM cwv_snapshots"
    ).fetchone()
    # A 0 Lighthouse score persists as 0, an unfetched category as NULL.
    assert row == (
        SITE_A,
        "https://alexrad.dev/",
        2000.0,
        "crux",
        0.0,
        None,
        99.0,
        91.0,
    )


# ---------------------------------------------------------------------------
# CWV error isolation: a CWV failure must not condemn the GSC data
# ---------------------------------------------------------------------------


def test_cwv_failure_leaves_the_run_successful_with_gsc_rows_counted(tmp_path, conn):
    """The CWV fetch used to share the GSC try/except, so one PSI timeout
    marked the whole site failed with rows=0 even though the GSC upserts had
    already committed. Unconditional PSI (11d) makes that a routine event.
    """
    config = _config(
        tmp_path,
        sites=[Site(property=SITE_A, slug="site-a", display_name="A", brand_token="a")],
    )

    def fetch_analytics(service, property, start, end):
        return _sa(property, "2026-07-15")

    def fetch_cwv_fn(url):
        raise RuntimeError("PSI timed out")

    results = collect_once(
        config,
        mode="incremental",
        conn=conn,
        service=object(),
        fetch_analytics=fetch_analytics,
        fetch_cwv_fn=fetch_cwv_fn,
        today=datetime.date(2026, 7, 24),
    )

    assert results[0]["status"] == "success"
    assert results[0]["rows"] == GSC_ROWS_PER_SITE

    # The CWV error is recorded, not discarded.
    assert "PSI timed out" in results[0]["cwv_error"]

    status, error, rows_written = conn.execute(
        "SELECT status, error, rows_written FROM collection_runs WHERE site=?",
        (SITE_A,),
    ).fetchone()
    assert status == "success"
    assert rows_written == GSC_ROWS_PER_SITE
    assert error is not None and "PSI timed out" in error

    # The GSC data actually landed.
    assert (
        conn.execute(
            "SELECT COUNT(*) FROM totals_daily WHERE site=?", (SITE_A,)
        ).fetchone()[0]
        == 1
    )
    assert conn.execute("SELECT COUNT(*) FROM cwv_snapshots").fetchone()[0] == 0


def test_a_psi_timeout_keeps_the_site_successful_with_cwv_error_set(tmp_path, conn):
    """What the urlopen timeout turns a hung PSI call into: a ``TimeoutError``
    out of the real ``fetch_cwv`` (no CrUX data to fall back on), recorded as
    ``cwv_error`` on a run that still succeeds and finishes.
    """
    config = _config(
        tmp_path,
        sites=[Site(property=SITE_A, slug="site-a", display_name="A", brand_token="a")],
    )

    def fetch_analytics(service, property, start, end):
        return _sa(property, "2026-07-15")

    def psi_query(url):
        raise TimeoutError("The read operation timed out")

    def fetch_cwv_fn(url):
        return fetch_cwv(url, crux_query=lambda u: None, psi_query=psi_query)

    results = collect_once(
        config,
        mode="incremental",
        conn=conn,
        service=object(),
        fetch_analytics=fetch_analytics,
        fetch_cwv_fn=fetch_cwv_fn,
        today=datetime.date(2026, 7, 24),
    )

    assert results[0]["status"] == "success"
    assert results[0]["rows"] == GSC_ROWS_PER_SITE
    assert "timed out" in results[0]["cwv_error"]
    assert (
        conn.execute(
            "SELECT COUNT(*) FROM totals_daily WHERE site=?", (SITE_A,)
        ).fetchone()[0]
        == 1
    )


def test_a_gsc_failure_is_still_a_failed_run(tmp_path, conn):
    """The isolation fix must not weaken the real failure path: a GSC error
    still fails the site, and ``cwv_error`` stays None.
    """
    config = _config(
        tmp_path,
        sites=[Site(property=SITE_A, slug="site-a", display_name="A", brand_token="a")],
    )

    def fetch_analytics(service, property, start, end):
        raise RuntimeError("boom: GSC API error")

    results = collect_once(
        config,
        mode="incremental",
        conn=conn,
        service=object(),
        fetch_analytics=fetch_analytics,
        fetch_cwv_fn=lambda url: None,
        today=datetime.date(2026, 7, 24),
    )

    assert results[0]["status"] == "failed"
    assert results[0]["rows"] == 0
    assert results[0]["cwv_error"] is None
    assert "boom" in results[0]["error"]


# ---------------------------------------------------------------------------
# Country dimension
# ---------------------------------------------------------------------------


def test_country_rows_are_upserted_and_re_running_does_not_duplicate(tmp_path, conn):
    config = _config(
        tmp_path,
        sites=[Site(property=SITE_A, slug="site-a", display_name="A", brand_token="a")],
    )

    def fetch_analytics(service, property, start, end):
        return _sa(property, "2026-07-15")

    kwargs = dict(
        mode="incremental",
        conn=conn,
        service=object(),
        fetch_analytics=fetch_analytics,
        fetch_cwv_fn=lambda url: None,
        today=datetime.date(2026, 7, 24),
    )
    collect_once(config, **kwargs)
    collect_once(config, **kwargs)

    rows = conn.execute(
        "SELECT site, date, country, clicks, impressions FROM country_daily"
    ).fetchall()
    assert rows == [(SITE_A, "2026-07-15", "srb", 9, 90)]


def test_new_site_backfills_while_existing_site_is_incremental(tmp_path, conn):
    # SITE_A already has history; SITE_B is brand new (no totals rows).
    upsert_totals(
        conn,
        [{"site": SITE_A, "date": "2026-09-10", "clicks": 1,
          "impressions": 1, "ctr": 1.0, "position": 1.0}],
    )
    config = _config(tmp_path)  # sites = [SITE_A, SITE_B]

    calls: dict[str, tuple[str, str]] = {}

    def fetch_analytics(service, property, start, end):
        calls[property] = (start, end)
        return _sa(property, end)

    collect_once(
        config,
        mode="incremental",
        conn=conn,
        service=object(),
        fetch_analytics=fetch_analytics,
        fetch_cwv_fn=lambda url: None,
        today=datetime.date(2026, 9, 14),
    )

    old_start, old_end = calls[SITE_A]
    new_start, new_end = calls[SITE_B]
    # Same finalization-lagged end for both.
    assert old_end == new_end
    # Existing site: short incremental window. New site: full backfill window.
    old_span = (datetime.date.fromisoformat(old_end)
                - datetime.date.fromisoformat(old_start)).days
    new_span = (datetime.date.fromisoformat(new_end)
                - datetime.date.fromisoformat(new_start)).days
    assert old_span == INCREMENTAL_WINDOW_DAYS
    assert new_span == BACKFILL_DAYS


def test_an_outage_longer_than_the_window_is_refilled_by_the_next_run(tmp_path, conn):
    upsert_totals(
        conn,
        [{"site": SITE_A, "date": "2026-08-20", "clicks": 1,
          "impressions": 1, "ctr": 1.0, "position": 1.0}],
    )
    calls: dict[str, tuple[str, str]] = {}

    def fetch_analytics(service, property, start, end):
        calls[property] = (start, end)
        return _sa(property, end)

    collect_once(
        _config(tmp_path),
        mode="incremental",
        conn=conn,
        service=object(),
        fetch_analytics=fetch_analytics,
        fetch_cwv_fn=lambda url: None,
        today=datetime.date(2026, 9, 14),
    )

    assert calls[SITE_A] == ("2026-08-20", "2026-09-11")


# ---------------------------------------------------------------------------
# query x page snapshot: written each run, isolated per site like CWV.
# ---------------------------------------------------------------------------


def test_collect_writes_query_page_snapshot(tmp_path, conn):
    config = _config(
        tmp_path, sites=[Site(property=SITE_A, slug="site-a", display_name="A", brand_token="a")]
    )
    captured = {}

    def fetch_query_page_fn(service, property, start, end):
        captured["window"] = (start, end)
        return [
            {"site": property, "query": "q", "page": "p1", "clicks": 1, "impressions": 40, "ctr": 0.1, "position": 3.0},
        ]

    collect_once(
        config,
        mode="incremental",
        conn=conn,
        service=object(),
        fetch_analytics=lambda service, property, start, end: _sa(property, "2026-07-15"),
        fetch_cwv_fn=lambda url: None,
        fetch_query_page_fn=fetch_query_page_fn,
        today=datetime.date(2026, 7, 24),
    )

    rows = conn.execute(
        "SELECT query, page, impressions FROM query_page_snapshot WHERE site=?", (SITE_A,)
    ).fetchall()
    assert rows == [("q", "p1", 40)]
    start, end = captured["window"]
    assert datetime.date.fromisoformat(end) - datetime.date.fromisoformat(start) == datetime.timedelta(days=27)


def test_query_page_failure_does_not_fail_the_site(tmp_path, conn):
    config = _config(
        tmp_path, sites=[Site(property=SITE_A, slug="site-a", display_name="A", brand_token="a")]
    )

    def boom(service, property, start, end):
        raise RuntimeError("gsc 500")

    results = collect_once(
        config,
        mode="incremental",
        conn=conn,
        service=object(),
        fetch_analytics=lambda service, property, start, end: _sa(property, "2026-07-15"),
        fetch_cwv_fn=lambda url: None,
        fetch_query_page_fn=boom,
        today=datetime.date(2026, 7, 24),
    )

    assert results[0]["status"] == "success"  # snapshot failure is isolated
    # GSC rows still landed.
    assert conn.execute("SELECT COUNT(*) FROM totals_daily WHERE site=?", (SITE_A,)).fetchone()[0] == 1


# ---------------------------------------------------------------------------
# Removing a site retires it (active = 0) and keeps its history
# ---------------------------------------------------------------------------


def test_a_site_removed_from_config_is_retired_and_restored_on_re_add(tmp_path, conn):
    """``collect_once`` only ever upserted into ``sites``, so a removed site
    stayed in the overview, and its empty recent window read as a traffic
    drop. Now each run marks the configured sites active and the rest
    inactive, without touching any collected history."""
    site_a = Site(property=SITE_A, slug="alexrad", display_name="Alexrad", brand_token="alexrad")
    site_b = Site(property=SITE_B, slug="skedio", display_name="Skedio", brand_token="skedio")

    def run(sites):
        return collect_once(
            _config(tmp_path, sites=sites),
            mode="incremental",
            conn=conn,
            service=object(),
            fetch_analytics=lambda service, property, start, end: _sa(property, "2026-07-15"),
            fetch_cwv_fn=lambda url: None,
            today=datetime.date(2026, 7, 24),
        )

    def active():
        return dict(conn.execute("SELECT property, active FROM sites").fetchall())

    run([site_a, site_b])
    assert active() == {SITE_A: 1, SITE_B: 1}

    results = run([site_a])
    assert [r["site"] for r in results] == [SITE_A]
    assert active() == {SITE_A: 1, SITE_B: 0}
    # Retired, not deleted: SITE_B's history is still there.
    assert (
        conn.execute("SELECT COUNT(*) FROM totals_daily WHERE site=?", (SITE_B,)).fetchone()[0]
        == 1
    )

    run([site_a, site_b])
    assert active() == {SITE_A: 1, SITE_B: 1}


def test_collect_once_writes_each_sites_report_language(tmp_path, conn):
    sites = [
        Site(property=SITE_A, slug="alexrad", display_name="Alexrad", brand_token="alexrad"),
        Site(property=SITE_B, slug="skedio", display_name="Skedio", brand_token="skedio",
             language="en"),
    ]

    collect_once(
        _config(tmp_path, sites=sites),
        mode="incremental",
        conn=conn,
        service=object(),
        fetch_analytics=lambda service, property, start, end: _sa(property, "2026-07-15"),
        fetch_cwv_fn=lambda url: None,
        today=datetime.date(2026, 7, 24),
    )

    assert dict(conn.execute("SELECT property, language FROM sites")) == {
        SITE_A: "sr",
        SITE_B: "en",
    }


# --- GA4 step -----------------------------------------------------------------


def _ga4_config(tmp_path):
    return _config(
        tmp_path,
        sites=[
            Site(
                property=SITE_A,
                slug="alexrad",
                display_name="Alexrad",
                brand_token="alexrad",
                ga4_property_id="553749505",
                analytics_host="alexrad.dev",
            ),
            Site(property=SITE_B, slug="skedio", display_name="Skedio", brand_token="skedio"),
        ],
    )


def _ga4_data():
    from seocockpit.ga4 import Ga4Data

    return Ga4Data(
        daily=[
            {
                "date": "2026-07-23",
                "sessions": 3,
                "new_users": 2,
                "engaged_sessions": 1,
                "page_views": 5,
                "key_events": 0,
                "engagement_seconds": 30.0,
            }
        ]
    )


def _ga4_kwargs(**overrides):
    kwargs = dict(
        mode="incremental",
        service=object(),
        ga4_service=object(),
        fetch_analytics=lambda service, property, start, end: _sa(property, "2026-07-15"),
        fetch_cwv_fn=lambda url: None,
        fetch_query_page_fn=lambda *a: [],
        today=datetime.date(2026, 7, 24),
    )
    kwargs.update(overrides)
    return kwargs


def test_ga4_is_fetched_only_for_sites_with_a_property_id(tmp_path, conn):
    calls = []

    def fetch_ga4(service, property_id, host, start, end):
        calls.append((property_id, host, start, end))
        return _ga4_data()

    results = collect_once(_ga4_config(tmp_path), conn=conn, **_ga4_kwargs(fetch_ga4_fn=fetch_ga4))

    # First run for the site: 90-day backfill ending yesterday.
    assert calls == [("553749505", "alexrad.dev", "2026-04-24", "2026-07-23")]
    by_site = {r["site"]: r for r in results}
    assert by_site[SITE_A]["ga4_error"] is None
    assert by_site[SITE_A]["ga4_rows"] == 1
    assert by_site[SITE_B]["ga4_rows"] == 0
    flags = dict(conn.execute("SELECT property, ga4_enabled FROM sites"))
    assert flags == {SITE_A: 1, SITE_B: 0}
    # Visitor analytics stay off for clients unless the config says otherwise.
    shared = dict(conn.execute("SELECT property, share_analytics FROM sites"))
    assert shared == {SITE_A: 0, SITE_B: 0}


def test_a_ga4_failure_leaves_search_data_successful_and_is_reported(tmp_path, conn):
    def fetch_ga4(*args):
        raise RuntimeError("403 User does not have sufficient permissions")

    results = collect_once(_ga4_config(tmp_path), conn=conn, **_ga4_kwargs(fetch_ga4_fn=fetch_ga4))

    a = {r["site"]: r for r in results}[SITE_A]
    assert a["status"] == "success"
    assert a["ga4_error"].startswith("ga4: 403")
    assert conn.execute("SELECT COUNT(*) FROM totals_daily WHERE site=?", (SITE_A,)).fetchone()[0] == 1
    run = conn.execute("SELECT status, error FROM collection_runs WHERE site=?", (SITE_A,)).fetchone()
    assert run[0] == "success" and "ga4: 403" in run[1]


def test_a_search_console_failure_does_not_skip_ga4(tmp_path, conn):
    def fetch_analytics(service, property, start, end):
        raise RuntimeError("GSC 403")

    results = collect_once(
        _ga4_config(tmp_path),
        conn=conn,
        **_ga4_kwargs(fetch_analytics=fetch_analytics, fetch_ga4_fn=lambda *a: _ga4_data()),
    )
    a = {r["site"]: r for r in results}[SITE_A]
    assert a["status"] == "failed"
    assert a["ga4_rows"] == 1
    assert conn.execute("SELECT sessions FROM ga4_daily WHERE site=?", (SITE_A,)).fetchone() == (3,)


def test_ga4_resumes_from_stored_data_after_an_outage(tmp_path, conn):
    from seocockpit import db as db_module

    db_module.write_ga4(conn, SITE_A, _ga4_data(), "2026-07-23", "2026-07-23")
    calls = []

    def fetch_ga4(service, property_id, host, start, end):
        calls.append((start, end))
        return _ga4_data()

    collect_once(
        _ga4_config(tmp_path),
        conn=conn,
        **_ga4_kwargs(fetch_ga4_fn=fetch_ga4, today=datetime.date(2026, 8, 5)),
    )
    # Latest stored 07-23, twelve days down: start 3 days before the latest.
    assert calls == [("2026-07-20", "2026-08-04")]


def test_a_ga4_client_that_cannot_be_built_is_a_per_site_error(tmp_path, conn, monkeypatch):
    from seocockpit import ga4 as ga4_module

    def boom(path):
        raise FileNotFoundError(path)

    monkeypatch.setattr(ga4_module, "build_service", boom)
    kwargs = _ga4_kwargs()
    del kwargs["ga4_service"]
    results = collect_once(_ga4_config(tmp_path), conn=conn, **kwargs)
    by_site = {r["site"]: r for r in results}
    assert by_site[SITE_A]["status"] == "success"
    assert by_site[SITE_A]["ga4_error"].startswith("ga4: ")
    assert by_site[SITE_B]["ga4_error"] is None
