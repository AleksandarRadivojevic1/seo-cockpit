import { normalizePhone } from "./leadMessage";
import { LEAD_STATUSES, type LeadStatus } from "./leadStatus";
import type { Lead } from "./leads";

/**
 * Validation of what an operator types (or imports) for a lead. No Node
 * imports: the CSV import preview runs this in the browser, and the server
 * runs it again before anything is written.
 */
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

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
