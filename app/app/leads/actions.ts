"use server";

import { revalidatePath } from "next/cache";

import { assertAdminRequest } from "../../lib/adminGuard";
import {
  MAX_DEMO_BYTES,
  removeDemoFile,
  safeDemoName,
  saveDemoFile,
} from "../../lib/leadDemos";
import {
  MAX_IMPORT_BYTES,
  checkMapping,
  parseCsv,
  planImport,
  type SkippedRow,
} from "../../lib/leadImport";
import {
  LEAD_ID_PATTERN,
  createLead,
  createLeads,
  loadLeads,
  markContacted,
  updateLead,
  validateLeadInput,
  type LeadErrors,
  type LeadInput,
} from "../../lib/leads";

export interface LeadFormState {
  errors: LeadErrors;
  ok: boolean;
}

export interface LeadImportState {
  ok: boolean;
  error: string | null;
  imported: number;
  skipped: SkippedRow[];
}

function leadsPath(): string {
  const p = process.env.SEO_LEADS_PATH;
  if (!p) throw new Error("SEO_LEADS_PATH is not set");
  return p;
}

function field(formData: FormData, name: string): string {
  return String(formData.get(name) ?? "");
}

function readInput(formData: FormData): LeadInput {
  return {
    business: field(formData, "business"),
    contactName: field(formData, "contactName"),
    phone: field(formData, "phone"),
    source: field(formData, "source"),
    niche: field(formData, "niche"),
    status: field(formData, "status") || "new",
    followUpDate: field(formData, "followUpDate"),
    demoUrl: field(formData, "demoUrl"),
    notes: field(formData, "notes"),
    messageDraft: field(formData, "messageDraft"),
  };
}

/** Adds a lead. Nothing is sent to anyone. */
export async function addLeadAction(_prev: LeadFormState, formData: FormData): Promise<LeadFormState> {
  await assertAdminRequest();
  const { lead, errors } = validateLeadInput(readInput(formData));
  if (!lead) return { errors, ok: false };
  try {
    createLead(leadsPath(), lead);
  } catch (e) {
    return { errors: { form: (e as Error).message }, ok: false };
  }
  revalidatePath("/leads");
  return { errors: {}, ok: true };
}

/** Saves every editable field of a lead, including status and the message draft. */
export async function updateLeadAction(_prev: LeadFormState, formData: FormData): Promise<LeadFormState> {
  await assertAdminRequest();
  const id = field(formData, "id");
  const { lead, errors } = validateLeadInput(readInput(formData));
  if (!lead) return { errors, ok: false };
  try {
    const saved = updateLead(leadsPath(), id, (current) => ({ ...current, ...lead }));
    if (!saved) return { errors: { form: "Unknown lead." }, ok: false };
  } catch (e) {
    return { errors: { form: (e as Error).message }, ok: false };
  }
  revalidatePath("/leads");
  revalidatePath(`/leads/${id}`);
  return { errors: {}, ok: true };
}

/**
 * "I sent it": records, on the operator's say-so, that they sent the message
 * by hand from their own WhatsApp. It does not send anything.
 */
export async function markContactedAction(formData: FormData): Promise<void> {
  await assertAdminRequest();
  const id = field(formData, "id");
  updateLead(leadsPath(), id, (lead) => markContacted(lead, new Date()));
  revalidatePath("/leads");
  revalidatePath(`/leads/${id}`);
}

/** Attaches a generated demo (an HTML page, a zip or a PDF) to a lead. */
export async function uploadDemoAction(_prev: LeadFormState, formData: FormData): Promise<LeadFormState> {
  await assertAdminRequest();
  const id = field(formData, "id");
  const file = formData.get("demo");
  if (!LEAD_ID_PATTERN.test(id)) return { errors: { form: "Unknown lead." }, ok: false };
  if (!(file instanceof File) || file.size === 0) return { errors: { form: "Choose a file first." }, ok: false };
  if (file.size > MAX_DEMO_BYTES) return { errors: { form: "That file is over 10 MB." }, ok: false };
  const name = safeDemoName(file.name);
  if (!name) return { errors: { form: "Upload an .html, .zip or .pdf file." }, ok: false };

  const path = leadsPath();
  try {
    const bytes = Buffer.from(await file.arrayBuffer());
    const saved = updateLead(path, id, (lead) => {
      saveDemoFile(path, id, name, bytes);
      return { ...lead, demoFile: { name, size: bytes.length, uploadedAt: new Date().toISOString() } };
    });
    if (!saved) return { errors: { form: "Unknown lead." }, ok: false };
  } catch (e) {
    return { errors: { form: (e as Error).message }, ok: false };
  }
  revalidatePath(`/leads/${id}`);
  return { errors: {}, ok: true };
}

export async function removeDemoAction(formData: FormData): Promise<void> {
  await assertAdminRequest();
  const id = field(formData, "id");
  const path = leadsPath();
  updateLead(path, id, (lead) => ({ ...lead, demoFile: null }));
  removeDemoFile(path, id);
  revalidatePath(`/leads/${id}`);
}

/**
 * Imports a CSV lead list. The browser previews it, but this re-parses the same
 * text and re-validates every row against the file as it is now, so a tampered
 * or stale request can only ever add valid, non-duplicate leads. One atomic
 * write; nothing is sent to anyone.
 */
export async function importLeadsAction(_prev: LeadImportState, formData: FormData): Promise<LeadImportState> {
  await assertAdminRequest();
  const fail = (error: string): LeadImportState => ({ ok: false, error, imported: 0, skipped: [] });

  const text = field(formData, "csv");
  if (!text.trim()) return fail("Choose a CSV file first.");
  if (Buffer.byteLength(text, "utf-8") > MAX_IMPORT_BYTES) return fail("That file is over 2 MB.");

  const csv = parseCsv(text);
  let mapping;
  try {
    mapping = checkMapping(JSON.parse(field(formData, "mapping")), csv.headers.length);
  } catch {
    mapping = null;
  }
  if (!mapping) return fail("The column choices were not valid. Reload the file and try again.");

  const source = field(formData, "source").trim();
  const path = leadsPath();
  const file = loadLeads(path);
  if (file.state === "malformed") return fail("leads.json can't be read, so nothing was imported. Fix or restore it first.");

  const plan = planImport(csv, mapping, file.state === "ok" ? file.leads : [], {
    source,
    allowNoPhone: field(formData, "allowNoPhone") === "on",
  });
  if (plan.error) return fail(plan.error);
  if (plan.toImport.length === 0) {
    return { ok: false, error: "Nothing to import: every row was skipped.", imported: 0, skipped: plan.skipped };
  }
  try {
    createLeads(path, plan.toImport);
  } catch (e) {
    return fail((e as Error).message);
  }
  revalidatePath("/leads");
  return { ok: true, error: null, imported: plan.toImport.length, skipped: plan.skipped };
}
