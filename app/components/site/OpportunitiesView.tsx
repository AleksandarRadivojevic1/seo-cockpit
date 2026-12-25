import Cannibalization from "../Cannibalization";
import DemandGaps from "../DemandGaps";
import NonBrandTable from "../NonBrandTable";
import Panel from "../Panel";
import SerpCompetitors from "../SerpCompetitors";
import { buildCannibalization } from "../../lib/analysis/cannibalization";
import { buildDemandBreakdown } from "../../lib/analysis/demand";
import { ownDomainFor } from "../../lib/analysis/serp";
import { deriveSignals } from "../../lib/analysis/signals";
import { recentVsPrior } from "../../lib/analysis/windows";
import { demandKeywords, queryPageSnapshot, queryRowsInRange, serpChecks } from "../../lib/db";
import type { SiteConfig } from "../../lib/db";
import { buildSiteSummary } from "../../lib/portfolio";

/** What to work on: rank better, rank at all, and stop competing with yourself. */
export default function OpportunitiesView({
  config,
  asOf,
}: {
  config: SiteConfig;
  asOf: string;
}) {
  const { recent, prior } = recentVsPrior(config.property, asOf);
  const { nonBrandQueries } = deriveSignals(recent, prior, config.brandToken);
  // Every query the site has EVER appeared for, not just this window: a
  // keyword it ranked for six months ago is still not an undiscovered gap.
  const everRanked = queryRowsInRange(config.property, "0000-01-01", "9999-12-31").map(
    (row) => row.query
  );

  return (
    <>
      <Panel
        title="Non-brand queries"
        note={
          nonBrandQueries.length > 0
            ? `${nonBrandQueries.length} ${nonBrandQueries.length === 1 ? "query" : "queries"}`
            : undefined
        }
        hint="Queries that found this site without naming it, ranked by remaining upside."
      >
        <NonBrandTable
          entries={nonBrandQueries}
          dataState={buildSiteSummary(config, asOf).dataState}
        />
      </Panel>

      <Panel
        title="Demand you're missing"
        hint="Searches with real demand that this site does not appear for at all."
      >
        <DemandGaps
          breakdown={buildDemandBreakdown(demandKeywords(config.property), everRanked)}
        />
      </Panel>

      <Panel
        title="Who ranks for what you're missing"
        hint="Live Google results for a sample of the gaps above, so you can see who would have to be displaced."
      >
        <SerpCompetitors
          checks={serpChecks(config.property)}
          ownDomain={ownDomainFor(config.property)}
        />
      </Panel>

      <Panel
        title="Cannibalization"
        hint="Searches where several of this site's pages compete, splitting clicks and impressions. Consolidate toward the page that should win."
      >
        <Cannibalization
          breakdown={buildCannibalization(queryPageSnapshot(config.property), config.brandToken)}
        />
      </Panel>
    </>
  );
}
