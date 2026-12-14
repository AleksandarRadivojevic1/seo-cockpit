import { normalizePhone } from "./leadMessage";
import { validateLeadInput, type ValidLead } from "./leadValidate";

/**
 * Importing a lead list from a CSV (a Google Maps scraper export, or your own
 * sheet). Pure functions, no I/O: the import form runs them in the browser for
 * the preview, and the server action runs them again on the same text before
 * anything is written, so what you previewed is what is saved.
 *
 * Nothing here contacts anyone. An imported lead is a record, status "new".
 */

export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
export const MAX_IMPORT_ROWS = 2000;

export interface ParsedCsv {
  headers: string[];
  rows: string[][];
}

/** The delimiter that appears most in the header line, outside quotes. */
function detectDelimiter(text: string): string {
  const counts: Record<string, number> = { ",": 0, ";": 0, "\t": 0 };
  let quoted = false;
  for (const ch of text) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && (ch === "\n" || ch === "\r")) break;
    else if (!quoted && ch in counts) counts[ch] += 1;
  }
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
}

/**
 * RFC 4180 CSV: quoted fields, "" as an escaped quote, newlines inside quotes,
 * CRLF or LF. Comma, semicolon (what Serbian Excel writes) or tab is detected
 * from the header line. A UTF-8 byte-order mark is dropped, blank lines are
 * skipped, and every cell is trimmed.
 */
export function parseCsv(input: string): ParsedCsv {
  const text = input.replace(/^﻿/, "");
  const delimiter = detectDelimiter(text);
  const records: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;

  const endCell = () => {
    row.push(cell.trim());
    cell = "";
  };
  const endRow = () => {
    endCell();
    if (row.some((c) => c !== "")) records.push(row);
    row = [];
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === delimiter) endCell();
    else if (ch === "\n") endRow();
    else if (ch === "\r") {
      if (text[i + 1] === "\n") i += 1;
      endRow();
    } else cell += ch;
  }
  if (cell !== "" || row.length > 0) endRow();

  const [headers = [], ...rows] = records;
  return { headers, rows };
}

export const IMPORT_FIELDS = ["business", "phone", "niche", "contactName", "website", "address"] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];

export const IMPORT_FIELD_LABEL: Record<ImportField, string> = {
  business: "Business name",
  phone: "Phone",
  niche: "Niche / category",
  contactName: "Contact name",
  website: "Website (goes into notes)",
  address: "Address (goes into notes)",
};

/** A column index per field, or null for "not in this file". */
export type ColumnMapping = Record<ImportField, number | null>;

const HEADER_NAMES: Record<ImportField, string[]> = {
  business: ["name", "business", "business name", "title", "company", "company name", "naziv", "naziv firme", "firma", "ime"],
  phone: ["phone", "phone number", "phone 1", "telephone", "tel", "mobile", "telefon", "broj telefona", "kontakt telefon"],
  niche: ["category", "main category", "primary category", "categories", "type", "niche", "kategorija", "delatnost", "vrsta"],
  contactName: ["contact", "contact name", "owner", "kontakt", "kontakt osoba"],
  website: ["website", "web", "site", "url", "sajt", "web sajt", "domain"],
  address: ["address", "full address", "adresa", "street"],
};

function normalizeHeader(h: string): string {
  return h
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/đ/g, "dj")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Guesses the mapping from the header names; each column is used for one field at most. */
export function detectMapping(headers: string[]): ColumnMapping {
  const normalized = headers.map(normalizeHeader);
  const used = new Set<number>();
  const mapping = Object.fromEntries(IMPORT_FIELDS.map((f) => [f, null])) as ColumnMapping;
  for (const field of IMPORT_FIELDS) {
    for (const name of HEADER_NAMES[field]) {
      const idx = normalized.findIndex((h, i) => h === name && !used.has(i));
      if (idx !== -1) {
        mapping[field] = idx;
        used.add(idx);
        break;
      }
    }
  }
  if (mapping.phone === null) {
    const idx = normalized.findIndex((h, i) => !used.has(i) && /\b(phone|telefon)\b/.test(h));
    if (idx !== -1) mapping.phone = idx;
  }
  return mapping;
}

export interface ImportOptions {
  /** Set on every imported lead. */
  source: string;
  /** Import rows with no (usable) phone as well; they can't be messaged until one is added. */
  allowNoPhone: boolean;
}

/** Just enough of an existing lead to spot a duplicate. */
export interface ExistingLead {
  phone: string;
  business: string;
}

export interface SkippedRow {
  /** 1-based position among the data rows, header excluded. */
  row: number;
  business: string;
  reason: string;
}

export interface ImportPlan {
  toImport: ValidLead[];
  skipped: SkippedRow[];
  total: number;
  /** Set when the file is over MAX_IMPORT_ROWS; nothing is planned then. */
  error: string | null;
}

const cell = (row: string[], idx: number | null): string => (idx === null ? "" : (row[idx] ?? "").trim());

/** A `ColumnMapping` whose indexes all point inside the header row, or null. */
export function checkMapping(value: unknown, columnCount: number): ColumnMapping | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  const out = {} as ColumnMapping;
  for (const f of IMPORT_FIELDS) {
    const idx = v[f];
    if (idx === null || idx === undefined) out[f] = null;
    else if (typeof idx === "number" && Number.isInteger(idx) && idx >= 0 && idx < columnCount) out[f] = idx;
    else return null;
  }
  return out;
}

const nameKey = (s: string) => s.trim().toLowerCase();

/**
 * Turns parsed rows into leads to add and rows to skip, with a reason for
 * each skip. A row is a duplicate when its phone number (normalised, so
 * `064 1…` and `+381 64 1…` match) is already a lead or appeared earlier in
 * the file; a row with no phone is matched by business name instead.
 */
export function planImport(
  csv: ParsedCsv,
  mapping: ColumnMapping,
  existing: ExistingLead[],
  options: ImportOptions,
): ImportPlan {
  const plan: ImportPlan = { toImport: [], skipped: [], total: csv.rows.length, error: null };
  if (csv.rows.length > MAX_IMPORT_ROWS) {
    plan.error = `The file has ${csv.rows.length} rows; import at most ${MAX_IMPORT_ROWS} at a time.`;
    return plan;
  }
  if (mapping.business === null) {
    plan.error = "Choose which column holds the business name.";
    return plan;
  }

  const phones = new Set(existing.map((l) => normalizePhone(l.phone)).filter((p): p is string => p !== null));
  const phonelessNames = new Set(existing.filter((l) => normalizePhone(l.phone) === null).map((l) => nameKey(l.business)));

  csv.rows.forEach((row, i) => {
    const skip = (reason: string, business = "") => plan.skipped.push({ row: i + 1, business, reason });
    const business = cell(row, mapping.business);
    if (!business) return skip("No business name");

    const rawPhone = cell(row, mapping.phone);
    const digits = rawPhone ? normalizePhone(rawPhone) : null;
    if (!digits && !options.allowNoPhone) {
      return skip(rawPhone ? `Unusable phone "${rawPhone}"` : "No phone number", business);
    }
    if (digits) {
      if (phones.has(digits)) return skip("Phone number already in your leads or earlier in this file", business);
    } else if (phonelessNames.has(nameKey(business))) {
      return skip("Already in your leads (matched by name, no phone)", business);
    }

    const notes = [
      rawPhone && !digits ? `Phone as listed (unusable): ${rawPhone}` : "",
      cell(row, mapping.website) ? `Website: ${cell(row, mapping.website)}` : "",
      cell(row, mapping.address) ? `Address: ${cell(row, mapping.address)}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    const { lead, errors } = validateLeadInput({
      business,
      contactName: cell(row, mapping.contactName),
      phone: digits ? rawPhone : "",
      source: options.source,
      niche: cell(row, mapping.niche).slice(0, 80),
      status: "new",
      followUpDate: "",
      demoUrl: "",
      notes,
      messageDraft: "",
    });
    if (!lead) return skip(Object.values(errors)[0] ?? "Not a valid lead", business);

    if (digits) phones.add(digits);
    else phonelessNames.add(nameKey(business));
    plan.toImport.push(lead);
  });
  return plan;
}
