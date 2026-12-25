"use client";

import { curveMonotoneX } from "@visx/curve";

import { Area, AreaChart } from "./charts/area-chart";
import { ChartTooltip } from "./charts/tooltip";
import { Grid } from "./charts/grid";
import { XAxis } from "./charts/x-axis";
import { YAxis } from "./charts/y-axis";
import { tooltipRows } from "../lib/chartTooltip";

type Point = { date: string; sessions: number | null };

// Same accent as TrendChart's clicks and the ranked bars.
const SESSIONS_STROKE = "oklch(0.74 0.15 165)";
const TOOLTIP_ROWS = tooltipRows([{ key: "sessions", label: "Sessions", color: SESSIONS_STROKE }]);

/**
 * Daily sessions on one axis. A `null` day was never collected and breaks the
 * line (the vendored area chart is patched for that, see TrendChart); a 0 day
 * was collected and sits on the axis.
 *
 * Sessions only: key events used to ride a second y-axis here, and two scales
 * on one plot invite reading their crossings as meaning. Key events have their
 * own KPI and panel. One series, so no legend; the section heading names it.
 */
export default function Ga4SessionsChart({ data }: { data: Point[] }) {
  return (
    // aspectRatio="" releases the height to the sized parent; see the long
    // note in TrendChart for why omitting the prop does not.
    <div className="h-56 w-full sm:h-64">
      <AreaChart
        aspectRatio=""
        className="h-full"
        data={data as Record<string, unknown>[]}
        margin={{ top: 20, right: 16, bottom: 32, left: 44 }}
        status="ready"
        xDataKey="date"
      >
        <Grid horizontal />
        <XAxis />
        <YAxis numTicks={4} />
        <ChartTooltip rows={TOOLTIP_ROWS} />
        <Area
          curve={curveMonotoneX}
          dataKey="sessions"
          fill={SESSIONS_STROKE}
          fillOpacity={0.22}
          stroke={SESSIONS_STROKE}
        />
      </AreaChart>
    </div>
  );
}
