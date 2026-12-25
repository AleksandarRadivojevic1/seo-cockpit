# 1 · A tour of the dashboard

## Home (`/`)

![The home page](images/overview.png)

| Part | Shows |
|---|---|
| **Status** | The newest day of search data, and when the collector last ran. When something is wrong, a card names the site and the error. **Run collection now** asks for a run within ~15 s |
| **Numbers** | Clicks, impressions and average position over the last 28 days for the whole portfolio, the change in clicks against the 28 days before (counting only sites with data for both), and how many sites are reporting data |
| **Clicks, last 28 days** | Daily clicks across all sites |
| **Sites** | Every site with its 28-day clicks, "no impressions" or "not collected". Click one to open it |
| **Top opportunities** | The best non-brand queries across every site, ranked by [opportunity score](02-how-it-works.md#opportunity-score). Click the site to open its Opportunities |

Top right: **Leads** (see [Outreach leads](07-outreach.md)), **Share links** and
**Add site**.

## Site page (`/site/<slug>`)

One section at a time. Each has its own address (`?view=search`), so it can be
bookmarked. The header has **Findings**, **Client report** and **Share link** (see
[Share links](04-access-and-sharing.md#share-links)).

### Overview

![A site's overview](images/site-overview.png)

| Panel | What it means |
|---|---|
| **Numbers** | Clicks, impressions, average position and non-brand impressions, last 28 days, with the change against the 28 before |
| **Last 28 days** | Daily clicks, and impressions on the right axis |
| **Rising / Climbing / Emerging / Declining** | What moved between the two windows, five at a time. A list with nothing in it is only named at the bottom. Exact rules in [How it works](02-how-it-works.md#signals) |

### Search

![Where a site's impressions come from](images/site-search.png)

| Panel | What it means |
|---|---|
| **Top pages** | Pages by impressions |
| **Impressions by query type** | Brand, non-brand, and anonymized (impressions Google counted but won't attribute to a query), in total and per day. Non-brand growth is the truer measure of SEO progress |
| **Impressions by country** | Map and list |

### Opportunities

![A site's opportunities](images/site-opportunities.png)

| Panel | What it means |
|---|---|
| **Non-brand queries** | Queries that found the site without its name. The **opportunity** bar is how much upside is left in getting one onto page 1. Page-1 queries are listed too, with an empty bar |
| **Demand you're missing** | Searches people make that the site doesn't appear for at all, by intent: buying, local, questions, general. From Google autocomplete (free) and Google Trends via SerpApi (metered) |
| **Who ranks for what you're missing** | Live Google results for a few of those gaps (SerpApi): who holds them, whether there's a map pack and ads, and "Not in top 10" with the depth actually checked |
| **Cannibalization** | Non-brand queries where two or more of the site's pages compete, and which page should win |

### Visitors

Only for a site with GA4 or Clarity set up. **GA4:** sessions, new users, key events
and engagement for the week, sessions per day, where visits come from, landing pages.
**Clarity:** the last 24 hours of page experience: scroll depth, active time, and
friction such as rage clicks. Clients see a plainer version, and only when you
[allow it](04-access-and-sharing.md#share-links).

### Speed

**Core Web Vitals** are LCP, INP and CLS at the 75th percentile from real Chrome users
(CrUX), or lab values from PageSpeed Insights when CrUX has none. **Lighthouse** is the
performance, accessibility, best practices and SEO scores from one PageSpeed Insights
run, which vary a little between runs.

### How current the data is

The date beside the site's address is the newest collected day. Up to 4 days behind is
normal, given Search Console's lag. After that a badge appears: **Stale** (5–9 days),
**Broken** (10 or more: collection has stopped) or **No data** (never collected). A
site with no data says so and never shows zeros.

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

The PDF is the same page, printed by Chromium inside the dashboard container on
white instead of the screen's paper colour.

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
