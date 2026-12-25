export interface TooltipSeries {
  /** The field of the chart's data points to read. */
  key: string;
  label: string;
  color: string;
}

/**
 * `rows` for the vendored ChartTooltip. List the series in the order the chart
 * draws them: it colours its dots by position.
 *
 * A missing value says "not collected". Left to itself the library prints 0
 * and puts the dot at the top of the chart, so here that dot is transparent.
 */
export function tooltipRows(series: TooltipSeries[]) {
  return (point: Record<string, unknown>) =>
    series.map(({ key, label, color }) => {
      const value = point[key];
      return typeof value === "number"
        ? { color, label, value }
        : { color: "transparent", label, value: "not collected" };
    });
}
