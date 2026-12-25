import type { TotalsRow } from "../db";
import { addDaysUTC } from "./windows";

export interface TrendPoint {
  /** ISO "YYYY-MM-DD". */
  date: string;
  /**
   * `null` means no totals_daily row exists for this date (not collected);
   * a real 0 means a row exists and measured zero. The two must render
   * differently -- see the `defined` accessor patched into charts/area.tsx,
   * which turns a `null` entry into a break in the line instead of a drop to
   * the axis.
   */
  clicks: number | null;
  impressions: number | null;
  // AreaChart's data prop is Record<string, unknown>[] (it accepts
  // arbitrary series shapes); this index signature is just satisfying that
  // looser vendored type, not an invitation to stash extra fields here.
  [key: string]: unknown;
}

/**
 * One entry per calendar day from `start` to `end` inclusive. `totalsInRange`
 * only returns dates that have a row, so this walks the full window and
 * fills the gaps -- a date with a row contributes its real value (0
 * included), a date with no row contributes `null`. Same contract as
 * `buildSparkline` in lib/portfolio.ts, which is click-only.
 */
export function buildTrendSeries(rows: TotalsRow[], start: string, end: string): TrendPoint[] {
  const byDate = new Map(rows.map((row) => [row.date, row]));
  const series: TrendPoint[] = [];
  for (let date = start; date <= end; date = addDaysUTC(date, 1)) {
    const row = byDate.get(date);
    series.push({
      date,
      clicks: row ? row.clicks : null,
      impressions: row ? row.impressions : null,
    });
  }
  return series;
}

/**
 * The non-brand impressions comparison, in words.
 *
 * `hasPriorWindow` is not optional politeness. `deriveSignals` computes
 * `nonBrandImpressionsDelta` as `recent − prior`, and `prior` is 0 both when
 * the previous window measured zero non-brand impressions AND when it was
 * never collected at all. For a site whose history starts inside the
 * current window, that rendered as "up 13 versus the previous one" — a
 * comparison against a period that does not exist.
 *
 * Stated as an absolute count rather than a percentage: at 13 impressions a
 * window, a percentage swings hundreds of points on a change of two and reads
 * as precision the data cannot support.
 */
export function formatNonBrandDelta(delta: number, hasPriorWindow: boolean): string {
  if (!hasPriorWindow) return "no previous period to compare against";
  if (delta === 0) return "unchanged versus the previous period";
  return `${delta > 0 ? "up" : "down"} ${Math.abs(delta)} versus the previous period`;
}
