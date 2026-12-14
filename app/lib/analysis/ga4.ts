import type { Ga4DailyRow } from "../db";
import { addDaysUTC } from "./windows";

/**
 * GA4 week-over-week maths for the site page. Pure: every function takes the
 * rows it needs, so tests never touch a database.
 *
 * The rule that runs through all of it: a day with no `ga4_daily` row was
 * never collected, and is a gap, not a zero. The collector writes an explicit
 * zero row for a quiet day it did fetch, so "no row" and "0" mean different
 * things here and must stay apart.
 */

/** GA4 keeps processing a day for up to ~48 h, so windows end 2 days back. */
export const GA4_LAG_DAYS = 2;
export const WEEK_DAYS = 7;
/** Width of the sessions chart and of the breakdown tables. */
export const GA4_SERIES_DAYS = 90;
export const GA4_TABLE_DAYS = 28;
/**
 * Below this many sessions in either week, a percentage misleads ("+300%"
 * from 1 visit to 4), so changes are shown as counts and rates are hidden.
 */
export const SMALL_NUMBERS_SESSIONS = 20;

export interface Ga4Windows {
  recentStart: string;
  recentEnd: string;
  priorStart: string;
  priorEnd: string;
  seriesStart: string;
  tableStart: string;
}

/** Recent week = the 7 days ending `asOf - 2`; prior = the 7 before it. */
export function ga4Windows(asOf: string): Ga4Windows {
  const recentEnd = addDaysUTC(asOf, -GA4_LAG_DAYS);
  const recentStart = addDaysUTC(recentEnd, -(WEEK_DAYS - 1));
  const priorEnd = addDaysUTC(recentStart, -1);
  const priorStart = addDaysUTC(priorEnd, -(WEEK_DAYS - 1));
  return {
    recentStart,
    recentEnd,
    priorStart,
    priorEnd,
    seriesStart: addDaysUTC(recentEnd, -(GA4_SERIES_DAYS - 1)),
    tableStart: addDaysUTC(recentEnd, -(GA4_TABLE_DAYS - 1)),
  };
}

export interface WeekTotals {
  /** Days in the window that have a row. Fewer than 7 = partly collected. */
  daysCollected: number;
  sessions: number;
  newUsers: number;
  engagedSessions: number;
  keyEvents: number;
}

/** Sums the rows that fall inside `start..end`; `daysCollected` counts them. */
export function weekTotals(rows: Ga4DailyRow[], start: string, end: string): WeekTotals {
  const totals: WeekTotals = {
    daysCollected: 0,
    sessions: 0,
    newUsers: 0,
    engagedSessions: 0,
    keyEvents: 0,
  };
  for (const row of rows) {
    if (row.date < start || row.date > end) continue;
    totals.daysCollected += 1;
    totals.sessions += row.sessions;
    totals.newUsers += row.newUsers;
    totals.engagedSessions += row.engagedSessions;
    totals.keyEvents += row.keyEvents;
  }
  return totals;
}

/**
 * How one figure moved between the weeks.
 *
 * - `none`: no comparison is possible, because one of the weeks was not fully
 *   collected. Never shown as 0%: a missing baseline is not a flat trend.
 * - `count`: small numbers, shown as "+3".
 * - `pct`: enough traffic for a percentage to mean something.
 */
export type Change =
  | { kind: "none"; reason: "recent-incomplete" | "prior-incomplete" | "few-sessions" }
  | { kind: "count"; delta: number }
  | { kind: "pct"; pct: number | null; delta: number };

export interface Kpi {
  label: string;
  /** null = not shown (a rate with too few sessions, or nothing collected). */
  value: string | null;
  change: Change;
}

function change(recent: number, prior: number, small: boolean, compare: Change | null): Change {
  if (compare) return compare;
  const delta = recent - prior;
  if (small) return { kind: "count", delta };
  // prior 0 with recent above the threshold: a percentage of nothing.
  return { kind: "pct", pct: prior === 0 ? null : (delta / prior) * 100, delta };
}

function rate(engaged: number, sessions: number): number {
  return sessions === 0 ? 0 : (engaged / sessions) * 100;
}

/**
 * The KPI row: sessions, new users, key events, engagement rate.
 *
 * Users are left out on purpose: a daily user count cannot be summed into a
 * weekly one (the same person visiting twice would count twice), and the
 * collector stores only additive figures.
 */
export function buildKpis(recent: WeekTotals, prior: WeekTotals): Kpi[] {
  const compare: Change | null =
    recent.daysCollected < WEEK_DAYS
      ? { kind: "none", reason: "recent-incomplete" }
      : prior.daysCollected < WEEK_DAYS
        ? { kind: "none", reason: "prior-incomplete" }
        : null;
  const small =
    recent.sessions < SMALL_NUMBERS_SESSIONS || prior.sessions < SMALL_NUMBERS_SESSIONS;
  const nothing = recent.daysCollected === 0;

  const recentRate = rate(recent.engagedSessions, recent.sessions);
  const priorRate = rate(prior.engagedSessions, prior.sessions);
  const rateHidden = nothing || recent.sessions < SMALL_NUMBERS_SESSIONS;
  const rateChange: Change =
    compare ??
    (small
      ? { kind: "none", reason: "few-sessions" }
      : { kind: "pct", pct: recentRate - priorRate, delta: recentRate - priorRate });

  return [
    {
      label: "Sessions",
      value: nothing ? null : String(recent.sessions),
      change: change(recent.sessions, prior.sessions, small, compare),
    },
    {
      label: "New users",
      value: nothing ? null : String(recent.newUsers),
      change: change(recent.newUsers, prior.newUsers, small, compare),
    },
    {
      label: "Key events",
      value: nothing ? null : String(recent.keyEvents),
      change: change(recent.keyEvents, prior.keyEvents, small, compare),
    },
    {
      label: "Engagement rate",
      value: rateHidden ? null : `${Math.round(recentRate)}%`,
      change: nothing
        ? { kind: "none", reason: "recent-incomplete" }
        : rateHidden
          ? { kind: "none", reason: "few-sessions" }
          : rateChange,
    },
  ];
}

/** How a change reads under its KPI. */
export function formatChange(c: Change, isRate = false): string {
  if (c.kind === "none") {
    if (c.reason === "few-sessions") return "too few sessions for a rate";
    return c.reason === "recent-incomplete"
      ? "week not fully collected"
      : "no full previous week to compare";
  }
  if (c.kind === "count") {
    if (c.delta === 0) return "same as previous week";
    return `${c.delta > 0 ? "+" : "−"}${Math.abs(c.delta)} vs previous week`;
  }
  if (c.pct === null) return `+${c.delta} vs previous week`;
  const rounded = Math.round(c.pct);
  if (rounded === 0) return "about the same as previous week";
  const unit = isRate ? " pts" : "%";
  return `${rounded > 0 ? "+" : "−"}${Math.abs(rounded)}${unit} vs previous week`;
}

export interface SessionsPoint {
  date: string;
  /** null = not collected (draws as a gap); 0 = collected, no sessions. */
  sessions: number | null;
  keyEvents: number | null;
  [key: string]: unknown;
}

/** One point per calendar day from `start` to `end`, gaps as null. */
export function buildSessionsSeries(
  rows: Ga4DailyRow[],
  start: string,
  end: string
): SessionsPoint[] {
  const byDate = new Map(rows.map((row) => [row.date, row]));
  const series: SessionsPoint[] = [];
  for (let date = start; date <= end; date = addDaysUTC(date, 1)) {
    const row = byDate.get(date);
    series.push({
      date,
      sessions: row ? row.sessions : null,
      keyEvents: row ? row.keyEvents : null,
    });
  }
  return series;
}

/** Engagement rate for a table row, or null when too few sessions to mean anything. */
export function rowEngagementRate(engaged: number, sessions: number): number | null {
  return sessions < SMALL_NUMBERS_SESSIONS ? null : Math.round(rate(engaged, sessions));
}
