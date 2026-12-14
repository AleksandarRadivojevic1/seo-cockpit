# seo-cockpit documentation

An SEO command center for a portfolio of sites: a Python **collector** pulls
Google Search Console, Core Web Vitals and demand data into SQLite every day,
and a read-only Next.js **dashboard** turns it into trends, opportunities,
findings and branded client reports.

The [README](../README.md) is the overview; [deploy/DEPLOY.md](../deploy/DEPLOY.md)
is the step-by-step home-server install; [agents/README.md](../agents/README.md)
covers the optional LLM agents. These pages go into detail.

| Page | Read it when |
|---|---|
| [1 · A tour of the dashboard](01-tour.md) | You want to see every screen and what each panel means |
| [2 · How it works](02-how-it-works.md) | You want the architecture, the data, and the exact rules behind rising / climbing / striking distance |
| [3 · The collector](03-collector.md) | You're running, scheduling or configuring collection, demand discovery or SERP checks |
| [4 · Access, share links and reports](04-access-and-sharing.md) | You're giving a client a link or a PDF, or changing who can reach what |
| [5 · Operations](05-operations.md) | Adding a site, backups, alerts, troubleshooting |
| [6 · Development](06-development.md) | Running it locally on demo data, tests, conventions |
| [7 · Outreach leads](07-outreach.md) | You're tracking prospects and drafting WhatsApp outreach |

![The portfolio overview](images/overview.png)

## About the screenshots

All screenshots use the **demo database** made by `app/scripts/seed-demo-db.ts`
(sites "Demo Optika", "Demo SaaS", "Demo Zero", "Demo Blank" on `.test`
domains), plus a few invented pages, Core Web Vitals, demand keywords and one
SERP check added for the docs. No real site's Search Console data appears here.
