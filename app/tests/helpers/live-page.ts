import { renderToStaticMarkup } from "react-dom/server";

import SharedLivePage from "../../app/share/[token]/live/page";
import { SITE_VIEWS } from "../../lib/siteViews";

/** One section of the client's live page, as HTML. */
export async function renderLiveView(token: string, view?: string): Promise<string> {
  return renderToStaticMarkup(
    await SharedLivePage({
      params: Promise.resolve({ token }),
      searchParams: Promise.resolve({ view }),
    })
  );
}

/** Every section a client could ask for, joined: what "never shown" checks must read. */
export async function renderAllLiveViews(token: string): Promise<string> {
  const pages = await Promise.all(SITE_VIEWS.map(({ id }) => renderLiveView(token, id)));
  return pages.join("\n");
}
