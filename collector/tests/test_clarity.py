"""Clarity Data Export: guard, parsing, storage and the collect_once step.

fixture_clarity_totals_empty.json is a REAL response (2026-12-14, a quiet
day). The populated totals and URL fixtures are synthetic, in the shape read
from public Clarity clients, with values chosen to make the arithmetic
checkable.
"""

import datetime
import json
from pathlib import Path

import pytest

from seocockpit import clarity
from seocockpit import db as db_module
from seocockpit.collect import collect_once
from seocockpit.config import Config, Site
from seocockpit.gsc import SearchAnalytics

HERE = Path(__file__).parent
TOTALS_EMPTY = (HERE / "fixture_clarity_totals_empty.json").read_text()
TOTALS = (HERE / "fixture_clarity_totals.json").read_text()
URL = (HERE / "fixture_clarity_url.json").read_text()

TOKEN = "secret-token-value-that-must-never-leak"
NOW = datetime.datetime(2026, 12, 15, 3, 0, 0, tzinfo=datetime.timezone.utc)
SITE = "sc-domain:deimos.agency"


def _at(hours_before: float) -> str:
    return (NOW - datetime.timedelta(hours=hours_before)).isoformat()


# --- tokens ----------------------------------------------------------------


def test_tokens_file_is_optional_and_never_raises(tmp_path, caplog):
    assert clarity.load_tokens(tmp_path / "missing.json") == {}

    bad = tmp_path / "bad.json"
    bad.write_text("{not json " + TOKEN)
    assert clarity.load_tokens(bad) == {}
    assert TOKEN not in caplog.text

    good = tmp_path / "good.json"
    good.write_text(json.dumps({"deimos-agency": f"  {TOKEN}\n", "empty": "", "num": 5}))
    assert clarity.load_tokens(good) == {"deimos-agency": TOKEN}


def test_tokens_live_beside_the_service_account_key():
    assert clarity.tokens_path_for("secrets/service-account.json") == Path(
        "secrets/clarity-tokens.json"
    )


# --- fetch -----------------------------------------------------------------


def test_fetch_sends_one_day_and_the_dimension_with_a_bearer_token():
    seen = []

    def http_get(url, token):
        seen.append((url, token))
        return 200, URL

    assert clarity.fetch(TOKEN, "URL", http_get=http_get) == URL
    assert clarity.fetch(TOKEN, None, http_get=http_get) == URL
    assert seen[0] == (clarity.ENDPOINT + "?numOfDays=1&dimension1=URL", TOKEN)
    assert seen[1][0] == clarity.ENDPOINT + "?numOfDays=1"


@pytest.mark.parametrize(
    "status, body, expected",
    [
        (401, "", "HTTP 401"),
        (429, '{"message": "Exceeded daily limit"}', "HTTP 429: {\"message\": \"Exceeded"),
        (200, "<html>", "not JSON"),
        (200, '{"a": 1}', "not a list"),
    ],
)
def test_fetch_errors_carry_the_status_and_never_the_token(status, body, expected):
    with pytest.raises(clarity.ClarityError) as info:
        clarity.fetch(TOKEN, None, http_get=lambda url, token: (status, body))
    assert expected in str(info.value)
    assert TOKEN not in str(info.value)
    assert info.value.status == status


def test_a_network_error_names_only_its_type():
    def http_get(url, token):
        raise TimeoutError(f"timed out talking with {token}")

    with pytest.raises(clarity.ClarityError) as info:
        clarity.fetch(TOKEN, None, http_get=http_get)
    assert str(info.value) == "network error: TimeoutError"
    assert info.value.status is None


# --- plan_requests ---------------------------------------------------------


def test_a_fresh_site_makes_every_request():
    assert clarity.plan_requests([], NOW) == (list(clarity.REQUESTS), None)


def test_a_request_pulled_within_20_hours_is_not_repeated():
    calls = [{"called_at": _at(2), "request": "totals", "ok": True}]
    assert clarity.plan_requests(calls, NOW) == ([("url", "URL")], None)


def test_a_pull_older_than_20_hours_is_due_again():
    calls = [
        {"called_at": _at(21), "request": "totals", "ok": True},
        {"called_at": _at(21), "request": "url", "ok": True},
    ]
    assert clarity.plan_requests(calls, NOW) == (list(clarity.REQUESTS), None)


def test_a_failed_call_is_retried_but_counts_against_the_cap():
    failures = [
        {"called_at": _at(1 + i), "request": "totals", "ok": False}
        for i in range(clarity.MAX_CALLS_PER_DAY - 1)
    ]
    requests, note = clarity.plan_requests(failures, NOW)
    assert requests == [("totals", None)]
    assert note == f"call cap reached ({clarity.MAX_CALLS_PER_DAY - 1} calls in 24 h); skipped url"

    failures.append({"called_at": _at(0.5), "request": "totals", "ok": False})
    requests, note = clarity.plan_requests(failures, NOW)
    assert requests == []
    assert "skipped totals, url" in note


def test_the_cap_stays_under_clarity_s_own_daily_limit():
    assert clarity.MAX_CALLS_PER_DAY < 10
    assert len(clarity.REQUESTS) <= clarity.MAX_CALLS_PER_DAY


# --- parsing ---------------------------------------------------------------


def test_a_quiet_day_parses_to_measured_zeros_not_missing_values():
    pull = clarity.parse_totals(TOTALS_EMPTY)
    assert pull.totals == {
        "sessions": 0,
        "bot_sessions": 0,
        "distinct_users": 0,
        "pages_per_session": None,
        "avg_scroll_depth": None,
        "avg_total_seconds": None,
        "avg_active_seconds": None,
    }
    assert {f["metric"] for f in pull.friction} == set(clarity.FRICTION_METRICS.values())
    assert all(f["sessions_pct"] == 0 and f["path"] == "" for f in pull.friction)
    assert pull.distributions == []


def test_totals_parse_string_numbers_friction_and_distributions():
    pull = clarity.parse_totals(TOTALS)
    assert pull.totals == {
        "sessions": 12,
        "bot_sessions": 2,
        "distinct_users": 10,
        "pages_per_session": 1.75,
        "avg_scroll_depth": 61.5,
        "avg_total_seconds": 95.0,
        "avg_active_seconds": 41.0,
    }
    rage = next(f for f in pull.friction if f["metric"] == "rage_click")
    assert rage == {
        "path": "",
        "metric": "rage_click",
        "sessions": 12,
        "sessions_pct": 8.33,
        "page_views": 1,
        "events": 4,
    }
    dist = {(d["dimension"], d["value"]): d["sessions"] for d in pull.distributions}
    assert dist[("device", "Mobile")] == 7
    assert dist[("country", "Serbia")] == 11
    # Referrers are stored as host only (the search query is dropped), and no
    # referrer is direct traffic.
    assert dist[("referrer", "www.google.com")] == 8
    assert dist[("referrer", "(direct)")] == 4
    # Pages are paths only: query strings (UTMs, an email) and fragments go.
    assert dist[("page", "/sr")] == 8
    assert dist[("page", "/en/work")] == 3
    assert not any("@" in v or "utm" in v or "?" in v for _, v in dist)


def test_url_rows_merge_by_path_and_weight_friction_by_sessions():
    pull = clarity.parse_pages(URL)
    pages = {p["path"]: p for p in pull.pages}
    assert set(pages) == {"/sr", "/en/work"}
    assert pages["/sr"]["sessions"] == 8
    assert pages["/sr"]["avg_scroll_depth"] == 60.0
    assert pages["/sr"]["avg_active_seconds"] == 30.0
    assert pages["/en/work"]["avg_scroll_depth"] is None

    dead = {f["path"]: f for f in pull.friction if f["metric"] == "dead_click"}
    # (0% of 6 sessions + 50% of 2) over 8 sessions.
    assert dead["/sr"]["sessions"] == 8
    assert dead["/sr"]["sessions_pct"] == 12.5
    assert dead["/sr"]["events"] == 2
    assert dead["/en/work"]["sessions_pct"] == 25


def test_the_url_key_is_matched_whatever_its_case():
    body = json.dumps(
        [
            {"metricName": "Traffic", "information": [
                {"URL": "https://x.rs/a", "totalSessionCount": 1},
                {"url": "https://x.rs/b", "totalSessionCount": 2},
            ]}
        ]
    )
    assert {p["path"]: p["sessions"] for p in clarity.parse_pages(body).pages} == {
        "/a": 1,
        "/b": 2,
    }


# --- collect_once ----------------------------------------------------------


@pytest.fixture
def conn(tmp_path):
    connection = db_module.init_db(tmp_path / "seo.db")
    yield connection
    connection.close()


def _config(tmp_path):
    return Config(
        sites=[
            Site(property=SITE, slug="deimos-agency", display_name="Deimos", brand_token="deimos"),
            Site(property="https://skedio.rs/", slug="skedio", display_name="Skedio",
                 brand_token="skedio"),
        ],
        db_path=str(tmp_path / "seo.db"),
        service_account_path="unused/service-account.json",
    )


def _sa(site):
    row = {"site": site, "date": "2026-12-10", "clicks": 1, "impressions": 2, "ctr": 0.5,
           "position": 3.0}
    return SearchAnalytics(totals=[row], by_query=[], by_page=[], by_country=[])


class FakeClarity:
    """Answers by request type; records every call."""

    def __init__(self, responses=None):
        self.responses = responses or {}
        self.calls = []

    def __call__(self, url, token):
        assert token == TOKEN
        label = "url" if "dimension1=URL" in url else "totals"
        self.calls.append(label)
        return self.responses.get(label, (200, TOTALS if label == "totals" else URL))


def _run(tmp_path, conn, http, now=NOW, tokens=None):
    return collect_once(
        _config(tmp_path),
        conn=conn,
        service=object(),
        fetch_analytics=lambda service, prop, start, end: _sa(prop),
        fetch_cwv_fn=lambda url: None,
        fetch_query_page_fn=lambda *a: [],
        clarity_tokens={"deimos-agency": TOKEN} if tokens is None else tokens,
        clarity_http_get=http,
        today=now.date(),
        now=now,
    )


def test_clarity_runs_only_for_sites_with_a_token_and_stores_everything(tmp_path, conn):
    http = FakeClarity()
    results = {r["site"]: r for r in _run(tmp_path, conn, http)}

    assert http.calls == ["totals", "url"]
    assert results[SITE]["clarity_error"] is None
    assert results[SITE]["clarity_rows"] > 0
    assert results["https://skedio.rs/"]["clarity_rows"] == 0
    flags = dict(conn.execute("SELECT slug, clarity_enabled FROM sites"))
    assert flags == {"deimos-agency": 1, "skedio": 0}

    window_end = NOW.isoformat()
    assert conn.execute("SELECT window_end, sessions FROM clarity_pull").fetchall() == [
        (window_end, 12)
    ]
    assert conn.execute(
        "SELECT request, body FROM clarity_raw ORDER BY request"
    ).fetchall() == [("totals", TOTALS), ("url", URL)]
    assert conn.execute("SELECT COUNT(*) FROM clarity_page").fetchone() == (2,)
    assert conn.execute(
        "SELECT COUNT(*) FROM clarity_friction WHERE path = ''"
    ).fetchone() == (6,)


def test_a_second_run_the_same_day_makes_no_calls(tmp_path, conn):
    _run(tmp_path, conn, FakeClarity())
    again = FakeClarity()
    results = {r["site"]: r for r in _run(tmp_path, conn, again,
                                          now=NOW + datetime.timedelta(hours=3))}
    assert again.calls == []
    assert results[SITE]["clarity_error"] is None

    tomorrow = FakeClarity()
    _run(tmp_path, conn, tomorrow, now=NOW + datetime.timedelta(hours=24))
    assert tomorrow.calls == ["totals", "url"]
    assert conn.execute("SELECT COUNT(*) FROM clarity_pull").fetchone() == (2,)


def test_a_bad_token_stops_after_one_call_and_writes_no_data(tmp_path, conn):
    http = FakeClarity({"totals": (401, "")})
    results = {r["site"]: r for r in _run(tmp_path, conn, http)}

    assert http.calls == ["totals"]
    assert results[SITE]["status"] == "success"  # search data unaffected
    assert results[SITE]["clarity_error"] == "clarity: totals: HTTP 401"
    assert conn.execute("SELECT request, http_status, error FROM clarity_calls").fetchall() == [
        ("totals", 401, "HTTP 401")
    ]
    for table in ("clarity_raw", "clarity_pull", "clarity_friction", "clarity_dist"):
        assert conn.execute(f"SELECT COUNT(*) FROM {table}").fetchone() == (0,)
    run_error = conn.execute("SELECT error FROM collection_runs WHERE site=?", (SITE,)).fetchone()
    assert "clarity: totals: HTTP 401" in run_error[0]


def test_a_server_error_on_one_request_still_makes_the_other(tmp_path, conn):
    http = FakeClarity({"totals": (500, "oops")})
    results = {r["site"]: r for r in _run(tmp_path, conn, http)}
    assert http.calls == ["totals", "url"]
    assert results[SITE]["clarity_error"] == "clarity: totals: HTTP 500: oops"
    assert conn.execute("SELECT COUNT(*) FROM clarity_page").fetchone() == (2,)

    # The failed totals is due again on the next run; the url pull is not.
    retry = FakeClarity()
    _run(tmp_path, conn, retry, now=NOW + datetime.timedelta(minutes=30))
    assert retry.calls == ["totals"]


def test_a_body_that_does_not_parse_is_kept_and_not_requested_again(tmp_path, conn, monkeypatch):
    def broken(body):
        raise KeyError("surprise")

    monkeypatch.setitem(clarity.PARSERS, "totals", broken)
    results = {r["site"]: r for r in _run(tmp_path, conn, FakeClarity())}
    assert "totals: could not parse (KeyError" in results[SITE]["clarity_error"]
    assert conn.execute("SELECT request FROM clarity_raw ORDER BY request").fetchall() == [
        ("totals",),
        ("url",),
    ]
    assert conn.execute("SELECT COUNT(*) FROM clarity_pull").fetchone() == (0,)

    again = FakeClarity()
    _run(tmp_path, conn, again, now=NOW + datetime.timedelta(hours=1))
    assert again.calls == []


def test_the_token_never_reaches_the_database(tmp_path, conn):
    _run(tmp_path, conn, FakeClarity({"totals": (401, ""), "url": (500, "")}))
    _run(tmp_path, conn, FakeClarity(), now=NOW + datetime.timedelta(hours=25))
    for table in ("clarity_calls", "clarity_raw", "collection_runs", "sites"):
        for row in conn.execute(f"SELECT * FROM {table}"):
            assert TOKEN not in " ".join(str(v) for v in row)


def test_no_tokens_means_no_calls_and_the_flag_is_off(tmp_path, conn):
    http = FakeClarity()
    _run(tmp_path, conn, http, tokens={})
    assert http.calls == []
    assert conn.execute("SELECT MAX(clarity_enabled) FROM sites").fetchone() == (0,)
