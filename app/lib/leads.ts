import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { normalizePhone } from "./leadMessage";

/**
 * Outreach leads, stored in config/leads.json (the dashboard's writable
 * mount), never in seo.db: the collector stays the only writer of the
 * database. Same shape of module as shareLinks.ts / userSites.ts: a missing,
 * readable or malformed file are three different answers, and writes are
 * atomic with a `.bak` of the previous file.
 *
 * Nothing here contacts anyone. A lead is a record; the message is a draft
 * the operator sends by hand.
 */
export { CLOSED_STATUSES, LEAD_STATUSES, STATUS_LABEL, type LeadStatus } from "./leadStatus";
import { LEAD_STATUSES, type LeadStatus } from "./leadStatus";

export interface LeadDemoFile {
  name: string;
  size: number;
  uploadedAt: string;
}

export interface Lead {
  id: string;
  business: string;
  contactName: string;
  phone: string;
  source: string;
  niche: string;
  status: LeadStatus;
  /** YYYY-MM-DD, or null. */
  followUpDate: string | null;
  demoUrl: string;
  demoFile: LeadDemoFile | null;
  /** The operator's edited message; null means "use the default template". */
  messageDraft: string | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
  /** When the operator recorded sending the first message by hand. */
  contactedAt: string | null;
}

interface DiskLead {
  id: string;
  business: string;
  contact_name: string;
  phone: string;
  source: string;
  niche: string;
  status: LeadStatus;
  follow_up_date: string | null;
  demo_url: string;
  demo_file: { name: string; size: number; uploaded_at: string } | null;
  message_draft: string | null;
  notes: string;
  created_at: string;
  updated_at: string;
  contacted_at: string | null;
}

export type LeadsFile =
  | { state: "missing" }
  | { state: "ok"; leads: Lead[] }
  | { state: "malformed"; error: string };

export const LEAD_ID_PATTERN = /^ld_[0-9a-f]{8}$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const str = (v: unknown): v is string => typeof v === "string";
const strOrNull = (v: unknown): v is string | null => v === null || typeof v === "string";

function isDiskLead(value: unknown): value is DiskLead {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  const f = v.demo_file as Record<string, unknown> | null;
  return (
    str(v.id) && LEAD_ID_PATTERN.test(v.id) &&
    str(v.business) && str(v.contact_name) && str(v.phone) && str(v.source) && str(v.niche) &&
    str(v.status) && (LEAD_STATUSES as readonly string[]).includes(v.status) &&
    strOrNull(v.follow_up_date) && str(v.demo_url) &&
    (f === null || (typeof f === "object" && str(f.name) && typeof f.size === "number" && str(f.uploaded_at))) &&
    strOrNull(v.message_draft) && str(v.notes) &&
    str(v.created_at) && str(v.updated_at) && strOrNull(v.contacted_at)
  );
}

function fromDisk(d: DiskLead): Lead {
  return {
    id: d.id,
    business: d.business,
    contactName: d.contact_name,
    phone: d.phone,
    source: d.source,
    niche: d.niche,
    status: d.status,
    followUpDate: d.follow_up_date,
    demoUrl: d.demo_url,
    demoFile: d.demo_file && { name: d.demo_file.name, size: d.demo_file.size, uploadedAt: d.demo_file.uploaded_at },
    messageDraft: d.message_draft,
    notes: d.notes,
    createdAt: d.created_at,
    updatedAt: d.updated_at,
    contactedAt: d.contacted_at,
  };
}

function toDisk(l: Lead): DiskLead {
  return {
    id: l.id,
    business: l.business,
    contact_name: l.contactName,
    phone: l.phone,
    source: l.source,
    niche: l.niche,
    status: l.status,
    follow_up_date: l.followUpDate,
    demo_url: l.demoUrl,
    demo_file: l.demoFile && { name: l.demoFile.name, size: l.demoFile.size, uploaded_at: l.demoFile.uploadedAt },
    message_draft: l.messageDraft,
    notes: l.notes,
    created_at: l.createdAt,
    updated_at: l.updatedAt,
    contacted_at: l.contactedAt,
  };
}

export function loadLeads(filePath: string | undefined): LeadsFile {
  if (!filePath) return { state: "missing" };
  let text: string;
  try {
    text = fs.readFileSync(filePath, "utf-8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return { state: "missing" };
    return { state: "malformed", error: `could not be read: ${(e as Error).message}` };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    return { state: "malformed", error: `invalid JSON: ${(e as Error).message}` };
  }
  if (!Array.isArray(raw)) return { state: "malformed", error: "expected a JSON array of leads" };
  const bad = raw.findIndex((entry) => !isDiskLead(entry));
  if (bad !== -1) return { state: "malformed", error: `entry ${bad + 1} is not a valid lead` };
  return { state: "ok", leads: (raw as DiskLead[]).map(fromDisk) };
}

/** Atomic (temp file + rename), keeping the previous file as `<file>.bak`. */
export function writeLeadsAtomic(filePath: string, leads: Lead[]): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = path.join(dir, `.leads.${process.pid}.${Date.now()}.tmp`);
  fs.writeFileSync(tmpPath, JSON.stringify(leads.map(toDisk), null, 2), "utf-8");
  try {
    fs.copyFileSync(filePath, `${filePath}.bak`);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") {
      fs.rmSync(tmpPath, { force: true });
      throw e;
    }
  }
  fs.renameSync(tmpPath, filePath);
}

export function leadsFileError(filePath: string, error: string): string {
  return (
    `${filePath} could not be parsed (${error}). Leads can't be added or changed ` +
    `until it is fixed by hand, or restored from ${path.basename(filePath)}.bak.`
  );
}

/** The fields an operator edits. Everything else is set by the system. */
export interface LeadInput {
  business: string;
  contactName: string;
  phone: string;
  source: string;
  niche: string;
  status: string;
  followUpDate: string;
  demoUrl: string;
  notes: string;
  /** Empty means "use the default template". */
  messageDraft: string;
}

export type LeadErrors = Partial<Record<keyof LeadInput | "form", string>>;

export function isValidDate(s: string): boolean {
  if (!DATE_PATTERN.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function isHttpUrl(s: string): boolean {
  try {
    const u = new URL(s);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

export type ValidLead = Omit<Lead, "id" | "demoFile" | "createdAt" | "updatedAt" | "contactedAt">;

export function validateLeadInput(input: LeadInput): { lead: ValidLead | null; errors: LeadErrors } {
  const errors: LeadErrors = {};
  const business = input.business.trim();
  const phone = input.phone.trim();
  const followUpDate = input.followUpDate.trim();
  const demoUrl = input.demoUrl.trim();
  const draft = input.messageDraft.trim();

  if (!business) errors.business = "Business name is required.";
  else if (business.length > 120) errors.business = "Keep the business name under 120 characters.";
  if (input.contactName.trim().length > 80) errors.contactName = "Keep the contact name under 80 characters.";
  if (phone && normalizePhone(phone) === null) {
    errors.phone = "Not a usable phone number. Use e.g. 064 123 4567 or +381 64 123 4567.";
  }
  if (input.source.trim().length > 60) errors.source = "Keep the source under 60 characters.";
  if (input.niche.trim().length > 80) errors.niche = "Keep the niche under 80 characters.";
  if (!(LEAD_STATUSES as readonly string[]).includes(input.status)) errors.status = "Unknown status.";
  if (followUpDate && !isValidDate(followUpDate)) errors.followUpDate = "Use a real date, YYYY-MM-DD.";
  if (demoUrl && (!isHttpUrl(demoUrl) || demoUrl.length > 500)) {
    errors.demoUrl = "Use a full http(s) link, under 500 characters.";
  }
  if (input.notes.length > 4000) errors.notes = "Keep notes under 4000 characters.";
  if (draft.length > 2000) errors.messageDraft = "Keep the message under 2000 characters.";

  if (Object.keys(errors).length > 0) return { lead: null, errors };
  return {
    lead: {
      business,
      contactName: input.contactName.trim(),
      phone,
      source: input.source.trim(),
      niche: input.niche.trim(),
      status: input.status as LeadStatus,
      followUpDate: followUpDate || null,
      demoUrl,
      messageDraft: draft || null,
      notes: input.notes.trim(),
    },
    errors,
  };
}

function loadForWrite(filePath: string): Lead[] {
  const file = loadLeads(filePath);
  if (file.state === "malformed") throw new Error(leadsFileError(filePath, file.error));
  return file.state === "ok" ? file.leads : [];
}

export function createLead(filePath: string, lead: ValidLead, now: Date = new Date()): Lead {
  const leads = loadForWrite(filePath);
  const created: Lead = {
    ...lead,
    id: `ld_${randomBytes(4).toString("hex")}`,
    demoFile: null,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    contactedAt: null,
  };
  writeLeadsAtomic(filePath, [...leads, created]);
  return created;
}

/** Applies `change` to one lead. Null when there is no such lead. */
export function updateLead(
  filePath: string,
  id: string,
  change: (lead: Lead) => Lead,
  now: Date = new Date(),
): Lead | null {
  const leads = loadForWrite(filePath);
  let updated: Lead | null = null;
  const next = leads.map((lead) => {
    if (lead.id !== id) return lead;
    updated = { ...change(lead), id: lead.id, updatedAt: now.toISOString() };
    return updated;
  });
  if (updated) writeLeadsAtomic(filePath, next);
  return updated;
}

/**
 * Records that the operator sent the first message by hand. Only a `new` lead
 * moves to `contacted`; a lead further along keeps its status.
 */
export function markContacted(lead: Lead, now: Date): Lead {
  return {
    ...lead,
    contactedAt: now.toISOString(),
    status: lead.status === "new" ? "contacted" : lead.status,
  };
}
