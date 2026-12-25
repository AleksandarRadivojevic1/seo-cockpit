import { buildTrendPaths } from "../../lib/report/chart";
import type { TrendPointSr } from "../../lib/report/data";
import { reportFormat } from "../../lib/report/format";
import { reportStrings, type ReportLanguage } from "../../lib/report/language";

// Only a coordinate space: the SVG stretches to the column it sits in.
const W = 600;
const H = 140;
const TICK = 8;

/**
 * The client report's impressions line, on a ruler with one tick per week.
 *
 * A server component by design: no "use client", no hooks, no observers,
 * no animation. The whole chart is in the initial HTML, so the browser's
 * print snapshot cannot catch it unmounted, mid-animation, or sized to the
 * screen rather than the page — the three failure modes that ruled out
 * reusing the dashboard's visx chart here.
 */
export default function ReportChart({
  points,
  lang = "sr",
}: {
  points: TrendPointSr[];
  lang?: ReportLanguage;
}) {
  const { segments, max, ticks } = buildTrendPaths(points, W, H, lang);
  if (segments.length === 0) return null;

  const [first, last] = ticks;
  const weeks = points.flatMap((_, day) => (day % 7 === 0 ? [(W * day) / (points.length - 1)] : []));

  return (
    <div className="rb-chart" role="img" aria-label={reportStrings(lang).trend}>
      <span className="rpt-label max">{reportFormat(lang).int(max)}</span>
      <span className="rpt-label zero">0</span>
      <svg viewBox={`0 0 ${W} ${H + TICK}`} preserveAspectRatio="none" fill="none">
        <g stroke="var(--rpt-line)">
          <path d={`M0,0H${W}`} vectorEffect="non-scaling-stroke" />
          <path d={`M0,${H / 2}H${W}`} vectorEffect="non-scaling-stroke" />
        </g>
        <path
          d={`M0,${H}H${W}${weeks.map((x) => `M${x.toFixed(2)},${H}v${TICK}`).join("")}`}
          stroke="var(--rpt-ink)"
          vectorEffect="non-scaling-stroke"
        />
        {segments.map((d) => (
          <path
            key={d}
            // A lone measured day between two gaps is a bare "M", which draws
            // nothing; "h0" makes it a dot, so it can't pass for missing data.
            d={d.includes("L") ? d : `${d}h0`}
            stroke="var(--rpt-ink)"
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>
      <span className="rpt-label from">{first.label}</span>
      {last && <span className="rpt-label to">{last.label}</span>}
    </div>
  );
}
