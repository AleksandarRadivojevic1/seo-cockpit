import EmptyState from "./EmptyState";
import Panel from "./Panel";
import ShowMoreRows from "./ShowMoreRows";
import { RISING_MIN_DELTA } from "../lib/analysis/signals";
import type { SignalEntry } from "../lib/analysis/signals";

/**
 * Which figure this list shows. "decline" is whichever of the two rules put
 * the query there: lost impressions, or lost position.
 */
export type SignalMetric = "impressionsDelta" | "positionDelta" | "impressions" | "decline";

interface SignalListProps {
  title: string;
  entries: SignalEntry[];
  metric: SignalMetric;
  emptyMessage: string;
  /** Rows shown before "Show N more". */
  limit?: number;
}

// U+2212 MINUS SIGN, not a hyphen: it aligns with digits in tabular-nums
// and reads as arithmetic rather than as a dash in a keyword.
const MINUS = "−";

function signed(value: number): string {
  return value < 0 ? `${MINUS}${Math.abs(value)}` : `+${value}`;
}

/**
 * Renders one entry's metric.
 *
 * `impressions` is deliberately unsigned: it's used for the emerging list,
 * whose queries are absent from the prior window, so their deltas are null
 * by construction. Rendering "+0" there would claim no change, and "+null"
 * would be nonsense — the honest figure is the raw impression count.
 */
function metricLabel(entry: SignalEntry, metric: SignalMetric): string {
  if (metric === "impressions") return `${entry.impressions} impr`;

  const impressionsDelta = entry.impressionsDelta ?? 0;
  const byPosition =
    metric === "positionDelta" ||
    (metric === "decline" && impressionsDelta > -RISING_MIN_DELTA);
  return byPosition
    ? `${signed(Number((entry.positionDelta ?? 0).toFixed(1)))} spots`
    : `${signed(impressionsDelta)} impr`;
}

/**
 * A compact ranked list of queries for one signal (rising, climbing,
 * emerging, declining).
 *
 * Deliberately generic over the metric rather than four near-identical
 * components: the only real difference between these lists is which number
 * they show and how it reads. Entries arrive ranked (see deriveSignals) and
 * are not re-sorted here.
 */
export default function SignalList({
  title,
  entries,
  metric,
  emptyMessage,
  limit,
}: SignalListProps) {
  return (
    <Panel title={title} note={entries.length > 0 ? entries.length : undefined}>
      {entries.length === 0 ? (
        <EmptyState title={emptyMessage} />
      ) : (
        <ul className="flex flex-col">
          <ShowMoreRows
            limit={limit}
            rows={entries.map((row) => (
              <li
                key={row.query}
                className="flex items-baseline justify-between gap-3 border-b border-border/50 py-1.5 text-sm last:border-0"
              >
                <span className="min-w-0 truncate text-foreground">{row.query}</span>
                <span className="shrink-0 tabular-nums text-muted-foreground">
                  {metricLabel(row, metric)}
                </span>
              </li>
            ))}
          />
        </ul>
      )}
    </Panel>
  );
}
