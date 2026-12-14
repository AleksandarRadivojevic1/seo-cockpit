import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const requestHeaders = vi.hoisted(() => ({ current: new Headers() }));
vi.mock("next/headers", () => ({ headers: async () => requestHeaders.current }));

import {
  addLeadAction,
  importLeadsAction,
  markContactedAction,
  removeDemoAction,
  updateLeadAction,
  uploadDemoAction,
  type LeadFormState,
  type LeadImportState,
} from "../app/leads/actions";
import { loadLeads } from "../lib/leads";

const INITIAL: LeadFormState = { errors: {}, ok: false };
const IMPORT_INITIAL: LeadImportState = { ok: false, error: null, imported: 0, skipped: [] };
const MAP = JSON.stringify({ business: 0, niche: 1, phone: 2, contactName: null, website: null, address: null });
const CSV = "Name,Category,Phone\nSalon,Frizerski salon,064 111 2222\nCafe,Kafic,065 222 3333\nNo phone,Kafic,\n";
const ENV = ["SEO_LEADS_PATH", "SEO_INTERNAL_HOSTS", "SEO_DASHBOARD_PASSWORD"] as const;
const original = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lead-actions-"));
let file: string;

const form = (fields: Record<string, string | Blob>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
const leads = () => {
  const l = loadLeads(file);
  return l.state === "ok" ? l.leads : [];
};

beforeEach(() => {
  file = path.join(dir, `leads-${Math.random().toString(36).slice(2)}`, "leads.json");
  process.env.SEO_LEADS_PATH = file;
  delete process.env.SEO_INTERNAL_HOSTS;
  delete process.env.SEO_DASHBOARD_PASSWORD;
  requestHeaders.current = new Headers();
});
afterAll(() => {
  for (const k of ENV) {
    if (original[k] === undefined) delete process.env[k];
    else process.env[k] = original[k];
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("lead actions", () => {
  it("adds, edits and logs a lead", async () => {
    expect(await addLeadAction(INITIAL, form({ business: "Salon", phone: "064 111 2222", source: "Google Maps" })))
      .toEqual({ errors: {}, ok: true });
    const [lead] = leads();
    expect(lead).toMatchObject({ business: "Salon", status: "new" });

    const saved = await updateLeadAction(INITIAL, form({
      id: lead.id, business: "Salon Lepota", phone: "064 111 2222", status: "demo_requested",
      followUpDate: "2026-12-20", messageDraft: "Moja poruka",
    }));
    expect(saved.ok).toBe(true);
    expect(leads()[0]).toMatchObject({ business: "Salon Lepota", status: "demo_requested", messageDraft: "Moja poruka" });

    await markContactedAction(form({ id: lead.id }));
    expect(leads()[0].contactedAt).not.toBeNull();
    expect(leads()[0].status).toBe("demo_requested");
  });

  it("returns validation errors without writing", async () => {
    const r = await addLeadAction(INITIAL, form({ business: "", phone: "x" }));
    expect(r.ok).toBe(false);
    expect(r.errors.business && r.errors.phone).toBeTruthy();
    expect(fs.existsSync(file)).toBe(false);
  });

  it("attaches, replaces and removes a demo file", async () => {
    await addLeadAction(INITIAL, form({ business: "Salon" }));
    const id = leads()[0].id;
    const up = (name: string, body: string) =>
      uploadDemoAction(INITIAL, form({ id, demo: new File([body], name, { type: "text/html" }) }));

    expect((await up("../../evil dir/index.html", "<h1>1</h1>")).ok).toBe(true);
    expect(leads()[0].demoFile?.name).toBe("index.html");
    const stored = path.join(path.dirname(file), "lead-demos", id, "index.html");
    expect(fs.readFileSync(stored, "utf-8")).toBe("<h1>1</h1>");

    expect((await up("demo.zip", "PK")).ok).toBe(true);
    expect(fs.existsSync(stored)).toBe(false);

    expect((await up("run.exe", "MZ")).errors.form).toMatch(/\.html, \.zip or \.pdf/);

    await removeDemoAction(form({ id }));
    expect(leads()[0].demoFile).toBeNull();
    expect(fs.existsSync(path.join(path.dirname(file), "lead-demos", id))).toBe(false);
  });

  it("refuses non-admin requests", async () => {
    process.env.SEO_INTERNAL_HOSTS = "192.168.1.5:8091";
    requestHeaders.current = new Headers({ host: "clients.deimos.agency" });
    await expect(addLeadAction(INITIAL, form({ business: "X" }))).rejects.toThrow("Not authorized.");
    await expect(markContactedAction(form({ id: "ld_00000000" }))).rejects.toThrow("Not authorized.");
    expect(fs.existsSync(file)).toBe(false);
  });
});

describe("importLeadsAction", () => {
  const run = (fields: Record<string, string>) =>
    importLeadsAction(IMPORT_INITIAL, form({ csv: CSV, mapping: MAP, source: "Google Maps", ...fields }));

  it("imports the valid rows in one write and reports the skipped ones", async () => {
    const r = await run({});
    expect(r).toMatchObject({ ok: true, imported: 2 });
    expect(r.skipped).toEqual([{ row: 3, business: "No phone", reason: "No phone number" }]);
    expect(leads().map((l) => [l.business, l.niche, l.source, l.status])).toEqual([
      ["Salon", "Frizerski salon", "Google Maps", "new"],
      ["Cafe", "Kafic", "Google Maps", "new"],
    ]);
  });

  it("is idempotent: importing the same file again adds nothing", async () => {
    await run({});
    const again = await run({});
    expect(again).toMatchObject({ ok: false, imported: 0, error: "Nothing to import: every row was skipped." });
    expect(leads()).toHaveLength(2);
  });

  it("re-checks on the server: a tampered mapping or oversized file writes nothing", async () => {
    expect((await run({ mapping: JSON.stringify({ business: 9 }) })).error).toMatch(/column choices/);
    expect((await run({ mapping: "not json" })).error).toMatch(/column choices/);
    expect((await run({ csv: "" })).error).toMatch(/Choose a CSV/);
    expect((await run({ csv: "a".repeat(2 * 1024 * 1024 + 1) })).error).toMatch(/over 2 MB/);
    expect(fs.existsSync(file)).toBe(false);
  });

  it("will not touch a leads.json it can't parse", async () => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "{ nope");
    expect((await run({})).error).toMatch(/can't be read/);
    expect(fs.readFileSync(file, "utf-8")).toBe("{ nope");
  });

  it("refuses non-admin requests", async () => {
    process.env.SEO_INTERNAL_HOSTS = "192.168.1.5:8091";
    requestHeaders.current = new Headers({ host: "clients.deimos.agency" });
    await expect(run({})).rejects.toThrow("Not authorized.");
    expect(fs.existsSync(file)).toBe(false);
  });
});

describe("nothing sends anything", () => {
  it("the leads module has no network or messaging code", () => {
    const root = path.join(import.meta.dirname, "..");
    const files = [
      "lib/leads.ts", "lib/leadMessage.ts", "lib/leadRows.ts", "lib/leadDemos.ts", "lib/leadImport.ts", "lib/leadValidate.ts",
      "app/leads/actions.ts", "components/LeadImportForm.tsx",
      "components/LeadAddForm.tsx", "components/LeadEditor.tsx", "components/LeadDemoPanel.tsx",
    ];
    for (const f of files) {
      const src = fs.readFileSync(path.join(root, f), "utf-8");
      expect(src, f).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|node:https?|node:net|axios|setInterval|cron/);
    }
  });
});
