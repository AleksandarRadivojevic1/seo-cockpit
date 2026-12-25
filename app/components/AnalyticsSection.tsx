import EmptyState from "./EmptyState";
import Ga4SessionsChart from "./Ga4SessionsChart";
import Kpi, { KpiGrid } from "./Kpi";
import Panel from "./Panel";
import RankedBars from "./RankedBars";
import type { RankedBar } from "./RankedBars";
import {
  buildKpis,
  buildSessionsSeries,
  formatChange,
  ga4Windows,
  rowEngagementRate,
  weekTotals,
} from "../lib/analysis/ga4";
import type { Change } from "../lib/analysis/ga4";
import {
  ga4BreakdownInRange,
  ga4DailyInRange,
  ga4Enabled,
  ga4KeyEventsInRange,
  latestGa4Date,
} from "../lib/db";
import type { Ga4BreakdownRow, SiteConfig } from "../lib/db";
import { cn } from "../lib/utils";

function changeColor(c: Change): string {
  if (c.kind === "none") return "text-muted-foreground";
  const delta = c.kind === "count" ? c.delta : (c.pct ?? c.delta);
  if (Math.round(delta) === 0) return "text-muted-foreground";
  return delta > 0
    ? "text-emerald-600 dark:text-emerald-400"
    : "text-red-600 dark:text-red-400";
}

/** Breakdown rows as ranked bars, with engagement and key events on hover. */
function toBars(rows: Ga4BreakdownRow[]): RankedBar[] {
  return rows.map((row) => {
    const engaged = rowEngagementRate(row.engagedSessions, row.sessions);
    return {
      label: row.value,
      value: row.sessions,
      detail: [
        { label: "Engaged", value: engaged === null ? "—" : `${engaged}%` },
        { label: "Key events", value: row.keyEvents },
      ],
    };
  });
}

function BreakdownTable({
  rows,
  label,
  emptyTitle,
}: {
  rows: Ga4BreakdownRow[];
  label: string;
  emptyTitle: string;
}) {
  if (rows.length === 0) return <EmptyState title={emptyTitle} />;
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="text-left text-xs text-muted-foreground">
          <th className="pb-2 font-medium">{label}</th>
          <th className="pb-2 pl-3 text-right font-medium whitespace-nowrap">Sessions</th>
          <th className="pb-2 pl-3 text-right font-medium whitespace-nowrap">Engaged</th>
          <th className="pb-2 pl-3 text-right font-medium whitespace-nowrap">Key events</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const engaged = rowEngagementRate(row.engagedSessions, row.sessions);
          return (
            <tr key={row.value} className="border-t border-border/60">
              <td className="w-full max-w-0 truncate py-1.5 pr-2" title={row.value}>
                {row.value}
              </td>
              <td className="py-1.5 pl-3 text-right tabular-nums">{row.sessions}</td>
              <td className="py-1.5 pl-3 text-right tabular-nums text-muted-foreground">
                {engaged === null ? "—" : `${engaged}%`}
              </td>
              <td className="py-1.5 pl-3 text-right tabular-nums">{row.keyEvents}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/**
 * Visitor analytics from GA4 for the admin site page. Renders nothing for a
 * site without a GA4 property. Never rendered on a client share page: the
 * campaign names and channel detail here can name outreach lists or other
 * clients (see SiteDashboard's `audience`).
 */
export default function AnalyticsSection({
  config,
  asOf,
}: {
  config: SiteConfig;
  asOf: string;
}) {
  if (!ga4Enabled(config.property)) return null;

  const w = ga4Windows(asOf);
  const latest = latestGa4Date(config.property);

  if (!latest) {
    return (
      <Panel title="Visitors (GA4)">
        <EmptyState
          title="Not collected yet"
          description="GA4 is configured for this site; the first collection run backfills 90 days."
        />
      </Panel>
    );
  }

  const daily = ga4DailyInRange(config.property, w.seriesStart, w.recentEnd);
  const kpis = buildKpis(
    weekTotals(daily, w.recentStart, w.recentEnd),
    weekTotals(daily, w.priorStart, w.priorEnd)
  );
  const series = buildSessionsSeries(daily, w.seriesStart, w.recentEnd);
  const channels = ga4BreakdownInRange(config.property, "channel", w.tableStart, w.recentEnd, 8);
  const campaigns = ga4BreakdownInRange(
    config.property,
    "source_medium",
    w.tableStart,
    w.recentEnd,
    8
  );
  const pages = ga4BreakdownInRange(config.property, "landing_page", w.tableStart, w.recentEnd, 10);
  const keyEvents = ga4KeyEventsInRange(config.property, w.tableStart, w.recentEnd);

  return (
    <section className="flex flex-col gap-4">
      <Panel
        title="Visitors (GA4)"
        note={`Data through ${latest}`}
        hint={`Week ${w.recentStart} to ${w.recentEnd} against the 7 days before. Ends 2 days back because GA4 is still processing the latest days.`}
      >
        <KpiGrid>
          {kpis.map((kpi) => (
            <Kpi key={kpi.label} label={kpi.label} value={kpi.value ?? "—"}>
              <span className={cn("tabular-nums", changeColor(kpi.change))}>
                {formatChange(kpi.change, kpi.label === "Engagement rate")}
              </span>
            </Kpi>
          ))}
        </KpiGrid>
        <Ga4SessionsChart data={series} />
      </Panel>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel title="Where visits come from, 28 days">
          <RankedBars
            rows={toBars(channels)}
            valueLabel="Sessions"
            emptyTitle="No sessions in 28 days"
          />
          <BreakdownTable
            rows={campaigns}
            label="Source / medium"
            emptyTitle="No sessions in 28 days"
          />
        </Panel>

        <div className="flex flex-col gap-4">
          <Panel title="Key events, 28 days">
            {keyEvents.length === 0 ? (
              <EmptyState
                title="No key events in 28 days"
                description="Mark form submits, WhatsApp clicks and bookings as key events in GA4."
              />
            ) : (
              <table className="w-full text-sm">
                <tbody>
                  {keyEvents.map((event) => (
                    <tr key={event.eventName} className="border-t border-border/60 first:border-t-0">
                      <td className="py-1.5 font-mono text-xs">{event.eventName}</td>
                      <td className="py-1.5 text-right tabular-nums">{event.keyEvents}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>
          <Panel title="Landing pages, 28 days">
            <RankedBars
              rows={toBars(pages)}
              valueLabel="Sessions"
              emptyTitle="No sessions in 28 days"
            />
          </Panel>
        </div>
      </div>
    </section>
  );
}
