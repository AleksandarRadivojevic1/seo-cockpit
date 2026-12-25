import EmptyState from "./EmptyState";
import ShowMoreRows from "./ShowMoreRows";
import type { DemandBreakdown, DemandIntent } from "../lib/analysis/demand";

/** Closest to revenue first. */
const GROUPS: { intent: DemandIntent; label: string }[] = [
  { intent: "commercial", label: "Buying" },
  { intent: "local", label: "Local" },
  { intent: "question", label: "Questions" },
  { intent: "other", label: "General" },
];

interface DemandGapsProps {
  breakdown: DemandBreakdown;
}

/**
 * Searches this site does not appear for at all.
 *
 * Search Console can only report queries the site HAS appeared for, so it
 * structurally cannot show this. Everything here comes from a demand source
 * (autocomplete, and Google Trends when it has been run).
 *
 * Deliberately unscored. No free source provides search volume, so a single
 * number would be a composite of proxies dressed up as a measurement. Gaps
 * are grouped by intent, with any real rising signal shown as itself.
 */
export default function DemandGaps({ breakdown }: DemandGapsProps) {
  if (breakdown.notCollected) {
    return <EmptyState title="No demand keywords collected yet" />;
  }
  if (breakdown.gaps.length === 0) {
    // Distinct from the above: discovery HAS run, and the site covers
    // everything it found. That is a finding, not an absence.
    return <EmptyState title="You already rank for every keyword discovered" />;
  }

  const groups = GROUPS.map(({ intent, label }) => ({
    label,
    gaps: breakdown.gaps.filter((gap) => gap.intent === intent),
  })).filter(({ gaps }) => gaps.length > 0);

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-4">
        {groups.map(({ label, gaps }) => (
          <div key={label} className="min-w-0">
            <h3 className="flex items-baseline justify-between gap-2 border-b border-border pb-1.5 text-xs text-muted-foreground">
              <span className="font-medium">{label}</span>
              <span className="tabular-nums">{gaps.length}</span>
            </h3>
            <ul className="flex flex-col">
              <ShowMoreRows
                limit={5}
                rows={gaps.map((gap) => (
                  <li
                    key={gap.keyword}
                    className="flex items-baseline justify-between gap-2 border-b border-border/50 py-1.5 text-sm last:border-0"
                  >
                    <span className="min-w-0 truncate" title={gap.keyword}>
                      {gap.keyword}
                    </span>
                    {/* Only a measured rising signal earns a number. Everything
                        else shows nothing rather than a placeholder that would
                        read as a measurement of zero. */}
                    {gap.risingLabel ? (
                      <span className="shrink-0 text-xs font-medium text-emerald-700 tabular-nums dark:text-emerald-400">
                        {gap.risingLabel}
                      </span>
                    ) : null}
                  </li>
                ))}
              />
            </ul>
          </div>
        ))}
      </div>

      <p className="text-xs text-muted-foreground/70">
        {breakdown.gaps.length.toLocaleString()} of {breakdown.totalDiscovered.toLocaleString()}{" "}
        searches found through{" "}
        {breakdown.gaps.some((gap) => gap.source !== "autocomplete")
          ? "Google autocomplete and Google Trends. Neither gives a search volume."
          : "Google autocomplete. It gives no search volume, so they are not ranked."}
      </p>
    </div>
  );
}
