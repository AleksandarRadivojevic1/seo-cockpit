import EmptyState from "../EmptyState";
import Kpi, { Delta, KpiGrid } from "../Kpi";
import Panel from "../Panel";
import SignalList from "../SignalList";
import type { SignalMetric } from "../SignalList";
import TrendChart from "../TrendChart";
import { deriveSignals } from "../../lib/analysis/signals";
import type { SignalEntry } from "../../lib/analysis/signals";
import { buildTrendSeries, formatNonBrandDelta } from "../../lib/analysis/trend";
import { recentVsPrior, windowBounds } from "../../lib/analysis/windows";
import { totalsInRange } from "../../lib/db";
import type { SiteConfig, TotalsRow } from "../../lib/db";
import { buildSiteSummary } from "../../lib/portfolio";

function impressionsOf(rows: TotalsRow[]): number {
  return rows.reduce((sum, row) => sum + row.impressions, 0);
}

/** "rising, climbing or declining" */
function orList(words: string[]): string {
  return words.length < 2
    ? words.join("")
    : `${words.slice(0, -1).join(", ")} or ${words.at(-1)}`;
}

/** How the site is doing and what moved: the page a visit starts on. */
export default function OverviewView({ config, asOf }: { config: SiteConfig; asOf: string }) {
  const summary = buildSiteSummary(config, asOf);
  // "Not collected" (no rows at all) and "zero" (rows exist, all measured
  // zero) must not look alike, so only a measured site gets numbers.
  if (summary.dataState === "not-collected") {
    return (
      <Panel>
        <EmptyState
          title="Not collected yet"
          description="Search data appears here after the first collection."
        />
      </Panel>
    );
  }

  const { recentStart, recentEnd, priorStart, priorEnd } = windowBounds(asOf);
  const rows = totalsInRange(config.property, recentStart, recentEnd);
  const priorRows = totalsInRange(config.property, priorStart, priorEnd);
  const hasPrior = priorRows.length > 0;
  const impressions = impressionsOf(rows);
  const { recent, prior } = recentVsPrior(config.property, asOf);
  const signals = deriveSignals(recent, prior, config.brandToken);

  const movers: { title: string; entries: SignalEntry[]; metric: SignalMetric }[] = [
    { title: "Rising", entries: signals.rising, metric: "impressionsDelta" },
    { title: "Climbing", entries: signals.climbing, metric: "positionDelta" },
    { title: "Emerging", entries: signals.emerging, metric: "impressions" },
    { title: "Declining", entries: signals.declining, metric: "decline" },
  ];
  const shown = movers.filter((m) => m.entries.length > 0);
  const quiet = movers.filter((m) => m.entries.length === 0).map((m) => m.title.toLowerCase());
  const half = Math.ceil(shown.length / 2);

  return (
    <>
      <Panel>
        <KpiGrid>
          <Kpi label="Clicks / 28d" value={summary.clicks.recent}>
            <Delta recent={summary.clicks.recent} prior={summary.clicks.prior} />
          </Kpi>
          <Kpi label="Impressions / 28d" value={impressions}>
            <Delta recent={impressions} prior={hasPrior ? impressionsOf(priorRows) : null} />
          </Kpi>
          <Kpi
            label="Avg position"
            value={summary.avgPosition === null ? "—" : summary.avgPosition.toFixed(1)}
          />
          {/* Whether a prior window EXISTS is not the same as it being flat:
              without that check the whole current figure reads as growth. */}
          <Kpi label="Non-brand impressions" value={signals.brandSplit.nonBrand.impressions}>
            {formatNonBrandDelta(signals.brandSplit.nonBrandImpressionsDelta, hasPrior)}
          </Kpi>
        </KpiGrid>
      </Panel>

      <Panel title="Last 28 days">
        {summary.dataState === "zero" ? (
          <EmptyState title="No impressions in the last 28 days" />
        ) : (
          <TrendChart data={buildTrendSeries(rows, recentStart, recentEnd)} />
        )}
      </Panel>

      {/* Two columns, not four: query text is the content here, and at
          quarter-width real keywords truncate to the point of uselessness.
          A list with nothing in it shares one line below. */}
      {shown.length > 0 ? (
        <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2">
          {[shown.slice(0, half), shown.slice(half)].map((column, i) => (
            <div key={i} className="flex min-w-0 flex-col gap-4">
              {column.map((m) => (
                <SignalList
                  key={m.title}
                  title={m.title}
                  entries={m.entries}
                  metric={m.metric}
                  emptyMessage={`No ${m.title.toLowerCase()} queries`}
                  limit={5}
                />
              ))}
            </div>
          ))}
        </div>
      ) : null}
      {quiet.length > 0 ? (
        <p className="text-xs text-muted-foreground">
          No {orList(quiet)} queries against the 28 days before.
        </p>
      ) : null}
    </>
  );
}
