# 6 · Development

## Layout

```
collector/
  seocockpit/
    schedule.py     CLI + APScheduler entry point (run, serve, discover, trends, serp, digest)
    collect.py      one collection pass over every site
    gsc.py          Search Console fetch + normalize
    cwv.py          CrUX + PageSpeed Insights fetch + normalize
    ga4.py          GA4 Data API fetch + normalize
    clarity.py      Microsoft Clarity export: quota guard, fetch, parse
    demand.py       autocomplete and Trends (SerpApi) discovery
    serp.py         live SERP checks (SerpApi)
    db.py           schema, migrations, upserts (the only writer of seo.db)
    config.py       sites.yaml + user-sites.json → typed Config
    properties.py   publishes the GSC properties the service account can read
    notify.py       ntfy alerts and the weekly digest
    backup.py       online-backup snapshots and retention
  tests/            pytest, with recorded API fixtures
  sites.yaml        the site list
app/                Next.js 16 dashboard
  app/              routes: /, /site/[slug] (+ proposal, report, report/pdf), /sites/add, /sites/links, /leads (+ [id], [id]/demo),
                    /share/[token] (+ live, report/pdf), /api/agent/digest
  lib/              db access (better-sqlite3, read-only), analysis/ (windows, signals, score, brand,
                    cannibalization, demand, serp, geography), report/, access + auth, share links
  components/       panels; site/ has the site page's sections, charts/ the vendored Bklit charts (visx)
  proxy.ts          access control for every request
  scripts/          seed-demo-db.ts, gen-iso-3166.ts
  tests/            vitest
agents/             LLM agent prompts and tools (Paperclip)
deploy/             Dockerfiles, compose snippet, DEPLOY.md
docs/               this documentation, plus design specs and plans in docs/superpowers/
```

## Running the dashboard on demo data

Never point a dev dashboard at the real database to try things out. Use the
demo one:

```bash
cd app
node --experimental-strip-types scripts/seed-demo-db.ts /tmp/demo.db
SEO_DB_PATH=/tmp/demo.db npm run dev
```

The first `npm run dev` or `npm run build` downloads General Sans, the client
report's typeface, from Fontshare. Its licence allows using it but not
redistributing it, so the file stays out of this public repo. The logo files in
`app/public/` are unchanged copies from the Deimos brand kit.

Open **`http://localhost:3000`**, not `127.0.0.1`: Next 16's dev server refuses
client scripts from an origin it doesn't recognize, and every chart stays blank.

The demo DB has four sites covering the edge cases: rich data (Demo Optika, which
fills every panel except Clarity), thin data (Demo SaaS), all-zero rows (Demo Zero)
and no rows (Demo Blank). Its tables come from the collector's own schema.

To exercise add-site, share links or "Run collection now", point the file
variables at a scratch folder so nothing touches real config:

```bash
SEO_USER_SITES_PATH=/tmp/sc/user-sites.json SEO_SHARE_LINKS_PATH=/tmp/sc/share-links.json SEO_LEADS_PATH=/tmp/sc/leads.json \
SEO_RUN_TRIGGER_PATH=/tmp/sc/run-now.json SEO_REFRESH_TRIGGER_PATH=/tmp/sc/refresh.json \
SEO_ACCESSIBLE_PROPERTIES_PATH=/tmp/sc/accessible.json SEO_PUBLIC_BASE_URL=http://localhost:3000 \
SEO_DB_PATH=/tmp/demo.db npm run dev
```

## Tests

```bash
cd app && npx vitest run
cd collector && pip install -r requirements-dev.txt && pytest
```

CI (`.github/workflows/`) runs both on every pull request and on `main`: the
collector on Python 3.14 (`pytest`), the dashboard on Node 24 (`vitest`, `next
typegen`, `tsc --noEmit`, `eslint`), matching the Docker images.

The collector tests use recorded API responses (`tests/fixture_*.json`), so
they never call Google or SerpApi. There are also tests that check the compose
snippet, the CI workflow, the requirements lock and the deploy docs stay
consistent.

## Rules the code keeps

- **The collector is the only writer of `seo.db`;** the dashboard and the agents
  only read.
- **NULL means "not measured".** Never render or store a missing measurement
  as 0. Empty states say "not collected yet", never "0". The chart library prints
  0 for a missing day, so every `ChartTooltip` gets its rows from `tooltipRows()`.
- **Metered calls are explicit.** Nothing that spends SerpApi credits runs on a
  timer, and every metered command has `--dry-run`.
- **A failed check writes nothing,** so "we couldn't look" can't be confused with
  "we looked and found nothing".
- **Analysis at read time.** Thresholds live in `app/lib/analysis/` and can
  change without touching stored data.
- **One source for client numbers:** the report and the agent digest both use
  `buildReportData()`.
- **Diacritics are folded** the same way on both sides (`fold_diacritics` in
  Python, `foldDiacritics` in TypeScript) for brand matching and demand dedupe.

Design specs and implementation plans for each feature are in
`docs/superpowers/specs/` and `docs/superpowers/plans/`.

Back to the [index](README.md).
