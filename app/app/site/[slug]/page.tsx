import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";

import BackLink from "../../../components/BackLink";
import ShareLinkForm from "../../../components/ShareLinkForm";
import SiteDashboard from "../../../components/SiteDashboard";
import { siteConfigBySlug } from "../../../lib/db";
import type { ViewParam } from "../../../lib/siteViews";

const HEADER_LINK =
  "text-sm text-muted-foreground underline-offset-2 transition-colors hover:text-foreground hover:underline";

/**
 * The admin view of one site: the shared dashboard plus the admin header
 * (back to the overview, the findings page, the client report and share
 * links). The client's Live data view renders the same dashboard without any
 * of these.
 */
export default async function SitePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ view?: ViewParam }>;
}) {
  await connection();

  const { slug } = await params;
  const { view } = await searchParams;
  const config = siteConfigBySlug(slug);
  if (!config) {
    notFound();
  }

  return (
    <SiteDashboard
      config={config}
      audience="admin"
      basePath={`/site/${slug}`}
      view={view}
      top={<BackLink href="/">Back to dashboard</BackLink>}
      headerLinks={
        <>
          <Link href={`/site/${slug}/proposal`} className={HEADER_LINK}>
            Findings
          </Link>
          {/* English on the English dashboard; the report it opens is in the
              site's language, with an SR / EN switch. */}
          <Link href={`/site/${slug}/report`} className={HEADER_LINK}>
            Client report
          </Link>
          <ShareLinkForm slug={slug} buttonClassName={HEADER_LINK} />
        </>
      }
    />
  );
}
