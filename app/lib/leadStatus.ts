/** Lead statuses and their labels. No Node imports: client components use this. */
export const LEAD_STATUSES = ["new", "contacted", "demo_requested", "demo_sent", "won", "lost"] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const STATUS_LABEL: Record<LeadStatus, string> = {
  new: "New",
  contacted: "Contacted",
  demo_requested: "Demo requested",
  demo_sent: "Demo sent",
  won: "Won",
  lost: "Lost",
};

export const CLOSED_STATUSES: readonly LeadStatus[] = ["won", "lost"];
