import { cn } from "../lib/utils";
import { relativeTimeFrom } from "../lib/health";
import type { CollectorHealth, SiteRunState } from "../lib/health";
import { Badge } from "./ui/badge";

interface HealthPanelProps {
  health: CollectorHealth;
  /** Passed in rather than read from the clock, so the render is deterministic. */
  now: Date;
}

// Status semantics shadcn's neutral theme has no token for, so they stay
// explicit Tailwind colors. "Never run" uses the muted token instead of a
// colour, because it is a chrome state, not a warning.
const PROBLEM: Record<Exclude<SiteRunState, "ok">, { label: string; className: string }> = {
  failed: {
    label: "Failed",
    className: "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-400",
  },
  "cwv-degraded": {
    label: "CWV failed",
    className: "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-400",
  },
  "never-run": { label: "Never run", className: "bg-muted text-muted-foreground" },
};

/** Truncated so one long stack trace can't push the rest of the page off-screen. */
const MAX_ERROR_CHARS = 160;

function truncate(text: string): string {
  return text.length <= MAX_ERROR_CHARS ? text : `${text.slice(0, MAX_ERROR_CHARS - 1)}…`;
}

/**
 * Whether the collector is running at all.
 *
 * Kept textually separate from the per-site problems below it: this line
 * answers "did it run", they answer "what happened when it did". A dead
 * scheduler writes no failed row, so an empty problem list is exactly what a
 * broken collector looks like — this line is the only thing that can say
 * otherwise.
 */
function CollectorLine({ health, now }: HealthPanelProps) {
  if (health.state === "never-run") {
    return <p className="text-muted-foreground">Collector has not run yet.</p>;
  }

  if (health.state === "not-running") {
    // Name the slot that was missed and how long ago it was, rather than
    // reporting hoursOverdue — that is measured from the grace deadline, so
    // rendering it as "missed Nh ago" would understate the gap by the whole
    // grace period. The grace window is an internal anti-crying-wolf
    // mechanism, not a number Alex needs to reason about.
    const slot = new Date(health.expectedSlot);
    const slotLabel = `${String(slot.getUTCHours()).padStart(2, "0")}:${String(
      slot.getUTCMinutes()
    ).padStart(2, "0")} UTC`;
    const lastRun = health.lastRunAt
      ? `last run ${relativeTimeFrom(health.lastRunAt, now)}`
      : "never run";

    return (
      <p className="text-red-700 dark:text-red-400">
        Collector not running: no run since the {slotLabel} slot{" "}
        {relativeTimeFrom(health.expectedSlot, now)}{" "}
        <span className="text-muted-foreground">({lastRun})</span>
      </p>
    );
  }

  const total = health.sites.length;
  const failing = health.sites.filter((s) => s.state === "failed").length;
  // Speed data missing, or a new site still waiting for its first run.
  const incomplete = health.sites.filter((s) => s.state !== "ok").length;
  return (
    <p className="text-muted-foreground">
      Collector ran {relativeTimeFrom(health.lastRunAt!, now)},{" "}
      {failing > 0
        ? `${failing} of ${total} sites failing`
        : incomplete > 0
          ? `${incomplete} of ${total} sites incomplete`
          : `all ${total} sites ok`}
    </p>
  );
}

/**
 * Collector health for the overview page: one quiet line while all is well, a
 * card naming each problem when it isn't.
 *
 * Always rendered, including when everything is fine: an indicator that
 * vanishes while healthy cannot be told apart from one that broke or was
 * removed, which is the same absence-of-signal failure it exists to catch.
 *
 * Reports *run* health only. Data freshness is a separate axis owned by the
 * per-site freshness badge, and the two legitimately disagree: GSC's ~3-day
 * finalization lag means a healthy run routinely writes no new rows.
 */
export default function HealthPanel({ health, now }: HealthPanelProps) {
  // Before the first run every site is "never run"; the line already says so.
  const sites = health.state === "never-run" ? [] : health.sites;
  const problems = sites.flatMap((site) =>
    site.state === "ok" ? [] : [{ ...site, ...PROBLEM[site.state] }]
  );
  const quiet = health.state !== "not-running" && problems.length === 0;

  return (
    <section
      aria-label="Collector health"
      className={cn(
        "flex flex-col gap-2 text-sm",
        !quiet && "rounded-xl border border-border bg-card p-4 shadow-sm"
      )}
    >
      <CollectorLine health={health} now={now} />
      {problems.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {problems.map((site) => (
            <li key={site.site} className="flex flex-wrap items-baseline gap-x-2 text-xs">
              <span className="font-medium text-foreground">{site.displayName}</span>
              <Badge className={site.className}>{site.label}</Badge>
              {site.error ? (
                <span className="text-muted-foreground">{truncate(site.error)}</span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
