import Database from "better-sqlite3";
import path from "node:path";

import type { QueryPageRow } from "./analysis/cannibalization";
import type { ReportLanguage } from "./report/language";

export interface TotalsRow {
  site: string;
  date: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

export interface QueryRow {
  site: string;
  date: string;
  query: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

export interface SiteConfig {
  property: string;
  slug: string;
  displayName: string;
  brandToken: string;
}

export interface PageRow {
  site: string;
  date: string;
  page: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

export interface RunRow {
  site: string;
  startedAt: string;
  finishedAt: string | null;
  rowsWritten: number | null;
  status: string;
  error: string | null;
}

export interface CwvRow {
  site: string;
  url: string;
  captured_at: string;
  lcp_p75: number | null;
  inp_p75: number | null;
  cls_p75: number | null;
  source: string | null;
  form_factor: string | null;
  // Lighthouse category scores, 0-100. NULL means the category was not
  // fetched; 0 is a legitimate score. `source` describes the origin of the
  // FIELD metrics above (crux | psi) — these categories always come from
  // PSI/Lighthouse regardless of it.
  lh_performance: number | null;
  lh_accessibility: number | null;
  lh_best_practices: number | null;
  lh_seo: number | null;
}

/** One country's aggregated share of a site's traffic over a window. */
export interface CountryRow {
  country: string;
  clicks: number;
  impressions: number;
}

// One memoized readonly connection per resolved DB path, so repeated
// getDb() calls within the app reuse the same handle instead of
// reopening the file each time.
const connections = new Map<string, Database.Database>();

/**
 * Opens (or reuses) a readonly connection to the SQLite DB written by the
 * Python collector. Defaults to SEO_DB_PATH when no path is given.
 */
export function getDb(dbPath?: string): Database.Database {
  const resolvedPath = path.resolve(dbPath ?? requireDbPathFromEnv());

  const existing = connections.get(resolvedPath);
  if (existing) {
    return existing;
  }

  const db = new Database(resolvedPath, { readonly: true, fileMustExist: true });
  connections.set(resolvedPath, db);
  return db;
}

function requireDbPathFromEnv(): string {
  const envPath = process.env.SEO_DB_PATH;
  if (!envPath) {
    throw new Error(
      "getDb() requires a dbPath argument or the SEO_DB_PATH environment variable to be set."
    );
  }
  return envPath;
}

/** Distinct site values present in totals_daily, sorted ascending. */
export function listSites(db: Database.Database = getDb()): string[] {
  const rows = db
    .prepare<[], { site: string }>("SELECT DISTINCT site FROM totals_daily ORDER BY site")
    .all();
  return rows.map((row) => row.site);
}

/** query_daily rows for a site within an inclusive date range, ordered by date. */
export function queryRowsInRange(
  site: string,
  start: string,
  end: string,
  db: Database.Database = getDb()
): QueryRow[] {
  return db
    .prepare<[string, string, string], QueryRow>(
      `SELECT site, date, query, clicks, impressions, ctr, position
       FROM query_daily
       WHERE site = ? AND date BETWEEN ? AND ?
       ORDER BY date`
    )
    .all(site, start, end);
}

/** page_daily rows for a site within an inclusive date range, ordered by date. */
export function pageRowsInRange(
  site: string,
  start: string,
  end: string,
  db: Database.Database = getDb()
): PageRow[] {
  return db
    .prepare<[string, string, string], PageRow>(
      `SELECT site, date, page, clicks, impressions, ctr, position
       FROM page_daily
       WHERE site = ? AND date BETWEEN ? AND ?
       ORDER BY date`
    )
    .all(site, start, end);
}

/** totals_daily rows for a site within an inclusive date range, ordered by date. */
export function totalsInRange(
  site: string,
  start: string,
  end: string,
  db: Database.Database = getDb()
): TotalsRow[] {
  return db
    .prepare<[string, string, string], TotalsRow>(
      `SELECT site, date, clicks, impressions, ctr, position
       FROM totals_daily
       WHERE site = ? AND date BETWEEN ? AND ?
       ORDER BY date`
    )
    .all(site, start, end);
}

/** The most recent cwv_snapshots row for a site, or null if none exist. */
export function latestCwv(site: string, db: Database.Database = getDb()): CwvRow | null {
  const row = db
    .prepare<[string], CwvRow>(
      `SELECT site, url, captured_at, lcp_p75, inp_p75, cls_p75, source, form_factor,
              lh_performance, lh_accessibility, lh_best_practices, lh_seo
       FROM cwv_snapshots
       WHERE site = ?
       ORDER BY captured_at DESC
       LIMIT 1`
    )
    .get(site);
  return row ?? null;
}

/**
 * Per-country totals for a site over an inclusive date range.
 *
 * Unlike the query dimension, GSC does NOT anonymize country: summing these
 * impressions reconciles exactly with `totals_daily` over the same window
 * (verified against the real DB, 2026-07-26). So a country absent from this
 * result had genuinely zero impressions — there is no unattributed remainder
 * to disclose, which is why the map needs no counterpart to the brand ring's
 * "anonymized" segment.
 *
 * Note that a day on which a site had zero impressions produces no country
 * rows at all, while `totals_daily` still carries an explicit zero row for it.
 * That asymmetry is correct — zero impressions have no country to attribute —
 * and is not a collection gap.
 */
export function countryRowsInRange(
  site: string,
  start: string,
  end: string,
  db: Database.Database = getDb()
): CountryRow[] {
  return db
    .prepare<[string, string, string], CountryRow>(
      `SELECT country, SUM(clicks) AS clicks, SUM(impressions) AS impressions
       FROM country_daily
       WHERE site = ? AND date BETWEEN ? AND ?
       GROUP BY country
       ORDER BY impressions DESC, country`
    )
    .all(site, start, end);
}

/** All configured sites' display metadata, ordered by display_name. */
/** One discovered demand keyword. Every measure is nullable by design. */
export interface DemandRow {
  keyword: string;
  source: string;
  seed: string | null;
  suggestRank: number | null;
  risingPct: number | null;
  risingLabel: string | null;
  topValue: number | null;
  volume: number | null;
}

/**
 * Keywords discovered for a site by the collector's demand sources.
 *
 * Returns an empty array when the table does not exist yet — the dashboard
 * container may be running against a database written before Task 2.1, and a
 * missing table is "not collected", not an error worth crashing a page over.
 */
export function demandKeywords(site: string, db: Database.Database = getDb()): DemandRow[] {
  const exists = db
    .prepare<[], { n: number }>(
      "SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name='demand_keywords'"
    )
    .get();
  if (!exists || exists.n === 0) return [];

  return db
    .prepare<[string], DemandRow>(
      `SELECT keyword, source, seed,
              suggest_rank AS suggestRank,
              rising_pct   AS risingPct,
              rising_label AS risingLabel,
              top_value    AS topValue,
              volume
       FROM demand_keywords
       WHERE site = ?`
    )
    .all(site);
}

export interface SerpResultRow {
  position: number;
  domain: string;
  url: string;
  title: string | null;
}

export interface SerpCheckRow {
  keyword: string;
  checkedAt: string;
  location: string | null;
  /**
   * How many organic positions the collector examined. Load-bearing:
   * `ourPosition === null` means "absent from the top `depthChecked`", which
   * is a completely different claim from "not ranking anywhere".
   */
  depthChecked: number;
  localPack: number | null;
  adsTop: number | null;
  adsBottom: number | null;
  ourPosition: number | null;
  results: SerpResultRow[];
}

/**
 * The most recent SERP check per keyword for a site, with its results.
 *
 * Checks accumulate rather than overwrite (`checked_at` is in the primary
 * key), so this deliberately reduces to the latest snapshot per keyword —
 * history exists in the table but nothing reads it yet.
 *
 * Returns [] when the tables do not exist, which is the state of any
 * database that predates Task 2.5.
 */
export function serpChecks(site: string, db: Database.Database = getDb()): SerpCheckRow[] {
  const exists = db
    .prepare<[], { n: number }>(
      "SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name='serp_checks'"
    )
    .get();
  if (!exists || exists.n === 0) return [];

  const checks = db
    .prepare<[string], Omit<SerpCheckRow, "results">>(
      `SELECT keyword,
              checked_at    AS checkedAt,
              location,
              depth_checked AS depthChecked,
              local_pack    AS localPack,
              ads_top       AS adsTop,
              ads_bottom    AS adsBottom,
              our_position  AS ourPosition
       FROM serp_checks c
       WHERE site = ?
         AND checked_at = (
           SELECT MAX(checked_at) FROM serp_checks
           WHERE site = c.site AND keyword = c.keyword
         )
       ORDER BY keyword`
    )
    .all(site);

  const resultsFor = db.prepare<[string, string, string], SerpResultRow>(
    `SELECT position, domain, url, title
     FROM serp_results
     WHERE site = ? AND keyword = ? AND checked_at = ?
     ORDER BY position`
  );

  return checks.map((check) => ({
    ...check,
    results: resultsFor.all(site, check.keyword, check.checkedAt),
  }));
}

/**
 * Whether this database's `sites` table has `column`. Columns the collector
 * adds by migration (`active`, `language`) may not exist yet: the dashboard
 * can be deployed first, so a missing column is read as its default rather
 * than an error. Checked per call, not cached: the collector can migrate the
 * file while this process runs.
 */
function hasSitesColumn(db: Database.Database, column: string): boolean {
  return db
    .prepare<[], { name: string }>("PRAGMA table_info(sites)")
    .all()
    .some((c) => c.name === column);
}

/** Every active site, by display name. Retired (removed) sites are left out. */
export function listSiteConfigs(db: Database.Database = getDb()): SiteConfig[] {
  const where = hasSitesColumn(db, "active") ? "WHERE active = 1" : "";
  return db
    .prepare<[], SiteConfig>(
      `SELECT property, slug, display_name AS displayName, brand_token AS brandToken
       FROM sites
       ${where}
       ORDER BY display_name`
    )
    .all();
}

/**
 * Sites removed from the config. Their rows (and slugs, which are UNIQUE in
 * `sites`) stay, so the add-site check needs them: a retired slug can only go
 * back to the property that held it.
 */
export function listRetiredSiteConfigs(db: Database.Database = getDb()): SiteConfig[] {
  if (!hasSitesColumn(db, "active")) return [];
  return db
    .prepare<[], SiteConfig>(
      `SELECT property, slug, display_name AS displayName, brand_token AS brandToken
       FROM sites
       WHERE active = 0
       ORDER BY display_name`
    )
    .all();
}

/**
 * A single active site's display metadata by slug, or null if no active site
 * has that slug.
 */
export function siteConfigBySlug(
  slug: string,
  db: Database.Database = getDb()
): SiteConfig | null {
  const active = hasSitesColumn(db, "active") ? "AND active = 1" : "";
  const row = db
    .prepare<[string], SiteConfig>(
      `SELECT property, slug, display_name AS displayName, brand_token AS brandToken
       FROM sites
       WHERE slug = ? ${active}`
    )
    .get(slug);
  return row ?? null;
}

/**
 * A single active site's display metadata by property, or null when no active
 * site has it. Share links store a property, so a removed (retired) site
 * resolves to null and its links stop working.
 */
export function siteConfigByProperty(
  property: string,
  db: Database.Database = getDb()
): SiteConfig | null {
  const active = hasSitesColumn(db, "active") ? "AND active = 1" : "";
  const row = db
    .prepare<[string], SiteConfig>(
      `SELECT property, slug, display_name AS displayName, brand_token AS brandToken
       FROM sites
       WHERE property = ? ${active}`
    )
    .get(property);
  return row ?? null;
}

/**
 * A site's client-report language, from `sites.language` (written by the
 * collector). `sr` when the column doesn't exist yet, when the site isn't
 * found, or for any value other than `en`, so a report can always render.
 */
export function siteLanguage(
  property: string,
  db: Database.Database = getDb()
): ReportLanguage {
  if (!hasSitesColumn(db, "language")) return "sr";
  const row = db
    .prepare<[string], { language: string | null }>(
      "SELECT language FROM sites WHERE property = ?"
    )
    .get(property);
  return row?.language === "en" ? "en" : "sr";
}

/**
 * The newest collection_runs row for each site that has ever run.
 *
 * A site configured in `sites` but absent from the result has simply never
 * run — that absence is the signal, and `lib/health.ts` turns it into a
 * 'never-run' state distinct from a failure. Deliberately no placeholder
 * row is synthesised here, because "never ran" and "ran and failed" are
 * different facts and must not arrive looking alike.
 */
export function latestRunPerSite(db: Database.Database = getDb()): RunRow[] {
  return db
    .prepare<[], RunRow>(
      `SELECT site,
              started_at   AS startedAt,
              finished_at  AS finishedAt,
              rows_written AS rowsWritten,
              status,
              error
       FROM collection_runs
       WHERE id IN (
         SELECT id FROM collection_runs cr
         WHERE cr.site = collection_runs.site
         ORDER BY started_at DESC, id DESC
         LIMIT 1
       )
       ORDER BY site`
    )
    .all();
}

/**
 * MAX(date) from totals_daily for one site, or null if the site has no rows.
 *
 * Deliberately its own query rather than derived from a recent window's
 * rows: if the collector died 40 days ago the recent window is empty, and
 * the caller must still be able to distinguish "collector broken" from "no
 * data at all".
 */
export function latestTotalsDate(site: string, db: Database.Database = getDb()): string | null {
  const row = db
    .prepare<[string], { maxDate: string | null }>(
      `SELECT MAX(date) AS maxDate FROM totals_daily WHERE site = ?`
    )
    .get(site);
  return row?.maxDate ?? null;
}

/**
 * Rows of the collector's rolling query x page snapshot for one site, ordered
 * by impressions. An empty array means the collector has not written a
 * snapshot for this site yet -- the caller treats that as "not collected",
 * distinct from a collected snapshot that yields no cannibalized queries.
 */
export function queryPageSnapshot(
  site: string,
  db: Database.Database = getDb(),
): QueryPageRow[] {
  // A dashboard container may be running against a database written before
  // this feature shipped; a missing table is "not collected", not a crash.
  const exists = db
    .prepare<[], { n: number }>(
      "SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name='query_page_snapshot'",
    )
    .get();
  if (!exists || exists.n === 0) return [];

  return db
    .prepare<[string], QueryPageRow>(
      `SELECT query, page, clicks, impressions, ctr, position
         FROM query_page_snapshot
        WHERE site = ?
        ORDER BY impressions DESC`,
    )
    .all(site);
}

// --- GA4 ---------------------------------------------------------------------

/** One `ga4_daily` row. A row exists only for a day a successful fetch covered. */
export interface Ga4DailyRow {
  date: string;
  sessions: number;
  newUsers: number;
  engagedSessions: number;
  pageViews: number;
  keyEvents: number;
  engagementSeconds: number;
}

/** One value of a breakdown, summed over a window. */
export interface Ga4BreakdownRow {
  value: string;
  sessions: number;
  engagedSessions: number;
  keyEvents: number;
}

/** One event name, summed over a window. */
export interface Ga4EventRow {
  eventName: string;
  eventCount: number;
  keyEvents: number;
}

function hasTable(db: Database.Database, table: string): boolean {
  return (
    db
      .prepare<[string], { name: string }>(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?"
      )
      .get(table) !== undefined
  );
}

/**
 * Whether the collector has a GA4 property configured for this site. A flag
 * written by the collector; the dashboard never sees the property id itself.
 * False on a database the collector has not migrated yet.
 */
export function ga4Enabled(property: string, db: Database.Database = getDb()): boolean {
  if (!hasTable(db, "sites") || !hasSitesColumn(db, "ga4_enabled")) return false;
  const row = db
    .prepare<[string], { enabled: number }>(
      "SELECT ga4_enabled AS enabled FROM sites WHERE property = ?"
    )
    .get(property);
  return row?.enabled === 1;
}

/**
 * Whether this site's client share links may show visitor analytics. Off
 * unless the site's config says so, and off on a database the collector has
 * not migrated yet.
 */
export function shareAnalyticsEnabled(
  property: string,
  db: Database.Database = getDb()
): boolean {
  if (!hasTable(db, "sites") || !hasSitesColumn(db, "share_analytics")) return false;
  const row = db
    .prepare<[string], { enabled: number }>(
      "SELECT share_analytics AS enabled FROM sites WHERE property = ?"
    )
    .get(property);
  return row?.enabled === 1;
}

export function ga4DailyInRange(
  site: string,
  start: string,
  end: string,
  db: Database.Database = getDb()
): Ga4DailyRow[] {
  if (!hasTable(db, "ga4_daily")) return [];
  return db
    .prepare<[string, string, string], Ga4DailyRow>(
      `SELECT date, sessions, new_users AS newUsers, engaged_sessions AS engagedSessions,
              page_views AS pageViews, key_events AS keyEvents,
              engagement_seconds AS engagementSeconds
       FROM ga4_daily
       WHERE site = ? AND date BETWEEN ? AND ?
       ORDER BY date`
    )
    .all(site, start, end);
}

/** The newest GA4 date stored for a site, or null when nothing was collected. */
export function latestGa4Date(site: string, db: Database.Database = getDb()): string | null {
  if (!hasTable(db, "ga4_daily")) return null;
  const row = db
    .prepare<[string], { latest: string | null }>(
      "SELECT MAX(date) AS latest FROM ga4_daily WHERE site = ?"
    )
    .get(site);
  return row?.latest ?? null;
}

/** One breakdown dimension summed over a window, most sessions first. */
export function ga4BreakdownInRange(
  site: string,
  dimension: string,
  start: string,
  end: string,
  limit: number,
  db: Database.Database = getDb()
): Ga4BreakdownRow[] {
  if (!hasTable(db, "ga4_breakdown_daily")) return [];
  return db
    .prepare<[string, string, string, string, number], Ga4BreakdownRow>(
      `SELECT value, SUM(sessions) AS sessions, SUM(engaged_sessions) AS engagedSessions,
              SUM(key_events) AS keyEvents
       FROM ga4_breakdown_daily
       WHERE site = ? AND dimension = ? AND date BETWEEN ? AND ?
       GROUP BY value
       ORDER BY sessions DESC, keyEvents DESC, value
       LIMIT ?`
    )
    .all(site, dimension, start, end, limit);
}

/**
 * Key events by name over a window (lead_source folded away), most first.
 * Only events GA4 counted as key events at least once in the window.
 */
export function ga4KeyEventsInRange(
  site: string,
  start: string,
  end: string,
  db: Database.Database = getDb()
): Ga4EventRow[] {
  if (!hasTable(db, "ga4_event_daily")) return [];
  return db
    .prepare<[string, string, string], Ga4EventRow>(
      `SELECT event_name AS eventName, SUM(event_count) AS eventCount,
              SUM(key_events) AS keyEvents
       FROM ga4_event_daily
       WHERE site = ? AND date BETWEEN ? AND ?
       GROUP BY event_name
       HAVING SUM(key_events) > 0
       ORDER BY keyEvents DESC, eventName`
    )
    .all(site, start, end);
}

// --- Microsoft Clarity --------------------------------------------------
//
// Every Clarity pull covers the 24 hours before its window_end (a UTC ISO
// timestamp), not a calendar day. A clarity_pull row means Clarity was asked
// and answered, so a quiet day is a row of zeros; no row means no pull.

export interface ClarityPullRow {
  windowEnd: string;
  sessions: number;
  botSessions: number;
  distinctUsers: number;
  pagesPerSession: number | null;
  avgScrollDepth: number | null;
  avgActiveSeconds: number | null;
  avgTotalSeconds: number | null;
}

export interface ClarityFrictionRow {
  path: string;
  metric: string;
  sessions: number | null;
  sessionsPct: number | null;
  events: number | null;
}

export interface ClarityPageRow {
  path: string;
  sessions: number | null;
  avgScrollDepth: number | null;
  avgActiveSeconds: number | null;
}

export interface ClarityDistRow {
  value: string;
  sessions: number;
}

export interface ClarityCallRow {
  calledAt: string;
  request: string;
  httpStatus: number | null;
  error: string | null;
}

/** Whether the collector holds a Clarity token for this site (a flag only). */
export function clarityEnabled(property: string, db: Database.Database = getDb()): boolean {
  if (!hasTable(db, "sites") || !hasSitesColumn(db, "clarity_enabled")) return false;
  const row = db
    .prepare<[string], { enabled: number }>(
      "SELECT clarity_enabled AS enabled FROM sites WHERE property = ?"
    )
    .get(property);
  return row?.enabled === 1;
}

/** Totals pulls whose window ended at or after `since` (ISO), oldest first. */
export function clarityPullsSince(
  site: string,
  since: string,
  db: Database.Database = getDb()
): ClarityPullRow[] {
  if (!hasTable(db, "clarity_pull")) return [];
  return db
    .prepare<[string, string], ClarityPullRow>(
      `SELECT window_end AS windowEnd, sessions, bot_sessions AS botSessions,
              distinct_users AS distinctUsers, pages_per_session AS pagesPerSession,
              avg_scroll_depth AS avgScrollDepth, avg_active_seconds AS avgActiveSeconds,
              avg_total_seconds AS avgTotalSeconds
       FROM clarity_pull
       WHERE site = ? AND window_end >= ?
       ORDER BY window_end`
    )
    .all(site, since);
}

/** Friction rows of one pull; path '' is the whole site. */
export function clarityFriction(
  site: string,
  windowEnd: string,
  db: Database.Database = getDb()
): ClarityFrictionRow[] {
  if (!hasTable(db, "clarity_friction")) return [];
  return db
    .prepare<[string, string], ClarityFrictionRow>(
      `SELECT path, metric, sessions, sessions_pct AS sessionsPct, events
       FROM clarity_friction
       WHERE site = ? AND window_end = ?`
    )
    .all(site, windowEnd);
}

/**
 * The window_end of the newest successful call of one request type, or null.
 * From the call ledger, not the data tables: a URL pull of a day without
 * visits writes no page rows, and must still read as "pulled, nothing there".
 */
export function latestClarityPull(
  site: string,
  request: "totals" | "url",
  db: Database.Database = getDb()
): string | null {
  if (!hasTable(db, "clarity_calls")) return null;
  const row = db
    .prepare<[string, string], { latest: string | null }>(
      `SELECT MAX(called_at) AS latest FROM clarity_calls
       WHERE site = ? AND request = ? AND error IS NULL`
    )
    .get(site, request);
  return row?.latest ?? null;
}

/** Pages of one URL pull, most sessions first. */
export function clarityPages(
  site: string,
  windowEnd: string,
  limit: number,
  db: Database.Database = getDb()
): ClarityPageRow[] {
  if (!hasTable(db, "clarity_page")) return [];
  return db
    .prepare<[string, string, number], ClarityPageRow>(
      `SELECT path, sessions, avg_scroll_depth AS avgScrollDepth,
              avg_active_seconds AS avgActiveSeconds
       FROM clarity_page
       WHERE site = ? AND window_end = ?
       ORDER BY sessions DESC, path
       LIMIT ?`
    )
    .all(site, windowEnd, limit);
}

/** One site-wide distribution (device, referrer, ...) of one pull. */
export function clarityDist(
  site: string,
  windowEnd: string,
  dimension: string,
  limit: number,
  db: Database.Database = getDb()
): ClarityDistRow[] {
  if (!hasTable(db, "clarity_dist")) return [];
  return db
    .prepare<[string, string, string, number], ClarityDistRow>(
      `SELECT value, sessions FROM clarity_dist
       WHERE site = ? AND window_end = ? AND dimension = ?
       ORDER BY sessions DESC, value
       LIMIT ?`
    )
    .all(site, windowEnd, dimension, limit);
}

/** The newest Clarity call of any kind, to show a failure on the admin page. */
export function lastClarityCall(
  site: string,
  db: Database.Database = getDb()
): ClarityCallRow | null {
  if (!hasTable(db, "clarity_calls")) return null;
  return (
    db
      .prepare<[string], ClarityCallRow>(
        `SELECT called_at AS calledAt, request, http_status AS httpStatus, error
         FROM clarity_calls WHERE site = ?
         ORDER BY called_at DESC, id DESC LIMIT 1`
      )
      .get(site) ?? null
  );
}
