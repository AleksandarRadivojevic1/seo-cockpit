/**
 * What a panel says when it has nothing to show: one quiet line, so an empty
 * panel takes less room than a full one. Has no page-specific copy baked in;
 * callers say which kind of nothing it is ("not collected" and "measured
 * zero" must never read the same).
 */
export default function EmptyState({
  title,
  description,
}: {
  title: string;
  description?: string;
}) {
  return (
    <div className="flex flex-col gap-0.5">
      <p className="text-sm text-muted-foreground">{title}</p>
      {description ? <p className="text-xs text-muted-foreground/70">{description}</p> : null}
    </div>
  );
}
