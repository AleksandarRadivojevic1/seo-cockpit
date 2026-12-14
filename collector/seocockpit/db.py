"""SQLite storage layer for the seocockpit collector.

Schema (per DESIGN.md):

- ``totals_daily``      PK (site, date)
- ``query_daily``       PK (site, date, query)
- ``page_daily``        PK (site, date, page)
- ``country_daily``     PK (site, date, country)
- ``cwv_snapshots``     one row per (site, url, captured_at), UNIQUE-indexed
- ``collection_runs``   id INTEGER PRIMARY KEY AUTOINCREMENT
- ``sites``             PK (property); display metadata for the dashboard

``site`` (in every table above except ``sites``) is always the GSC property
string from ``Site.property`` (e.g. ``sc-domain:alexrad.dev``) -- the stable
unique key the rest of the collector already has. ``sites`` carries the
``slug``/``display_name``/``brand_token`` from ``sites.yaml`` so the
dashboard container (which shares only the ``data/`` directory, not
``sites.yaml`` itself) can read them from the DB. Its ``active`` flag is
1 for every site in the current config and 0 for one that was removed: the
row and all its history stay, the dashboard just stops showing it, and
re-adding the property makes it active again.

Connection management: every write/read function in this module takes an
already-open ``sqlite3.Connection`` and commits its own change. Callers own
the connection's lifetime (open it once per run, close it when done). The
only function that *opens* a connection is ``init_db``, which both creates
the schema (idempotently) and returns the connection for the caller to keep
using -- this keeps callers from having to import ``sqlite3`` directly just
to get started.
"""

from __future__ import annotations

import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterable, Mapping

_SCHEMA = """
CREATE TABLE IF NOT EXISTS totals_daily (
    site TEXT NOT NULL,
    date TEXT NOT NULL,
    clicks INTEGER,
    impressions INTEGER,
    ctr REAL,
    position REAL,
    PRIMARY KEY (site, date)
);

CREATE TABLE IF NOT EXISTS query_daily (
    site TEXT NOT NULL,
    date TEXT NOT NULL,
    query TEXT NOT NULL,
    clicks INTEGER,
    impressions INTEGER,
    ctr REAL,
    position REAL,
    PRIMARY KEY (site, date, query)
);

CREATE TABLE IF NOT EXISTS page_daily (
    site TEXT NOT NULL,
    date TEXT NOT NULL,
    page TEXT NOT NULL,
    clicks INTEGER,
    impressions INTEGER,
    ctr REAL,
    position REAL,
    PRIMARY KEY (site, date, page)
);

CREATE TABLE IF NOT EXISTS country_daily (
    site TEXT NOT NULL,
    date TEXT NOT NULL,
    country TEXT NOT NULL,
    clicks INTEGER,
    impressions INTEGER,
    ctr REAL,
    position REAL,
    PRIMARY KEY (site, date, country)
);

CREATE TABLE IF NOT EXISTS cwv_snapshots (
    site TEXT NOT NULL,
    url TEXT NOT NULL,
    captured_at TEXT NOT NULL,
    lcp_p75 REAL,
    inp_p75 REAL,
    cls_p75 REAL,
    source TEXT NOT NULL,
    form_factor TEXT,
    lh_performance REAL,
    lh_accessibility REAL,
    lh_best_practices REAL,
    lh_seo REAL
);

CREATE TABLE IF NOT EXISTS sites (
    property     TEXT PRIMARY KEY,
    slug         TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    brand_token  TEXT NOT NULL,
    updated_at   TEXT NOT NULL,
    active       INTEGER NOT NULL DEFAULT 1,
    language     TEXT NOT NULL DEFAULT 'sr',
    -- 1 when the site has a GA4 property configured. A flag, never the id:
    -- it lets the dashboard tell "not configured" from "configured, nothing
    -- collected yet" without reading config it has no business seeing.
    ga4_enabled  INTEGER NOT NULL DEFAULT 0,
    -- 1 when the client's share link may show visitor analytics. Off by
    -- default: it is a per-client decision, made in the site's config.
    share_analytics INTEGER NOT NULL DEFAULT 0,
    -- 1 when the collector holds a Clarity token for the site. Never the
    -- token itself, which stays in secrets/.
    clarity_enabled INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS collection_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    site TEXT NOT NULL,
    started_at TEXT NOT NULL,
    finished_at TEXT,
    rows_written INTEGER,
    status TEXT NOT NULL,
    error TEXT
);

-- Market demand: keywords people search that this site may or may not rank
-- for. Distinct from query_daily, which can ONLY contain queries the site
-- already appeared for -- Search Console structurally cannot report demand
-- you are absent from, which is the whole reason this table exists.
--
-- Keyed on (site, keyword, source) so the same keyword found by two sources
-- keeps both provenances rather than one overwriting the other.
--
-- EVERY MEASURE IS NULLABLE AND NULL MEANS "NOT MEASURED":
--   volume       -- no free source provides it; NULL until one is wired in.
--   rising_pct   -- percent growth from Google Trends.
--   suggest_rank -- position in the autocomplete list, a weak popularity
--                   proxy and explicitly not a volume.
-- A 0 in any of them would be a measurement of zero, which is a different
-- and much stronger claim.
CREATE TABLE IF NOT EXISTS demand_keywords (
    site         TEXT NOT NULL,
    keyword      TEXT NOT NULL,
    source       TEXT NOT NULL,
    seed         TEXT,
    -- Rank within the source's own ordering (0-based). Google returns
    -- autocomplete roughly by popularity, so this orders results without
    -- claiming a magnitude.
    suggest_rank INTEGER,
    -- Google Trends "rising" growth. `rising_label` carries the raw value
    -- because Trends reports either a percentage OR the literal "Breakout"
    -- (>5000% growth), and coercing Breakout to a number would invent
    -- precision. When the label is Breakout, rising_pct stays NULL.
    rising_pct   REAL,
    rising_label TEXT,
    -- Trends "top" relative interest, 0-100 within its own result set.
    top_value    REAL,
    volume       REAL,
    first_seen   TEXT NOT NULL,
    last_seen    TEXT NOT NULL,
    PRIMARY KEY (site, keyword, source)
);

-- One row per SERP we actually looked at (Task 2.5). METERED data: every
-- row here cost a SerpApi credit, so nothing is ever overwritten --
-- `checked_at` is in the key and re-checking a keyword adds a snapshot.
--
-- THE EXISTENCE OF A ROW MEANS THE CHECK SUCCEEDED. A failed API call
-- writes nothing at all, because a check with no results would render as
-- "nobody ranks for this" -- the most misleading thing this feature could
-- say. "We could not look" must stay indistinguishable from "we have not
-- looked", never from "we looked and found nothing".
CREATE TABLE IF NOT EXISTS serp_checks (
    site          TEXT NOT NULL,
    keyword       TEXT NOT NULL,
    checked_at    TEXT NOT NULL,     -- ISO 8601 UTC
    geo           TEXT NOT NULL,     -- 'rs'
    language      TEXT NOT NULL,     -- 'sr'
    location      TEXT,              -- 'Leskovac, Serbia'; NULL = country-level
    -- How many organic positions we actually examined. WITHOUT THIS,
    -- `our_position IS NULL` is unfalsifiable: "not in the top 10" and "not
    -- in the top 100" are completely different facts about a site.
    depth_checked INTEGER NOT NULL,
    local_pack    INTEGER,           -- 1/0; NULL only if the response omitted it
    ads_top       INTEGER,
    ads_bottom    INTEGER,
    our_position  INTEGER,           -- NULL = checked, absent within depth_checked
    PRIMARY KEY (site, keyword, checked_at)
);

-- One row per organic result. Stores only what SerpApi literally returned:
-- no is_homepage, no competitor classification, no difficulty score. Those
-- are judgments that will need revising after seeing real Serbian SERPs,
-- and revising them must not cost credits -- so they live in the dashboard.
CREATE TABLE IF NOT EXISTS serp_results (
    site       TEXT NOT NULL,
    keyword    TEXT NOT NULL,
    checked_at TEXT NOT NULL,
    position   INTEGER NOT NULL,
    domain     TEXT NOT NULL,
    url        TEXT NOT NULL,
    title      TEXT,
    PRIMARY KEY (site, keyword, checked_at, position)
);

-- Rolling query x page snapshot: which pages rank for which query, aggregated
-- over the last 28 days. Unlike query_daily/page_daily (separate marginals),
-- this records the pairing, the input to cannibalization detection. Replaced
-- wholesale per site each run (see replace_query_page_snapshot), so it never
-- grows over time -- no date column.
CREATE TABLE IF NOT EXISTS query_page_snapshot (
    site         TEXT NOT NULL,
    query        TEXT NOT NULL,
    page         TEXT NOT NULL,
    clicks       INTEGER,
    impressions  INTEGER,
    ctr          REAL,
    position     REAL,
    window_start TEXT NOT NULL,
    window_end   TEXT NOT NULL,
    captured_at  TEXT NOT NULL,
    PRIMARY KEY (site, query, page)
);

-- GA4 visitor analytics (Data API). ``site`` is the GSC property, like every
-- other table, and ``date`` is the GA4 property's own calendar day.
--
-- A ROW MEANS A SUCCESSFUL FETCH COVERED THAT DAY. GA4 returns no row for a
-- day without sessions, so the collector writes explicit zero rows for every
-- date of a successful fetch that GA4 left out (see ga4.zero_fill_daily).
-- A date with no row was never collected and must draw as a gap.
--
-- Additive columns only, so any window can be summed: no daily user count
-- (users cannot be summed across days) and no average engagement time
-- (engagement_seconds is the total; divide by sessions for any window).
CREATE TABLE IF NOT EXISTS ga4_daily (
    site               TEXT NOT NULL,
    date               TEXT NOT NULL,
    sessions           INTEGER,
    new_users          INTEGER,
    engaged_sessions   INTEGER,
    page_views         INTEGER,
    key_events         INTEGER,
    engagement_seconds REAL,
    PRIMARY KEY (site, date)
);

-- One long table for every breakdown rather than a table per dimension.
-- dimension: 'channel' | 'source_medium' | 'campaign' | 'landing_page' |
-- 'device' | 'country'. Landing pages are paths with no query string.
CREATE TABLE IF NOT EXISTS ga4_breakdown_daily (
    site             TEXT NOT NULL,
    date             TEXT NOT NULL,
    dimension        TEXT NOT NULL,
    value            TEXT NOT NULL,
    sessions         INTEGER,
    engaged_sessions INTEGER,
    key_events       INTEGER,
    PRIMARY KEY (site, date, dimension, value)
);

-- Every event name per day. lead_source is '' when the custom dimension is
-- not registered in GA4 (or the event carried none). key_events > 0 marks a
-- key event: GA4 reports it per event, so no separate flag is stored.
CREATE TABLE IF NOT EXISTS ga4_event_daily (
    site        TEXT NOT NULL,
    date        TEXT NOT NULL,
    event_name  TEXT NOT NULL,
    lead_source TEXT NOT NULL DEFAULT '',
    event_count INTEGER,
    key_events  INTEGER,
    PRIMARY KEY (site, date, event_name, lead_source)
);

-- Microsoft Clarity. Every pull covers the 24 hours BEFORE window_end (the
-- call time, UTC ISO), not a calendar day. Clarity can never be re-queried
-- for an older window, so every call is logged and every body kept.
--
-- clarity_calls: one row per HTTP call, failed ones included. error IS NULL
-- means success. This is also the quota ledger (see clarity.plan_requests).
CREATE TABLE IF NOT EXISTS clarity_calls (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    site        TEXT NOT NULL,
    called_at   TEXT NOT NULL,
    request     TEXT NOT NULL,
    http_status INTEGER,
    error       TEXT
);

-- The verbatim body of every successful call, so a parsing mistake is fixed
-- by re-reading bodies, never by calls that can no longer be made.
CREATE TABLE IF NOT EXISTS clarity_raw (
    site      TEXT NOT NULL,
    called_at TEXT NOT NULL,
    request   TEXT NOT NULL,
    body      TEXT NOT NULL,
    PRIMARY KEY (site, called_at, request)
);

-- Site-wide totals, one row per successful totals pull. A ROW MEANS CLARITY
-- WAS ASKED AND ANSWERED: a quiet day is a row of zeros, a failed or skipped
-- pull is no row. Averages are NULL when there were no sessions.
CREATE TABLE IF NOT EXISTS clarity_pull (
    site               TEXT NOT NULL,
    window_end         TEXT NOT NULL,
    sessions           INTEGER NOT NULL,
    bot_sessions       INTEGER NOT NULL,
    distinct_users     INTEGER NOT NULL,
    pages_per_session  REAL,
    avg_scroll_depth   REAL,
    avg_total_seconds  REAL,
    avg_active_seconds REAL,
    PRIMARY KEY (site, window_end)
);

-- Per page (path only, no query string), from the URL request.
CREATE TABLE IF NOT EXISTS clarity_page (
    site               TEXT NOT NULL,
    window_end         TEXT NOT NULL,
    path               TEXT NOT NULL,
    sessions           INTEGER,
    avg_scroll_depth   REAL,
    avg_active_seconds REAL,
    avg_total_seconds  REAL,
    PRIMARY KEY (site, window_end, path)
);

-- Friction signals: share of sessions with a dead click, rage click, quick
-- back, excessive scroll, script error or error click. path '' is the whole
-- site (from the totals request). sessions is the base the share is of.
CREATE TABLE IF NOT EXISTS clarity_friction (
    site         TEXT NOT NULL,
    window_end   TEXT NOT NULL,
    path         TEXT NOT NULL,
    metric       TEXT NOT NULL,
    sessions     INTEGER,
    sessions_pct REAL,
    page_views   INTEGER,
    events       INTEGER,
    PRIMARY KEY (site, window_end, path, metric)
);

-- Site-wide distributions from the totals request. dimension: 'browser' |
-- 'device' | 'os' | 'country' | 'page_title' | 'referrer' (host only) |
-- 'page' (path only; Clarity counts visits there, not sessions).
CREATE TABLE IF NOT EXISTS clarity_dist (
    site       TEXT NOT NULL,
    window_end TEXT NOT NULL,
    dimension  TEXT NOT NULL,
    value      TEXT NOT NULL,
    sessions   INTEGER NOT NULL,
    PRIMARY KEY (site, window_end, dimension, value)
);

CREATE INDEX IF NOT EXISTS idx_clarity_calls_site_called
    ON clarity_calls (site, called_at);

CREATE INDEX IF NOT EXISTS idx_ga4_breakdown_site_dim_date
    ON ga4_breakdown_daily (site, dimension, date);

CREATE INDEX IF NOT EXISTS idx_ga4_event_site_date
    ON ga4_event_daily (site, date);

CREATE INDEX IF NOT EXISTS idx_totals_daily_site_date
    ON totals_daily (site, date);

CREATE INDEX IF NOT EXISTS idx_query_daily_site_date
    ON query_daily (site, date);

CREATE INDEX IF NOT EXISTS idx_query_daily_site_query_date
    ON query_daily (site, query, date);

CREATE INDEX IF NOT EXISTS idx_page_daily_site_date
    ON page_daily (site, date);

CREATE INDEX IF NOT EXISTS idx_country_daily_site_date
    ON country_daily (site, date);

CREATE INDEX IF NOT EXISTS idx_demand_keywords_site_source
    ON demand_keywords (site, source);

CREATE INDEX IF NOT EXISTS idx_serp_checks_site_keyword
    ON serp_checks (site, keyword, checked_at);

CREATE INDEX IF NOT EXISTS idx_serp_results_site_keyword
    ON serp_results (site, keyword, checked_at);

CREATE INDEX IF NOT EXISTS idx_qps_site_query
    ON query_page_snapshot (site, query);

CREATE UNIQUE INDEX IF NOT EXISTS idx_cwv_snapshots_site_url_captured_at
    ON cwv_snapshots (site, url, captured_at);
"""

_CWV_INDEX = "idx_cwv_snapshots_site_url_captured_at"

# Lighthouse category scores, added to cwv_snapshots in Task 11d. All
# nullable REAL 0-100: NULL means "not fetched", and 0 is a legitimate
# Lighthouse score -- never conflate them.
_CWV_LIGHTHOUSE_COLUMNS = (
    "lh_performance",
    "lh_accessibility",
    "lh_best_practices",
    "lh_seo",
)


def _table_exists(conn: sqlite3.Connection, table: str) -> bool:
    return (
        conn.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (table,)
        ).fetchone()
        is not None
    )


def _migrate_cwv_snapshots(conn: sqlite3.Connection) -> None:
    """Bring a pre-Task-11d ``cwv_snapshots`` table up to the current schema.

    ``_SCHEMA`` is all ``IF NOT EXISTS``, so it cannot alter a table that
    already exists -- an existing ``seo.db`` would keep the old column set
    and, worse, keep the old *non-unique* index under the name the new
    ``CREATE UNIQUE INDEX IF NOT EXISTS`` expects, silently leaving
    duplicates possible. This runs before ``_SCHEMA`` and is a no-op on a
    fresh database.

    Three steps, in this order:

    1. Add any missing Lighthouse category columns. They are nullable, so
       rows collected before 11d correctly read as "not fetched".
    2. Drop the index if it exists and is not UNIQUE (the pre-11d shape).
    3. De-duplicate ``(site, url, captured_at)``, keeping the highest
       ``rowid`` -- the most recently written row, matching the
       last-write-wins semantics ``insert_cwv`` now has. Without this the
       unique index in ``_SCHEMA`` would fail to create on any database
       that already accumulated duplicates.
    """
    if not _table_exists(conn, "cwv_snapshots"):
        return

    existing = {
        row[1] for row in conn.execute("PRAGMA table_info(cwv_snapshots)").fetchall()
    }
    for column in _CWV_LIGHTHOUSE_COLUMNS:
        if column not in existing:
            conn.execute(f"ALTER TABLE cwv_snapshots ADD COLUMN {column} REAL")

    for _seq, name, unique, *_rest in conn.execute(
        "PRAGMA index_list(cwv_snapshots)"
    ).fetchall():
        if name == _CWV_INDEX and not unique:
            conn.execute(f"DROP INDEX {_CWV_INDEX}")

    conn.execute(
        """
        DELETE FROM cwv_snapshots
        WHERE rowid NOT IN (
            SELECT MAX(rowid) FROM cwv_snapshots
            GROUP BY site, url, captured_at
        )
        """
    )
    conn.commit()


def _migrate_sites(conn: sqlite3.Connection) -> None:
    """Add columns to a ``sites`` table created before they existed.

    ``_SCHEMA``'s ``CREATE TABLE IF NOT EXISTS`` cannot add a column to an
    existing table. ``active``: every existing row starts active (the column
    default), and the next ``collect_once`` retires any no longer configured.
    ``language``: every existing row starts ``sr`` until the next run writes
    the configured value. No-op on a fresh database or one already migrated.
    """
    if not _table_exists(conn, "sites"):
        return
    columns = {row[1] for row in conn.execute("PRAGMA table_info(sites)").fetchall()}
    if "active" not in columns:
        conn.execute("ALTER TABLE sites ADD COLUMN active INTEGER NOT NULL DEFAULT 1")
    if "language" not in columns:
        conn.execute("ALTER TABLE sites ADD COLUMN language TEXT NOT NULL DEFAULT 'sr'")
    if "ga4_enabled" not in columns:
        conn.execute("ALTER TABLE sites ADD COLUMN ga4_enabled INTEGER NOT NULL DEFAULT 0")
    if "share_analytics" not in columns:
        conn.execute(
            "ALTER TABLE sites ADD COLUMN share_analytics INTEGER NOT NULL DEFAULT 0"
        )
    if "clarity_enabled" not in columns:
        conn.execute(
            "ALTER TABLE sites ADD COLUMN clarity_enabled INTEGER NOT NULL DEFAULT 0"
        )
    conn.commit()


def init_db(path: str | Path) -> sqlite3.Connection:
    """Create the schema at ``path`` if it doesn't already exist.

    Idempotent: safe to call repeatedly against the same file (uses
    ``CREATE TABLE/INDEX IF NOT EXISTS``, and the migration below checks
    before it changes anything). Ensures the parent directory exists.
    Returns an open connection to the database, ready for use by the other
    functions in this module.
    """
    db_path = Path(path)
    db_path.parent.mkdir(parents=True, exist_ok=True)

    conn = sqlite3.connect(db_path)
    _migrate_cwv_snapshots(conn)
    _migrate_sites(conn)
    conn.executescript(_SCHEMA)
    conn.commit()
    return conn


def upsert_totals(conn: sqlite3.Connection, rows: Iterable[Mapping]) -> None:
    """Upsert rows into ``totals_daily``, keyed on (site, date).

    Each row is a mapping with keys: site, date, clicks, impressions, ctr,
    position. Re-upserting the same (site, date) updates the existing row
    in place rather than creating a duplicate.
    """
    conn.executemany(
        """
        INSERT INTO totals_daily (site, date, clicks, impressions, ctr, position)
        VALUES (:site, :date, :clicks, :impressions, :ctr, :position)
        ON CONFLICT (site, date) DO UPDATE SET
            clicks = excluded.clicks,
            impressions = excluded.impressions,
            ctr = excluded.ctr,
            position = excluded.position
        """,
        list(rows),
    )
    conn.commit()


def latest_date(conn: sqlite3.Connection, property: str) -> str | None:
    """The newest ``date`` in ``totals_daily`` for one property, or ``None``.

    Mirrors the dashboard's ``latestTotalsDate`` (app/lib/db.ts). ``collect_once``
    uses it to decide that a site with no history should backfill on its next
    run rather than fetch only the short incremental window.
    """
    row = conn.execute(
        "SELECT MAX(date) FROM totals_daily WHERE site = ?", (property,)
    ).fetchone()
    return row[0] if row and row[0] is not None else None


def upsert_query_daily(conn: sqlite3.Connection, rows: Iterable[Mapping]) -> None:
    """Upsert rows into ``query_daily``, keyed on (site, date, query).

    Each row is a mapping with keys: site, date, query, clicks, impressions,
    ctr, position. This is the core anti-duplication guarantee: re-upserting
    the same (site, date, query) leaves exactly one row with the latest
    values.
    """
    conn.executemany(
        """
        INSERT INTO query_daily (site, date, query, clicks, impressions, ctr, position)
        VALUES (:site, :date, :query, :clicks, :impressions, :ctr, :position)
        ON CONFLICT (site, date, query) DO UPDATE SET
            clicks = excluded.clicks,
            impressions = excluded.impressions,
            ctr = excluded.ctr,
            position = excluded.position
        """,
        list(rows),
    )
    conn.commit()


def upsert_page_daily(conn: sqlite3.Connection, rows: Iterable[Mapping]) -> None:
    """Upsert rows into ``page_daily``, keyed on (site, date, page).

    Each row is a mapping with keys: site, date, page, clicks, impressions,
    ctr, position.
    """
    conn.executemany(
        """
        INSERT INTO page_daily (site, date, page, clicks, impressions, ctr, position)
        VALUES (:site, :date, :page, :clicks, :impressions, :ctr, :position)
        ON CONFLICT (site, date, page) DO UPDATE SET
            clicks = excluded.clicks,
            impressions = excluded.impressions,
            ctr = excluded.ctr,
            position = excluded.position
        """,
        list(rows),
    )
    conn.commit()


def upsert_country_daily(conn: sqlite3.Connection, rows: Iterable[Mapping]) -> None:
    """Upsert rows into ``country_daily``, keyed on (site, date, country).

    Each row is a mapping with keys: site, date, country, clicks,
    impressions, ctr, position. ``country`` is GSC's lowercase ISO-3166-1
    alpha-3 code (``srb``, ``usa``), stored verbatim.
    """
    conn.executemany(
        """
        INSERT INTO country_daily (site, date, country, clicks, impressions, ctr, position)
        VALUES (:site, :date, :country, :clicks, :impressions, :ctr, :position)
        ON CONFLICT (site, date, country) DO UPDATE SET
            clicks = excluded.clicks,
            impressions = excluded.impressions,
            ctr = excluded.ctr,
            position = excluded.position
        """,
        list(rows),
    )
    conn.commit()


def replace_query_page_snapshot(
    conn: sqlite3.Connection,
    site: str,
    rows: Iterable[Mapping],
    *,
    window_start: str,
    window_end: str,
    captured_at: str,
) -> None:
    """Replace the site's rolling query x page snapshot in one transaction.

    Snapshot semantics: every call wipes the site's prior rows and inserts the
    current window, so the table never grows over time. An empty ``rows``
    leaves the site with no snapshot rows -- a real "measured, nothing to
    show" state, distinct from "never collected". Each row is stamped with the
    window and capture time here, so callers pass only site/query/page metrics.
    """
    stamped = [
        {
            **row,
            "window_start": window_start,
            "window_end": window_end,
            "captured_at": captured_at,
        }
        for row in rows
    ]
    with conn:  # atomic: delete + insert commit together, roll back on error
        conn.execute("DELETE FROM query_page_snapshot WHERE site = ?", (site,))
        conn.executemany(
            """
            INSERT INTO query_page_snapshot
                (site, query, page, clicks, impressions, ctr, position,
                 window_start, window_end, captured_at)
            VALUES
                (:site, :query, :page, :clicks, :impressions, :ctr, :position,
                 :window_start, :window_end, :captured_at)
            """,
            stamped,
        )


def upsert_demand_keywords(conn: sqlite3.Connection, rows: Iterable[Mapping]) -> None:
    """Upsert rows into ``demand_keywords``, keyed on (site, keyword, source).

    Each row is a mapping with keys: site, keyword, source, seed,
    suggest_rank, rising_pct, rising_label, top_value, volume, first_seen,
    last_seen.

    ``first_seen`` is preserved on conflict and only ``last_seen`` advances,
    so a keyword's age is real history rather than the timestamp of the most
    recent run. That is what makes "this term has been showing up for three
    months" a statement the data can support.

    The measure columns are overwritten wholesale, including with NULL: a
    source that stops reporting a value must not leave a stale number behind
    looking like a current measurement.
    """
    conn.executemany(
        """
        INSERT INTO demand_keywords (
            site, keyword, source, seed, suggest_rank,
            rising_pct, rising_label, top_value, volume,
            first_seen, last_seen
        )
        VALUES (
            :site, :keyword, :source, :seed, :suggest_rank,
            :rising_pct, :rising_label, :top_value, :volume,
            :first_seen, :last_seen
        )
        ON CONFLICT (site, keyword, source) DO UPDATE SET
            seed = excluded.seed,
            suggest_rank = excluded.suggest_rank,
            rising_pct = excluded.rising_pct,
            rising_label = excluded.rising_label,
            top_value = excluded.top_value,
            volume = excluded.volume,
            last_seen = excluded.last_seen
        """,
        list(rows),
    )
    conn.commit()


def prune_demand_keywords(
    conn: sqlite3.Connection, site: str, source: str, seeds: Iterable[str]
) -> int:
    """Delete this site's keywords for ``source`` that came from other seeds.

    Returns the number of rows removed.

    A keyword discovered from a seed that has since been rejected is not
    history worth keeping -- it was never a real signal, it was an artefact
    of a bad question. Skedio's ``/cene/`` slug produced 265 keywords about
    fuel prices; leaving those in place after fixing the seeds would mean
    the correction never actually reaches the dashboard.

    Scoped to one source so a prune of free autocomplete results can never
    delete metered Trends data, which costs credits to reacquire.
    """
    seed_list = list(seeds)
    if not seed_list:
        return 0
    placeholders = ",".join("?" for _ in seed_list)
    cursor = conn.execute(
        f"DELETE FROM demand_keywords "
        f"WHERE site = ? AND source = ? AND (seed IS NULL OR seed NOT IN ({placeholders}))",
        [site, source, *seed_list],
    )
    conn.commit()
    return cursor.rowcount


def insert_serp_check(
    conn: sqlite3.Connection, check: Mapping, results: Iterable[Mapping]
) -> None:
    """Write one successful SERP check and its organic results atomically.

    Both tables are written inside a single transaction, unlike the daily
    upserts which commit per table. The reason is the invariant this feature
    rests on: **a serp_checks row means the check succeeded**. If the check
    row committed and the results insert then failed, the pair would render
    as "we looked and nobody ranks", which is exactly the false statement the
    schema is designed to make impossible.

    Callers must not call this for a failed check -- ``SerpApiSearchSource``
    returns None in that case and there is nothing to write.
    """
    with conn:  # BEGIN ... COMMIT, or ROLLBACK on any exception
        conn.execute(
            """
            INSERT OR REPLACE INTO serp_checks (
                site, keyword, checked_at, geo, language, location,
                depth_checked, local_pack, ads_top, ads_bottom, our_position
            )
            VALUES (
                :site, :keyword, :checked_at, :geo, :language, :location,
                :depth_checked, :local_pack, :ads_top, :ads_bottom, :our_position
            )
            """,
            dict(check),
        )
        conn.executemany(
            """
            INSERT OR REPLACE INTO serp_results (
                site, keyword, checked_at, position, domain, url, title
            )
            VALUES (
                :site, :keyword, :checked_at, :position, :domain, :url, :title
            )
            """,
            [dict(r) for r in results],
        )


def ever_ranked_queries(conn: sqlite3.Connection, site: str) -> list[str]:
    """Every query this site has EVER appeared for, across all history.

    Deliberately not windowed: a keyword the site ranked for six months ago
    is not an undiscovered gap, so the whole history is the right comparison
    set. Matches the rule the dashboard's demand panel already uses.
    """
    return [
        row[0]
        for row in conn.execute(
            "SELECT DISTINCT query FROM query_daily WHERE site = ?", (site,)
        )
    ]


def upsert_sites(conn: sqlite3.Connection, rows: Iterable[Mapping]) -> None:
    """Upsert rows into ``sites``, keyed on ``property``.

    Each row is a mapping with keys: property, slug, display_name,
    brand_token, updated_at, and optionally language (``sr`` when absent)
    and ga4_enabled / share_analytics / clarity_enabled (0 when absent).
    Re-upserting the same ``property`` updates the existing row in place
    rather than creating a duplicate, so editing ``sites.yaml`` (display
    name, brand token, slug or language) propagates on the next collection
    run. An upserted site is active, so re-adding a retired property brings
    it (and its history) back.
    """
    conn.executemany(
        """
        INSERT INTO sites
            (property, slug, display_name, brand_token, updated_at, active, language,
             ga4_enabled, share_analytics, clarity_enabled)
        VALUES (:property, :slug, :display_name, :brand_token, :updated_at, 1, :language,
                :ga4_enabled, :share_analytics, :clarity_enabled)
        ON CONFLICT (property) DO UPDATE SET
            slug = excluded.slug,
            display_name = excluded.display_name,
            brand_token = excluded.brand_token,
            updated_at = excluded.updated_at,
            active = 1,
            language = excluded.language,
            ga4_enabled = excluded.ga4_enabled,
            share_analytics = excluded.share_analytics,
            clarity_enabled = excluded.clarity_enabled
        """,
        [
            {"language": "sr", "ga4_enabled": 0, "share_analytics": 0, "clarity_enabled": 0,
             **row}
            for row in rows
        ],
    )
    conn.commit()


def retire_unlisted_sites(conn: sqlite3.Connection, properties: Iterable[str]) -> None:
    """Mark every ``sites`` row whose property is not in ``properties`` inactive.

    ``properties`` is the full current config. A retired site keeps its row
    and every collected row; it only stops being listed. Nothing is deleted,
    because removing a site from the dashboard should not destroy its
    history, and re-adding it should restore that history.
    """
    listed = list(properties)
    placeholders = ",".join("?" * len(listed))
    where = f"property NOT IN ({placeholders})" if listed else "1"
    conn.execute(f"UPDATE sites SET active = 0 WHERE active = 1 AND {where}", listed)
    conn.commit()


def insert_cwv(conn: sqlite3.Connection, row: Mapping) -> None:
    """Write one CWV snapshot into ``cwv_snapshots``, replacing by key.

    Snapshots are a history *across days*: one row per
    ``(site, url, captured_at)``. ``captured_at`` is start-of-day UTC, so
    two collection runs on the same day address the same row -- the second
    replaces the first rather than duplicating it (the index is UNIQUE).

    Row keys: site, url, captured_at, lcp_p75, inp_p75, cls_p75 (all three
    may be None), source ('crux' or 'psi', describing the origin of the
    *field* metrics), form_factor, and the four Lighthouse category scores
    lh_performance / lh_accessibility / lh_best_practices / lh_seo (0-100,
    always from PSI regardless of ``source``; None means not fetched).
    """
    conn.execute(
        """
        INSERT OR REPLACE INTO cwv_snapshots
            (site, url, captured_at, lcp_p75, inp_p75, cls_p75, source, form_factor,
             lh_performance, lh_accessibility, lh_best_practices, lh_seo)
        VALUES (:site, :url, :captured_at, :lcp_p75, :inp_p75, :cls_p75, :source,
                :form_factor, :lh_performance, :lh_accessibility, :lh_best_practices,
                :lh_seo)
        """,
        dict(row),
    )
    conn.commit()


def start_run(conn: sqlite3.Connection, site: str) -> int:
    """Insert a new ``collection_runs`` row for ``site`` and return its id.

    Sets ``started_at`` to the current UTC time (ISO 8601) and ``status``
    to ``'running'``. ``finished_at``, ``rows_written``, and ``error`` are
    left null until ``finish_run`` is called.
    """
    started_at = datetime.now(timezone.utc).isoformat()
    cursor = conn.execute(
        """
        INSERT INTO collection_runs (site, started_at, status)
        VALUES (?, ?, 'running')
        """,
        (site, started_at),
    )
    conn.commit()
    return cursor.lastrowid


def finish_run(
    conn: sqlite3.Connection,
    run_id: int,
    status: str,
    error: str | None,
    rows: int | None,
) -> None:
    """Mark a ``collection_runs`` row as finished.

    Sets ``finished_at`` to the current UTC time (ISO 8601) and updates
    ``status``, ``error``, and ``rows_written`` on the row identified by
    ``run_id`` (as returned by ``start_run``).
    """
    finished_at = datetime.now(timezone.utc).isoformat()
    conn.execute(
        """
        UPDATE collection_runs
        SET finished_at = ?, status = ?, error = ?, rows_written = ?
        WHERE id = ?
        """,
        (finished_at, status, error, rows, run_id),
    )
    conn.commit()


def latest_ga4_date(conn: sqlite3.Connection, property: str) -> str | None:
    """The newest ``date`` in ``ga4_daily`` for one property, or ``None``."""
    row = conn.execute(
        "SELECT MAX(date) FROM ga4_daily WHERE site = ?", (property,)
    ).fetchone()
    return row[0] if row and row[0] is not None else None


def write_ga4(conn: sqlite3.Connection, site: str, data, start: str, end: str) -> int:
    """Store one GA4 fetch for ``site`` covering ``start``..``end`` inclusive.

    ``data`` is a ``ga4.Ga4Data``. The daily rows upsert by (site, date). The
    breakdown and event rows for the fetched dates are replaced wholesale, in
    the same transaction: a value that had sessions on the first fetch of a
    day and was folded away on a later, more complete one must not linger.
    Returns the number of rows written.
    """
    daily = [{"site": site, **row} for row in data.daily]
    breakdowns = [{"site": site, **row} for row in data.breakdowns]
    events = [{"site": site, **row} for row in data.events]
    with conn:
        conn.executemany(
            """
            INSERT INTO ga4_daily
                (site, date, sessions, new_users, engaged_sessions, page_views,
                 key_events, engagement_seconds)
            VALUES (:site, :date, :sessions, :new_users, :engaged_sessions,
                    :page_views, :key_events, :engagement_seconds)
            ON CONFLICT (site, date) DO UPDATE SET
                sessions = excluded.sessions,
                new_users = excluded.new_users,
                engaged_sessions = excluded.engaged_sessions,
                page_views = excluded.page_views,
                key_events = excluded.key_events,
                engagement_seconds = excluded.engagement_seconds
            """,
            daily,
        )
        conn.execute(
            "DELETE FROM ga4_breakdown_daily WHERE site = ? AND date BETWEEN ? AND ?",
            (site, start, end),
        )
        conn.executemany(
            """
            INSERT INTO ga4_breakdown_daily
                (site, date, dimension, value, sessions, engaged_sessions, key_events)
            VALUES (:site, :date, :dimension, :value, :sessions, :engaged_sessions,
                    :key_events)
            """,
            breakdowns,
        )
        conn.execute(
            "DELETE FROM ga4_event_daily WHERE site = ? AND date BETWEEN ? AND ?",
            (site, start, end),
        )
        conn.executemany(
            """
            INSERT INTO ga4_event_daily
                (site, date, event_name, lead_source, event_count, key_events)
            VALUES (:site, :date, :event_name, :lead_source, :event_count, :key_events)
            """,
            events,
        )
    return len(daily) + len(breakdowns) + len(events)


def clarity_calls_since(conn: sqlite3.Connection, site: str, since: str) -> list[dict]:
    """This site's Clarity calls at or after ``since`` (ISO), oldest first.

    Rows are ``{"called_at", "request", "ok"}``, the input
    ``clarity.plan_requests`` expects.
    """
    rows = conn.execute(
        """
        SELECT called_at, request, error IS NULL
        FROM clarity_calls WHERE site = ? AND called_at >= ?
        ORDER BY called_at
        """,
        (site, since),
    ).fetchall()
    return [{"called_at": at, "request": req, "ok": bool(ok)} for at, req, ok in rows]


def record_clarity_call(
    conn: sqlite3.Connection,
    site: str,
    called_at: str,
    request: str,
    *,
    http_status: int | None,
    error: str | None,
    body: str | None = None,
    pull=None,
) -> int:
    """Log one Clarity call and, on success, store its body and parsed rows.

    One transaction: the call record, the raw body and the parsed rows land
    together or not at all. A failed call (``error`` set) writes only its
    call record, never data rows. ``pull`` is a ``clarity.ClarityPull``.
    Returns the number of data rows written.
    """
    written = 0
    with conn:
        conn.execute(
            """
            INSERT INTO clarity_calls (site, called_at, request, http_status, error)
            VALUES (?, ?, ?, ?, ?)
            """,
            (site, called_at, request, http_status, error),
        )
        if error is not None or body is None:
            return 0
        conn.execute(
            "INSERT OR REPLACE INTO clarity_raw (site, called_at, request, body) "
            "VALUES (?, ?, ?, ?)",
            (site, called_at, request, body),
        )
        if pull is None:
            return 0
        key = {"site": site, "window_end": called_at}
        if pull.totals is not None:
            conn.execute(
                """
                INSERT OR REPLACE INTO clarity_pull
                    (site, window_end, sessions, bot_sessions, distinct_users,
                     pages_per_session, avg_scroll_depth, avg_total_seconds,
                     avg_active_seconds)
                VALUES (:site, :window_end, :sessions, :bot_sessions, :distinct_users,
                        :pages_per_session, :avg_scroll_depth, :avg_total_seconds,
                        :avg_active_seconds)
                """,
                {**key, **pull.totals},
            )
            written += 1
        conn.executemany(
            """
            INSERT OR REPLACE INTO clarity_page
                (site, window_end, path, sessions, avg_scroll_depth,
                 avg_active_seconds, avg_total_seconds)
            VALUES (:site, :window_end, :path, :sessions, :avg_scroll_depth,
                    :avg_active_seconds, :avg_total_seconds)
            """,
            [{**key, **row} for row in pull.pages],
        )
        conn.executemany(
            """
            INSERT OR REPLACE INTO clarity_friction
                (site, window_end, path, metric, sessions, sessions_pct, page_views, events)
            VALUES (:site, :window_end, :path, :metric, :sessions, :sessions_pct,
                    :page_views, :events)
            """,
            [{**key, **row} for row in pull.friction],
        )
        conn.executemany(
            """
            INSERT OR REPLACE INTO clarity_dist (site, window_end, dimension, value, sessions)
            VALUES (:site, :window_end, :dimension, :value, :sessions)
            """,
            [{**key, **row} for row in pull.distributions],
        )
        written += len(pull.pages) + len(pull.friction) + len(pull.distributions)
    return written
