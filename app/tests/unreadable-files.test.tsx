import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("../lib/db", async (original) => ({
  ...(await original<typeof import("../lib/db")>()),
  listSiteConfigs: () => [],
  listRetiredSiteConfigs: () => [],
}));

import LeadsPage from "../app/leads/page";
import ShareLinksPage from "../app/sites/links/page";

const pages = [
  {
    name: "leads",
    env: "SEO_LEADS_PATH",
    empty: "No leads yet.",
    render: async () => renderToStaticMarkup(await LeadsPage({ searchParams: Promise.resolve({}) })),
  },
  {
    name: "share links",
    env: "SEO_SHARE_LINKS_PATH",
    empty: "No share links yet.",
    render: async () => renderToStaticMarkup(await ShareLinksPage()),
  },
];

let dir: string;
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "unreadable-"));
});
afterAll(() => {
  fs.rmSync(dir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

// A file that can't be read is not an empty one: saying "none yet" beside the
// error would tell the reader their links or leads are gone.
describe.each(pages)("the $name page", ({ env, empty, render }) => {
  it("says there are none only when the file could be read", async () => {
    vi.stubEnv(env, path.join(dir, `missing-${env}.json`));
    expect(await render()).toContain(empty);

    const broken = path.join(dir, `broken-${env}.json`);
    fs.writeFileSync(broken, "{");
    vi.stubEnv(env, broken);
    const html = await render();
    expect(html).toContain("could not be parsed");
    expect(html).not.toContain(empty);
  });
});
