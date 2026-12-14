"use client";

import { useActionState, useMemo, useRef, useState } from "react";

import { Button } from "./ui/button";
import { SOURCE_SUGGESTIONS, inputClass } from "./LeadFormParts";
import { importLeadsAction, type LeadImportState } from "../app/leads/actions";
import {
  IMPORT_FIELDS,
  IMPORT_FIELD_LABEL,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_ROWS,
  detectMapping,
  parseCsv,
  planImport,
  type ColumnMapping,
  type ExistingLead,
  type ParsedCsv,
} from "../lib/leadImport";

const INITIAL: LeadImportState = { ok: false, error: null, imported: 0, skipped: [] };
const PREVIEW_ROWS = 5;
const SKIPPED_SHOWN = 8;

interface Loaded {
  name: string;
  text: string;
  csv: ParsedCsv;
}

/**
 * Imports a CSV lead list (a Google Maps scraper export or your own sheet).
 * The file is read and previewed in the browser; nothing is saved until you
 * press Import, and the server checks every row again. Imported leads are
 * "new"; nobody is contacted.
 */
export default function LeadImportForm({ existing }: { existing: ExistingLead[] }) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping | null>(null);
  const [source, setSource] = useState("Google Maps");
  const [allowNoPhone, setAllowNoPhone] = useState(false);
  const [readError, setReadError] = useState<string | null>(null);

  const [state, formAction, pending] = useActionState(async (prev: LeadImportState, formData: FormData) => {
    const result = await importLeadsAction(prev, formData);
    if (result.ok) {
      setLoaded(null);
      setMapping(null);
      if (fileInput.current) fileInput.current.value = "";
    }
    return result;
  }, INITIAL);

  async function onFile(file: File | undefined) {
    setReadError(null);
    setLoaded(null);
    setMapping(null);
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) {
      setReadError("That file is over 2 MB.");
      return;
    }
    const text = await file.text();
    const csv = parseCsv(text);
    if (csv.headers.length === 0) {
      setReadError("That file has no rows.");
      return;
    }
    setLoaded({ name: file.name, text, csv });
    setMapping(detectMapping(csv.headers));
  }

  const plan = useMemo(
    () => (loaded && mapping ? planImport(loaded.csv, mapping, existing, { source: source.trim(), allowNoPhone }) : null),
    [loaded, mapping, existing, source, allowNoPhone],
  );
  const garbled = loaded?.text.includes("�") ?? false;

  return (
    <details className="rounded-xl border border-border bg-card p-4 text-card-foreground shadow-sm">
      <summary className="cursor-pointer text-xs font-semibold tracking-wide text-muted-foreground uppercase">
        Import leads from CSV
      </summary>
      <form action={formAction} className="mt-3 flex flex-col gap-3">
        <p className="text-xs text-muted-foreground">
          Upload a CSV (comma, semicolon or tab separated, up to 2 MB and {MAX_IMPORT_ROWS} rows). Name, phone and category
          columns are picked up automatically; check them below. Rows whose phone number is already a lead are
          skipped. Nothing is saved until you press Import, and nobody is contacted.
        </p>
        <input
          ref={fileInput}
          type="file"
          accept=".csv,text/csv,.txt,.tsv"
          aria-label="CSV file"
          onChange={(e) => void onFile(e.target.files?.[0])}
          className="text-sm"
        />
        {readError ? (
          <p role="alert" className="text-xs text-destructive">
            {readError}
          </p>
        ) : null}
        {garbled ? (
          <p role="alert" className="text-xs text-destructive">
            This file isn’t UTF-8, so č, š, ž and similar letters will come out wrong. Save it again as “CSV UTF-8”
            from Excel or Sheets.
          </p>
        ) : null}

        {loaded && mapping ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {IMPORT_FIELDS.map((f) => (
                <label key={f} className="flex flex-col gap-1 text-xs text-muted-foreground">
                  {IMPORT_FIELD_LABEL[f]}
                  <select
                    value={mapping[f] ?? ""}
                    onChange={(e) => setMapping({ ...mapping, [f]: e.target.value === "" ? null : Number(e.target.value) })}
                    className={inputClass}
                  >
                    <option value="">— not in this file —</option>
                    {loaded.csv.headers.map((h, i) => (
                      <option key={i} value={i}>
                        {h || `Column ${i + 1}`}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                Source for every imported lead
                <input
                  list="lead-sources-import"
                  value={source}
                  maxLength={60}
                  onChange={(e) => setSource(e.target.value)}
                  className={inputClass}
                />
                <datalist id="lead-sources-import">
                  {SOURCE_SUGGESTIONS.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
              </label>
            </div>
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                name="allowNoPhone"
                checked={allowNoPhone}
                onChange={(e) => setAllowNoPhone(e.target.checked)}
              />
              Also import rows without a usable phone (they can’t be messaged until you add one)
            </label>

            {plan?.error ? (
              <p role="alert" className="text-xs text-destructive">
                {plan.error}
              </p>
            ) : plan ? (
              <div className="flex flex-col gap-2 text-sm">
                <p>
                  <strong>{plan.toImport.length}</strong> to import, <strong>{plan.skipped.length}</strong> skipped, of{" "}
                  {plan.total} rows in {loaded.name}.
                </p>
                {plan.toImport.length > 0 ? (
                  <table className="w-full text-xs">
                    <thead className="text-left text-muted-foreground uppercase">
                      <tr>
                        <th className="pb-1 font-medium">Business</th>
                        <th className="pb-1 font-medium">Phone</th>
                        <th className="pb-1 font-medium">Niche</th>
                      </tr>
                    </thead>
                    <tbody>
                      {plan.toImport.slice(0, PREVIEW_ROWS).map((l, i) => (
                        <tr key={i} className="border-t border-border">
                          <td className="py-1">{l.business}</td>
                          <td className="py-1 tabular-nums">{l.phone || "—"}</td>
                          <td className="py-1">{l.niche || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
                {plan.skipped.length > 0 ? (
                  <details className="text-xs text-muted-foreground">
                    <summary className="cursor-pointer">Why rows are skipped</summary>
                    <ul className="mt-1 list-disc pl-5">
                      {plan.skipped.slice(0, SKIPPED_SHOWN).map((s) => (
                        <li key={s.row}>
                          Row {s.row}
                          {s.business ? ` (${s.business})` : ""}: {s.reason}
                        </li>
                      ))}
                      {plan.skipped.length > SKIPPED_SHOWN ? <li>…and {plan.skipped.length - SKIPPED_SHOWN} more</li> : null}
                    </ul>
                  </details>
                ) : null}
              </div>
            ) : null}

            <input type="hidden" name="csv" value={loaded.text} />
            <input type="hidden" name="mapping" value={JSON.stringify(mapping)} />
            <input type="hidden" name="source" value={source} />
            <div className="flex items-center gap-3">
              <Button type="submit" size="sm" disabled={pending || !plan || plan.error !== null || plan.toImport.length === 0}>
                {pending ? "Importing…" : plan && !plan.error ? `Import ${plan.toImport.length} leads` : "Import"}
              </Button>
            </div>
          </>
        ) : null}

        {state.error ? (
          <p role="alert" className="text-xs text-destructive">
            {state.error}
          </p>
        ) : null}
        {state.ok ? (
          <p className="text-xs text-muted-foreground">
            Imported {state.imported} leads{state.skipped.length > 0 ? `; skipped ${state.skipped.length}` : ""}.
          </p>
        ) : null}
      </form>
    </details>
  );
}
