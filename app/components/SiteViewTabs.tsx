import Link from "next/link";

import type { SiteView, SiteViewDef } from "../lib/siteViews";
import { cn } from "../lib/utils";

/**
 * Tabs between a site page's sections. Every link stays on `basePath`, so on
 * a client's share link they lead nowhere but that same share link.
 */
export default function SiteViewTabs({
  basePath,
  views,
  current,
}: {
  basePath: string;
  views: SiteViewDef[];
  current: SiteView;
}) {
  return (
    <nav
      aria-label="Site sections"
      className="flex gap-4 overflow-x-auto border-b border-border text-sm sm:gap-6"
    >
      {views.map((view) => (
        <Link
          key={view.id}
          href={view.id === "overview" ? basePath : `${basePath}?view=${view.id}`}
          aria-current={view.id === current ? "page" : undefined}
          // These pages read the database on every request, so a prefetch
          // fetches an empty shell: requests for nothing.
          prefetch={false}
          className={cn(
            "border-b-2 pb-2 whitespace-nowrap transition-colors",
            view.id === current
              ? "border-foreground font-medium text-foreground"
              : "border-transparent text-muted-foreground hover:text-foreground"
          )}
        >
          {view.label}
        </Link>
      ))}
    </nav>
  );
}
