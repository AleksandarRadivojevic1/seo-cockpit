# 7 · Outreach leads

A small pipeline for cold outreach to local businesses, at `/leads` (the **Leads**
link in the overview header). It is a tracker and a message-drafting aid.
**Nothing in it sends a message**: no WhatsApp API, no scheduler, no outbound
request of any kind. You open the draft in WhatsApp yourself and press Send.

## What it tracks

| Field | Notes |
|---|---|
| Business, contact name | Business is required |
| Phone | Any Serbian format (`064 123 4567`, `+381 64 123 4567`, `00381…`); other country codes need `+` |
| Source | Free text with suggestions: Google Maps, Referral, Instagram, Facebook, Other |
| Niche | Free text, e.g. "frizerski salon"; for filtering and your own use |
| Status | New → Contacted → Demo requested → Demo sent → Won / Lost (any order is allowed) |
| Follow-up date | Open leads are sorted by it; overdue and today are highlighted |
| Demo | A link to the hosted demo, and/or an uploaded file (see below) |
| Notes | Free text |

The list puts open leads first (earliest follow-up first) and won / lost at the
bottom. Filter by status, or search business, niche, source and phone.

## The message draft

Each lead has a draft in Serbian (Latin script, formal "Vi"), offering a free
demo site within 24 hours, with no obligation and an easy way to say no. It
follows the lead's name, business and source until you edit it by hand; an
edited draft is saved with the lead, and **Reset to template** goes back.

**Open in WhatsApp** is a plain link, `https://wa.me/<number>?text=<draft>`,
that opens in a new tab with the text filled in. The link is rebuilt as you
type. Nothing is sent until you press Send in WhatsApp. Afterwards press
**I sent it** on the lead: it logs the time and moves a *New* lead to
*Contacted*. That button records your say-so; it cannot know whether you sent.

Set `SEO_OUTREACH_SENDER` (e.g. `Aleksandar iz Deimos agencije`) to have the
draft introduce you; unset, the introduction line is left out.

Unsolicited commercial messages are regulated; keep the opt-out line, message
people one at a time, and stop when asked.

## Demo files

Attach the generated demo as a link (host it anywhere you like and paste the
URL), or upload an `.html`, `.zip` or `.pdf` file up to 10 MB. Uploads are kept
in `config/lead-demos/<lead id>/` and can only be downloaded by you, from the
lead page, as an attachment. They are never served publicly: to show a demo to
the lead, host it and use the link.

## Where it lives

`config/leads.json` (`SEO_LEADS_PATH`), in the dashboard's read-write `config/`
mount, with the previous version kept as `leads.json.bak`. It holds phone
numbers, so it is gitignored territory like the rest of `config/`: back it up,
never commit it. A hand edit that breaks the JSON pauses adding and editing and
shows the parse error, the same as `user-sites.json`. `seo.db` is untouched.

The page is part of the admin app: behind Basic auth, and a 404 on the public
tunnel hostname.

Back to the [index](README.md).
