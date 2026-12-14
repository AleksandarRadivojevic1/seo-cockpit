"use client";

import { curveMonotoneX } from "@visx/curve";

import { Area, AreaChart } from "./charts/area-chart";
import { chartCssVars } from "./charts/chart-context";
import { ChartTooltip } from "./charts/tooltip";
import { Grid } from "./charts/grid";
import { XAxis } from "./charts/x-axis";
import { YAxis } from "./charts/y-axis";

type Point = { date: string; sessions: number | null; keyEvents?: number | null };

// Same accent as TrendChart's clicks: the lead metric gets the colour, the
// secondary one stays the muted grey.
const SESSIONS_STROKE = "oklch(0.74 0.15 165)";
const KEY_EVENTS_STROKE = chartCssVars.lineSecondary;

/**
 * Daily GA4 sessions, with key events on the right axis. A `null` day was
 * never collected and breaks the line (the vendored area chart is patched for
 * that, see TrendChart); a 0 day was collected and sits on the axis.
 */
export default function Ga4SessionsChart({
  data,
  showKeyEvents = true,
}: {
  data: Point[];
  /** Off on the client view, which lists key events separately in words. */
  showKeyEvents?: boolean;
}) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-4 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className="h-2 w-2 rounded-full"
            style={{ backgroundColor: SESSIONS_STROKE }}
          />
          Sessions
        </span>
        {showKeyEvents ? (
          <span className="flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: KEY_EVENTS_STROKE }}
            />
            Key events (right axis)
          </span>
        ) : null}
      </div>
      {/* aspectRatio="" releases the height to the sized parent; see the
          long note in TrendChart for why omitting the prop does not. */}
      <div className="h-56 w-full sm:h-64">
        <AreaChart
          aspectRatio=""
          className="h-full"
          data={data as Record<string, unknown>[]}
          margin={{ top: 20, right: 52, bottom: 32, left: 44 }}
          status="ready"
          xDataKey="date"
        >
          <Grid horizontal />
          <XAxis />
          <YAxis numTicks={4} />
          {showKeyEvents ? <YAxis numTicks={4} orientation="right" yAxisId="right" /> : null}
          <ChartTooltip />
          {showKeyEvents ? (
            <Area
              curve={curveMonotoneX}
              dataKey="keyEvents"
              fillOpacity={0}
              stroke={KEY_EVENTS_STROKE}
              yAxisId="right"
            />
          ) : null}
          <Area
            curve={curveMonotoneX}
            dataKey="sessions"
            fill={SESSIONS_STROKE}
            fillOpacity={0.22}
            stroke={SESSIONS_STROKE}
          />
        </AreaChart>
      </div>
    </div>
  );
}
