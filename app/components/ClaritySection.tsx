import EmptyState from "./EmptyState";
import {
  CLARITY_DAYS,
  FRICTION_LABELS,
  clarityDays,
  formatDepth,
  formatSeconds,
  formatShare,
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
import type { ClarityDistRow, SiteConfig } from "../lib/db";
import { cn } from "../lib/utils";

const PANEL = "rounded-xl border border-border bg-card p-4 text-card-foreground shadow-sm";
const HEADING = "text-xs font-semibold tracking-wide text-muted-foreground uppercase";
const PAGE_LIMIT = 10;
const DIST_LIMIT = 6;

function timeUTC(iso: string): string {
  return `${pullDate(iso)} ${new Date(iso).toISOString().slice(11, 16)} UTC`;
}

function DistList({ title, rows }: { title: string; rows: ClarityDistRow[] }) {
  return (
    <div className="flex flex-col gap-1">
      <h3 className="text-xs text-muted-foreground">{title}</h3>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground/70">None</p>
      ) : (
        <table className="w-full text-sm">
          <tbody>
            {rows.map((row) => (
              <tr key={row.value} className="border-t border-border/60 first:border-t-0">
                <td className="w-full max-w-0 truncate py-1 pr-2" title={row.value}>
                  {row.value}
                </td>
                <td className="py-1 text-right tabular-nums">{row.sessions}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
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

  const since = `${addDaysUTC(asOf, -(CLARITY_DAYS - 1))}T00:00:00`;
  const pulls = clarityPullsSince(config.property, since);
  const days = clarityDays(pulls, asOf);
  const latestTotals = latestClarityPull(config.property, "totals");
  const latestUrl = latestClarityPull(config.property, "url");
  const lastCall = lastClarityCall(config.property);

  const header = (
    <div className="flex items-baseline justify-between gap-2">
      <h2 className={HEADING}>Page experience (Clarity)</h2>
      <span className="text-xs text-muted-foreground">
        {latestTotals ? `Last pull ${timeUTC(latestTotals)}` : "Not collected yet"}
      </span>
    </div>
  );
  const failure =
    lastCall?.error != null ? (
      <p className="text-xs text-red-600 dark:text-red-400">
        Last call ({lastCall.request}, {timeUTC(lastCall.calledAt)}) failed: {lastCall.error}
      </p>
    ) : null;

  const latest = pulls.at(-1);
  if (!latestTotals || !latest) {
    return (
      <section className={cn(PANEL, "flex flex-col gap-3")}>
        {header}
        {failure}
        <EmptyState
          title={latestTotals ? "No pull in the last 7 days" : "Not collected yet"}
          description="Clarity is pulled once a day; each pull covers the 24 hours before it."
        />
      </section>
    );
  }

  const friction = clarityFriction(config.property, latest.windowEnd);
  const siteFriction = FRICTION_LABELS.map(([metric, label]) => ({
    label,
    row: friction.find((f) => f.path === "" && f.metric === metric) ?? null,
  }));
  const pages = latestUrl ? clarityPages(config.property, latestUrl, PAGE_LIMIT) : [];
  const pageFriction = latestUrl ? clarityFriction(config.property, latestUrl) : [];

  const kpis = [
    { label: "Sessions", value: String(latest.sessions) },
    { label: "Users", value: String(latest.distinctUsers) },
    { label: "Scroll depth", value: formatDepth(latest.avgScrollDepth) },
    { label: "Active time", value: formatSeconds(latest.avgActiveSeconds) },
  ];

  return (
    <section className="flex flex-col gap-4">
      <div className={cn(PANEL, "flex flex-col gap-4")}>
        {header}
        <p className="-mt-3 text-xs text-muted-foreground/70">
          The 24 hours before {timeUTC(latest.windowEnd)}.
          {latest.botSessions > 0 ? ` Clarity flagged ${latest.botSessions} sessions as bots.` : ""}
        </p>
        {failure}
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {kpis.map((kpi) => (
            <div key={kpi.label} className="flex flex-col gap-0.5">
              <span className="text-xs tracking-wide text-muted-foreground uppercase">
                {kpi.label}
              </span>
              <span className="text-2xl font-semibold tabular-nums text-foreground">
                {kpi.value}
              </span>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="flex flex-col gap-1">
            <h3 className="text-xs text-muted-foreground">Friction, share of sessions</h3>
            <table className="w-full text-sm">
              <tbody>
                {siteFriction.map(({ label, row }) => (
                  <tr key={label} className="border-t border-border/60 first:border-t-0">
                    <td className="py-1">{label}</td>
                    <td className="py-1 text-right tabular-nums">
                      {row ? formatShare(row) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-col gap-1">
            <h3 className="text-xs text-muted-foreground">Sessions per daily pull</h3>
            <table className="w-full text-sm">
              <tbody>
                {days.map(({ date, pull }) => (
                  <tr key={date} className="border-t border-border/60 first:border-t-0">
                    <td className="py-1 tabular-nums">{date}</td>
                    <td
                      className={cn(
                        "py-1 text-right tabular-nums",
                        pull === null && "text-muted-foreground/70"
                      )}
                    >
                      {pull === null ? "not collected" : pull.sessions}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <section className={cn(PANEL, "lg:col-span-2")}>
          <h2 className={cn(HEADING, "pb-3")}>Pages, last pull</h2>
          {!latestUrl ? (
            <EmptyState title="Not collected yet" />
          ) : pages.length === 0 ? (
            <EmptyState title="No page sessions in this pull" />
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted-foreground">
                  <th className="pb-2 font-medium">Path</th>
                  <th className="pb-2 text-right font-medium">Sessions</th>
                  <th className="pb-2 text-right font-medium">Scroll</th>
                  <th className="pb-2 text-right font-medium">Rage</th>
                  <th className="pb-2 text-right font-medium">Dead</th>
                  <th className="pb-2 text-right font-medium">Quick back</th>
                </tr>
              </thead>
              <tbody>
                {pages.map((page) => (
                  <tr key={page.path} className="border-t border-border/60">
                    <td className="w-full max-w-0 truncate py-1.5 pr-2" title={page.path}>
                      {page.path}
                    </td>
                    <td className="py-1.5 text-right tabular-nums">{page.sessions ?? "—"}</td>
                    <td className="py-1.5 text-right tabular-nums text-muted-foreground">
                      {formatDepth(page.avgScrollDepth)}
                    </td>
                    {(["rage_click", "dead_click", "quickback"] as const).map((metric) => {
                      const row = pageFriction.find(
                        (f) => f.path === page.path && f.metric === metric
                      );
                      return (
                        <td key={metric} className="py-1.5 pl-2 text-right tabular-nums">
                          {row ? formatShare(row) : "—"}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
        <section className={cn(PANEL, "flex flex-col gap-4")}>
          <h2 className={HEADING}>Last pull, by</h2>
          <DistList
            title="Referrer"
            rows={clarityDist(config.property, latest.windowEnd, "referrer", DIST_LIMIT)}
          />
          <DistList
            title="Device"
            rows={clarityDist(config.property, latest.windowEnd, "device", DIST_LIMIT)}
          />
          <DistList
            title="Country"
            rows={clarityDist(config.property, latest.windowEnd, "country", DIST_LIMIT)}
          />
        </section>
      </div>
    </section>
  );
}
