import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import DemandGaps from "../components/DemandGaps";
import { Delta } from "../components/Kpi";
import { buildDemandBreakdown } from "../lib/analysis/demand";
import type { DemandRow } from "../lib/db";

const delta = (recent: number, prior: number | null) =>
  renderToStaticMarkup(<Delta recent={recent} prior={prior} />);

describe("Delta", () => {
  it("shows a percentage against the previous period", () => {
    expect(delta(26, 20)).toContain("▲ 30%");
    expect(delta(15, 20)).toContain("▼ 25%");
    expect(delta(20, 20)).toContain("– 0%");
  });

  it("says there is no comparison only when the previous period was never collected", () => {
    expect(delta(5, null)).toBe("no comparison yet");
    // Two measured zeros are a comparison: nothing changed.
    expect(delta(0, 0)).toContain("– 0%");
    // No percentage exists from zero, but the direction does.
    expect(delta(5, 0)).toContain("up from 0");
  });
});

describe("DemandGaps sources", () => {
  const row = (keyword: string, source: string): DemandRow => ({
    keyword,
    source,
    seed: null,
    suggestRank: null,
    risingPct: null,
    risingLabel: null,
    topValue: null,
    volume: null,
  });
  const html = (rows: DemandRow[]) =>
    renderToStaticMarkup(<DemandGaps breakdown={buildDemandBreakdown(rows, [])} />);

  it("credits only the sources the searches came from", () => {
    expect(html([row("a", "autocomplete")])).not.toContain("Trends");
    expect(html([row("a", "autocomplete"), row("b", "serpapi_trends")])).toContain(
      "Google autocomplete and Google Trends"
    );
  });
});
