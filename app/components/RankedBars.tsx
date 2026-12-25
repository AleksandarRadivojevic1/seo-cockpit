"use client";

import EmptyState from "./EmptyState";
import { BarChart } from "./charts/bar-chart";
import { Bar } from "./charts/bar";
import { BarYAxis } from "./charts/bar-y-axis";
import { chartCssVars } from "./charts/chart-context";
import { ChartTooltip } from "./charts/tooltip";

/** The site-wide accent, as on TopPagesBar and the sessions charts. */
export const RANKED_BAR_FILL = "oklch(0.74 0.15 165)";
const ROW_HEIGHT = 30;

export interface RankedBar {
  label: string;
  value: number;
  /** Extra figures for the tooltip, e.g. engaged sessions and key events. */
  detail?: { label: string; value: string | number }[];
}

/**
 * Ranked horizontal bars in one hue, on Bklit's bar chart: the form for a
 * part-to-whole split that is meant to be compared (channels, devices) and for
 * a top-N list (pages, referrers). One hue because the categories are already
 * named on the axis; colour would only repeat the label.
 *
 * Horizontal for the same reason as TopPagesBar: the labels are paths and
 * names that need room. Height grows with the row count so bars keep one
 * thickness. Rows arrive already ranked; this component does not re-sort.
 */
export default function RankedBars({
  rows,
  valueLabel,
  emptyTitle,
  labelWidth = 148,
}: {
  rows: RankedBar[];
  /** What the bar length measures, e.g. "Sessions"; shown in the tooltip. */
  valueLabel: string;
  emptyTitle: string;
  /** Left margin for the category labels, in pixels. */
  labelWidth?: number;
}) {
  if (rows.length === 0) return <EmptyState title={emptyTitle} />;

  const data = rows.map((row, index) => ({ label: row.label, value: row.value, index }));

  return (
    <div style={{ height: rows.length * ROW_HEIGHT + 24 }} className="w-full">
      {/* aspectRatio="" releases the height to this sized parent; see
          TopPagesBar for why omitting the prop does not. */}
      <BarChart
        aspectRatio=""
        className="h-full"
        data={data}
        margin={{ top: 4, right: 12, bottom: 8, left: labelWidth }}
        orientation="horizontal"
        xDataKey="label"
      >
        {/* Category labels only; no value axis (see TopPagesBar). The tooltip
            carries the exact figure. */}
        <BarYAxis />
        <ChartTooltip
          rows={(point) => {
            const row = rows[point.index as number];
            return [
              { color: RANKED_BAR_FILL, label: valueLabel, value: row.value },
              ...(row.detail ?? []).map((d) => ({
                color: chartCssVars.lineSecondary,
                label: d.label,
                value: d.value,
              })),
            ];
          }}
        />
        <Bar dataKey="value" fill={RANKED_BAR_FILL} />
      </BarChart>
      {/* The same rows as a table for screen readers. The chart draws its
          labels only once it is measured in the browser, so this is also the
          one copy of the data in the server-rendered HTML. The wrapper hides
          it: a table ignores the 1px width of sr-only, which made phones
          scroll sideways. */}
      <div className="sr-only">
        <table>
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">{valueLabel}</th>
              {(rows[0].detail ?? []).map((d) => (
                <th key={d.label} scope="col">
                  {d.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label}>
                <th scope="row">{row.label}</th>
                <td>{row.value}</td>
                {(row.detail ?? []).map((d) => (
                  <td key={d.label}>{d.value}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
