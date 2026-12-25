import Link from "next/link";
import { connection } from "next/server";

import BackLink from "../../components/BackLink";
import LeadAddForm from "../../components/LeadAddForm";
import LeadImportForm from "../../components/LeadImportForm";
import UserSitesFileNotice from "../../components/UserSitesFileNotice";
import { buildLeadRows } from "../../lib/leadRows";
import { LEAD_STATUSES, STATUS_LABEL, leadsFileError, loadLeads, type LeadStatus } from "../../lib/leads";

const FOLLOW_UP_STYLE = {
  overdue: "text-destructive",
  today: "text-amber-700 dark:text-amber-400",
  upcoming: "",
} as const;

/**
 * The outreach pipeline: every lead, open ones first by follow-up date.
 * Nothing on this page, or behind it, contacts anyone.
 */
export default async function LeadsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; q?: string }>;
}) {
  await connection();
  const { status = "", q = "" } = await searchParams;
  const filePath = process.env.SEO_LEADS_PATH;
  const file = loadLeads(filePath);
  const today = new Date().toISOString().slice(0, 10);
  const statusFilter = status === "open" || (LEAD_STATUSES as readonly string[]).includes(status)
    ? (status as LeadStatus | "open")
    : "";
  const rows = file.state === "ok" ? buildLeadRows(file.leads, today, { status: statusFilter, q }) : [];
  const notice = file.state === "malformed" && filePath ? leadsFileError(filePath, file.error) : null;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8">
      <header className="flex flex-col gap-2">
        <BackLink href="/">Back to dashboard</BackLink>
        <h1 className="text-xl font-semibold text-foreground">Outreach leads</h1>
        <p className="text-sm text-muted-foreground">
          Track prospects from first contact to won or lost. Messages are drafts you open in WhatsApp and send
          yourself; nothing is sent from here.
        </p>
      </header>

      {!filePath ? (
        <p role="alert" className="rounded-lg border border-destructive/40 bg-card p-3 text-sm text-destructive">
          SEO_LEADS_PATH is not set, so leads can’t be saved.
        </p>
      ) : null}
      <UserSitesFileNotice message={notice} />

      <LeadAddForm />
      <LeadImportForm
        existing={file.state === "ok" ? file.leads.map((l) => ({ phone: l.phone, business: l.business })) : []}
      />

      <form className="flex flex-wrap items-center gap-2" method="get">
        <input name="q" defaultValue={q} placeholder="Search business, niche, phone…" aria-label="Search leads"
          className="h-8 w-64 rounded-lg border border-border bg-background px-2.5 text-sm" />
        <select name="status" defaultValue={statusFilter} aria-label="Status filter"
          className="h-8 rounded-lg border border-border bg-background px-2 text-sm">
          <option value="">All statuses</option>
          <option value="open">Open (not won/lost)</option>
          {LEAD_STATUSES.map((s) => (
            <option key={s} value={s}>{STATUS_LABEL[s]}</option>
          ))}
        </select>
        <button type="submit" className="text-sm text-primary underline-offset-4 hover:underline">Filter</button>
      </form>

      {notice ? null : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {file.state === "ok" && file.leads.length > 0 ? "No leads match." : "No leads yet."}
        </p>
      ) : (
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground uppercase">
            <tr>
              <th className="pr-3 pb-2 font-medium">Business</th>
              <th className="hidden pr-3 pb-2 font-medium sm:table-cell">Niche</th>
              <th className="hidden pr-3 pb-2 font-medium sm:table-cell">Source</th>
              <th className="pr-3 pb-2 font-medium">Status</th>
              <th className="pb-2 font-medium">Follow-up</th>
              <th className="hidden pb-2 pl-3 font-medium sm:table-cell">Demo</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ lead, followUp }) => (
              <tr key={lead.id} className="border-t border-border">
                <td className="py-2 pr-3">
                  <Link href={`/leads/${lead.id}`} className="font-medium text-primary underline-offset-4 hover:underline">
                    {lead.business}
                  </Link>
                  {lead.contactName ? <span className="text-muted-foreground"> · {lead.contactName}</span> : null}
                </td>
                <td className="hidden py-2 pr-3 sm:table-cell">{lead.niche || "—"}</td>
                <td className="hidden py-2 pr-3 sm:table-cell">{lead.source || "—"}</td>
                <td className="py-2 pr-3">{STATUS_LABEL[lead.status]}</td>
                <td className={`py-2 tabular-nums ${followUp ? FOLLOW_UP_STYLE[followUp] : ""}`}>
                  <span className="whitespace-nowrap">{lead.followUpDate ?? "—"}</span>
                  {followUp === "overdue" ? " (overdue)" : followUp === "today" ? " (today)" : ""}
                </td>
                <td className="hidden py-2 pl-3 sm:table-cell">
                  {lead.demoUrl || lead.demoFile ? "Attached" : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
