import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => {},
}));
import { renderToStaticMarkup } from "react-dom/server";
import BetterSqlite3 from "better-sqlite3";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import ClaritySection from "../components/ClaritySection";
import {
  clarityDays,
  formatDepth,
  formatSeconds,
  formatShare,
  formatShareCompact,
  pullDate,
} from "../lib/analysis/clarity";
import { addDaysUTC, formatISODateUTC } from "../lib/analysis/windows";
import type { ClarityPullRow } from "../lib/db";
import { createShareLink } from "../lib/shareLinks";
import { renderAllLiveViews } from "./helpers/live-page";

const ENV_KEYS = ["SEO_DB_PATH", "SEO_SHARE_LINKS_PATH"] as const;
const originalEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
const SITE = "sc-domain:deimos.agency";
const WAITING = "sc-domain:waiting.example";
const FAILING = "sc-domain:failing.example";
const PLAIN = "https://plain.example/";
const QUIET = "sc-domain:quiet.example";
const SILENT = "sc-domain:silent.example";
const REFERRER = "private-referrer.example";
const PAGE = "/sr/secret-landing";
let dir: string;
let token: string;
const asOf = formatISODateUTC(new Date());
const pullAt = (date: string) => `${date}T03:00:00+00:00`;

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "clarity-section-"));
  const dbPath = path.join(dir, "seo.db");
  const db = new BetterSqlite3(dbPath);
  db.exec(`
    CREATE TABLE totals_daily (site TEXT, date TEXT, clicks INT, impressions INT, ctr REAL, position REAL, PRIMARY KEY (site, date));
    CREATE TABLE query_daily (site TEXT, date TEXT, query TEXT, clicks INT, impressions INT, ctr REAL, position REAL, PRIMARY KEY (site, date, query));
    CREATE TABLE page_daily (site TEXT, date TEXT, page TEXT, clicks INT, impressions INT, ctr REAL, position REAL, PRIMARY KEY (site, date, page));
    CREATE TABLE cwv_snapshots (site TEXT, url TEXT, captured_at TEXT, lcp_p75 REAL, inp_p75 REAL, cls_p75 REAL, source TEXT, form_factor TEXT, lh_performance REAL, lh_accessibility REAL, lh_best_practices REAL, lh_seo REAL);
    CREATE TABLE demand_keywords (site TEXT, keyword TEXT, source TEXT, seed TEXT, suggest_rank INT, rising_pct REAL, rising_label TEXT, top_value REAL, volume INT, first_seen TEXT, last_seen TEXT, PRIMARY KEY (site, keyword, source));
    CREATE TABLE sites (property TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, display_name TEXT NOT NULL, brand_token TEXT NOT NULL, updated_at TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, language TEXT NOT NULL DEFAULT 'sr', ga4_enabled INTEGER NOT NULL DEFAULT 0, share_analytics INTEGER NOT NULL DEFAULT 0, clarity_enabled INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE country_daily (site TEXT, date TEXT, country TEXT, clicks INT, impressions INT, ctr REAL, position REAL, PRIMARY KEY (site, date, country));
    CREATE TABLE serp_checks (site TEXT, keyword TEXT, checked_at TEXT, geo TEXT, language TEXT, location TEXT, depth_checked INT, local_pack INT, ads_top INT, ads_bottom INT, our_position INT, PRIMARY KEY (site, keyword, checked_at));
    CREATE TABLE serp_results (site TEXT, keyword TEXT, checked_at TEXT, position INT, domain TEXT, url TEXT, title TEXT, PRIMARY KEY (site, keyword, checked_at, position));
    CREATE TABLE query_page_snapshot (site TEXT, query TEXT, page TEXT, clicks INT, impressions INT, ctr REAL, position REAL, window_start TEXT, window_end TEXT, captured_at TEXT, PRIMARY KEY (site, query, page));
    CREATE TABLE clarity_calls (id INTEGER PRIMARY KEY AUTOINCREMENT, site TEXT NOT NULL, called_at TEXT NOT NULL, request TEXT NOT NULL, http_status INTEGER, error TEXT);
    CREATE TABLE clarity_pull (site TEXT, window_end TEXT, sessions INT NOT NULL, bot_sessions INT NOT NULL, distinct_users INT NOT NULL, pages_per_session REAL, avg_scroll_depth REAL, avg_total_seconds REAL, avg_active_seconds REAL, PRIMARY KEY (site, window_end));
    CREATE TABLE clarity_page (site TEXT, window_end TEXT, path TEXT, sessions INT, avg_scroll_depth REAL, avg_active_seconds REAL, avg_total_seconds REAL, PRIMARY KEY (site, window_end, path));
    CREATE TABLE clarity_friction (site TEXT, window_end TEXT, path TEXT, metric TEXT, sessions INT, sessions_pct REAL, page_views INT, events INT, PRIMARY KEY (site, window_end, path, metric));
    CREATE TABLE clarity_dist (site TEXT, window_end TEXT, dimension TEXT, value TEXT, sessions INT NOT NULL, PRIMARY KEY (site, window_end, dimension, value));
  `);
  const site = db.prepare(
    "INSERT INTO sites VALUES (?, ?, ?, ?, '2026-12-14', 1, 'en', 0, 1, ?)"
  );
  site.run(SITE, "deimos", "Deimos", "deimos", 1);
  site.run(WAITING, "waiting", "Waiting", "waiting", 1);
  site.run(FAILING, "failing", "Failing", "failing", 1);
  site.run(PLAIN, "plain", "Plain", "plain", 0);
  site.run(QUIET, "quiet", "Quiet", "quiet", 1);
  site.run(SILENT, "silent", "Silent", "silent", 1);

  // Pulls today and two days ago; yesterday was missed.
  const today = pullAt(asOf);
  const older = pullAt(addDaysUTC(asOf, -2));
  const call = db.prepare(
    "INSERT INTO clarity_calls (site, called_at, request, http_status, error) VALUES (?, ?, ?, ?, ?)"
  );
  for (const at of [older, today]) {
    call.run(SITE, at, "totals", 200, null);
    call.run(SITE, at, "url", 200, null);
  }
  const pull = db.prepare("INSERT INTO clarity_pull VALUES (?, ?, ?, 1, ?, 1.5, ?, 90, ?)");
  pull.run(SITE, older, 4, 3, 50, 20);
  pull.run(SITE, today, 7, 6, 61.5, 41);
  db.prepare("INSERT INTO clarity_friction VALUES (?, ?, '', 'rage_click', 7, 14.29, 1, 3)").run(
    SITE,
    today
  );
  db.prepare("INSERT INTO clarity_page VALUES (?, ?, ?, 5, 70, 30, 60)").run(SITE, today, PAGE);
  db.prepare("INSERT INTO clarity_friction VALUES (?, ?, ?, 'dead_click', 5, 40, 2, 2)").run(
    SITE,
    today,
    PAGE
  );
  db.prepare("INSERT INTO clarity_dist VALUES (?, ?, 'referrer', ?, 4)").run(
    SITE,
    today,
    REFERRER
  );
  call.run(FAILING, today, "totals", 401, "HTTP 401");
  // A quiet day: pulled and answered, nobody visited.
  call.run(QUIET, today, "totals", 200, null);
  db.prepare("INSERT INTO clarity_pull VALUES (?, ?, 0, 0, 0, NULL, NULL, NULL, NULL)").run(
    QUIET,
    today
  );
  db.prepare("INSERT INTO clarity_friction VALUES (?, ?, '', 'rage_click', 0, 0, 0, 0)").run(
    QUIET,
    today
  );
  // The same quiet day, with the per-page pull answered too.
  call.run(SILENT, today, "totals", 200, null);
  call.run(SILENT, today, "url", 200, null);
  db.prepare("INSERT INTO clarity_pull VALUES (?, ?, 0, 0, 0, NULL, NULL, NULL, NULL)").run(
    SILENT,
    today
  );
  db.close();
  process.env.SEO_DB_PATH = dbPath;
  process.env.SEO_SHARE_LINKS_PATH = path.join(dir, "share-links.json");
  token = createShareLink(process.env.SEO_SHARE_LINKS_PATH, {
    property: SITE,
    label: "deimos",
  }).token;
});

afterAll(() => {
  for (const key of ENV_KEYS) {
    if (originalEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[key];
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

const config = (property: string, slug: string) => ({
  property,
  slug,
  displayName: slug,
  brandToken: slug,
});

describe("clarity helpers", () => {
  const pull = (windowEnd: string, sessions: number): ClarityPullRow => ({
    windowEnd,
    sessions,
    botSessions: 0,
    distinctUsers: sessions,
    pagesPerSession: null,
    avgScrollDepth: null,
    avgActiveSeconds: null,
    avgTotalSeconds: null,
  });

  it("labels pulls by UTC date and leaves missed days as gaps, not zeros", () => {
    const days = clarityDays(
      [pull("2026-12-13T03:00:00+00:00", 0), pull("2026-12-15T03:00:00+00:00", 5)],
      "2026-12-15",
      3
    );
    expect(days.map((d) => [d.date, d.pull?.sessions ?? null])).toEqual([
      ["2026-12-15", 5],
      ["2026-12-14", null],
      ["2026-12-13", 0],
    ]);
  });

  it("keeps the later of two pulls on one date", () => {
    const days = clarityDays(
      [pull("2026-12-15T03:00:00+00:00", 1), pull("2026-12-15T09:00:00+00:00", 2)],
      "2026-12-15",
      1
    );
    expect(days[0].pull?.sessions).toBe(2);
    expect(pullDate("2026-12-15T23:30:00-02:00")).toBe("2026-12-16");
  });

  it("shows small samples as counts and larger ones as percentages", () => {
    expect(formatShare({ sessions: 0, sessionsPct: 0 })).toBe("no sessions");
    expect(formatShare({ sessions: 7, sessionsPct: 14.29 })).toBe("1 of 7 sessions");
    expect(formatShare({ sessions: 40, sessionsPct: 12.5 })).toBe("12.5%");
    expect(formatShareCompact({ sessions: 0, sessionsPct: 0 })).toBe("—");
    expect(formatShareCompact({ sessions: 5, sessionsPct: 40 })).toBe("2/5");
    expect(formatShareCompact({ sessions: 40, sessionsPct: 12.5 })).toBe("12.5%");
  });

  it("formats time and depth, keeping unknowns as dashes", () => {
    expect(formatSeconds(41)).toBe("41s");
    expect(formatSeconds(65)).toBe("1m 05s");
    expect(formatSeconds(null)).toBe("—");
    expect(formatDepth(61.5)).toBe("62%");
    expect(formatDepth(null)).toBe("—");
  });
});

describe("ClaritySection (admin)", () => {
  it("renders the latest pull, friction, pages, referrers and the missed day", () => {
    const html = renderToStaticMarkup(
      <ClaritySection config={config(SITE, "deimos")} asOf={asOf} />
    );
    expect(html).toContain("Page experience (Clarity)");
    expect(html).toContain("62%");
    expect(html).toContain("41s");
    expect(html).toContain("1 of 7 sessions");
    expect(html).toContain(PAGE);
    expect(html).toContain("2/5");
    expect(html).toContain(REFERRER);
    // Yesterday had no pull: listed as not collected, never drawn as zero.
    const notCollected = html.match(/Not collected: ([^.]*)\./)?.[1] ?? "";
    expect(notCollected).toContain(addDaysUTC(asOf, -1));
    expect(notCollected).not.toContain(asOf);
    expect(notCollected).not.toContain(addDaysUTC(asOf, -2));
  });

  it("says not collected when the token is set but nothing was pulled", () => {
    const html = renderToStaticMarkup(
      <ClaritySection config={config(WAITING, "waiting")} asOf={asOf} />
    );
    expect(html).toContain("Not collected yet");
    expect(html).not.toContain("Sessions per daily pull");
    expect(html).not.toContain("Friction");
  });

  it("shows a quiet pull as zero sessions, with no friction meters", () => {
    const html = renderToStaticMarkup(
      <ClaritySection config={config(QUIET, "quiet")} asOf={asOf} />
    );
    expect(html).toContain("No sessions in this pull");
    expect(html).not.toContain("Rage clicks");
    // The header reports the pull; only the per-page panel, which had no URL
    // pull in this fixture, says not collected.
    expect(html).toContain("Last pull ");
    expect(html.match(/Not collected yet/g)?.length).toBe(1);
  });

  it("shows the last failed call", () => {
    const html = renderToStaticMarkup(
      <ClaritySection config={config(FAILING, "failing")} asOf={asOf} />
    );
    expect(html).toContain("failed: HTTP 401");
  });

  it("renders nothing for a site without a token", () => {
    const html = renderToStaticMarkup(
      <ClaritySection config={config(PLAIN, "plain")} asOf={asOf} />
    );
    expect(html).toBe("");
  });
});

describe("a pull with no sessions", () => {
  it("says so once, instead of once per empty panel", () => {
    const html = renderToStaticMarkup(
      <ClaritySection config={config(SILENT, "silent")} asOf={asOf} />
    );
    expect(html.match(/No sessions in this pull/g)?.length).toBe(1);
    // The other thirteen days had no pull: named as such, not implied zeros.
    expect(html).toContain(`Not collected: ${addDaysUTC(asOf, -13)}`);
    expect(html).not.toContain("Sessions per daily pull");
    expect(html).not.toContain("Pages, last pull");
    expect(html).not.toContain("None in this pull");
    expect(html).not.toContain("Not collected yet");
  });
});

describe("client share view", () => {
  it("never shows Clarity data to the client", async () => {
    const html = await renderAllLiveViews(token);
    expect(html).toContain("Deimos");
    expect(html).not.toContain("Page experience");
    expect(html).not.toContain(REFERRER);
    expect(html).not.toContain(PAGE);
  });
});
