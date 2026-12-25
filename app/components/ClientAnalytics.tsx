import EmptyState from "./EmptyState";
import Ga4SessionsChart from "./Ga4SessionsChart";
import Kpi, { KpiGrid } from "./Kpi";
import Panel from "./Panel";
import RankedBars from "./RankedBars";
import type { ClientAnalytics as ClientAnalyticsData } from "../lib/clientAnalytics";

// Plain names for the key events the agency sets up. Anything else is shown
// with its underscores turned into spaces.
const EVENT_NAMES: Record<string, string> = {
  generate_lead: "Contact form sent",
  form_submit: "Form sent",
  whatsapp_click: "WhatsApp chat started",
  phone_click: "Phone number tapped",
  email_click: "Email link clicked",
  booking_complete: "Booking completed",
  purchase: "Purchase",
};

/** GA4's "(not set)" placeholder, in words a client understands. */
function plain(value: string): string {
  return value === "(not set)" ? "Unknown" : value;
}

export function eventLabel(name: string): string {
  if (EVENT_NAMES[name]) return EVENT_NAMES[name];
  const words = name.replace(/_/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function SimpleList({
  rows,
  emptyTitle,
}: {
  rows: { label: string; value: number }[];
  emptyTitle: string;
}) {
  if (rows.length === 0) return <EmptyState title={emptyTitle} />;
  return (
    <table className="w-full text-sm">
      <tbody>
        {rows.map((row) => (
          <tr key={row.label} className="border-t border-border/60 first:border-t-0">
            {/* w-full + max-w-0: the label takes every spare pixel and only
                truncates when the column is genuinely too narrow. */}
            <td className="w-full max-w-0 truncate py-1.5 pr-2" title={row.label}>
              {row.label}
            </td>
            <td className="py-1.5 text-right tabular-nums">{row.value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * The client's visitor analytics on their share link. Takes only the narrow
 * object `buildClientAnalytics` returns, never a database row or the site
 * config, so nothing beyond that object can reach the page.
 */
export default function ClientAnalytics({ data }: { data: ClientAnalyticsData }) {
  if (!data.dataThrough) {
    return (
      <Panel title="Website visitors">
        <EmptyState
          title="Not collected yet"
          description="Visitor numbers appear here after the first collection."
        />
      </Panel>
    );
  }

  return (
    <section className="flex flex-col gap-4">
      <Panel
        title="Website visitors"
        note={`Data through ${data.dataThrough}`}
        hint={`The week from ${data.weekStart} to ${data.weekEnd}, compared with the week before. Only visitors who accepted cookies are counted.`}
      >
        <KpiGrid>
          {data.kpis.map((kpi) => (
            <Kpi
              key={kpi.label}
              label={kpi.label === "Key events" ? "Enquiries and actions" : kpi.label}
              value={kpi.value ?? "—"}
            >
              {kpi.change}
            </Kpi>
          ))}
        </KpiGrid>
        <Ga4SessionsChart data={data.sessions} />
      </Panel>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Panel title="How visitors found you, 28 days">
          <RankedBars
            rows={data.channels.map((c) => ({ label: plain(c.name), value: c.sessions }))}
            valueLabel="Visits"
            emptyTitle="No visits in 28 days"
            labelWidth={120}
          />
        </Panel>
        <Panel title="First pages visited, 28 days">
          <RankedBars
            rows={data.landingPages.map((p) => ({ label: plain(p.path), value: p.sessions }))}
            valueLabel="Visits"
            emptyTitle="No visits in 28 days"
            labelWidth={120}
          />
        </Panel>
        <Panel title="Enquiries and actions, 28 days">
          <SimpleList
            rows={data.keyEvents.map((e) => ({ label: eventLabel(e.name), value: e.count }))}
            emptyTitle="None in 28 days"
          />
        </Panel>
      </div>
    </section>
  );
}
