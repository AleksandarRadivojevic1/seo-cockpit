"use client";

import { useActionState } from "react";

import { Button } from "./ui/button";
import { removeDemoAction, uploadDemoAction, type LeadFormState } from "../app/leads/actions";
import type { LeadDemoFile } from "../lib/leads";

const INITIAL: LeadFormState = { errors: {}, ok: false };

/** The generated demo for a lead: an uploaded file (admin download only). */
export default function LeadDemoPanel({ id, file }: { id: string; file: LeadDemoFile | null }) {
  const [state, formAction, pending] = useActionState(uploadDemoAction, INITIAL);

  return (
    <section className="rounded-xl border border-border bg-card p-4 text-card-foreground shadow-sm">
      <h2 className="pb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Demo file</h2>
      {file ? (
        <div className="mb-3 flex flex-wrap items-center gap-3 text-sm">
          <a href={`/leads/${id}/demo`} className="text-primary underline-offset-4 hover:underline">
            {file.name}
          </a>
          <span className="text-xs text-muted-foreground tabular-nums">
            {Math.max(1, Math.round(file.size / 1024))} KB · {file.uploadedAt.slice(0, 10)}
          </span>
          <form action={removeDemoAction}>
            <input type="hidden" name="id" value={id} />
            <button type="submit"
              className="text-xs text-muted-foreground underline underline-offset-4 hover:text-destructive">
              Remove
            </button>
          </form>
        </div>
      ) : (
        <p className="mb-3 text-sm text-muted-foreground">No demo file attached.</p>
      )}
      <form action={formAction} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="id" value={id} />
        <input type="file" name="demo" accept=".html,.htm,.zip,.pdf" aria-label="Demo file" className="text-xs" />
        <Button type="submit" variant="outline" size="sm" disabled={pending}>
          {pending ? "Uploading…" : file ? "Replace" : "Attach"}
        </Button>
      </form>
      <p className="mt-2 text-xs text-muted-foreground">
        .html, .zip or .pdf, up to 10 MB. Kept on the server and only downloadable here; to show it to the
        lead, host it and put its link in “Demo site link”.
      </p>
      {state.errors.form ? <p role="alert" className="mt-1 text-xs text-destructive">{state.errors.form}</p> : null}
    </section>
  );
}
