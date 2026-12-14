# 5 · Operations

The full server install is [deploy/DEPLOY.md](../deploy/DEPLOY.md) (layout,
secrets, compose services, first backfill, Homepage tile, troubleshooting,
access from outside the LAN). This page is the day-to-day.

## The three containers

| Container | Role | Port |
|---|---|---|
| `seo-cockpit-collector` | `serve`: daily collection, triggers, digest, backups | none |
| `seo-cockpit-dashboard` | Next.js dashboard, database mounted read-only | `8091` → 3000 |
| `seo-cockpit-tunnel` | Cloudflare tunnel for client share links (outbound only) | none |

```bash
docker logs --tail 100 seo-cockpit-collector
docker exec seo-cockpit-collector python -m seocockpit.schedule run       # collect now
cd ~/server && docker compose up -d --build seo-cockpit-collector seo-cockpit-dashboard   # after a git pull
```

## Adding a site

**From the dashboard** (no redeploy):

1. In Search Console, add the collector's service account as a user of the
   property (read access is enough).
2. **Add site** → property, name, slug, brand token, language. If the form says
   the service account can't read the property, click **Refresh** after
   granting access (the collector republishes the list within ~15 s).
3. **Run collection now**, or wait for 03:00 UTC. The first run backfills 90
   days. Until then the site shows as awaiting collection; if the run fails, the
   error is shown.

**Visitor analytics (GA4)**, optional, once per site:

1. In the service account's GCP project, enable the **Google Analytics Data
   API** (once for all sites).
2. In GA4 Admin → Property access management, add the service account's email
   as **Viewer**. Note the numeric property id.
3. New site: fill in the GA4 fields under **Advanced** in the add-site form
   (the form checks the service account can read the property). Existing site:
   add `ga4_property_id` (and `analytics_host` if the site is not served on the
   Search Console domain, `share_analytics: true` to show the client) to its
   entry in `sites.yaml` or `user-sites.json`.
4. Run collection. GA4 backfills 90 days on its first run, and the site page
   gets a Visitors (GA4) section. Client share links never show it.
5. For sites you build: mark form submits, WhatsApp clicks and bookings as key
   events, register `lead_source` as an event-scoped custom dimension, and turn
   on the internal-traffic filter.

**Page experience (Clarity)**, optional, once per site:

1. A Clarity project admin opens Settings → Data Export → Generate new API
   token, and passes it to you privately.
2. Add it to `secrets/clarity-tokens.json` on the Pi, keyed by the site's slug,
   without echoing it (it stays out of shell history and the screen):

   ```bash
   cd ~/server/seo-cockpit/secrets && read -rsp 'Clarity token: ' T; echo; export T
   python3 -c 'import json,os,sys; p="clarity-tokens.json"; d=json.load(open(p)) if os.path.exists(p) else {}; d[sys.argv[1]]=os.environ["T"]; os.umask(0o077); json.dump(d,open(p,"w"),indent=2)' SLUG
   unset T; chmod 600 clarity-tokens.json
   ```

   Replace `SLUG` with the site's slug, e.g. `deimos-agency`.
3. The next collection run pulls it, and the admin site page gets a Page
   experience (Clarity) section. Client share links never show it.

**In config** (for seeds, SERP location and anything version-controlled): add
an entry to `collector/sites.yaml` (see [The collector](03-collector.md#configuration-collectorsitesyaml)),
pull on the server, recreate the collector.

## Removing a site

Remove it from `sites.yaml` or the dashboard. It's marked inactive and drops off
the dashboard; its history stays in the database, and its share links stop
working.

## Demand and SERP data (metered)

```bash
docker exec seo-cockpit-collector python -m seocockpit.schedule discover               # free
docker exec seo-cockpit-collector python -m seocockpit.schedule trends --dry-run       # see the cost first
docker exec seo-cockpit-collector python -m seocockpit.schedule serp --site example --dry-run
```

Nothing metered runs on a schedule.

## Restoring a backup

Snapshots are `seo-<date>.db` in the backup directory (14 kept). DEPLOY.md
§1b "Restoring a snapshot" has the exact commands. In short: stop the collector,
keep the current file aside, copy the snapshot to `data/seo.db`, start the
collector, and let the next run re-fetch the days since the snapshot (the
incremental window covers 5 days; run `run --backfill` if the gap is longer).

## Alerts you can get

| Push | Meaning |
|---|---|
| Collection failed for *site* | GSC refused or errored. Usually the service account lost access, or the property form is wrong (`sc-domain:` vs `https://…/`) |
| Search data but no CWV for *site* | CrUX and PSI both failed; check `GOOGLE_API_KEY` and quota |
| GA4 failed for *site* | Usually a 403: the service account is not a Viewer on the GA4 property, or the Data API is not enabled in its GCP project. Search data is unaffected |
| Clarity failed for *site* | `HTTP 401`/`403`: the token was revoked or belongs to another project; make a new one. `HTTP 429`: the day's 10 calls are gone (something else is using the token). `call cap reached`: six calls failed within 24 hours; read the errors before them. Search data is unaffected |
| Weekly digest (Monday 07:00 UTC) | Normal. If it stops arriving, the collector isn't running |

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| Dashboard says "Not found" | You used a host not listed in `SEO_INTERNAL_HOSTS` |
| Dashboard asks for a password and refuses it | Wrong `SEO_DASHBOARD_USER` / `SEO_DASHBOARD_PASSWORD` in `~/server/.env` |
| A site is **Stale** or **Broken** | Collection hasn't succeeded for 5+ or 10+ days: check the collector logs and the health panel |
| A site shows 403 in the health panel | The service account can't read that property |
| Panels say "not collected yet" | Normal for features that need a run (CWV, cannibalization) or a metered command (demand from Trends, SERP) |
| "Progress" in the report is empty | Needs about two months of history |
| Client link 404s | Revoked, or the site was removed. Create a new link |
| Run collection now does nothing | A run finished less than 10 minutes ago, or one is in progress |

Next: [Development](06-development.md)
