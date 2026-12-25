import type { ReactNode } from "react";

import AnalyticsSection from "./AnalyticsSection";
import ClaritySection from "./ClaritySection";
import ClientAnalytics from "./ClientAnalytics";
import SiteViewTabs from "./SiteViewTabs";
import OpportunitiesView from "./site/OpportunitiesView";
import OverviewView from "./site/OverviewView";
import SearchView from "./site/SearchView";
import SpeedView from "./site/SpeedView";
import { Badge } from "./ui/badge";
import { formatISODateUTC } from "../lib/analysis/windows";
import { buildClientAnalytics } from "../lib/clientAnalytics";
import { clarityEnabled, ga4Enabled, latestTotalsDate } from "../lib/db";
import type { SiteConfig } from "../lib/db";
import { freshness } from "../lib/portfolio";
import type { FreshnessLevel } from "../lib/portfolio";
import { availableViews, resolveView } from "../lib/siteViews";
import type { ViewParam } from "../lib/siteViews";

// Fresh data needs no badge: the date beside it says enough.
const FRESHNESS_BADGE: Record<FreshnessLevel, { label: string; className: string } | null> = {
  fresh: null,
  stale: {
    label: "Stale",
    className: "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-400",
  },
  broken: {
    label: "Broken",
    className: "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-400",
  },
  none: { label: "No data", className: "bg-muted text-muted-foreground" },
};

export type DashboardAudience = "admin" | "client";

/**
 * One site's dashboard, one section at a time (lib/siteViews.ts). English,
 * read-only.
 *
 * Rendered by the admin site page and by the client's Live data view, so its
 * only navigation is the tabs between its own sections, all under `basePath`.
 * Everything else a viewer can click arrives through `top` and `headerLinks`,
 * which only the admin page fills with admin links.
 *
 * A server component that reads the DB directly; the routes that render it
 * call `connection()` first, because the collector writes seo.db from another
 * container and nothing here can be cached at build time.
 *
 * `audience` is required, not defaulted, so no caller can forget it: anything
 * admin-only (the GA4 visitors section, whose campaign and source names can
 * name outreach lists or other clients) renders only for "admin". A client
 * gets the narrow ClientAnalytics instead, and only when the site's
 * `share_analytics` is on; without it there is no Visitors tab to open.
 */
export default function SiteDashboard({
  config,
  audience,
  basePath,
  view: requestedView,
  top,
  headerLinks,
}: {
  config: SiteConfig;
  audience: DashboardAudience;
  /** The page's own path, which the section tabs link back to. */
  basePath: string;
  /** `?view=` as received; anything unknown shows the overview. */
  view: ViewParam;
  top?: ReactNode;
  headerLinks?: ReactNode;
}) {
  const asOf = formatISODateUTC(new Date());
  const { latestDate, level } = freshness(latestTotalsDate(config.property), asOf);
  const badge = FRESHNESS_BADGE[level];

  const clientAnalytics =
    audience === "client" ? buildClientAnalytics(config.property, asOf) : null;
  const hasVisitors =
    audience === "admin"
      ? ga4Enabled(config.property) || clarityEnabled(config.property)
      : clientAnalytics !== null;
  const views = availableViews(hasVisitors);
  const view = resolveView(requestedView, views);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8">
      {top}

      <header className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1 className="truncate text-xl font-semibold text-foreground">{config.displayName}</h1>
          <p className="flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
            <span className="truncate font-mono">{config.property}</span>
            {latestDate ? <span>Data through {latestDate}</span> : null}
            {badge ? <Badge className={badge.className}>{badge.label}</Badge> : null}
          </p>
        </div>
        {headerLinks ? (
          <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1">{headerLinks}</div>
        ) : null}
      </header>

      <SiteViewTabs basePath={basePath} views={views} current={view} />

      {view === "overview" && <OverviewView config={config} asOf={asOf} />}
      {view === "search" && <SearchView config={config} asOf={asOf} />}
      {view === "opportunities" && <OpportunitiesView config={config} asOf={asOf} />}
      {view === "speed" && <SpeedView config={config} />}
      {view === "visitors" && audience === "admin" && (
        <>
          <AnalyticsSection config={config} asOf={asOf} />
          <ClaritySection config={config} asOf={asOf} />
        </>
      )}
      {view === "visitors" && clientAnalytics && <ClientAnalytics data={clientAnalytics} />}
    </div>
  );
}
