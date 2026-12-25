import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import SiteViewTabs from "../components/SiteViewTabs";
import { SITE_VIEWS, availableViews, resolveView } from "../lib/siteViews";

const ids = (views: { id: string }[]) => views.map((v) => v.id);

describe("site views", () => {
  it("offers Visitors only where there is something to show this viewer", () => {
    expect(ids(availableViews(true))).toEqual(ids([...SITE_VIEWS]));
    expect(ids(availableViews(false))).not.toContain("visitors");
  });

  it("opens the requested view", () => {
    expect(resolveView("speed", availableViews(false))).toBe("speed");
  });

  it.each([undefined, "", "nope", ["speed", "search"]])("falls back to the overview for %j", (param) => {
    expect(resolveView(param, availableViews(true))).toBe("overview");
  });

  it("refuses ?view=visitors where the tab is not offered", () => {
    expect(resolveView("visitors", availableViews(false))).toBe("overview");
  });
});

describe("SiteViewTabs", () => {
  const html = renderToStaticMarkup(
    <SiteViewTabs basePath="/share/tok/live" views={availableViews(false)} current="search" />
  );

  it("links only within the page it is on", () => {
    const hrefs = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
    expect(hrefs).toHaveLength(4);
    for (const href of hrefs) expect(href).toMatch(/^\/share\/tok\/live(\?view=\w+)?$/);
  });

  it("marks the open section", () => {
    expect(html).toMatch(/aria-current="page"[^>]*>Search</);
    expect(html.match(/aria-current/g)).toHaveLength(1);
  });
});
