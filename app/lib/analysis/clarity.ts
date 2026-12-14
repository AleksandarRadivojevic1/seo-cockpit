import type { ClarityFrictionRow, ClarityPullRow } from "../db";
import { addDaysUTC } from "./windows";
import { SMALL_NUMBERS_SESSIONS } from "./ga4";

/**
 * Clarity helpers for the admin site page. Pure, like ./ga4.
 *
 * Each pull covers the 24 hours before it was taken (about 03:00 UTC), so a
 * pull is labelled by the UTC date it was taken on. A date with no pull was
 * not collected and shows as such, never as zero visitors.
 */

export const CLARITY_DAYS = 7;
/** Width of the sessions-per-pull chart. */
export const CLARITY_CHART_DAYS = 14;

/** Friction metrics in display order, with their labels. */
export const FRICTION_LABELS: ReadonlyArray<readonly [string, string]> = [
  ["rage_click", "Rage clicks"],
  ["dead_click", "Dead clicks"],
  ["quickback", "Quick backs"],
  ["excessive_scroll", "Excessive scrolling"],
  ["error_click", "Error clicks"],
  ["script_error", "Script errors"],
];

export interface ClarityDay {
  date: string;
  pull: ClarityPullRow | null;
}

/** The UTC date a pull was taken on. */
export function pullDate(windowEnd: string): string {
  return new Date(windowEnd).toISOString().slice(0, 10);
}

/**
 * The last `days` dates ending `asOf`, newest first, each with its pull or
 * null. Two pulls on one date (a retry) keep the later one.
 */
export function clarityDays(
  pulls: ClarityPullRow[],
  asOf: string,
  days: number = CLARITY_DAYS
): ClarityDay[] {
  const byDate = new Map<string, ClarityPullRow>();
  for (const pull of pulls) byDate.set(pullDate(pull.windowEnd), pull);
  return Array.from({ length: days }, (_, i) => {
    const date = addDaysUTC(asOf, -i);
    return { date, pull: byDate.get(date) ?? null };
  });
}

/**
 * A friction share as people should read it. Below the small-numbers
 * threshold a percentage misleads ("50%" of 2 sessions), so it is a count.
 */
export function formatShare(row: Pick<ClarityFrictionRow, "sessions" | "sessionsPct">): string {
  const sessions = row.sessions ?? 0;
  const pct = row.sessionsPct ?? 0;
  if (sessions === 0) return "no sessions";
  if (sessions < SMALL_NUMBERS_SESSIONS) {
    const affected = Math.round((pct * sessions) / 100);
    return `${affected} of ${sessions} sessions`;
  }
  return `${pct.toFixed(1)}%`;
}

/** The same share for a narrow table cell: "1/7" below the threshold. */
export function formatShareCompact(
  row: Pick<ClarityFrictionRow, "sessions" | "sessionsPct">
): string {
  const sessions = row.sessions ?? 0;
  const pct = row.sessionsPct ?? 0;
  if (sessions === 0) return "—";
  if (sessions < SMALL_NUMBERS_SESSIONS) return `${Math.round((pct * sessions) / 100)}/${sessions}`;
  return `${pct.toFixed(1)}%`;
}

/** Seconds as "1m 05s" or "41s"; null stays a dash. */
export function formatSeconds(seconds: number | null): string {
  if (seconds === null) return "—";
  const total = Math.round(seconds);
  if (total < 60) return `${total}s`;
  return `${Math.floor(total / 60)}m ${String(total % 60).padStart(2, "0")}s`;
}

/** A 0-100 scroll depth as "62%"; null stays a dash. */
export function formatDepth(depth: number | null): string {
  return depth === null ? "—" : `${Math.round(depth)}%`;
}

