# 1 · A tour of the dashboard

## Portfolio overview (`/`)

![Overview](images/overview.png)

| Part | Shows |
|---|---|
| **Header** | When data was last collected, **Run collection now** (asks the collector for a run within ~15 s), **Add site**, **Share links**, **Leads** (see [Outreach leads](07-outreach.md)) |
| **KPI row** | Clicks, impressions and average position over the last 28 days for the whole portfolio, the change in clicks against the 28 days before, and how many sites are reporting data |
| **Portfolio clicks / 28d** | Daily clicks across all sites |
| **Top opportunities** | The best non-brand queries across every site, ranked by opportunity score (see [How it works](02-how-it-works.md#opportunity-score)) |
| **Collector** | Health of the last run: running, late or failed, per site |
| **Sites** | Every site with its 28-day clicks, "no impressions" or "not collected". Click one to open it |

## Site page (`/site/<slug>`)

![The top of a site page](images/site-top.png)

The whole page, top to bottom:

<img src="images/site-full.png" width="550" alt="Full site page">

| Panel | What it means |
|---|---|
| **Share with client** | Create a read-only link for the client (see [Share links](04-access-and-sharing.md#share-links)) |
| **Trend chart** | Daily clicks and impressions (right axis) for the last 28 days |
| **Non-brand queries** | Queries that found the site without its name, with impressions, position, CTR and an **opportunity** bar: how much upside is left in getting it onto page 1. Page-1 queries are listed too, with an empty bar |
| **Rising / Climbing / Emerging / Declining** | Movement between the last 28 days and the 28 before. Exact rules in [How it works](02-how-it-works.md#signals) |
| **Top pages** | Pages by clicks |
| **Impressions by query type** | Brand, non-brand, and anonymized (impressions Google counted but won't attribute to a query) |
| **Query type over time** | The same split per day; non-brand growth is the truer measure of SEO progress |
| **Core Web Vitals** | LCP, INP, CLS at the 75th percentile from real Chrome users (CrUX), or PSI lab values when CrUX has none, colored good / needs work / poor |
| **Lighthouse categories** | Performance, accessibility, best practices, SEO from one PageSpeed Insights run (lab data, varies between runs) |
| **Demand you're missing** | Searches people make that the site doesn't appear for at all, from Google autocomplete (free) and Google Trends via SerpApi (metered), tagged buying / local / question / general |
| **Who ranks for what you're missing** | Live Google results for a few of those gaps (SerpApi): who holds them, whether there's a map pack and ads, and "Not in top 10" with the depth actually checked |
| **Cannibalization** | Queries where two or more of the site's pages compete, and which page should win |
| **Impressions by country** | Map and table |

The badge next to the title says how current the data is, from the newest
collected day: **Fresh** (up to 4 days behind, normal given GSC's lag),
**Stale** (5–9 days), **Broken** (10+ days: collection has stopped) or
**No data** (never collected). A site with no data shows empty states, never zeros:

<img src="images/site-empty.png" width="650" alt="A site with no data yet">

## Findings (`/site/<slug>/proposal`)

![Findings](images/findings.png)

A print-friendly summary in Markdown: totals, opportunities, movement,
brand split, top pages, Core Web Vitals. **Copy as Markdown** puts it on the
clipboard for a proposal or an email.

## Client report (`/site/<slug>/report`)

A branded multi-page report for the client, in **Serbian** (default) or
**English** (SR / EN toggle), with **Save as PDF**. Sections: summary, progress
(needs about two months of history), impressions over time, opportunities,
movement, brand split, top pages, demand you're missing, competition.

<p>
<img src="images/report.png" width="400" alt="Report in Serbian">
<img src="images/report-en-cover.png" width="400" alt="Report cover in English">
</p>

The PDF is rendered by Chromium inside the dashboard container, so it looks
exactly like the page.

## Add a site (`/sites/add`)

![Add a site](images/add-site.png)

Register a site without editing config or redeploying: GSC property (in the
exact form GSC uses: `sc-domain:example.com` or `https://example.com/`), display
name, slug, brand token, report language. The form checks the property against
the list of properties the collector's service account can actually read, and
suggests the right form if you typed the other one. The new site is collected on
the next run (or **Run collection now**), with a 90-day backfill.

## Share links (`/sites/links`)

![Share links](images/share-links.png)

Every client link: label, site, created, status, **Revoke**. The token itself is
never stored or shown again after creation.

Next: [How it works](02-how-it-works.md)
