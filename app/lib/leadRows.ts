import { CLOSED_STATUSES, type LeadStatus } from "./leadStatus";
import type { Lead } from "./leads";

export type FollowUpState = "overdue" | "today" | "upcoming" | null;

export interface LeadRow {
  lead: Lead;
  followUp: FollowUpState;
}

export interface LeadFilter {
  status?: LeadStatus | "open" | "";
  q?: string;
}

function followUpState(lead: Lead, today: string): FollowUpState {
  if (!lead.followUpDate || CLOSED_STATUSES.includes(lead.status)) return null;
  if (lead.followUpDate < today) return "overdue";
  return lead.followUpDate === today ? "today" : "upcoming";
}

/**
 * The list page's rows. Open leads come first, ordered by follow-up date
 * (earliest first, no date last); won and lost sink to the bottom, newest
 * first. `today` is a YYYY-MM-DD string.
 */
export function buildLeadRows(leads: Lead[], today: string, filter: LeadFilter = {}): LeadRow[] {
  const q = (filter.q ?? "").trim().toLowerCase();
  return leads
    .filter((l) => {
      if (filter.status === "open") return !CLOSED_STATUSES.includes(l.status);
      if (filter.status) return l.status === filter.status;
      return true;
    })
    .filter(
      (l) =>
        !q ||
        [l.business, l.contactName, l.niche, l.source, l.phone].some((v) => v.toLowerCase().includes(q)),
    )
    .map((lead) => ({ lead, followUp: followUpState(lead, today) }))
    .sort((a, b) => {
      const aClosed = CLOSED_STATUSES.includes(a.lead.status);
      const bClosed = CLOSED_STATUSES.includes(b.lead.status);
      if (aClosed !== bClosed) return aClosed ? 1 : -1;
      if (aClosed) return b.lead.updatedAt.localeCompare(a.lead.updatedAt);
      const af = a.lead.followUpDate ?? "9999-99-99";
      const bf = b.lead.followUpDate ?? "9999-99-99";
      return af.localeCompare(bf) || b.lead.createdAt.localeCompare(a.lead.createdAt);
    });
}
