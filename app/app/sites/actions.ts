"use server";

import { revalidatePath } from "next/cache";

import {
  checkGa4Property,
  checkProperty,
  readAccessibleProperties,
} from "../../lib/accessibleProperties";
import { listRetiredSiteConfigs, listSiteConfigs, siteConfigBySlug } from "../../lib/db";
import { createShareLink, revokeShareLink } from "../../lib/shareLinks";
import { writeRunTrigger } from "../../lib/runTrigger";
import { assertAdminRequest } from "../../lib/adminGuard";
import {
  loadUserSites,
  userSitesFileError,
  validateNewSite,
  writeUserSitesAtomic,
} from "../../lib/userSites";

export interface AddSiteState {
  errors: Record<string, string>;
  ok: boolean;
}

function userSitesPath(): string {
  const p = process.env.SEO_USER_SITES_PATH;
  if (!p) throw new Error("SEO_USER_SITES_PATH is not set");
  return p;
}

/** Split a textarea/CSV field into trimmed, non-empty terms. */
function splitList(raw: FormDataEntryValue | null): string[] {
  if (!raw) return [];
  return String(raw)
    .split(/[\n,]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export async function addSite(
  _prev: AddSiteState,
  formData: FormData,
): Promise<AddSiteState> {
  await assertAdminRequest();
  const filePath = userSitesPath();
  // A malformed file is refused, not treated as empty: writing
  // [...existing, site] over it would drop every site it held.
  const file = loadUserSites(filePath);
  if (file.state === "malformed") {
    return { errors: { form: userSitesFileError(filePath, file.error) }, ok: false };
  }
  const existing = file.state === "ok" ? file.sites : [];

  // Uniqueness is checked against both already-collected sites (the DB `sites`
  // table, which includes the sites.yaml seeds) and pending user sites.
  const dbConfigs = listSiteConfigs();
  // A removed site is retired, not deleted, and keeps its slug (UNIQUE in
  // `sites`). That slug is only free for the same property, whose re-add
  // restores the history; given to another, the collector's upsert fails.
  const property = String(formData.get("property") ?? "").trim();
  const retiredSlugs = listRetiredSiteConfigs()
    .filter((c) => c.property !== property)
    .map((c) => c.slug);
  const existingSlugs = [
    ...dbConfigs.map((c) => c.slug),
    ...existing.map((s) => s.slug),
    ...retiredSlugs,
  ];
  const existingProperties = [
    ...dbConfigs.map((c) => c.property),
    ...existing.map((s) => s.property),
  ];

  const serpLocationRaw = String(formData.get("serpLocation") ?? "").trim();
  const { site, errors } = validateNewSite(
    {
      property: String(formData.get("property") ?? ""),
      displayName: String(formData.get("displayName") ?? ""),
      brandToken: String(formData.get("brandToken") ?? ""),
      slug: String(formData.get("slug") ?? ""),
      discoverSeeds: splitList(formData.get("discoverSeeds")),
      trendSeeds: splitList(formData.get("trendSeeds")),
      serpLocation: serpLocationRaw || null,
      language: String(formData.get("language") ?? ""),
      ga4PropertyId: String(formData.get("ga4PropertyId") ?? ""),
      analyticsHost: String(formData.get("analyticsHost") ?? ""),
      shareAnalytics: formData.get("shareAnalytics") === "on",
    },
    existingSlugs,
    existingProperties,
  );

  if (!site) return { errors, ok: false };

  // Verify the service account can actually read this property, against the
  // list the collector publishes (the dashboard holds no Google credentials).
  // This turns the old "accepted, then 403 a day later at the next run" trap
  // into an actionable error in the form.
  const accessible = readAccessibleProperties(
    process.env.SEO_ACCESSIBLE_PROPERTIES_PATH,
  );
  const check = checkProperty(site.property, accessible);
  if (check.state === "suggest") {
    return {
      errors: {
        property:
          `The service account can't access ${site.property}, but it can ` +
          `access ${check.suggestion}. Search Console treats the URL-prefix ` +
          `and domain forms as different properties — did you mean ` +
          `${check.suggestion}?`,
      },
      ok: false,
    };
  }
  if (check.state === "not-found") {
    const when = accessible?.fetchedAt
      ? `list checked ${accessible.fetchedAt}`
      : "list not yet fetched";
    return {
      errors: {
        property:
          `The service account can't access this property. Grant it access ` +
          `in Search Console, then use Refresh below and try again (${when}).`,
      },
      ok: false,
    };
  }
  if (site.ga4PropertyId && checkGa4Property(site.ga4PropertyId, accessible) === "not-found") {
    const when = accessible?.fetchedAt
      ? `list checked ${accessible.fetchedAt}`
      : "list not yet fetched";
    return {
      errors: {
        ga4PropertyId:
          `The service account can't read GA4 property ${site.ga4PropertyId}. ` +
          `Add it as a Viewer in GA4 Admin (Property access management), then ` +
          `use Refresh below and try again (${when}).`,
      },
      ok: false,
    };
  }
  // "ok" and "unavailable" both proceed. "unavailable" (the collector has not
  // published the list yet) is a deliberate soft-allow: it falls back to the
  // previous behaviour and lets the first run confirm access, rather than
  // blocking every add before the list ever exists.

  writeUserSitesAtomic(filePath, [...existing, site]);
  revalidatePath("/");
  return { errors: {}, ok: true };
}

export async function removeSite(formData: FormData): Promise<void> {
  await assertAdminRequest();
  const filePath = userSitesPath();
  const slug = String(formData.get("slug") ?? "");
  const file = loadUserSites(filePath);
  if (file.state === "malformed") {
    throw new Error(userSitesFileError(filePath, file.error));
  }
  if (file.state === "missing") return;
  const remaining = file.sites.filter((s) => s.slug !== slug);
  writeUserSitesAtomic(filePath, remaining);
  revalidatePath("/");
}

export interface RunState {
  ok: boolean;
  requestedAt: string | null;
  error: string | null;
}

/**
 * Ask the collector to run a collection now, by writing the trigger file its
 * watcher polls (~15s). Does not run collection itself — the collector is the
 * only writer of the database.
 */
export async function requestCollectionRun(
  _prev: RunState,
  _formData: FormData,
): Promise<RunState> {
  await assertAdminRequest();
  const p = process.env.SEO_RUN_TRIGGER_PATH;
  if (!p) return { ok: false, requestedAt: null, error: "SEO_RUN_TRIGGER_PATH is not set" };
  try {
    const requestedAt = writeRunTrigger(p);
    revalidatePath("/");
    return { ok: true, requestedAt, error: null };
  } catch (e) {
    return { ok: false, requestedAt: null, error: String(e) };
  }
}

export interface RefreshState {
  ok: boolean;
  requestedAt: string | null;
  error: string | null;
}

/**
 * Ask the collector to republish the accessible-property list, by writing the
 * refresh-trigger file its watcher polls (~15s). Used after granting the
 * service account access in Search Console, so the add-site check sees the new
 * property without waiting for a full nightly run. Same fire-and-forget shape
 * as requestCollectionRun; the operator retries the add a moment later.
 */
export async function refreshProperties(
  _prev: RefreshState,
  _formData: FormData,
): Promise<RefreshState> {
  await assertAdminRequest();
  const p = process.env.SEO_REFRESH_TRIGGER_PATH;
  if (!p)
    return { ok: false, requestedAt: null, error: "SEO_REFRESH_TRIGGER_PATH is not set" };
  try {
    const requestedAt = writeRunTrigger(p);
    return { ok: true, requestedAt, error: null };
  } catch (e) {
    return { ok: false, requestedAt: null, error: String(e) };
  }
}

export interface ShareLinkState {
  url: string | null;
  error: string | null;
}

/**
 * Creates a client share link for a site and returns its URL. This is the
 * only time the raw token exists outside the client's hands: the store keeps
 * its hash, so a lost link is revoked and replaced, never shown again.
 */
export async function createShareLinkAction(
  _prev: ShareLinkState,
  formData: FormData,
): Promise<ShareLinkState> {
  await assertAdminRequest();
  const filePath = process.env.SEO_SHARE_LINKS_PATH;
  const base = process.env.SEO_PUBLIC_BASE_URL;
  if (!filePath) return { url: null, error: "SEO_SHARE_LINKS_PATH is not set." };
  if (!base) return { url: null, error: "SEO_PUBLIC_BASE_URL is not set." };

  const config = siteConfigBySlug(String(formData.get("slug") ?? ""));
  if (!config) return { url: null, error: "Unknown site." };
  const label = String(formData.get("label") ?? "").trim();
  if (!label) return { url: null, error: "Give the link a label, e.g. the client's name." };
  if (label.length > 80) return { url: null, error: "Keep the label under 80 characters." };

  try {
    const { token } = createShareLink(filePath, { property: config.property, label });
    revalidatePath("/sites/links");
    return { url: `${base.replace(/\/+$/, "")}/share/${token}`, error: null };
  } catch (e) {
    return { url: null, error: (e as Error).message };
  }
}

/** Revokes a share link; it stops working on the client's next request. */
export async function revokeShareLinkAction(formData: FormData): Promise<void> {
  await assertAdminRequest();
  const filePath = process.env.SEO_SHARE_LINKS_PATH;
  if (!filePath) throw new Error("SEO_SHARE_LINKS_PATH is not set.");
  revokeShareLink(filePath, String(formData.get("id") ?? ""));
  revalidatePath("/sites/links");
}
