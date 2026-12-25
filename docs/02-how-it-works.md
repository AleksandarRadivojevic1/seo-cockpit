# 2 · How it works

## Two processes, one database

```mermaid
flowchart LR
    subgraph google[" Google and friends "]
        gsc["Search Console API"]
        crux["CrUX + PageSpeed Insights"]
        visits["GA4 + Clarity<br/>(per site, optional)"]
        ac["Autocomplete (free)"]
        serpapi["SerpApi (metered):<br/>Trends + live SERPs"]
    end
    subgraph pi[" Home server "]
        col["Collector (Python)<br/>daily 03:00 UTC"]
        db[("seo.db<br/>SQLite")]
        dash["Dashboard (Next.js)<br/>read-only, :8091"]
        cfg["/config<br/>user-sites.json · share-links.json<br/>run-now.json · refresh-properties.json"]
        bak[("backups<br/>14 snapshots")]
    end
    you["You (LAN / WireGuard,<br/>Basic Auth)"]
    client["Client (share link,<br/>via Cloudflare tunnel)"]

    gsc --> col
    crux --> col
    visits --> col
    ac --> col
    serpapi -. "only when you run it" .-> col
    col -- "only writer" --> db
    col --> bak
    db -- "read-only mount" --> dash
    dash -- "writes" --> cfg
    cfg -- "read / watched" --> col
    you --> dash
    client --> dash
```

- The **collector** is the only process that talks to Google, Clarity or SerpApi,
  holds their keys, and writes `seo.db`. Every write is an idempotent
  upsert, so re-collecting a day never duplicates rows.
- The **dashboard** mounts the database read-only. It can't corrupt history;
  rebuild or restart it any time. All analysis (windows, signals, scores,
  brand split, cannibalization) happens at read time in TypeScript.
- They talk through **small JSON files** in `/config`, never over the network:
  the dashboard writes "please run now" or "a new site was added", and the
  collector watches for them.

## The tables

| Table | Key | Holds |
|---|---|---|
| `totals_daily` | site, date | Clicks, impressions, CTR, position for the whole site per day |
| `query_daily` | site, date, query | The same per query |
| `page_daily` | site, date, page | The same per page |
| `country_daily` | site, date, country | The same per country |
| `query_page_snapshot` | site, query, page | Which pages rank for which query over the last 28 days, replaced every run (input to cannibalization) |
| `cwv_snapshots` | site, url, captured_at | LCP / INP / CLS p75, source (`crux` or `psi`), form factor, four Lighthouse scores |
| `demand_keywords` | site, keyword, source | Discovered searches: autocomplete rank, Trends rising %, first / last seen. **NULL means "not measured", never 0** |
| `serp_checks` / `serp_results` | site, keyword, checked_at | One row per SERP actually looked at (a failed check writes nothing), and its organic results |
| `ga4_daily`, `ga4_breakdown_daily`, `ga4_event_daily` | site, date, … | Visitors per day, split by channel, source, landing page and so on, and by event |
| `clarity_*` | site, window_end, … | Page experience per 24-hour pull, plus every call made and its raw body |
| `sites` | property | Display name, slug, brand token, report language, and flags: active, GA4, Clarity, visitors shared with the client |
| `collection_runs` | id | Each run per site: start, finish, rows written, status, error |

`site` in every table is the GSC property string (`sc-domain:example.com` or
`https://example.com/`), exactly as GSC knows it.

## The two windows

Every comparison uses two 28-day windows, ending **3 days before today**
because Search Console data takes 2–3 days to settle:

```
                 prior window (28 days)          recent window (28 days)       lag
  ───────────|─────────────────────────────|─────────────────────────────|────────| today
```

Per query, impressions and clicks are summed over a window and the position is
the impression-weighted average.

## Signals

Computed per query in `app/lib/analysis/signals.ts`. Queries with fewer than **2
impressions** in the recent window are ignored as noise.

| Signal | Rule |
|---|---|
| **Emerging** | In the recent window, absent from the prior one |
| **Rising** | Impressions up by **10 or more** |
| **Climbing** | Average position improved by **3 or more** spots |
| **Declining** | Impressions down by 10 or more, **or** position worse by 3 or more, unless the query is rising |
| **Non-brand** | Doesn't contain the site's brand token (diacritics folded, so "optika" matches "Optika") |

A query can be rising and climbing at once, but never rising and declining: one
that starts showing for many more searches usually gains them at worse positions,
which pulls its average down without anything being lost. Each list is capped at 50
entries.

A query that vanished completely has no recent impressions, so it is in none of the
lists.

## Opportunity score

```
score = impressions × max(0, position − 10) × (1 − CTR)
```

Lots of impressions, far from page 1, few clicks: big score. A query already
on page 1 (position 10 or better) scores 0: it's listed as "you already rank
for this", not as remaining upside.

## Brand split

Recent-window impressions and clicks are split into **brand**, **non-brand**
and **anonymized** (impressions Google reports for the site total but won't
attribute to any query, typically rare searches). The headline number is
non-brand growth against the prior window, because brand searches grow with
fame, not with SEO.

## Cannibalization

From `query_page_snapshot`: a query is cannibalized when **two or more pages**
each have at least **10 impressions** for it and the runner-up has at least
**20 %** of the leader's impressions. The panel names the page that should win and the
impressions at stake.

Brand queries are left out. For a search of the site's own name Google shows several
of its pages under one result, which looks the same in the data and is good news.

## Demand gaps

Search Console can only report searches a site already appears for, so it can't
say what's missing. The collector fills that in:

- **Autocomplete** (free, unmetered): suggestions for seed terms, ranked by
  Google's own ordering. The rank is a weak popularity hint, not a volume.
- **Google Trends via SerpApi** (metered, 1 credit per seed): related rising
  queries with growth %, or "Breakout".

Keywords the site has **ever** ranked for are dropped, the rest are tagged by
intent (buying, local, question, general) with simple Serbian word lists.

## SERP checks

For a sample of demand gaps, a live Google search via SerpApi (metered, 1
credit each) records the top organic results, whether there's a map pack and
ads, and the site's own position. "Not in top 10" always states the depth that
was actually checked. Domains are classified (marketplace, social, content,
competitor) in the dashboard, so the classification can be revised without
spending credits again.

## Freshness and health

- **Per site:** up to 4 days behind is fresh, then Stale (5–9), Broken (10+), or No
  data.
- **Collector:** the status line on the home page compares the last run with the
  schedule (03:00 UTC plus a 2-hour grace). Failed sites are listed with their
  error.

Next: [The collector](03-collector.md)
