/**
 * A page's path without its origin, so lists of one site's pages read as
 * paths. The homepage collapses to "/" rather than an empty string.
 */
export function displayPath(url: string): string {
  try {
    const { pathname, search } = new URL(url);
    return `${pathname}${search}` || "/";
  } catch {
    // Whatever GSC returned; if it isn't a parseable URL, showing it verbatim
    // beats hiding the row.
    return url;
  }
}
