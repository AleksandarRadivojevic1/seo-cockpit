import type { ReactNode } from "react";

import { cn } from "../lib/utils";

/** The dashboard's card: a small heading, then the content. */
export default function Panel({
  title,
  note,
  hint,
  className,
  children,
}: {
  title?: string;
  /** Beside the heading: a count, or the date the data runs to. */
  note?: ReactNode;
  /** One line under the heading saying what the panel shows. */
  hint?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      className={cn(
        "flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-card p-4 text-card-foreground shadow-sm",
        className
      )}
    >
      {title ? (
        <div>
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              {title}
            </h2>
            {note ? (
              <span className="text-xs tabular-nums text-muted-foreground">{note}</span>
            ) : null}
          </div>
          {hint ? <p className="pt-0.5 text-xs text-muted-foreground/70">{hint}</p> : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}
