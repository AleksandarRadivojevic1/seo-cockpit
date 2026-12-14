import { describe, expect, it } from "vitest";

import {
  MAX_IMPORT_ROWS,
  checkMapping,
  detectMapping,
  parseCsv,
  planImport,
  type ColumnMapping,
} from "../lib/leadImport";

const plan = (csv: string, existing: { phone: string; business: string }[] = [], opts = {}) => {
  const parsed = parseCsv(csv);
  return planImport(parsed, detectMapping(parsed.headers), existing, {
    source: "Google Maps",
    allowNoPhone: false,
    ...opts,
  });
};

describe("parseCsv", () => {
  it("reads quoted fields, escaped quotes, embedded newlines and CRLF", () => {
    const csv = 'name,address\r\n"Salon ""Lepota""","Knez Mihailova 1,\nBeograd"\r\nFrizer,Niš\r\n';
    expect(parseCsv(csv)).toEqual({
      headers: ["name", "address"],
      rows: [['Salon "Lepota"', "Knez Mihailova 1,\nBeograd"], ["Frizer", "Niš"]],
    });
  });

  it("detects semicolons and tabs, drops the BOM, skips blank lines and trims cells", () => {
    expect(parseCsv("﻿naziv; telefon\n\nSalon ; 064 111 2222 \n").rows).toEqual([["Salon", "064 111 2222"]]);
    expect(parseCsv("name\tphone\nSalon\t064 1").rows).toEqual([["Salon", "064 1"]]);
  });

  it("does not split on a delimiter inside quotes and handles a missing final newline", () => {
    expect(parseCsv('name;phone\n"A; B";1').rows).toEqual([["A; B", "1"]]);
    expect(parseCsv("")).toEqual({ headers: [], rows: [] });
  });
});

describe("detectMapping", () => {
  it("maps a Google Maps scraper export", () => {
    const m = detectMapping(["Name", "Category", "Address", "Phone", "Website", "Rating"]);
    expect(m).toEqual({ business: 0, niche: 1, address: 2, phone: 3, website: 4, contactName: null });
  });

  it("maps Serbian headers, ignoring diacritics, and uses each column once", () => {
    const m = detectMapping(["Naziv", "Delatnost", "Adresa", "Telefon", "Sajt"]);
    expect(m).toMatchObject({ business: 0, niche: 1, address: 2, phone: 3, website: 4 });
    const twice = detectMapping(["name", "name"]);
    expect(twice.business).toBe(0);
  });

  it("falls back to any column that says phone/telefon", () => {
    expect(detectMapping(["Name", "Mobilni telefon"]).phone).toBe(1);
  });
});

describe("planImport", () => {
  const header = "Name,Category,Phone,Website,Address\n";

  it("imports valid rows as new leads with the niche, source and notes filled in", () => {
    const p = plan(`${header}Salon Lepota,Frizerski salon,064 111 2222,https://lepota.rs,Knez Mihailova 1\n`);
    expect(p.skipped).toEqual([]);
    expect(p.toImport).toEqual([
      expect.objectContaining({
        business: "Salon Lepota",
        niche: "Frizerski salon",
        phone: "064 111 2222",
        source: "Google Maps",
        status: "new",
        followUpDate: null,
        notes: "Website: https://lepota.rs\nAddress: Knez Mihailova 1",
      }),
    ]);
  });

  it("skips rows with no name, no phone or an unusable phone, with a reason each", () => {
    const p = plan(`${header},Frizer,064 111 2222,,\nA,Frizer,,,\nB,Frizer,abc,,\nC,Frizer,064 111 3333,,\n`);
    expect(p.toImport.map((l) => l.business)).toEqual(["C"]);
    expect(p.skipped.map((s) => [s.row, s.reason])).toEqual([
      [1, "No business name"],
      [2, "No phone number"],
      [3, 'Unusable phone "abc"'],
    ]);
  });

  it("treats +381 and 0xx forms of one number as a duplicate, in the file and against existing leads", () => {
    const p = plan(
      `${header}One,x,064 111 2222,,\nTwo,x,+381 64 111 2222,,\nThree,x,065 999 0000,,\n`,
      [{ phone: "065 999 0000", business: "Old" }],
    );
    expect(p.toImport.map((l) => l.business)).toEqual(["One"]);
    expect(p.skipped.map((s) => s.business)).toEqual(["Two", "Three"]);
  });

  it("can import rows without a phone, keeping an unusable value in the notes, and dedupes those by name", () => {
    const p = plan(
      `${header}A,x,,,\nB,x,abc,,\nOld,x,,,\n`,
      [{ phone: "", business: "old" }],
      { allowNoPhone: true },
    );
    expect(p.toImport.map((l) => [l.business, l.phone])).toEqual([["A", ""], ["B", ""]]);
    expect(p.toImport[1].notes).toBe("Phone as listed (unusable): abc");
    expect(p.skipped.map((s) => s.business)).toEqual(["Old"]);
  });

  it("truncates a long niche and reports a row that fails validation", () => {
    const long = "k".repeat(200);
    const p = plan(`${header}A,${long},064 111 2222,,\n${"n".repeat(130)},x,064 111 3333,,\n`);
    expect(p.toImport[0].niche).toHaveLength(80);
    expect(p.skipped).toHaveLength(1);
    expect(p.skipped[0].reason).toMatch(/120 characters/);
  });

  it("refuses a file with no business column or too many rows", () => {
    expect(plan("Foo,Bar\n1,2\n").error).toMatch(/business name/);
    const rows = Array.from({ length: MAX_IMPORT_ROWS + 1 }, (_, i) => `B${i},x,064 ${i}`).join("\n");
    expect(plan(`${header}${rows}`).error).toMatch(/at most/);
  });
});

describe("checkMapping", () => {
  const ok: ColumnMapping = { business: 0, phone: 1, niche: null, contactName: null, website: null, address: null };
  it("accepts in-range indexes and nulls", () => {
    expect(checkMapping(ok, 2)).toEqual(ok);
  });
  it("rejects out-of-range, fractional or non-numeric indexes", () => {
    expect(checkMapping({ ...ok, phone: 2 }, 2)).toBeNull();
    expect(checkMapping({ ...ok, phone: 0.5 }, 2)).toBeNull();
    expect(checkMapping({ ...ok, phone: "1" }, 2)).toBeNull();
    expect(checkMapping(null, 2)).toBeNull();
  });
});
