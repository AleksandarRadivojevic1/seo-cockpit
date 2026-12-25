import Link from "next/link";

import EmptyState from "./EmptyState";
import type { OpportunityEntry } from "../lib/overview";
import { cn } from "../lib/utils";

interface OpportunityListProps {
  entries: OpportunityEntry[];
}

function SiteLink({ entry, className }: { entry: OpportunityEntry; className?: string }) {
  return (
    <Link
      href={`/site/${entry.siteSlug}?view=opportunities`}
      className={cn(
        "text-muted-foreground underline-offset-2 hover:text-foreground hover:underline",
        className
      )}
    >
      {entry.siteName}
    </Link>
  );
}

/**
 * Highest-upside queries across the whole portfolio, each linking to its
 * site's Opportunities section.
 *
 * Ranked by opportunity score with a bar relative to the top row, matching
 * the per-site non-brand table — the score is unbounded and unitless, so a
 * printed number would imply a scale it does not have.
 *
 * Unlike that table, rows scoring 0 are dropped here. Per-site, "you already
 * rank on page 1 for this" is worth seeing; in a cross-site list of what to
 * work on next, a query with no remaining upside is just noise.
 */
export default function OpportunityList({ entries }: OpportunityListProps) {
  if (entries.length === 0) {
    return (
      <EmptyState
        title="No ranking upside detected"
        description="Every tracked query is already on page 1, or has too few impressions to rank."
      />
    );
  }

  const top = entries[0].score;

  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b border-border text-xs text-muted-foreground">
          <th className="py-2 pr-3 text-left font-medium">Query</th>
          <th className="hidden py-2 px-3 text-left font-medium sm:table-cell">Site</th>
          <th className="hidden py-2 px-3 text-right font-medium sm:table-cell">Impr</th>
          <th className="py-2 px-3 text-right font-medium">Pos</th>
          <th className="hidden py-2 pl-3 text-left font-medium sm:table-cell">Opportunity</th>
        </tr>
      </thead>
      <tbody>
        {entries.map((entry) => (
          <tr
            key={`${entry.siteSlug}:${entry.query}`}
            className="border-b border-border/50 last:border-0"
          >
            <td className="w-full max-w-0 py-2 pr-3">
              <span className="block truncate text-foreground" title={entry.query}>
                {entry.query}
              </span>
              {/* On a phone the site moves under the query. */}
              <SiteLink entry={entry} className="text-xs sm:hidden" />
            </td>
            <td className="hidden py-2 px-3 whitespace-nowrap sm:table-cell">
              <SiteLink entry={entry} />
            </td>
            <td className="hidden py-2 px-3 text-right tabular-nums text-muted-foreground sm:table-cell">
              {entry.impressions}
            </td>
            <td className="py-2 px-3 text-right tabular-nums text-muted-foreground">
              {entry.position.toFixed(1)}
            </td>
            <td className="hidden py-2 pl-3 sm:table-cell">
              <div className="h-1.5 w-40 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-emerald-500 dark:bg-emerald-400"
                  style={{ width: `${top > 0 ? (entry.score / top) * 100 : 0}%` }}
                />
              </div>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
