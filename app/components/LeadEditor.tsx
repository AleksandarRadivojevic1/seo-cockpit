"use client";

import { useActionState, useState } from "react";

import { Button } from "./ui/button";
import { Field, SOURCE_SUGGESTIONS, inputClass } from "./LeadFormParts";
import { updateLeadAction, type LeadFormState } from "../app/leads/actions";
import { defaultMessage, normalizePhone, whatsappLink } from "../lib/leadMessage";
import { LEAD_STATUSES, STATUS_LABEL } from "../lib/leadStatus";
import type { Lead } from "../lib/leads";

const INITIAL: LeadFormState = { errors: {}, ok: false };

/**
 * One form for the whole lead: details, status, follow-up, demo link, notes
 * and the Serbian message draft. The draft follows the lead's name, business
 * and source until it is edited by hand; the WhatsApp link is rebuilt as you
 * type. The link only opens WhatsApp with the text filled in: you press Send.
 */
export default function LeadEditor({ lead, sender }: { lead: Lead; sender: string }) {
  const [state, formAction, pending] = useActionState(updateLeadAction, INITIAL);
  const [business, setBusiness] = useState(lead.business);
  const [contactName, setContactName] = useState(lead.contactName);
  const [source, setSource] = useState(lead.source);
  const [phone, setPhone] = useState(lead.phone);
  const [edited, setEdited] = useState<string | null>(lead.messageDraft);
  const [note, setNote] = useState<string | null>(null);

  const template = defaultMessage({ business, contactName, source, sender });
  const text = edited ?? template;
  const link = whatsappLink(phone, text);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setNote("Copied.");
    } catch {
      setNote("Select the text and press Ctrl+C.");
    }
  }

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <input type="hidden" name="id" value={lead.id} />
      {/* Empty means "follow the template"; only a hand-edited draft is stored. */}
      <input type="hidden" name="messageDraft" value={edited ?? ""} />

      <section className="grid gap-3 rounded-xl border border-border bg-card p-4 text-card-foreground shadow-sm sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Business" error={state.errors.business}>
          <input name="business" required maxLength={120} value={business}
            onChange={(e) => setBusiness(e.target.value)} className={inputClass} />
        </Field>
        <Field label="Contact name" error={state.errors.contactName}>
          <input name="contactName" maxLength={80} value={contactName}
            onChange={(e) => setContactName(e.target.value)} className={inputClass} />
        </Field>
        <Field label="Phone (WhatsApp)" error={state.errors.phone}>
          <input name="phone" value={phone} onChange={(e) => setPhone(e.target.value)} className={inputClass} />
        </Field>
        <Field label="Source" error={state.errors.source}>
          <input name="source" list="lead-sources" value={source}
            onChange={(e) => setSource(e.target.value)} className={inputClass} />
        </Field>
        <Field label="Niche" error={state.errors.niche}>
          <input name="niche" defaultValue={lead.niche} className={inputClass} />
        </Field>
        <Field label="Status" error={state.errors.status}>
          <select name="status" defaultValue={lead.status} className={inputClass}>
            {LEAD_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Follow-up date" error={state.errors.followUpDate}>
          <input name="followUpDate" type="date" defaultValue={lead.followUpDate ?? ""} className={inputClass} />
        </Field>
        <Field label="Demo site link" error={state.errors.demoUrl}>
          <input name="demoUrl" type="url" defaultValue={lead.demoUrl} placeholder="https://…" className={inputClass} />
        </Field>
        <datalist id="lead-sources">
          {SOURCE_SUGGESTIONS.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
        <div className="sm:col-span-2 lg:col-span-3">
          <Field label="Notes" error={state.errors.notes}>
            <textarea name="notes" rows={3} defaultValue={lead.notes}
              className={`${inputClass} h-auto py-1.5`} />
          </Field>
        </div>
      </section>

      <section className="rounded-xl border border-border bg-card p-4 text-card-foreground shadow-sm">
        <h2 className="pb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          Message draft (Serbian)
        </h2>
        <textarea
          aria-label="Message draft"
          rows={9}
          value={text}
          onChange={(e) => setEdited(e.target.value)}
          className={`${inputClass} h-auto py-1.5`}
        />
        {state.errors.messageDraft ? (
          <p role="alert" className="mt-1 text-xs text-destructive">{state.errors.messageDraft}</p>
        ) : null}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {link ? (
            <a
              href={link}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-7 items-center rounded-lg bg-primary px-2.5 text-[0.8rem] font-medium text-primary-foreground hover:bg-primary/80"
            >
              Open in WhatsApp
            </a>
          ) : (
            <span className="text-xs text-muted-foreground">
              {phone.trim() && !normalizePhone(phone)
                ? "Fix the phone number to get a WhatsApp link."
                : "Add a phone number to get a WhatsApp link."}
            </span>
          )}
          <Button type="button" variant="outline" size="sm" onClick={copy}>Copy text</Button>
          <Button type="button" variant="ghost" size="sm" disabled={edited === null}
            onClick={() => setEdited(null)}>
            Reset to template
          </Button>
          {note ? <span className="text-xs text-muted-foreground">{note}</span> : null}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          This opens WhatsApp with the text filled in. Nothing is sent until you press Send there. Afterwards,
          press “I sent it” above to log it.
        </p>
      </section>

      <div className="flex items-center gap-3">
        <Button type="submit" size="sm" disabled={pending}>{pending ? "Saving…" : "Save lead"}</Button>
        {state.errors.form ? <p role="alert" className="text-xs text-destructive">{state.errors.form}</p> : null}
        {state.ok ? <p className="text-xs text-muted-foreground">Saved.</p> : null}
      </div>
    </form>
  );
}
