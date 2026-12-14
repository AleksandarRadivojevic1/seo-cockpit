# 4 · Access, share links and reports

## Who can reach what

Every request goes through `app/proxy.ts`, which asks `decideAccess()` in
`app/lib/access.ts`:

```mermaid
flowchart TD
    r["Request"] --> share{"GET / HEAD under /share/ ?"}
    share -- yes --> s["share: the page checks the token<br/>(no-referrer, noindex headers)"]
    share -- no --> internal{"Host is internal?<br/>(SEO_INTERNAL_HOSTS, or loopback)"}
    internal -- no --> nf["404 Not found"]
    internal -- yes --> auth{"Basic auth OK?<br/>(or SEO_DASHBOARD_PASSWORD unset)"}
    auth -- yes --> allow["allow: the full admin app"]
    auth -- no --> ch["401 challenge"]
```

| Who | Reaches it as | Gets |
|---|---|---|
| You | `http://192.168.1.156:8091` (LAN or WireGuard) | Everything, after the Basic Auth login (`SEO_DASHBOARD_USER` / `SEO_DASHBOARD_PASSWORD`) |
| A client | `https://clients.deimos.agency/share/<token>` through the Cloudflare tunnel | Their own report and a read-only live view. **Every other path is a 404**, never 401 or 403, so nothing confirms what exists |
| The dashboard's own Chromium (PDFs) | Loopback | Always internal; admin PDFs carry a render token derived from the password |

Rules worth knowing:

- With `SEO_INTERNAL_HOSTS` **unset**, every host is internal (the behaviour
  before share links existed). Set it in production.
- With `SEO_DASHBOARD_PASSWORD` **unset**, auth is off. The startup log says
  which: `[auth] Basic auth enabled…` or `…unset — auth disabled (dev mode)`.
- Only GET / HEAD are open on `/share/`. A server action is a POST to a page
  path, so allowing other methods there would expose admin actions.
- **"Not found" on your own dashboard** means you used a host that isn't in
  `SEO_INTERNAL_HOSTS` (e.g. `piserver:8091`). Add it and recreate the
  dashboard container.

## Share links

On a site page, **Share with client** → label → **Create link**:

![Creating a link](images/share-create.png)

- The token is 32 random bytes (43 base64url characters). Only its **SHA-256**
  is stored in `share-links.json`, so the file is never a list of working links.
- The URL is shown **once**. A lost link is revoked and replaced, never recovered.
- Links don't expire. **Revoke** on `/sites/links` kills one; removing a site
  stops all of its links.
- The token alone decides which site is shown.

What the client sees: the report (in the site's language, with an SR / EN
switch and PDF download) and a **Live data** tab, a read-only version of the
site page:

<img src="images/share-live.png" width="500" alt="The client's live data view">

**Visitor analytics on the Live data tab** appear only for a site with
`share_analytics: true` (off by default) and a GA4 property. The client gets a
"Website visitors" section: sessions, new users, enquiries and engagement for
the week, a 90-day sessions chart, how visitors found the site (GA4 channel),
first pages visited, and key events in plain words. They never see campaign
names, source / medium, `lead_source` values, GA4 ids, collection errors or
links into GA4; your admin "Visitors (GA4)" section is never rendered for them.
Clarity's "Page experience" section is admin only too, whatever
`share_analytics` says.

## The client report

`/site/<slug>/report` (and the same report on a share link):

- **Language:** the site's `language` from config (Serbian by default),
  switchable to English. All strings are translated, not just labels.
- **Sections:** summary (clicks, impressions, average position, change);
  progress (needs about two months of history); impressions over time;
  opportunities; movement; brand split; top pages; demand you're missing;
  competition from SERP checks.
- **PDF:** generated server-side by Chromium in the dashboard image
  (`CHROMIUM_PATH`), from the same page, so what you see is what the client gets.
- The numbers come from `buildReportData()`, the same function the agents'
  digest uses, so a PDF and an agent ticket can never disagree.

## The agent digest

`GET /api/agent/digest` returns a JSON digest of every active site
(`?site=<slug>` for one; `&track=<query>`, up to 20, to follow specific queries
whatever their rank). It's for the LLM agents in [agents/](../agents/README.md),
called over loopback on the server. It sits behind the same internal-host and
auth rules as the rest of the admin app.

Next: [Operations](05-operations.md)
