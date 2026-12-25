import Kpi, { Delta, KpiGrid } from "./Kpi";
import Panel from "./Panel";
import type { PortfolioTotals } from "../lib/overview";

interface KpiRowProps {
  totals: PortfolioTotals;
  /** Impression-weighted mean position across the portfolio, or null. */
  avgPosition: number | null;
  totalImpressions: number;
}

/**
 * Portfolio headline numbers for the trailing 28-day window.
 *
 * Deliberately reports clicks first: it is the only figure here that maps
 * directly to business outcome, and it leads the sites list for the same
 * reason.
 */
export default function KpiRow({ totals, avgPosition, totalImpressions }: KpiRowProps) {
  return (
    <Panel>
      <KpiGrid>
        <Kpi label="Clicks / 28d" value={totals.clicks.recent}>
          <Delta recent={totals.clicks.comparable} prior={totals.clicks.prior} />
        </Kpi>
        <Kpi label="Impressions / 28d" value={totalImpressions} />
        <Kpi label="Avg position" value={avgPosition === null ? "—" : avgPosition.toFixed(1)} />
        <Kpi label="Sites" value={`${totals.activeSiteCount} / ${totals.siteCount}`}>
          reporting data
        </Kpi>
      </KpiGrid>
    </Panel>
  );
}
