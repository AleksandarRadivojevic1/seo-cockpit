import { isValidElement } from "react";
import type { ReactElement, ReactNode } from "react";
import { describe, expect, it } from "vitest";

import BrandBandChart from "../components/BrandBandChart";
import Ga4SessionsChart from "../components/Ga4SessionsChart";
import PortfolioTrend from "../components/PortfolioTrend";
import TrendChart from "../components/TrendChart";
import { ChartTooltip } from "../components/charts/tooltip";

type Row = { label: string; value: string | number };
type Point = Record<string, unknown>;
type Props = { children?: ReactNode; data?: Point[]; rows?: (point: Point) => Row[] };

/** Every element in a rendered tree. The charts draw nothing on the server. */
function elements(node: ReactNode): ReactElement<Props>[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement<Props>(node)) return [];
  return [node, ...elements(node.props.children)];
}

/** What hovering each day of a chart would print. */
function hover(chart: ReactNode): [string, string | number][][] {
  const all = elements(chart);
  const data = all.find((el) => el.props.data)?.props.data ?? [];
  const rows = all.find((el) => el.type === ChartTooltip)?.props.rows;
  if (!rows) throw new Error("the tooltip prints the library's own rows");
  return data.map((point) => rows(point).map((row) => [row.label, row.value]));
}

const [MEASURED, ZERO, GAP] = ["2026-12-01", "2026-12-02", "2026-12-03"];

// The chart library prints a missing value as 0, so a day the collector missed
// would read as a day without a single visit.
describe("daily chart tooltips", () => {
  it("names clicks and impressions, and tells a zero from a day never collected", () => {
    expect(
      hover(
        TrendChart({
          data: [
            { date: MEASURED, clicks: 4, impressions: 90 },
            { date: ZERO, clicks: 0, impressions: 0 },
            { date: GAP, clicks: null, impressions: null },
          ],
        })
      )
    ).toEqual([
      [["Impressions", 90], ["Clicks", 4]],
      [["Impressions", 0], ["Clicks", 0]],
      [["Impressions", "not collected"], ["Clicks", "not collected"]],
    ]);
  });

  it("does the same for the portfolio and for sessions", () => {
    const portfolio = [MEASURED, ZERO, GAP].map((date, i) => ({ date, clicks: [7, 0, null][i] }));
    const sessions = [MEASURED, ZERO, GAP].map((date, i) => ({ date, sessions: [7, 0, null][i] }));

    expect(hover(PortfolioTrend({ data: portfolio }))).toEqual([
      [["Clicks", 7]],
      [["Clicks", 0]],
      [["Clicks", "not collected"]],
    ]);
    expect(hover(Ga4SessionsChart({ data: sessions }))).toEqual([
      [["Sessions", 7]],
      [["Sessions", 0]],
      [["Sessions", "not collected"]],
    ]);
  });

  it("shows each band's own impressions, not the running total it is drawn at", () => {
    expect(
      hover(
        BrandBandChart({
          data: [
            { date: MEASURED, brand: 156, nonBrand: 266, anonymized: 10, total: 432 },
            { date: GAP, brand: null, nonBrand: null, anonymized: null, total: null },
          ],
        })
      )
    ).toEqual([
      [["Anonymized", 10], ["Non-brand", 266], ["Brand", 156]],
      [["Anonymized", "not collected"], ["Non-brand", "not collected"], ["Brand", "not collected"]],
    ]);
  });
});
