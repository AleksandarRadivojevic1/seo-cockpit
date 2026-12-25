# seo-cockpit

An internal SEO command center for a small portfolio of sites.

Every night it takes a snapshot of **Google Search Console** and **Core Web
Vitals** (plus **GA4** and **Microsoft Clarity** for sites that have them) and
keeps the history in SQLite. The dashboard answers three questions: how is each
site doing, what moved, and which searches are worth working on next. The answers
go to clients as a branded report or a read-only live view.

It runs on a home server (a Raspberry Pi 5, arm64) behind LAN and WireGuard. Only
the client share pages are reachable from the internet, through a Cloudflare
tunnel.

![The home page, on demo data](docs/images/overview.png)

## How it works

Two processes share a single SQLite file, and each one has exactly one job.

```
 Collector (Python)          seo.db (SQLite)          Dashboard (Next.js)
   fetches daily      --writes-->  history   --reads-->  analysis, reports,
   (only process that                                    client pages
    touches Google APIs)                                 (read-only)
```

The **collector** is small, boring Python. A new site gets 90 days of history on
its first run. After that every run re-fetches the newest days, because Search
Console revises them, and picks up from the last stored day after an outage. Every
write is an idempotent upsert, so re-running a date never duplicates rows.

The **dashboard** can't corrupt history, and you can rebuild or restart it whenever
you want. All analysis happens at read time in TypeScript, not in the database.

## What it looks for

It compares the last 28 days with the 28 before, per search query:

| Signal | What it means |
|---|---|
| Rising | 10 or more extra impressions |
| Climbing | Average position better by 3 spots or more |
| Emerging | Showing up now, absent before |
| Declining | 10 or more impressions lost, or position worse by 3 spots or more |
| Opportunity | A non-brand query not on page 1 yet, ranked by `impressions × (position − 10) × (1 − CTR)` |
| Cannibalization | Two or more of the site's pages competing for one query |
| Demand gap | A search people make that the site doesn't appear for at all |

Brand and non-brand queries are always kept apart, because non-brand growth is the
truer measure of SEO progress.

## Documentation

[docs/README.md](docs/README.md) has a tour of the dashboard, the exact rules behind
every signal, the collector, share links and reports, operations and development.
[deploy/DEPLOY.md](deploy/DEPLOY.md) is the server install.

## Tech stack

- **Collector:** Python 3.14, `google-api-python-client`, APScheduler
- **Storage:** SQLite
- **Dashboard:** Next.js 16 (App Router), TypeScript, Tailwind, `better-sqlite3`
- **Deploy:** Docker Compose: collector, dashboard, and the tunnel for client links

## Adding a site

Give the collector's service account read access to the site's Search Console
property, then use **Add site** in the dashboard. Sites can also live in
`collector/sites.yaml`, which has a few more options (see
[The collector](docs/03-collector.md#configuration-collectorsitesyaml)).

Keys, client data and the database are never committed. See `.gitignore`.

## License

[MIT](LICENSE), Aleksandar Radivojevic
