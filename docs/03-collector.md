# 3 · The collector

Python package `collector/seocockpit/`, entry point
`python -m seocockpit.schedule`. Small and deliberately boring: it fetches,
normalizes and upserts. No analysis.

## Commands

Run from `collector/` (in the container: `docker exec seo-cockpit-collector python -m seocockpit.schedule …`).

| Command | Does | Cost |
|---|---|---|
| `serve` | The container entry point: the schedule below, forever | free |
| `run` | One collection pass now, then exit | free |
| `run --backfill` | The same with the full 90-day window | free |
| `discover [--site SLUG]` | Demand discovery through Google autocomplete | free |
| `trends [--site SLUG] [--dry-run]` | Rising Google Trends queries for each site's `trend_seeds`. `--dry-run` shows the seeds and remaining credits | **1 SerpApi credit per seed** |
| `serp [--site SLUG] [--limit N] [--keywords a,b] [--dry-run]` | Live SERP checks for keywords the site is missing (auto-selected, diverse across seeds; default 15 per site). `--dry-run` lists them and the cost | **1 SerpApi credit per keyword** |
| `digest [--dry-run]` | Send the weekly digest now; `--dry-run` prints it | free |

Metered commands never run on a schedule. Always `--dry-run` first.

## What `serve` schedules

| When (UTC) | Job |
|---|---|
| Daily 03:00 | Refresh the list of GSC properties the service account can read → collect every site (incremental) → push problems to ntfy → back up the database |
| Mondays 07:00 | Weekly digest to ntfy: each site's movement |
| Every 15 s | Watch `run-now.json`: **Run collection now** in the dashboard writes it; a newer timestamp starts a run. A trigger during a run, or within 10 minutes of the last finished run, is consumed without running (a double click doesn't buy a second pass) |
| Every 15 s | Watch `refresh-properties.json`: the add-site form asks for a fresh property list |

## One collection pass

For each configured site, in its own try/except (one failing site never stops
the others), with a `collection_runs` row:

1. **Search Console**: totals, queries, pages and countries per day for the
   window, upserted. Window: the last **5 days** before the 3-day lag, or
   everything since the newest stored day if that is longer ago, up to 90 days.
   So an outage refills itself. A site with no history yet gets the full **90
   days** (backfill). A failed request is retried for about 15 seconds.
2. **Query × page snapshot** for the last 28 days, replacing the previous one
   (for cannibalization).
3. **Core Web Vitals** for the homepage: field p75 from CrUX (phone), falling
   back to PSI lab values; Lighthouse category scores from PSI. Needs
   `GOOGLE_API_KEY`. A site that collected search data but not CWV is reported
   as a problem.
4. **GA4** (only for a site with `ga4_property_id`): sessions, new users,
   engaged sessions, page views, key events and engagement time per day; the
   same by channel, source / medium, campaign, landing page, device and
   country; and every event name, with `lead_source` when that custom
   dimension is registered. Runs *before* Search Console in its own
   try/except, so neither can fail the other. Window: from 3 days before the
   newest stored GA4 date through yesterday, at most 90 days (first run: 90),
   so an outage refills itself. Reports are filtered to the site's host and
   its `www.` form. GA4 returns nothing for a day with no sessions; the
   collector writes those days as explicit zeros, so a missing row always
   means "not collected". Landing pages are stored as paths, never with a
   query string.
5. **Clarity** (only for a site whose slug has a token in
   `secrets/clarity-tokens.json`): two Data Export calls a day, each covering
   the 24 hours before the call. `totals` gives sessions, users, scroll depth,
   engagement time, friction (share of sessions with rage clicks, dead clicks,
   quick backs, excessive scrolling, error clicks, script errors) and
   site-wide lists by browser, device, OS, country, page title, referrer and
   page. `url` gives the same per page. Clarity allows 10 calls per project per
   day and can never be asked about an older window, so every call is logged
   in `clarity_calls` and every body kept verbatim in `clarity_raw`. A request
   pulled successfully in the last 20 hours is not repeated, and a site makes
   at most 6 calls in any 24 hours, failures included, so "Run now" cannot use
   up the quota. A failed call writes no data; a quiet day is a row of zeros.
   Pages are stored as paths and referrers as hosts. Runs in its own
   try/except, like GA4.

Re-fetching the trailing window every day absorbs Search Console's late
revisions. Every write is an upsert keyed on (site, date, …), so re-runs never
duplicate.

## Configuration: `collector/sites.yaml`

```yaml
db_path: data/seo.db
service_account_path: secrets/service-account.json
sites:
  - property: "sc-domain:example.com"    # exactly as in Search Console
    slug: example                        # URL: /site/example
    display_name: Example
    brand_token: example                 # queries containing it are "brand"
    language: sr                         # client report language: sr or en
    discover_seeds:                      # optional: autocomplete seeds
      - "aplikacija za zakazivanje"
    trend_seeds:                         # optional: SerpApi Trends seeds (metered)
      - "zakazivanje"
    serp_location: "Leskovac, Serbia"    # optional: SerpApi location for SERP checks
    ga4_property_id: "553749505"         # optional: GA4 numeric property id
    analytics_host: "example.com"        # optional: defaults to the property's domain
    share_analytics: true                # optional: show visitors on client share links (only literal true)
```

Without `discover_seeds`, seeds are derived from the site's own page URLs. Hand
seeds are better when page slugs are common words (the comment in the real
`sites.yaml` shows why). `serp_location` is validated against SerpApi's list.

Sites added from the dashboard live in `user-sites.json` (`SEO_USER_SITES_PATH`)
and are merged with `sites.yaml` on every run; a broken entry is skipped, never
fatal. A non-numeric `ga4_property_id` fails loading in `sites.yaml` but is only
ignored (logged) in `user-sites.json`. The dashboard keeps both GA4 keys when it
rewrites that file, and the add-site form sets them for new sites (checking the
GA4 id against the list the collector publishes in `accessible-properties.json`
under `ga4_properties`). The weekly digest adds a "visitors" line for every site
with GA4. A site removed from both is marked inactive, and its history stays.

## Environment

| Variable | Needed for |
|---|---|
| `GOOGLE_API_KEY` | CrUX and PageSpeed Insights (required in the container) |
| `SERPAPI_KEY` | `trends` and `serp` only |
| `NTFY_URL`, `NTFY_TOPIC`, `NTFY_TOKEN` | Alerts and the weekly digest. Unset = off |
| `SEO_BACKUP_DIR` | Backup destination. Unset = no backups |
| `SEO_USER_SITES_PATH`, `SEO_RUN_TRIGGER_PATH`, `SEO_REFRESH_TRIGGER_PATH`, `SEO_ACCESSIBLE_PROPERTIES_PATH` | The shared files with the dashboard |
| `TZ` | `UTC` (the schedule is pinned to UTC anyway) |

The service-account JSON key is mounted read-only from `secrets/` and never
committed. The account needs read access to each GSC property (add it as a user
in Search Console).

## Backups

After every collection: a snapshot through SQLite's online backup API (a
consistent copy even mid-write, unlike a file copy) to
`$SEO_BACKUP_DIR/seo-<date>.db`, keeping the newest **14**. A backup failure is
logged and never turns a good run into a failed one. GSC only keeps about 16
months of history, so a lost day can never be re-fetched: the backups are the
only copy of older data. Restoring: see [Operations](05-operations.md#restoring-a-backup).

## Notifications (ntfy)

Two kinds, on purpose:

- **Problems, right away:** a site whose collection failed, or that got search
  data but no CWV.
- **Weekly digest** (Mondays): each site's movement. It doubles as the "still
  alive" signal.

There's no per-run "all good" message: 365 identical pushes a year teach you to
ignore the channel.

## Why `journal_mode=delete`, not WAL

The dashboard mounts the database read-only, so it physically can't corrupt it.
A read-only SQLite connection to a WAL database still needs to write the `-shm`
file, which a read-only mount forbids. Keeping the default journal mode keeps
that guarantee. Details in DEPLOY.md §3.

Next: [Access, share links and reports](04-access-and-sharing.md)
