import fs from "node:fs";
import path from "node:path";

import { LEAD_ID_PATTERN } from "./leads";

/**
 * Generated demo sites attached to a lead, kept as files under
 * `<config dir>/lead-demos/<lead id>/`. They are only ever served back to the
 * admin, as a download (see app/leads/[id]/demo/route.ts): never publicly,
 * so the client-facing /share surface doesn't grow.
 */
export const MAX_DEMO_BYTES = 10 * 1024 * 1024;

export const DEMO_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".zip": "application/zip",
  ".pdf": "application/pdf",
};

export function demosDir(leadsPath: string): string {
  return path.join(path.dirname(leadsPath), "lead-demos");
}

/** A name safe to store and to put in a header: no path parts, no odd characters. */
export function safeDemoName(original: string): string | null {
  const base = path.basename(original.replace(/\\/g, "/")).replace(/[^A-Za-z0-9._-]+/g, "_").slice(-80);
  const ext = path.extname(base).toLowerCase();
  if (!base || base.startsWith(".") || !(ext in DEMO_TYPES)) return null;
  return base;
}

function leadDir(leadsPath: string, leadId: string): string {
  if (!LEAD_ID_PATTERN.test(leadId)) throw new Error("Bad lead id.");
  return path.join(demosDir(leadsPath), leadId);
}

/** Stores the demo, replacing any earlier one for the lead. */
export function saveDemoFile(leadsPath: string, leadId: string, name: string, bytes: Buffer): void {
  const dir = leadDir(leadsPath, leadId);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), bytes);
}

export function readDemoFile(leadsPath: string, leadId: string, name: string): Buffer | null {
  if (safeDemoName(name) !== name) return null;
  try {
    return fs.readFileSync(path.join(leadDir(leadsPath, leadId), name));
  } catch {
    return null;
  }
}

export function removeDemoFile(leadsPath: string, leadId: string): void {
  fs.rmSync(leadDir(leadsPath, leadId), { recursive: true, force: true });
}
