import EmptyState from "./EmptyState";
import Ga4SessionsChart from "./Ga4SessionsChart";
import Kpi, { KpiGrid } from "./Kpi";
import MeterList from "./MeterList";
import Panel from "./Panel";
import RankedBars from "./RankedBars";
import {
  CLARITY_CHART_DAYS,
  FRICTION_LABELS,
  clarityDays,
  formatDepth,
  formatSeconds,
  formatShare,
  formatShareCompact,
  pullDate,
} from "../lib/analysis/clarity";
import { addDaysUTC } from "../lib/analysis/windows";
import {
  clarityDist,
  clarityEnabled,
  clarityFriction,
  clarityPages,
  clarityPullsSince,
  lastClarityCall,
  latestClarityPull,
} from "../lib/db";
import type {
  ClarityDistRow,
  ClarityFrictionRow,
  ClarityPageRow,
  SiteConfig,
} from "../lib/db";

const TITLE = "Page experience (Clarity)";
const PAGE_LIMIT = 10;
const DIST_LIMIT = 6;

function timeUTC(iso: string): string {
  return `${pullDate(iso)} ${new Date(iso).toISOString().slice(11, 16)} UTC`;
}

function DistBars({ title, rows }: { title: string; rows: ClarityDistRow[] }) {
  return (
    <div className="flex flex-col gap-1">
      <h3 className="text-xs text-muted-foreground">{title}</h3>
      <RankedBars
        // "www." only costs label room: Clarity stores the bare host.
        rows={rows.map((row) => ({ label: row.value.replace(/^www\./, ""), value: row.sessions }))}
        valueLabel="Sessions"
        emptyTitle="None in this pull"
        labelWidth={124}
      />
    </div>
  );
}

function PagesTable({
  pages,
  friction,
}: {
  pages: ClarityPageRow[];
  friction: ClarityFrictionRow[];
}) {
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="text-left text-xs text-muted-foreground">
          <th className="pb-2 font-medium">Path</th>
          <th className="pb-2 pl-3 text-right font-medium whitespace-nowrap">Sessions</th>
          <th className="pb-2 pl-3 text-right font-medium whitespace-nowrap">Scroll</th>
          <th className="pb-2 pl-3 text-right font-medium whitespace-nowrap">Rage</th>
          <th className="pb-2 pl-3 text-right font-medium whitespace-nowrap">Dead</th>
          <th className="pb-2 pl-3 text-right font-medium whitespace-nowrap">Quick back</th>
        </tr>
      </thead>
      <tbody>
        {pages.map((page) => (
          <tr key={page.path} className="border-t border-border/60">
            <td className="w-full max-w-0 truncate py-1.5 pr-2" title={page.path}>
              {page.path}
            </td>
            <td className="py-1.5 pl-3 text-right tabular-nums">{page.sessions ?? "—"}</td>
            <td className="py-1.5 pl-3 text-right tabular-nums text-muted-foreground">
              {formatDepth(page.avgScrollDepth)}
            </td>
            {(["rage_click", "dead_click", "quickback"] as const).map((metric) => {
              const row = friction.find(
                (f) => f.path === page.path && f.metric === metric
              );
              return (
                <td
                  key={metric}
                  className="py-1.5 pl-3 text-right tabular-nums whitespace-nowrap"
                >
                  {row ? formatShareCompact(row) : "—"}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * Page experience from Microsoft Clarity for the admin site page: sessions,
 * scroll and engagement, and friction (rage clicks, dead clicks, quick
 * backs). Renders nothing for a site without a Clarity token. Admin only:
 * referrer hosts and page paths are not for the client view.
 */
export default function ClaritySection({
  config,
  asOf,
}: {
  config: SiteConfig;
  asOf: string;
}) {
  if (!clarityEnabled(config.property)) return null;

  const since = `${addDaysUTC(asOf, -(CLARITY_CHART_DAYS - 1))}T00:00:00`;
  const pulls = clarityPullsSince(config.property, since);
  // Oldest first for the chart. A null day had no pull and breaks the line.
  const days = clarityDays(pulls, asOf, CLARITY_CHART_DAYS).reverse();
  const series = days.map((d) => ({ date: d.date, sessions: d.pull?.sessions ?? null }));
  const missed = days.filter((d) => d.pull === null).map((d) => d.date);
  const latestTotals = latestClarityPull(config.property, "totals");
  const latestUrl = latestClarityPull(config.property, "url");
  const lastCall = lastClarityCall(config.property);

  const lastPull = latestTotals ? `Last pull ${timeUTC(latestTotals)}` : undefined;
  const failure =
    lastCall?.error != null ? (
      <p className="text-xs text-red-600 dark:text-red-400">
        Last call ({lastCall.request}, {timeUTC(lastCall.calledAt)}) failed: {lastCall.error}
      </p>
    ) : null;

  const latest = pulls.at(-1);
  if (!latestTotals || !latest) {
    return (
      <Panel title={TITLE} note={lastPull}>
        {failure}
        <EmptyState
          title={latestTotals ? `No pull in the last ${CLARITY_CHART_DAYS} days` : "Not collected yet"}
          description="Clarity is pulled once a day; each pull covers the 24 hours before it."
        />
      </Panel>
    );
  }

  // Not one visit in the whole window: say so, rather than chart zeros.
  const quiet = pulls.every((pull) => pull.sessions === 0);
  const others = pulls.length - 1;
  const friction = clarityFriction(config.property, latest.windowEnd);
  const meters = FRICTION_LABELS.flatMap(([metric, label]) => {
    const row = friction.find((f) => f.path === "" && f.metric === metric);
    return row
      ? [{ label, value: row.sessionsPct ?? 0, max: 100, display: formatShare(row) }]
      : [];
  });
  const pages = latestUrl ? clarityPages(config.property, latestUrl, PAGE_LIMIT) : [];
  const pageFriction = latestUrl ? clarityFriction(config.property, latestUrl) : [];

  const breakdowns = [
    { title: "Referrer", dimension: "referrer" },
    { title: "Device", dimension: "device" },
    { title: "Country", dimension: "country" },
  ]
    .map(({ title, dimension }) => ({
      title,
      rows: clarityDist(config.property, latest.windowEnd, dimension, DIST_LIMIT),
    }))
    .filter(({ rows }) => rows.length > 0);
  // A pull with no sessions has no pages either, and the panel above already
  // says so. "Not collected" is different and always shown.
  const showPages = !latestUrl || pages.length > 0 || latest.sessions > 0;

  const kpis = [
    { label: "Sessions", value: String(latest.sessions) },
    { label: "Users", value: String(latest.distinctUsers) },
    { label: "Scroll depth", value: formatDepth(latest.avgScrollDepth) },
    { label: "Active time", value: formatSeconds(latest.avgActiveSeconds) },
  ];

  return (
    <section className="flex flex-col gap-4">
      <Panel
        title={TITLE}
        note={lastPull}
        hint={`The 24 hours before ${timeUTC(latest.windowEnd)}.${
          latest.botSessions > 0
            ? ` Clarity flagged ${latest.botSessions} ${latest.botSessions === 1 ? "session" : "sessions"} as bots.`
            : ""
        }`}
      >
        {failure}
        {quiet ? (
          <>
            <EmptyState
              title="No sessions in this pull"
              description={
                others > 0
                  ? `Nor in the ${others} before it, over the last ${CLARITY_CHART_DAYS} days.`
                  : undefined
              }
            />
            {missed.length > 0 ? (
              <p className="text-xs text-muted-foreground/70">
                Not collected: {missed.join(", ")}.
              </p>
            ) : null}
          </>
        ) : (
          <>
            <KpiGrid>
              {kpis.map((kpi) => (
                <Kpi key={kpi.label} label={kpi.label} value={kpi.value} />
              ))}
            </KpiGrid>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
              <div className="flex flex-col gap-1">
                <h3 className="text-xs text-muted-foreground">
                  Sessions per daily pull, {CLARITY_CHART_DAYS} days
                </h3>
                <Ga4SessionsChart data={series} />
                {missed.length > 0 ? (
                  <p className="text-xs text-muted-foreground/70">
                    Not collected: {missed.join(", ")}. The line breaks there rather than drop to zero.
                  </p>
                ) : null}
              </div>
              <div className="flex flex-col gap-1">
                <h3 className="text-xs text-muted-foreground">Friction, share of sessions</h3>
                {latest.sessions === 0 ? (
                  <EmptyState title="No sessions in this pull" />
                ) : (
                  <MeterList rows={meters} />
                )}
              </div>
            </div>
          </>
        )}
      </Panel>

      {showPages ? (
        <Panel title="Pages, last pull">
          {!latestUrl ? (
            <EmptyState title="Not collected yet" />
          ) : pages.length === 0 ? (
            <EmptyState title="No page sessions in this pull" />
          ) : (
            <>
              <PagesTable pages={pages} friction={pageFriction} />
              <p className="text-xs text-muted-foreground/70">
                Share of the page&apos;s sessions with each signal. Below 20 sessions it shows as
                sessions affected / sessions, since a percentage of so few misleads.
              </p>
            </>
          )}
        </Panel>
      ) : null}

      {breakdowns.length > 0 ? (
        <Panel title="Sessions, last pull">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            {breakdowns.map(({ title, rows }) => (
              <DistBars key={title} title={title} rows={rows} />
            ))}
          </div>
        </Panel>
      ) : null}
    </section>
  );
}
