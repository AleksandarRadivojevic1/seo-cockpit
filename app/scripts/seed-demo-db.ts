/**
 * Seeds a demo SQLite database on the collector's own schema.
 *
 * Why this exists: the real seo.db is too thin to judge a layout against.
 * Across all three real sites only six queries clear the noise floor, and
 * four of those are the client's own brand name — so most panels render
 * empty everywhere. A design can't be reviewed against nothing.
 *
 * Run:  node --experimental-strip-types scripts/seed-demo-db.ts [outPath]
 * Then: SEO_DB_PATH=<outPath> npm run dev
 *
 * Dev-only. Never imported by the app, and the DB it writes is gitignored.
 */

import fs from "node:fs";

import BetterSqlite3 from "better-sqlite3";

// Mirrors lib/analysis/windows.ts. Duplicated rather than imported because
// that module's extensionless relative imports don't resolve under node's
// type-stripping loader. Keep in sync; a drift here only mis-shapes demo
// data, it can't affect the app.
const WINDOW_DAYS = 28;
const LAG_DAYS = 3;

/** Read from the collector, so the demo always has the real tables. */
function collectorSchema(): string {
  const source = fs.readFileSync(
    new URL("../../collector/seocockpit/db.py", import.meta.url),
    "utf8"
  );
  const schema = source.match(/^_SCHEMA = """$([\s\S]*?)^"""$/m)?.[1];
  if (!schema) throw new Error("No _SCHEMA found in collector/seocockpit/db.py");
  return schema;
}

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function todayUTC(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Deterministic 0..1 noise from a string, so re-running the seed produces
 * an identical database.
 */
function hashUnit(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) / 1000;
}

/**
 * Day-to-day wobble around a query's baseline.
 *
 * Constant daily values produce a dead-flat trend line pinned to the top of
 * the y-scale — an unrealistic demo, and one that could hide a genuine
 * charting bug.
 *
 * Keyed on the day's INDEX within its window, not on the date, so day 3 of
 * the prior window gets exactly the same factor as day 3 of the recent one.
 * Independent noise per date does not work here: at ±35% over 28 days the
 * random difference between two windows is routinely ~45 impressions, which
 * is far past RISING_MIN_DELTA (10) and silently drags flat queries into the
 * rising and declining lists. Sharing the pattern makes aggregate deltas
 * depend only on the baselines the fixtures declare.
 */
function wobble(query: string, dayIndex: number, spread: number): number {
  return 1 + (hashUnit(`${query}|${dayIndex}`) - 0.5) * 2 * spread;
}

/** Per-day figures for one query in one window. */
interface DayShape {
  impressions: number;
  clicks: number;
  position: number;
}

interface DemoQuery {
  query: string;
  recent: DayShape;
  /** null = the query didn't exist in the prior window, i.e. "emerging". */
  prior: DayShape | null;
}

/**
 * Demo queries for the rich site, built so every signal bucket has content.
 *
 * Values are per-day and get repeated across all 28 days of a window, so an
 * aggregate delta is 28x the per-day difference — comfortably past
 * RISING_MIN_DELTA (10) wherever a difference is intended.
 */
const RICH_QUERIES: DemoQuery[] = [
  // --- non-brand, off page 1: the opportunity list's main content ------
  // Spread of impressions and CTR so opportunity scores differ widely and
  // the ranking bar has something to show.
  // Prior impressions deliberately EQUAL recent for these: a per-day drift
  // of even 1 becomes a 28-impression aggregate delta, which would drag the
  // whole set into "rising" and make that list meaningless.
  { query: "sočiva cena", recent: { impressions: 42, clicks: 1, position: 18.4 }, prior: { impressions: 42, clicks: 1, position: 18.9 } },
  { query: "kontaktna sočiva online", recent: { impressions: 30, clicks: 0, position: 14.2 }, prior: { impressions: 30, clicks: 0, position: 15.0 } },
  { query: "naočare za vid cena", recent: { impressions: 24, clicks: 2, position: 12.1 }, prior: { impressions: 24, clicks: 2, position: 12.6 } },
  { query: "tečnost za sočiva", recent: { impressions: 18, clicks: 0, position: 19.7 }, prior: null },
  { query: "dioptrijske naočare", recent: { impressions: 14, clicks: 1, position: 11.3 }, prior: { impressions: 14, clicks: 1, position: 11.8 } },
  { query: "očni pregled leskovac", recent: { impressions: 11, clicks: 0, position: 16.8 }, prior: { impressions: 11, clicks: 0, position: 17.2 } },
  { query: "sunčane naočare popust", recent: { impressions: 9, clicks: 0, position: 20.0 }, prior: { impressions: 9, clicks: 0, position: 19.4 } },
  { query: "multifokalna sočiva", recent: { impressions: 6, clicks: 0, position: 13.5 }, prior: { impressions: 6, clicks: 0, position: 13.9 } },

  // --- rising: recent impressions well above prior --------------------
  { query: "optičar blizu mene", recent: { impressions: 26, clicks: 3, position: 6.2 }, prior: { impressions: 8, clicks: 1, position: 6.9 } },
  { query: "zamena stakala naočare", recent: { impressions: 19, clicks: 2, position: 8.1 }, prior: { impressions: 5, clicks: 0, position: 8.4 } },

  // --- climbing: position improved by >= 3 spots ----------------------
  { query: "naočare za računar", recent: { impressions: 15, clicks: 2, position: 4.5 }, prior: { impressions: 15, clicks: 1, position: 9.8 } },
  { query: "okviri za naočare", recent: { impressions: 12, clicks: 1, position: 7.0 }, prior: { impressions: 12, clicks: 1, position: 13.4 } },

  // --- declining: impressions collapsed, or position worsened ---------
  { query: "jeftine naočare", recent: { impressions: 7, clicks: 0, position: 22.5 }, prior: { impressions: 34, clicks: 2, position: 15.1 } },
  { query: "sočiva za astigmatizam", recent: { impressions: 5, clicks: 0, position: 26.0 }, prior: { impressions: 6, clicks: 0, position: 18.2 } },

  // --- emerging: absent from the prior window entirely ----------------
  { query: "naočare za decu", recent: { impressions: 21, clicks: 2, position: 9.4 }, prior: null },
  { query: "polarizovana sočiva", recent: { impressions: 13, clicks: 1, position: 7.7 }, prior: null },

  // --- brand terms, page 1: excluded from the non-brand panel ---------
  { query: "demo optika", recent: { impressions: 88, clicks: 31, position: 1.2 }, prior: { impressions: 88, clicks: 28, position: 1.3 } },
  { query: "demo optika leskovac", recent: { impressions: 35, clicks: 12, position: 2.1 }, prior: { impressions: 35, clicks: 11, position: 2.0 } },
];

/**
 * Thin site: real queries, no movement, and — deliberately — every one of
 * them is the brand name. This is the fixture for the non-brand panel's
 * "Every query is your own brand name" state, which is exactly what the two
 * real client sites look like.
 */
const THIN_QUERIES: DemoQuery[] = [
  { query: "demo saas", recent: { impressions: 9, clicks: 4, position: 1.4 }, prior: { impressions: 9, clicks: 4, position: 1.5 } },
  { query: "demo saas pricing", recent: { impressions: 4, clicks: 1, position: 3.2 }, prior: { impressions: 4, clicks: 1, position: 3.1 } },
];

/** Share of the site's impressions, as [value, share] pairs. */
type Split = [string, number][];

const RICH_PAGES: Split = [
  ["", 0.34],
  ["naocare-za-vid", 0.2],
  ["kontaktna-sociva", 0.17],
  ["naocare-za-sunce", 0.1],
  ["ocni-pregled", 0.08],
  ["blog/kako-izabrati-okvire", 0.06],
  ["cenovnik", 0.05],
];

const RICH_COUNTRIES: Split = [
  ["srb", 0.76],
  ["bih", 0.09],
  ["mne", 0.06],
  ["hrv", 0.04],
  ["deu", 0.03],
  ["aut", 0.02],
];

/** GA4 dimension -> how the day's sessions split over its values. */
const RICH_VISITS: Record<string, Split> = {
  channel: [["Organic Search", 0.56], ["Direct", 0.2], ["Organic Social", 0.15], ["Referral", 0.09]],
  source_medium: [
    ["google / organic", 0.52],
    ["(direct) / (none)", 0.2],
    ["instagram.com / referral", 0.15],
    ["demo-imenik.test / referral", 0.09],
    ["bing / organic", 0.04],
  ],
  landing_page: RICH_PAGES.map(([path, share]) => [`/${path}`, share]),
};

/** Searches the demo site never appears for, one of each kind the panel shows. */
const RICH_DEMAND: { keyword: string; risingPct?: number; risingLabel?: string }[] = [
  { keyword: "progresivna sočiva cena" },
  { keyword: "okviri za naočare akcija" },
  { keyword: "naočare za vožnju noću cena" },
  { keyword: "dnevna sočiva online" },
  { keyword: "optika beograd centar" },
  { keyword: "optičar novi sad" },
  { keyword: "pregled vida niš" },
  { keyword: "da li su sočiva bezbedna" },
  { keyword: "kako očistiti naočare" },
  { keyword: "koliko traju kontaktna sočiva" },
  { keyword: "fotohromatska stakla", risingLabel: "Breakout" },
  { keyword: "plavi filter naočare", risingLabel: "+180%", risingPct: 180 },
  { keyword: "titanijumski okviri" },
  { keyword: "naočare za čitanje" },
  { keyword: "sočiva u boji" },
];

/** What a live search returned for two of them. */
const RICH_SERPS: { keyword: string; localPack: number; domains: string[] }[] = [
  {
    keyword: "progresivna sočiva cena",
    localPack: 0,
    domains: ["vid-centar.test", "optika-primer.test", "kupujemprodajem.com", "okulista.test", "sociva-shop.test"],
  },
  {
    keyword: "optika beograd centar",
    localPack: 1,
    domains: ["optika-primer.test", "vid-centar.test", "instagram.com", "beograd-vodic.test", "okviri.test"],
  },
];

/** Queries two pages compete for: [query, page, clicks, impressions, position]. */
const RICH_QUERY_PAGES: [string, string, number, number, number][] = [
  ["sočiva cena", "kontaktna-sociva", 21, 760, 17.1],
  ["sočiva cena", "cenovnik", 7, 402, 20.8],
  ["naočare za vid cena", "naocare-za-vid", 44, 430, 11.4],
  ["naočare za vid cena", "cenovnik", 13, 236, 13.3],
];

interface DemoSite {
  property: string;
  slug: string;
  displayName: string;
  brandToken: string;
  queries: DemoQuery[];
  /** 'zero' writes real rows that all measure zero; 'none' writes no rows. */
  totals: "normal" | "zero" | "none";
}

const SITES: DemoSite[] = [
  {
    property: "https://demo-optika.test/",
    slug: "demo-optika",
    displayName: "Demo Optika",
    brandToken: "demo optika",
    queries: RICH_QUERIES,
    totals: "normal",
  },
  {
    property: "https://demo-saas.test/",
    slug: "demo-saas",
    displayName: "Demo SaaS",
    brandToken: "demo saas",
    queries: THIN_QUERIES,
    totals: "normal",
  },
  {
    property: "https://demo-zero.test/",
    slug: "demo-zero",
    displayName: "Demo Zero",
    brandToken: "demozero",
    queries: [],
    totals: "zero",
  },
  {
    property: "https://demo-blank.test/",
    slug: "demo-blank",
    displayName: "Demo Blank",
    brandToken: "demoblank",
    queries: [],
    totals: "none",
  },
];

/** Fills every panel beyond the query lists for the rich site. */
function seedPanels(db: BetterSqlite3.Database, site: DemoSite, asOf: string): void {
  const now = new Date().toISOString();
  const recentEnd = addDays(asOf, -LAG_DAYS);
  const recentStart = addDays(recentEnd, -(WINDOW_DAYS - 1));

  const totals = db
    .prepare<[string], { date: string; clicks: number; impressions: number; position: number }>(
      "SELECT date, clicks, impressions, position FROM totals_daily WHERE site = ?"
    )
    .all(site.property);
  for (const [table, column, split, prefix] of [
    ["page_daily", "page", RICH_PAGES, site.property],
    ["country_daily", "country", RICH_COUNTRIES, ""],
  ] as const) {
    const insert = db.prepare(
      `INSERT INTO ${table} (site, date, ${column}, clicks, impressions, ctr, position) VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    for (const day of totals) {
      for (const [value, share] of split) {
        const clicks = Math.round(day.clicks * share);
        const impressions = Math.round(day.impressions * share);
        insert.run(site.property, day.date, prefix + value, clicks, impressions, clicks / impressions, day.position);
      }
    }
  }

  const insertPair = db.prepare(
    "INSERT INTO query_page_snapshot VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
  );
  for (const [query, page, clicks, impressions, position] of RICH_QUERY_PAGES) {
    insertPair.run(
      site.property, query, site.property + page, clicks, impressions, clicks / impressions,
      position, recentStart, recentEnd, now
    );
  }

  db.prepare(
    "INSERT INTO cwv_snapshots VALUES (?, ?, ?, 2140, 180, 0.04, 'crux', 'PHONE', 88, 96, 100, 92)"
  ).run(site.property, site.property, now);

  const insertDemand = db.prepare(
    "INSERT INTO demand_keywords (site, keyword, source, suggest_rank, rising_pct, rising_label, first_seen, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
  );
  RICH_DEMAND.forEach(({ keyword, risingPct, risingLabel }, i) => {
    const trending = risingPct !== undefined || risingLabel !== undefined;
    insertDemand.run(
      site.property, keyword, trending ? "serpapi_trends" : "autocomplete", trending ? null : i,
      risingPct ?? null, risingLabel ?? null, now, now
    );
  });

  const insertCheck = db.prepare(
    "INSERT INTO serp_checks VALUES (?, ?, ?, 'rs', 'sr', NULL, 10, ?, 0, 0, NULL)"
  );
  const insertResult = db.prepare("INSERT INTO serp_results VALUES (?, ?, ?, ?, ?, ?, NULL)");
  for (const { keyword, localPack, domains } of RICH_SERPS) {
    insertCheck.run(site.property, keyword, now, localPack);
    domains.forEach((domain, i) =>
      insertResult.run(site.property, keyword, now, i + 1, domain, `https://${domain}/primer`)
    );
  }

  db.prepare("UPDATE sites SET ga4_enabled = 1, share_analytics = 1 WHERE property = ?").run(site.property);
  const insertVisits = db.prepare("INSERT INTO ga4_daily VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
  const insertSplit = db.prepare("INSERT INTO ga4_breakdown_daily VALUES (?, ?, ?, ?, ?, ?, ?)");
  const insertEvent = db.prepare("INSERT INTO ga4_event_daily VALUES (?, ?, ?, '', ?, ?)");
  for (let i = 90; i >= 1; i--) {
    const date = addDays(asOf, -i);
    const sessions = Math.round((44 - i * 0.2) * wobble("sessions", i, 0.3));
    const leads = i % 3 === 0 ? 1 : 0;
    const chats = i % 2 === 0 ? 2 : 0;
    insertVisits.run(
      site.property, date, sessions, Math.round(sessions * 0.7), Math.round(sessions * 0.62),
      Math.round(sessions * 2.3), leads + chats, sessions * 74
    );
    for (const [dimension, split] of Object.entries(RICH_VISITS)) {
      split.forEach(([value, share], k) => {
        const part = Math.round(sessions * share);
        insertSplit.run(site.property, date, dimension, value, part, Math.round(part * 0.62), k === 0 ? leads + chats : 0);
      });
    }
    if (leads) insertEvent.run(site.property, date, "generate_lead", leads, leads);
    if (chats) insertEvent.run(site.property, date, "whatsapp_click", chats, chats);
  }
}

function seed(outPath: string): void {
  // Never write demo rows into a database that already holds something.
  if (fs.existsSync(outPath)) {
    throw new Error(`${outPath} already exists. Delete it or choose another path.`);
  }
  const db = new BetterSqlite3(outPath);
  db.exec(collectorSchema());

  const asOf = todayUTC();
  const recentEnd = addDays(asOf, -LAG_DAYS);
  const recentStart = addDays(recentEnd, -(WINDOW_DAYS - 1));
  const priorEnd = addDays(recentStart, -1);
  const priorStart = addDays(priorEnd, -(WINDOW_DAYS - 1));

  const insertSite = db.prepare(
    "INSERT INTO sites (property, slug, display_name, brand_token, updated_at) VALUES (?, ?, ?, ?, ?)"
  );
  const insertQuery = db.prepare(
    "INSERT INTO query_daily (site, date, query, clicks, impressions, ctr, position) VALUES (?, ?, ?, ?, ?, ?, ?)"
  );
  const insertTotals = db.prepare(
    "INSERT INTO totals_daily (site, date, clicks, impressions, ctr, position) VALUES (?, ?, ?, ?, ?, ?)"
  );
  const insertRun = db.prepare(
    "INSERT INTO collection_runs (site, started_at, finished_at, rows_written, status, error) VALUES (?, ?, ?, ?, ?, ?)"
  );

  // totals_daily is written from the same per-day sums that produced the
  // query rows, so the header numbers and the query tables can never
  // disagree with each other.
  function writeTotals(
    site: DemoSite,
    date: string,
    clicks: number,
    impressions: number,
    weightedPosition: number
  ): void {
    if (site.totals === "none") return;
    if (site.totals === "zero") {
      insertTotals.run(site.property, date, 0, 0, 0, 0);
      return;
    }
    insertTotals.run(
      site.property,
      date,
      clicks,
      impressions,
      impressions > 0 ? clicks / impressions : 0,
      impressions > 0 ? weightedPosition / impressions : 0
    );
  }

  function seedWindow(
    site: DemoSite,
    start: string,
    end: string,
    pick: (q: DemoQuery) => DayShape | null
  ): void {
    let dayIndex = 0;
    for (let date = start; date <= end; date = addDays(date, 1), dayIndex++) {
      let clicks = 0;
      let impressions = 0;
      let weightedPosition = 0;

      for (const demo of site.queries) {
        const shape = pick(demo);
        if (!shape) continue;

        const dayImpressions = Math.max(
          1,
          Math.round(shape.impressions * wobble(demo.query, dayIndex, 0.35))
        );
        const dayClicks = Math.min(
          dayImpressions,
          Math.round(shape.clicks * wobble(`c${demo.query}`, dayIndex, 0.35))
        );
        const dayPosition = Number(
          (shape.position * wobble(`p${demo.query}`, dayIndex, 0.02)).toFixed(2)
        );

        insertQuery.run(
          site.property,
          date,
          demo.query,
          dayClicks,
          dayImpressions,
          dayImpressions > 0 ? dayClicks / dayImpressions : 0,
          dayPosition
        );
        clicks += dayClicks;
        impressions += dayImpressions;
        weightedPosition += dayPosition * dayImpressions;
      }

      writeTotals(site, date, clicks, impressions, weightedPosition);
    }
  }

  const now = new Date().toISOString();
  for (const site of SITES) {
    insertSite.run(site.property, site.slug, site.displayName, site.brandToken, now);
    seedWindow(site, priorStart, priorEnd, (q) => q.prior);
    seedWindow(site, recentStart, recentEnd, (q) => q.recent);
    insertRun.run(site.property, now, now, 100, "success", null);
  }
  seedPanels(db, SITES[0], asOf);

  db.close();

  console.log(`Seeded ${outPath}`);
  console.log(`  recent window ${recentStart} .. ${recentEnd}`);
  console.log(`  prior  window ${priorStart} .. ${priorEnd}`);
  for (const site of SITES) {
    console.log(`  /site/${site.slug}  (${site.queries.length} queries, totals=${site.totals})`);
  }
}

seed(process.argv[2] ?? "/tmp/seo-cockpit-demo.db");
