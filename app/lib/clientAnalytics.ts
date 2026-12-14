import { buildKpis, buildSessionsSeries, formatChange, ga4Windows, weekTotals } from "./analysis/ga4";
import {
  ga4BreakdownInRange,
  ga4DailyInRange,
  ga4Enabled,
  ga4KeyEventsInRange,
  latestGa4Date,
  shareAnalyticsEnabled,
} from "./db";

/**
 * Everything a client may see about their visitors, and nothing else.
 *
 * Built field by field from the database rows rather than passing rows on, so
 * a column added to a table later cannot reach a client by accident. What is
 * deliberately absent: campaign names and source / medium (they can name your
 * outreach lists or other clients), lead_source values, GA4 or Clarity ids,
 * collection errors, and any link into GA4.
 */
export interface ClientAnalytics {
  weekStart: string;
  weekEnd: string;
  /** Newest day with data, or null when nothing has been collected yet. */
  dataThrough: string | null;
  kpis: { label: string; value: string | null; change: string }[];
  /** null = not collected (a gap); 0 = collected, no visits. */
  sessions: { date: string; sessions: number | null }[];
  channels: { name: string; sessions: number }[];
  landingPages: { path: string; sessions: number }[];
  keyEvents: { name: string; count: number }[];
}

/** Rows shown in each of the client's channel and landing page lists. */
const CLIENT_TABLE_LIMIT = 8;

/**
 * The client analytics for one site, or null when the site does not share
 * them (`share_analytics` off, the default) or has no GA4 property.
 */
export function buildClientAnalytics(property: string, asOf: string): ClientAnalytics | null {
  if (!shareAnalyticsEnabled(property) || !ga4Enabled(property)) return null;

  const w = ga4Windows(asOf);
  const dataThrough = latestGa4Date(property);
  const daily = ga4DailyInRange(property, w.seriesStart, w.recentEnd);
  const kpis = buildKpis(
    weekTotals(daily, w.recentStart, w.recentEnd),
    weekTotals(daily, w.priorStart, w.priorEnd)
  ).map((kpi) => ({
    label: kpi.label,
    value: kpi.value,
    change: formatChange(kpi.change, kpi.label === "Engagement rate"),
  }));

  return {
    weekStart: w.recentStart,
    weekEnd: w.recentEnd,
    dataThrough,
    kpis,
    sessions: buildSessionsSeries(daily, w.seriesStart, w.recentEnd).map((p) => ({
      date: p.date,
      sessions: p.sessions,
    })),
    channels: ga4BreakdownInRange(property, "channel", w.tableStart, w.recentEnd, CLIENT_TABLE_LIMIT).map(
      (row) => ({ name: row.value, sessions: row.sessions })
    ),
    landingPages: ga4BreakdownInRange(
      property,
      "landing_page",
      w.tableStart,
      w.recentEnd,
      CLIENT_TABLE_LIMIT
    ).map((row) => ({ path: row.value, sessions: row.sessions })),
    keyEvents: ga4KeyEventsInRange(property, w.tableStart, w.recentEnd).map((row) => ({
      name: row.eventName,
      count: row.keyEvents,
    })),
  };
}
