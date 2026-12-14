import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { buildLeadRows } from "../lib/leadRows";
import {
  createLead,
  loadLeads,
  markContacted,
  updateLead,
  validateLeadInput,
  type LeadInput,
} from "../lib/leads";

let dir: string | undefined;
const file = () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "leads-"));
  return path.join(dir, "leads.json");
};
afterEach(() => {
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

const INPUT: LeadInput = {
  business: "Salon Lepota", contactName: "Marija", phone: "064 123 4567", source: "Google Maps",
  niche: "frizerski salon", status: "new", followUpDate: "", demoUrl: "", notes: "", messageDraft: "",
};
const valid = (over: Partial<LeadInput> = {}) => {
  const { lead, errors } = validateLeadInput({ ...INPUT, ...over });
  expect(errors).toEqual({});
  return lead!;
};

describe("validateLeadInput", () => {
  it("accepts a normal lead and normalises empties to null", () => {
    expect(valid()).toMatchObject({ followUpDate: null, messageDraft: null, status: "new" });
  });

  it.each([
    [{ business: " " }, "business"],
    [{ phone: "abc" }, "phone"],
    [{ status: "hot" }, "status"],
    [{ followUpDate: "2026-02-30" }, "followUpDate"],
    [{ demoUrl: "javascript:alert(1)" }, "demoUrl"],
    [{ demoUrl: "example.com" }, "demoUrl"],
    [{ messageDraft: "x".repeat(2001) }, "messageDraft"],
  ] as const)("rejects %j", (over, key) => {
    const { lead, errors } = validateLeadInput({ ...INPUT, ...over });
    expect(lead).toBeNull();
    expect(errors[key]).toBeTruthy();
  });
});

describe("the lead file", () => {
  it("is created on the first lead, round-trips, and keeps a .bak", () => {
    const f = file();
    expect(loadLeads(f)).toEqual({ state: "missing" });
    const a = createLead(f, valid(), new Date("2026-12-14T10:00:00Z"));
    expect(a.id).toMatch(/^ld_[0-9a-f]{8}$/);
    createLead(f, valid({ business: "Second" }));
    const loaded = loadLeads(f);
    expect(loaded.state === "ok" && loaded.leads.map((l) => l.business)).toEqual(["Salon Lepota", "Second"]);
    expect(JSON.parse(fs.readFileSync(f, "utf-8"))[0].contact_name).toBe("Marija");
    expect(fs.existsSync(`${f}.bak`)).toBe(true);
  });

  it("refuses to write over a malformed file", () => {
    const f = file();
    fs.writeFileSync(f, "[{ oops");
    expect(loadLeads(f).state).toBe("malformed");
    expect(() => createLead(f, valid())).toThrow(/could not be parsed/);
    expect(fs.readFileSync(f, "utf-8")).toBe("[{ oops");
  });

  it("treats a wrong-shaped entry as malformed", () => {
    const f = file();
    fs.writeFileSync(f, JSON.stringify([{ id: "ld_00000000" }]));
    expect(loadLeads(f)).toMatchObject({ state: "malformed" });
  });

  it("updates one lead and reports an unknown id", () => {
    const f = file();
    const a = createLead(f, valid());
    const when = new Date("2026-12-15T08:00:00Z");
    const saved = updateLead(f, a.id, (l) => ({ ...l, status: "demo_sent" }), when);
    expect(saved).toMatchObject({ status: "demo_sent", updatedAt: when.toISOString() });
    expect(updateLead(f, "ld_ffffffff", (l) => l)).toBeNull();
  });
});

describe("markContacted", () => {
  const now = new Date("2026-12-14T12:00:00Z");
  it("moves a new lead to contacted and stamps the time", () => {
    const f = file();
    const l = markContacted(createLead(f, valid()), now);
    expect(l).toMatchObject({ status: "contacted", contactedAt: now.toISOString() });
  });
  it("keeps a later status", () => {
    const f = file();
    const l = markContacted(createLead(f, valid({ status: "demo_sent" })), now);
    expect(l.status).toBe("demo_sent");
  });
});

describe("buildLeadRows", () => {
  const f = () => file();
  it("orders open leads by follow-up, flags overdue/today, sinks closed leads", () => {
    const path_ = f();
    const mk = (business: string, over: Partial<LeadInput>) => createLead(path_, valid({ business, ...over }));
    mk("NoDate", {});
    mk("Later", { followUpDate: "2026-12-20" });
    mk("Late", { followUpDate: "2026-12-10" });
    mk("Today", { followUpDate: "2026-12-14" });
    mk("Done", { status: "won", followUpDate: "2026-12-01" });
    const loaded = loadLeads(path_);
    if (loaded.state !== "ok") throw new Error("bad");
    const rows = buildLeadRows(loaded.leads, "2026-12-14");
    expect(rows.map((r) => r.lead.business)).toEqual(["Late", "Today", "Later", "NoDate", "Done"]);
    expect(rows.map((r) => r.followUp)).toEqual(["overdue", "today", "upcoming", null, null]);
  });

  it("filters by status, open and search text", () => {
    const path_ = f();
    createLead(path_, valid({ business: "Alfa", niche: "pekara" }));
    createLead(path_, valid({ business: "Beta", status: "lost" }));
    const loaded = loadLeads(path_);
    if (loaded.state !== "ok") throw new Error("bad");
    expect(buildLeadRows(loaded.leads, "2026-12-14", { status: "open" }).map((r) => r.lead.business)).toEqual(["Alfa"]);
    expect(buildLeadRows(loaded.leads, "2026-12-14", { status: "lost" }).map((r) => r.lead.business)).toEqual(["Beta"]);
    expect(buildLeadRows(loaded.leads, "2026-12-14", { q: "PEKARA" }).map((r) => r.lead.business)).toEqual(["Alfa"]);
  });
});
