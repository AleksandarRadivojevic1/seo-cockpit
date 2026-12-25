import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const css = fs.readFileSync(path.join(__dirname, "../app/globals.css"), "utf8");

// Print rules written for the report once applied to every page: the findings
// page and the client's Live view came out blank, or white on white in dark mode.
describe("print styles", () => {
  it("hide the rest of a page only where there is a report to print", () => {
    const [, selector] = /([^\n]+) \{\s*display: none !important;/.exec(css) ?? [];
    expect(selector?.trim()).toBe("body:has(> .report) > *:not(.report)");
  });

  it("leave dark mode on the screen", () => {
    const paper = css.replace(/@media screen \{[\s\S]*?\n\}/g, "");
    expect(css).toMatch(/\.dark\b/);
    expect(paper).not.toMatch(/\.dark\b/);
  });
});
