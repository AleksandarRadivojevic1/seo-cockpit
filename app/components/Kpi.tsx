import type { ReactNode } from "react";

import { cn } from "../lib/utils";

/** Four headline numbers across, two on a phone. */
export function KpiGrid({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">{children}</div>;
}

/** One headline number: label, value, and what to read it against. */
export default function Kpi({
  label,
  value,
  children,
}: {
  label: string;
  value: string | number;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-xs tracking-wide text-muted-foreground uppercase">{label}</span>
      <span className="text-2xl font-semibold tabular-nums text-foreground">{value}</span>
      {children ? <span className="text-xs text-muted-foreground">{children}</span> : null}
    </div>
  );
}

const DIRECTION = {
  up: { arrow: "▲", className: "text-emerald-600 dark:text-emerald-400" },
  down: { arrow: "▼", className: "text-red-600 dark:text-red-400" },
  neutral: { arrow: "–", className: "text-muted-foreground" },
};

/**
 * The change against the previous period, coloured by direction.
 *
 * `prior` is null when that period was never collected. A measured 0 is
 * different: it can be compared with, even though no percentage exists.
 */
export function Delta({ recent, prior }: { recent: number; prior: number | null }) {
  if (prior === null) return "no comparison yet";
  if (prior === 0 && recent > 0) {
    return <span className={DIRECTION.up.className}>up from 0</span>;
  }

  const rounded = prior === 0 ? 0 : Math.round(((recent - prior) / prior) * 1000) / 10;
  const { arrow, className } =
    DIRECTION[rounded === 0 ? "neutral" : rounded > 0 ? "up" : "down"];
  return (
    <span className={cn("tabular-nums", className)}>
      {arrow} {Math.abs(rounded)}%
    </span>
  );
}
