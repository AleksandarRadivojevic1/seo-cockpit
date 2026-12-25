import type Database from "better-sqlite3";

import type { SiteConfig } from "./db";
import { latestTotalsDate, totalsInRange } from "./db";
import { addDaysUTC, parseISODateUTC, windowBounds } from "./analysis/windows";

export type DataState = "ok" | "collecting" | "zero" | "not-collected";
export type FreshnessLevel = "fresh" | "stale" | "broken" | "none";

export interface SiteSummary {
  config: SiteConfig;
  dataState: DataState;
  /** `prior` is null when the previous window was never collected. */
  clicks: { recent: number; prior: number | null; deltaPct: number | null };
  avgPosition: number | null;
  /**
   * Exactly 28 entries, oldest -> newest. A date with a totals_daily row is
   * its click count (a real 0 is measured data); a date with no row is
   * `null` ("not collected") — the two must never share a representation,
   * or a stale collector reads on-screen as a traffic collapse.
   */
  sparkline: (number | null)[];
  freshness: {
    latestDate: string | null;
    daysBehind: number | null;
    level: FreshnessLevel;
  };
}

/** Whole UTC days from `earlier` to `later` (positive when `later` is after `earlier`). */
function daysBetweenUTC(earlier: string, later: string): number {
  const ms = parseISODateUTC(later).getTime() - parseISODateUTC(earlier).getTime();
  return Math.round(ms / 86_400_000);
}

/**
 * Percentage change from `prior` to `recent` (18.4 means +18.4%), unrounded.
 * Returns null when `prior` is 0 or was never collected: there is no baseline
 * to compare against.
 */
export function pctDelta(recent: number, prior: number | null): number | null {
  if (prior === null || prior === 0) return null;
  return ((recent - prior) / prior) * 100;
}

/**
 * Freshness level from the most recent collected date, relative to `today`.
 * `latestDate === null` (no data ever collected) is its own 'none' state,
 * distinct from 'broken' (data collected once, then the collector died).
 */
export function freshness(latestDate: string | null, today: string): SiteSummary["freshness"] {
  if (latestDate === null) {
    return { latestDate: null, daysBehind: null, level: "none" };
  }

  const daysBehind = daysBetweenUTC(latestDate, today);
  const level: FreshnessLevel = daysBehind <= 4 ? "fresh" : daysBehind <= 9 ? "stale" : "broken";
  return { latestDate, daysBehind, level };
}

/**
 * Exactly one entry per date from `start` to `end` inclusive. A date with a
 * totals_daily row contributes its click count (0 included); a date with no
 * row contributes `null`, never 0 — see the SiteSummary["sparkline"] doc.
 */
function buildSparkline(
  rows: { date: string; clicks: number }[],
  start: string,
  end: string
): (number | null)[] {
  const clicksByDate = new Map(rows.map((r) => [r.date, r.clicks]));
  const sparkline: (number | null)[] = [];
  for (let date = start; date <= end; date = addDaysUTC(date, 1)) {
    sparkline.push(clicksByDate.has(date) ? clicksByDate.get(date)! : null);
  }
  return sparkline;
}

/**
 * One site's headline facts: click totals and their change, the
 * impression-weighted average position, a 28-day click series, and freshness.
 */
export function buildSiteSummary(
  config: SiteConfig,
  asOf: string,
  db?: Database.Database
): SiteSummary {
  const { recentStart, recentEnd, priorStart, priorEnd } = windowBounds(asOf);

  const recentRows = totalsInRange(config.property, recentStart, recentEnd, db);
  const priorRows = totalsInRange(config.property, priorStart, priorEnd, db);

  const recentImpressions = recentRows.reduce((sum, r) => sum + r.impressions, 0);
  const priorImpressions = priorRows.reduce((sum, r) => sum + r.impressions, 0);

  // "No rows at all in the recent window" (never collected / collector gap)
  // and "rows exist, every one measured zero impressions" are different
  // facts and must resolve to different states -- collapsing them here is
  // the exact conflation this project forbids (see DataState's doc).
  const dataState: DataState =
    recentRows.length === 0
      ? "not-collected"
      : recentImpressions === 0
        ? "zero"
        : priorImpressions === 0
          ? "collecting"
          : "ok";

  const recentClicks = recentRows.reduce((sum, r) => sum + r.clicks, 0);
  const priorClicks =
    priorRows.length > 0 ? priorRows.reduce((sum, r) => sum + r.clicks, 0) : null;
  const deltaPct = dataState === "ok" ? pctDelta(recentClicks, priorClicks) : null;

  const avgPosition =
    recentImpressions > 0
      ? recentRows.reduce((sum, r) => sum + r.position * r.impressions, 0) / recentImpressions
      : null;

  const sparkline = buildSparkline(recentRows, recentStart, recentEnd);

  const latestDate = latestTotalsDate(config.property, db);

  return {
    config,
    dataState,
    clicks: { recent: recentClicks, prior: priorClicks, deltaPct },
    avgPosition,
    sparkline,
    freshness: freshness(latestDate, asOf),
  };
}
