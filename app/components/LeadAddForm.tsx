"use client";

import { useActionState, useEffect, useRef } from "react";

import { Button } from "./ui/button";
import { Field, SOURCE_SUGGESTIONS, inputClass } from "./LeadFormParts";
import { addLeadAction, type LeadFormState } from "../app/leads/actions";

const INITIAL: LeadFormState = { errors: {}, ok: false };

/** Adds a lead to the tracker. Saving a lead contacts nobody. */
export default function LeadAddForm() {
  const [state, formAction, pending] = useActionState(addLeadAction, INITIAL);
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.ok) form.current?.reset();
  }, [state]);

  return (
    <section className="rounded-xl border border-border bg-card p-4 text-card-foreground shadow-sm">
      <h2 className="pb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Add lead</h2>
      <form ref={form} action={formAction} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Business" error={state.errors.business}>
          <input name="business" required maxLength={120} autoComplete="off" className={inputClass} />
        </Field>
        <Field label="Contact name" error={state.errors.contactName}>
          <input name="contactName" maxLength={80} autoComplete="off" className={inputClass} />
        </Field>
        <Field label="Phone (WhatsApp)" error={state.errors.phone}>
          <input name="phone" placeholder="064 123 4567" autoComplete="off" className={inputClass} />
        </Field>
        <Field label="Source" error={state.errors.source}>
          <input name="source" list="lead-sources" defaultValue="Google Maps" className={inputClass} />
        </Field>
        <Field label="Niche" error={state.errors.niche}>
          <input name="niche" placeholder="e.g. frizerski salon" autoComplete="off" className={inputClass} />
        </Field>
        <Field label="Follow-up date" error={state.errors.followUpDate}>
          <input name="followUpDate" type="date" className={inputClass} />
        </Field>
        <datalist id="lead-sources">
          {SOURCE_SUGGESTIONS.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
        <div className="flex items-end gap-3 sm:col-span-2 lg:col-span-3">
          <Button type="submit" size="sm" disabled={pending}>
            {pending ? "Adding…" : "Add lead"}
          </Button>
          {state.errors.form ? (
            <p role="alert" className="text-xs text-destructive">
              {state.errors.form}
            </p>
          ) : null}
          {state.ok ? <p className="text-xs text-muted-foreground">Added.</p> : null}
        </div>
      </form>
    </section>
  );
}
