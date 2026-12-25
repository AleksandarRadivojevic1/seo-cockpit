import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import ReportChart from "../components/report/ReportChart";
import ReportDocument from "../components/report/ReportDocument";
import { decideAccess } from "../lib/access";
import type { ReportData } from "../lib/report/data";

const EMPTY: ReportData = {
  siteName: "Demo",
  property: "https://demo.test/",
  window: { start: "2026-09-09", end: "2026-10-06" },
  measuredStart: null,
  measuredEnd: null,
  measuredDays: 0,
  hasPriorWindow: false,
  dataState: "not-collected",
  clicks: { recent: 0, prior: 0, deltaPct: null },
  impressions: 0,
  avgPosition: null,
  breakdown: { brandImpressions: 0, nonBrandImpressions: 0, anonymizedImpressions: 0, totalImpressions: 0 },
  opportunities: [],
  rising: [],
  declining: [],
  topPages: [],
  trend: [],
  demand: {
    gaps: [],
    covered: 0,
    totalDiscovered: 0,
    byIntent: { commercial: 0, question: 0, local: 0, other: 0 },
    notCollected: true,
  },
  competitors: [],
  serpState: "not-checked",
  growth: null,
};

const render = (lang: "sr" | "en") =>
  renderToStaticMarkup(<ReportDocument data={EMPTY} lang={lang} />);

describe("the report's brand marks", () => {
  it("exist and load for a client, who has no login", () => {
    const marks = [...render("sr").matchAll(/<img[^>]* src="([^"]+)"/g)].map((m) => m[1]);
    expect(marks).toHaveLength(3);
    for (const pathname of marks) {
      expect(fs.existsSync(path.join(__dirname, "../public", pathname)), pathname).toBe(true);
      const asClient = {
        method: "GET", pathname, host: "clients.example", authorization: null, renderToken: null, nextAction: false,
      };
      expect(decideAccess(asClient, { username: "a", password: "b" }, "pi:8091"), pathname).toBe("allow");
    }
  });

  it("use the dark-background files on the cover and the light one on paper", () => {
    const [cover, body] = render("sr").split('class="report-body"');
    expect(cover).toContain("deimos-horizontal-small-color-dark.svg");
    expect(cover).not.toContain("color-light");
    expect(body).toContain("deimos-horizontal-small-color-light.svg");
    expect(body).not.toContain("color-dark");
  });

  it("label the scale line in the report's language", () => {
    expect(render("sr")).toContain("R 3.389,5 km");
    expect(render("sr")).toContain("Fobos");
    expect(render("en")).toContain("R 3,389.5 km");
    expect(render("en")).toContain("Phobos");
  });
});

describe("ReportChart", () => {
  it("draws a lone measured day between two gaps as a dot, not as nothing", () => {
    const day = (n: number, impressions: number | null) => ({ date: `2026-09-0${n}`, impressions, clicks: null });
    const html = renderToStaticMarkup(
      <ReportChart points={[day(1, 5), day(2, null), day(3, 4), day(4, null), day(5, 3)]} />,
    );
    expect(html).toMatch(/d="M300\.00,[\d.]+h0"/);
  });
});
