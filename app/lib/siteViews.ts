/**
 * The site page's sections. One is shown at a time, picked by `?view=`, so a
 * visit starts with a handful of panels instead of all of them.
 */
export const SITE_VIEWS = [
  { id: "overview", label: "Overview" },
  { id: "search", label: "Search" },
  { id: "opportunities", label: "Opportunities" },
  { id: "visitors", label: "Visitors" },
  { id: "speed", label: "Speed" },
] as const;

export type SiteViewDef = (typeof SITE_VIEWS)[number];
export type SiteView = SiteViewDef["id"];

/** The value `searchParams.view` can hold: absent, one value, or repeated. */
export type ViewParam = string | string[] | undefined;

/** Visitors is offered only where there is something this viewer may see. */
export function availableViews(hasVisitors: boolean): SiteViewDef[] {
  return SITE_VIEWS.filter((view) => view.id !== "visitors" || hasVisitors);
}

/** The requested view if it is one of `views`, else the overview. */
export function resolveView(param: ViewParam, views: SiteViewDef[]): SiteView {
  return views.find((view) => view.id === param)?.id ?? "overview";
}
