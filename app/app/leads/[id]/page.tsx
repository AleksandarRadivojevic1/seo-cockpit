import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";

import LeadDemoPanel from "../../../components/LeadDemoPanel";
import LeadEditor from "../../../components/LeadEditor";
import { Button } from "../../../components/ui/button";
import { markContactedAction } from "../actions";
import { LEAD_ID_PATTERN, STATUS_LABEL, loadLeads } from "../../../lib/leads";

export default async function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  const file = loadLeads(process.env.SEO_LEADS_PATH);
  const lead = file.state === "ok" && LEAD_ID_PATTERN.test(id) ? file.leads.find((l) => l.id === id) : undefined;
  if (!lead) notFound();

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8">
      <header className="flex flex-col gap-1">
        <Link href="/leads" className="text-xs text-muted-foreground hover:text-foreground">
          ← Back to leads
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-xl font-semibold text-zinc-900 dark:text-zinc-50">{lead.business}</h1>
          <form action={markContactedAction} className="flex items-center gap-3">
            <input type="hidden" name="id" value={lead.id} />
            <span className="text-xs text-muted-foreground">
              {STATUS_LABEL[lead.status]}
              {lead.contactedAt ? ` · message logged ${lead.contactedAt.slice(0, 10)}` : ""}
            </span>
            <Button type="submit" variant="outline" size="sm">I sent it</Button>
          </form>
        </div>
      </header>

      {/* key: "I sent it" can change the status, which the form holds
          uncontrolled, so it remounts then. Saves and demo uploads must not
          remount it, or they would discard unsaved edits. */}
      <LeadEditor key={lead.contactedAt ?? "not-logged"} lead={lead} sender={process.env.SEO_OUTREACH_SENDER ?? ""} />
      <LeadDemoPanel id={lead.id} file={lead.demoFile} />
    </div>
  );
}
