import EmptyState from "./EmptyState";
import ShowMoreRows from "./ShowMoreRows";
import type { CannibalizationBreakdown } from "../lib/analysis/cannibalization";
import { displayPath } from "../lib/displayPath";

/**
 * Queries where this site has more than one page competing, splitting clicks
 * and impressions. Canonical = the page that should win (most clicks); the
 * others are candidates to consolidate or redirect. Ranked by impressions at
 * stake. Sourced from the rolling 28-day query x page snapshot.
 *
 * The empty states are deliberately distinct: "not collected yet" (no snapshot
 * for this site) must never read the same as "no cannibalized queries" (a
 * collected snapshot with nothing competing).
 */
export default function Cannibalization({
  breakdown,
}: {
  breakdown: CannibalizationBreakdown;
}) {
  if (breakdown.notCollected) {
    return <EmptyState title="Cannibalization not collected yet" />;
  }
  if (breakdown.items.length === 0) {
    return <EmptyState title="No cannibalized queries" />;
  }
  return (
    <div className="grid grid-cols-1 gap-x-8 gap-y-5 lg:grid-cols-2">
      <ShowMoreRows
        as="div"
        limit={4}
        rows={breakdown.items.map((item) => (
          <div key={item.query} className="min-w-0">
            <div className="flex items-baseline justify-between gap-3">
              <h3 className="truncate text-sm font-medium text-foreground">{item.query}</h3>
              <span className="shrink-0 text-xs text-muted-foreground">
                {item.impressionsAtStake} impressions at stake
              </span>
            </div>
            <ul className="flex flex-col gap-0.5 pt-1 text-xs text-muted-foreground">
              <li title={item.canonical.page}>
                <span className="break-all text-foreground">{displayPath(item.canonical.page)}</span>{" "}
                should win: {item.canonical.clicks} clicks, pos {item.canonical.position.toFixed(1)}
              </li>
              {item.competitors.map((c) => (
                <li key={c.page} title={c.page}>
                  <span className="break-all">{displayPath(c.page)}</span> {c.impressions} impr, pos{" "}
                  {c.position.toFixed(1)}
                </li>
              ))}
            </ul>
          </div>
        ))}
      />
    </div>
  );
}
