import BrandBandChart from "../BrandBandChart";
import BrandRing from "../BrandRing";
import CountryMap from "../CountryMap";
import EmptyState from "../EmptyState";
import Panel from "../Panel";
import TopPagesBar from "../TopPagesBar";
import { brandSeries, buildBrandBandSeries } from "../../lib/analysis/brand";
import { buildBrandBreakdown, topPages } from "../../lib/analysis/breakdown";
import { buildCountryBreakdown } from "../../lib/analysis/geography";
import { deriveSignals } from "../../lib/analysis/signals";
import { recentVsPrior, windowBounds } from "../../lib/analysis/windows";
import { countryRowsInRange, pageRowsInRange, totalsInRange } from "../../lib/db";
import type { SiteConfig } from "../../lib/db";
import { buildSiteSummary } from "../../lib/portfolio";

const PAGE_LIMIT = 10;

/** Where the impressions come from: pages, kinds of query, countries. */
export default function SearchView({ config, asOf }: { config: SiteConfig; asOf: string }) {
  const { dataState } = buildSiteSummary(config, asOf);
  const { recentStart, recentEnd } = windowBounds(asOf);
  const rows = totalsInRange(config.property, recentStart, recentEnd);
  const { recent, prior } = recentVsPrior(config.property, asOf);
  const { brandSplit } = deriveSignals(recent, prior, config.brandToken);

  // From totals_daily, NOT from summing query rows: the gap between the two is
  // the anonymized segment.
  const impressions = rows.reduce((sum, row) => sum + row.impressions, 0);

  return (
    <>
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        <Panel title="Top pages" hint="By impressions, last 28 days.">
          <TopPagesBar
            pages={topPages(pageRowsInRange(config.property, recentStart, recentEnd), PAGE_LIMIT)}
            dataState={dataState}
          />
        </Panel>
        <Panel title="Impressions by query type" hint="Brand means the search named the site.">
          {dataState === "not-collected" ? (
            <EmptyState title="Not collected yet" />
          ) : (
            <BrandRing
              breakdown={buildBrandBreakdown(
                brandSplit.brand.impressions,
                brandSplit.nonBrand.impressions,
                impressions
              )}
            />
          )}
          {/* The ring answers "how much of this window was brand"; this
              answers "is the non-brand share growing", which is the only one
              of the two that reports on the work. */}
          {impressions > 0 ? (
            <div>
              <h3 className="text-xs text-muted-foreground">Per day</h3>
              <BrandBandChart
                data={buildBrandBandSeries(
                  rows,
                  brandSeries(config.property, recentStart, recentEnd, config.brandToken),
                  recentStart,
                  recentEnd
                )}
              />
            </div>
          ) : null}
        </Panel>
      </div>

      <Panel title="Impressions by country">
        <CountryMap
          breakdown={buildCountryBreakdown(
            countryRowsInRange(config.property, recentStart, recentEnd)
          )}
          dataState={dataState}
        />
      </Panel>
    </>
  );
}
