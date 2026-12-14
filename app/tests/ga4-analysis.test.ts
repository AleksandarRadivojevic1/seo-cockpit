import { describe, expect, it } from "vitest";

import {
  buildKpis,
  buildSessionsSeries,
  formatChange,
  ga4Windows,
  rowEngagementRate,
  weekTotals,
} from "../lib/analysis/ga4";
import type { WeekTotals } from "../lib/analysis/ga4";
import type { Ga4DailyRow } from "../lib/db";

function day(date: string, sessions: number, extra: Partial<Ga4DailyRow> = {}): Ga4DailyRow {
  return {
    date,
    sessions,
    newUsers: sessions,
    engagedSessions: Math.floor(sessions / 2),
    pageViews: sessions,
    keyEvents: 0,
    engagementSeconds: 0,
    ...extra,
  };
}

function week(sessions: number, days = 7, engaged = Math.floor(sessions / 2)): WeekTotals {
  return { daysCollected: days, sessions, newUsers: sessions, engagedSessions: engaged, keyEvents: 1 };
}

describe("ga4Windows", () => {
  it("ends 2 days back and compares two contiguous 7-day weeks", () => {
    expect(ga4Windows("2026-12-14")).toEqual({
      recentStart: "2026-12-06",
      recentEnd: "2026-12-12",
      priorStart: "2026-11-29",
      priorEnd: "2026-12-05",
      seriesStart: "2026-09-14",
      tableStart: "2026-11-15",
    });
  });
});

describe("weekTotals", () => {
  it("counts collected days, so a gap is not mistaken for a quiet day", () => {
    const rows = [day("2026-12-06", 0), day("2026-12-07", 3)];
    const totals = weekTotals(rows, "2026-12-06", "2026-12-12");
    expect(totals.daysCollected).toBe(2);
    expect(totals.sessions).toBe(3);
  });
});

describe("buildKpis", () => {
  it("shows small changes as counts and hides the engagement rate", () => {
    const kpis = buildKpis(week(4), week(1));
    const sessions = kpis.find((k) => k.label === "Sessions")!;
    expect(sessions.value).toBe("4");
    expect(sessions.change).toEqual({ kind: "count", delta: 3 });
    expect(formatChange(sessions.change)).toBe("+3 vs previous week");
    const rate = kpis.find((k) => k.label === "Engagement rate")!;
    expect(rate.value).toBeNull();
    expect(formatChange(rate.change)).toBe("too few sessions for a rate");
  });

  it("uses percentages once both weeks clear the threshold", () => {
    const kpis = buildKpis(week(60, 7, 30), week(40, 7, 10));
    const sessions = kpis.find((k) => k.label === "Sessions")!;
    expect(formatChange(sessions.change)).toBe("+50% vs previous week");
    const rate = kpis.find((k) => k.label === "Engagement rate")!;
    expect(rate.value).toBe("50%");
    expect(formatChange(rate.change, true)).toBe("+25 pts vs previous week");
  });

  it("never compares against a week that was not fully collected", () => {
    const kpis = buildKpis(week(60), week(40, 3));
    for (const kpi of kpis.slice(0, 3)) {
      expect(kpi.change).toEqual({ kind: "none", reason: "prior-incomplete" });
    }
    expect(formatChange(kpis[0].change)).toBe("no full previous week to compare");
  });

  it("shows no values at all when the recent week has no rows", () => {
    const kpis = buildKpis(week(0, 0), week(5));
    expect(kpis.every((k) => k.value === null)).toBe(true);
  });

  it("does not report a measured-zero week as missing", () => {
    const kpis = buildKpis(week(0, 7), week(2, 7));
    expect(kpis[0].value).toBe("0");
    expect(kpis[0].change).toEqual({ kind: "count", delta: -2 });
  });
});

describe("buildSessionsSeries", () => {
  it("keeps a gap (null) distinct from a measured zero", () => {
    const series = buildSessionsSeries(
      [day("2026-12-01", 2), day("2026-12-03", 0)],
      "2026-12-01",
      "2026-12-03"
    );
    expect(series.map((p) => p.sessions)).toEqual([2, null, 0]);
    expect(series.map((p) => p.keyEvents)).toEqual([0, null, 0]);
  });
});

describe("rowEngagementRate", () => {
  it("is hidden for rows under the small-numbers threshold", () => {
    expect(rowEngagementRate(3, 4)).toBeNull();
    expect(rowEngagementRate(10, 40)).toBe(25);
  });
});
