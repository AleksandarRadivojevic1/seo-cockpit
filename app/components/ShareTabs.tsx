import { cn } from "../lib/utils";

// The report is always light paper; the live view follows the viewer's theme.
const TAB = {
  report: {
    current: "bg-neutral-900 text-white",
    other: "text-neutral-600 hover:bg-neutral-100",
  },
  live: {
    current: "bg-foreground text-background",
    other: "text-muted-foreground hover:bg-muted hover:text-foreground",
  },
} as const;

/** The client's only navigation: their report and their live data. */
export default function ShareTabs({ token, current }: { token: string; current: "report" | "live" }) {
  const tabs = [
    { key: "report", label: "Report", href: `/share/${token}` },
    { key: "live", label: "Live data", href: `/share/${token}/live` },
  ] as const;
  return (
    <nav aria-label="Client view" className="flex items-center gap-1 text-sm">
      {tabs.map((tab) => (
        <a
          key={tab.key}
          href={tab.href}
          aria-current={tab.key === current ? "page" : undefined}
          className={cn(
            "rounded-md px-3 py-1",
            tab.key === current ? TAB[current].current : TAB[current].other
          )}
        >
          {tab.label}
        </a>
      ))}
    </nav>
  );
}
