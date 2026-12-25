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

import AnalyticsSection from "../components/AnalyticsSection";
import { addDaysUTC, formatISODateUTC } from "../lib/analysis/windows";
import { buildClientAnalytics } from "../lib/clientAnalytics";
import { createShareLink } from "../lib/shareLinks";
import { renderAllLiveViews, renderLiveView } from "./helpers/live-page";

const ENV_KEYS = ["SEO_DB_PATH", "SEO_SHARE_LINKS_PATH"] as const;
const originalEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
const GA4_SITE = "sc-domain:deimos.agency";
const NO_DATA_SITE = "sc-domain:waiting.example";
const PLAIN_SITE = "https://plain.example/";
const CAMPAIGN = "outreach-list-belgrade-dentists";
const SHARED_SITE = "https://optika.example/";
const SHARED_NO_GA4 = "https://noga4.example/";
const SHARED_CAMPAIGN = "winter-retargeting-list";
let dir: string;
let token: string;
let sharedToken: string;
const asOf = formatISODateUTC(new Date());

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "ga4-section-"));
  const dbPath = path.join(dir, "seo.db");
  const db = new BetterSqlite3(dbPath);
  db.exec(`
    CREATE TABLE totals_daily (site TEXT, date TEXT, clicks INT, impressions INT, ctr REAL, position REAL, PRIMARY KEY (site, date));
    CREATE TABLE query_daily (site TEXT, date TEXT, query TEXT, clicks INT, impressions INT, ctr REAL, position REAL, PRIMARY KEY (site, date, query));
    CREATE TABLE page_daily (site TEXT, date TEXT, page TEXT, clicks INT, impressions INT, ctr REAL, position REAL, PRIMARY KEY (site, date, page));
    CREATE TABLE cwv_snapshots (site TEXT, url TEXT, captured_at TEXT, lcp_p75 REAL, inp_p75 REAL, cls_p75 REAL, source TEXT, form_factor TEXT, lh_performance REAL, lh_accessibility REAL, lh_best_practices REAL, lh_seo REAL);
    CREATE TABLE demand_keywords (site TEXT, keyword TEXT, source TEXT, seed TEXT, suggest_rank INT, rising_pct REAL, rising_label TEXT, top_value REAL, volume INT, first_seen TEXT, last_seen TEXT, PRIMARY KEY (site, keyword, source));
    CREATE TABLE sites (property TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, display_name TEXT NOT NULL, brand_token TEXT NOT NULL, updated_at TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, language TEXT NOT NULL DEFAULT 'sr', ga4_enabled INTEGER NOT NULL DEFAULT 0, share_analytics INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE country_daily (site TEXT, date TEXT, country TEXT, clicks INT, impressions INT, ctr REAL, position REAL, PRIMARY KEY (site, date, country));
    CREATE TABLE serp_checks (site TEXT, keyword TEXT, checked_at TEXT, geo TEXT, language TEXT, location TEXT, depth_checked INT, local_pack INT, ads_top INT, ads_bottom INT, our_position INT, PRIMARY KEY (site, keyword, checked_at));
    CREATE TABLE serp_results (site TEXT, keyword TEXT, checked_at TEXT, position INT, domain TEXT, url TEXT, title TEXT, PRIMARY KEY (site, keyword, checked_at, position));
    CREATE TABLE query_page_snapshot (site TEXT, query TEXT, page TEXT, clicks INT, impressions INT, ctr REAL, position REAL, window_start TEXT, window_end TEXT, captured_at TEXT, PRIMARY KEY (site, query, page));
    CREATE TABLE ga4_daily (site TEXT, date TEXT, sessions INT, new_users INT, engaged_sessions INT, page_views INT, key_events INT, engagement_seconds REAL, PRIMARY KEY (site, date));
    CREATE TABLE ga4_breakdown_daily (site TEXT, date TEXT, dimension TEXT, value TEXT, sessions INT, engaged_sessions INT, key_events INT, PRIMARY KEY (site, date, dimension, value));
    CREATE TABLE ga4_event_daily (site TEXT, date TEXT, event_name TEXT, lead_source TEXT NOT NULL DEFAULT '', event_count INT, key_events INT, PRIMARY KEY (site, date, event_name, lead_source));
  `);
  const site = db.prepare("INSERT INTO sites VALUES (?, ?, ?, ?, '2026-12-14', 1, 'en', ?, ?)");
  site.run(GA4_SITE, "deimos", "Deimos", "deimos", 1, 0);
  site.run(NO_DATA_SITE, "waiting", "Waiting", "waiting", 1, 0);
  site.run(PLAIN_SITE, "plain", "Plain", "plain", 0, 0);
  site.run(SHARED_SITE, "optika", "Optika", "optika", 1, 1);
  site.run(SHARED_NO_GA4, "noga4", "No GA4", "noga4", 0, 1);
  const end = addDaysUTC(asOf, -2);
  const daily = db.prepare("INSERT INTO ga4_daily VALUES (?, ?, ?, 1, 1, 2, 0, 10.0)");
  for (let i = 0; i < 14; i++) daily.run(GA4_SITE, addDaysUTC(end, -i), i % 3);
  db.prepare(
    "INSERT INTO ga4_breakdown_daily VALUES (?, ?, 'source_medium', ?, 3, 1, 1)"
  ).run(GA4_SITE, end, `${CAMPAIGN} / email`);
  db.prepare("INSERT INTO ga4_breakdown_daily VALUES (?, ?, 'channel', 'Email', 3, 1, 1)").run(
    GA4_SITE,
    end
  );
  db.prepare("INSERT INTO ga4_event_daily VALUES (?, ?, 'generate_lead', 'cold_email', 1, 1)").run(
    GA4_SITE,
    end
  );
  // The shared client site: 14 full days, with every kind of row a client
  // must not see beside the ones they may.
  for (let i = 0; i < 14; i++) daily.run(SHARED_SITE, addDaysUTC(end, -i), 30);
  const bd = db.prepare("INSERT INTO ga4_breakdown_daily VALUES (?, ?, ?, ?, ?, 1, ?)");
  bd.run(SHARED_SITE, end, "channel", "Organic Search", 25, 1);
  bd.run(SHARED_SITE, end, "landing_page", "/naocare-za-sunce", 12, 0);
  bd.run(SHARED_SITE, end, "campaign", SHARED_CAMPAIGN, 4, 0);
  bd.run(SHARED_SITE, end, "source_medium", `${SHARED_CAMPAIGN} / email`, 4, 0);
  db.prepare("INSERT INTO ga4_event_daily VALUES (?, ?, 'whatsapp_click', 'instagram_bio', 3, 3)").run(
    SHARED_SITE,
    end
  );
  db.close();
  process.env.SEO_DB_PATH = dbPath;
  process.env.SEO_SHARE_LINKS_PATH = path.join(dir, "share-links.json");
  token = createShareLink(process.env.SEO_SHARE_LINKS_PATH, {
    property: GA4_SITE,
    label: "deimos",
  }).token;
  sharedToken = createShareLink(process.env.SEO_SHARE_LINKS_PATH, {
    property: SHARED_SITE,
    label: "optika",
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

describe("AnalyticsSection (admin)", () => {
  it("renders KPIs, channels, campaigns and key events for a GA4 site", () => {
    const html = renderToStaticMarkup(
      <AnalyticsSection config={config(GA4_SITE, "deimos")} asOf={asOf} />
    );
    expect(html).toContain("Visitors (GA4)");
    expect(html).toContain("Sessions");
    expect(html).toContain("Email");
    expect(html).toContain(CAMPAIGN);
    expect(html).toContain("generate_lead");
  });

  it("says not collected, rather than zero, when configured but empty", () => {
    const html = renderToStaticMarkup(
      <AnalyticsSection config={config(NO_DATA_SITE, "waiting")} asOf={asOf} />
    );
    expect(html).toContain("Not collected yet");
    expect(html).not.toContain("Engagement rate");
  });

  it("renders nothing for a site without GA4", () => {
    const html = renderToStaticMarkup(
      <AnalyticsSection config={config(PLAIN_SITE, "plain")} asOf={asOf} />
    );
    expect(html).toBe("");
  });
});

describe("client share view", () => {
  it("shows no GA4 section, campaign name or lead source to the client", async () => {
    const html = await renderAllLiveViews(token);
    expect(html).toContain("Deimos");
    expect(html).not.toContain("Visitors (GA4)");
    expect(html).not.toContain(CAMPAIGN);
    expect(html).not.toContain("cold_email");
    expect(html).not.toContain("generate_lead");
  });
});

describe("client analytics", () => {
  const render = renderAllLiveViews;

  it("is built only for a site with sharing on and GA4 configured", () => {
    expect(buildClientAnalytics(GA4_SITE, asOf)).toBeNull();
    expect(buildClientAnalytics(SHARED_NO_GA4, asOf)).toBeNull();
    expect(buildClientAnalytics(SHARED_SITE, asOf)).not.toBeNull();
  });

  it("carries only the allowed keys", () => {
    const data = buildClientAnalytics(SHARED_SITE, asOf)!;
    expect(Object.keys(data).sort()).toEqual([
      "channels",
      "dataThrough",
      "keyEvents",
      "kpis",
      "landingPages",
      "sessions",
      "weekEnd",
      "weekStart",
    ]);
    expect(Object.keys(data.channels[0]).sort()).toEqual(["name", "sessions"]);
    expect(Object.keys(data.landingPages[0]).sort()).toEqual(["path", "sessions"]);
    expect(Object.keys(data.keyEvents[0]).sort()).toEqual(["count", "name"]);
    expect(Object.keys(data.sessions[0]).sort()).toEqual(["date", "sessions"]);
    const text = JSON.stringify(data);
    expect(text).not.toContain(SHARED_CAMPAIGN);
    expect(text).not.toContain("instagram_bio");
    expect(text).not.toContain("553749505");
  });

  it("renders on the shared client's live page without campaign or lead source", async () => {
    const html = await render(sharedToken);
    expect(html).toContain("Website visitors");
    expect(html).toContain("Organic Search");
    expect(html).toContain("/naocare-za-sunce");
    expect(html).toContain("WhatsApp chat started");
    expect(html).not.toContain(SHARED_CAMPAIGN);
    expect(html).not.toContain("instagram_bio");
    expect(html).not.toContain("Visitors (GA4)");
  });

  it("offers the Visitors section only on the shared site's link", async () => {
    expect(await renderLiveView(sharedToken)).toContain("?view=visitors");
    expect(await renderLiveView(token)).not.toContain("?view=visitors");
    // Asked for by hand, it opens the overview instead.
    expect(await renderLiveView(token, "visitors")).toBe(await renderLiveView(token));
  });

  it("never shows one site's analytics on another site's link", async () => {
    const html = await render(sharedToken);
    expect(html).not.toContain("Email");
    expect(html).not.toContain("Contact form sent");
    const other = await render(token);
    expect(other).not.toContain("Website visitors");
    expect(other).not.toContain("Organic Search");
  });
});
