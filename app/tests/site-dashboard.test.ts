import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

describe("SiteDashboard", () => {
  // The client live view renders these files; a link written inside one would
  // reach the client. Admin links are passed in by the admin page, and the
  // section tabs (SiteViewTabs) stay under the page's own path.
  const files = [
    "components/SiteDashboard.tsx",
    ...fs
      .readdirSync(path.join(process.cwd(), "components/site"))
      .map((name) => `components/site/${name}`),
  ];

  it.each(files)("%s writes no link of its own", (file) => {
    const source = fs.readFileSync(path.join(process.cwd(), file), "utf-8");
    expect(source).not.toMatch(/<Link\b/);
    expect(source).not.toMatch(/\bhref=/);
    expect(source).not.toMatch(/from "next\/link"/);
  });
});
