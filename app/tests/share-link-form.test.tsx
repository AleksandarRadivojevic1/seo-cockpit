import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import ShareLinkForm from "../components/ShareLinkForm";

describe("ShareLinkForm", () => {
  it("posts the site's slug and a label", () => {
    const html = renderToStaticMarkup(<ShareLinkForm slug="optika-cajs" />);
    expect(html).toContain('name="slug"');
    expect(html).toContain('value="optika-cajs"');
    expect(html).toContain('name="label"');
    expect(html).toContain("Create link");
  });

  it("stays closed until its button is pressed", () => {
    const html = renderToStaticMarkup(<ShareLinkForm slug="optika-cajs" />);
    const target = html.match(/popoverTarget="([^"]+)"/i)?.[1];
    expect(target).toBeTruthy();
    expect(html).toMatch(new RegExp(`<section[^>]*id="${target}"[^>]*popover="auto"`));
  });
});
