import type { ReactNode } from "react";

import ReportChart from "./ReportChart";
import ReportTable from "./ReportTable";
import type { ReportData } from "../../lib/report/data";
import { reportFormat } from "../../lib/report/format";
import { reportStrings, type ReportLanguage } from "../../lib/report/language";

/** A share of the total, or an em dash when the total is zero. */
function share(value: number, total: number, percent: (fraction: number) => string): string {
  return total > 0 ? percent(value / total) : "—";
}

/** Full URLs are unreadable in a table column; the path is what identifies a page. */
function pathOf(url: string): string {
  try {
    const { pathname, search } = new URL(url);
    return `${pathname}${search}` || "/";
  } catch {
    return url;
  }
}

/** Directional caret for a metric delta — a drawn mark, not a ▲/▼ glyph. */
function Caret({ up }: { up: boolean }) {
  return (
    <svg width="9" height="9" viewBox="0 0 10 10" fill="none" aria-hidden="true">
      <path d={up ? "M5 2 8.5 7.5H1.5z" : "M5 8 1.5 2.5h7z"} fill="currentColor" />
    </svg>
  );
}

/** The arrow in "from → to". Drawn, because General Sans has no arrow glyph. */
function Arrow() {
  return (
    <svg width="18" height="8" viewBox="0 0 18 8" fill="none" aria-hidden="true">
      <path d="M0 4h17M13.5.8 17 4l-3.5 3.2" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}

/** A mark from the Deimos brand kit, copied unchanged into public/. */
function Mark({ file, alt, className, width, height }: {
  file: string;
  alt: string;
  className?: string;
  width: number;
  height: number;
}) {
  // An SVG gains nothing from next/image, and lazy loading could miss print.
  // Low priority keeps React from adding a preload link for each small file.
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={`/${file}.svg`} alt={alt} className={className} width={width} height={height} fetchPriority="low" />
  );
}

/** One before→after line in the growth section. A percentage rides along for
 *  clicks and impressions; a zero baseline shows "new" instead of an infinite
 *  number. Position passes `deltaPct: undefined` — its direction is carried by
 *  the numbers alone, since a "−60%" on a rank that improved reads as a loss. */
function GrowthRow({
  label,
  before,
  after,
  deltaPct,
  newLabel,
  percent,
}: {
  label: string;
  before: string;
  after: string;
  deltaPct?: number | null;
  newLabel: string;
  percent: (fraction: number) => string;
}) {
  return (
    <div className="rb-growth-row">
      <span className="rpt-label">{label}</span>
      <span className="val">
        <span className="from">{before}</span>
        <Arrow />
        {after}
      </span>
      {deltaPct === undefined ? null : deltaPct === null ? (
        <span className="rb-delta">{newLabel}</span>
      ) : deltaPct === 0 ? null : (
        <span className="rb-delta">
          <Caret up={deltaPct > 0} />
          {percent(Math.abs(deltaPct) / 100)}
        </span>
      )}
    </div>
  );
}

/**
 * The client report document, in Serbian or English.
 *
 * A print document that happens to be served over HTTP: it looks the same in
 * light and dark mode, the only interactive elements live in the screen-only
 * `toolbar`, and the PDF never splits a section across a page. Its look is
 * the Deimos brand guide's; the styles are in app/globals.css.
 *
 * `lang` is declared on the root so hyphenation, screen readers and the PDF
 * know the language; the root layout's `<html lang="en">` is wrong for a
 * Serbian report. The admin report page and piece 2's share page both render
 * this component; only their `toolbar` differs.
 */
export default function ReportDocument({
  data: d,
  lang,
  toolbar,
}: {
  data: ReportData;
  lang: ReportLanguage;
  toolbar?: ReactNode;
}) {
  const t = reportStrings(lang);
  const f = reportFormat(lang);
  // The measured span, not the nominal 28 days: optika-cajs once held 17, and
  // a header claiming 28 would have been false.
  const period = d.measuredStart && d.measuredEnd ? f.period(d.measuredStart, d.measuredEnd) : "—";

  return (
    <div lang={lang} className="report">
      {toolbar ? (
        <div className="flex flex-wrap items-center justify-end gap-4 px-5 pt-5 sm:px-[20mm] print:hidden">
          {toolbar}
        </div>
      ) : null}

      <div className="report-cover">
        <div className="rc-top">
          <Mark
            file="deimos-horizontal-small-color-dark"
            alt="Deimos"
            className="rc-logo"
            width={200}
            height={46}
          />
          <span className="rpt-label">{t.docTitle}</span>
        </div>
        <div className="rc-scale" aria-hidden="true">
          <Mark file="deimos-signature-color-dark" alt="" width={324} height={80} />
          <div className="rc-scale-labels rpt-label">
            <span>Mars<br />R {f.decimal(3389.5)} km</span>
            <span>{t.phobos}<br />{f.int(9377)} km</span>
            <span>Deimos<br />{f.int(23460)} km</span>
          </div>
        </div>
        <h1 className="rc-client">{d.siteName}</h1>
        <p className="rc-period">{period}</p>
        <div className="rc-foot">
          <div>
            <div className="rpt-label">{t.preparedBy}</div>
            {t.author}
          </div>
          <a href={`https://${t.authorSite}`}>{t.authorSite}</a>
        </div>
      </div>

      <div className="report-body">
        <div className="rb-head">
          <Mark
            file="deimos-horizontal-small-color-light"
            alt="Deimos"
            className="rb-logo"
            width={148}
            height={34}
          />
          <div className="rpt-label">
            {d.siteName} · {t.docTitle} · {period}
          </div>
        </div>

        {/* "Nothing was collected" and "everything was collected and the answer
            is zero" are different statements about the world, and the client
            deserves the honest one. */}
        {d.dataState === "not-collected" && <p className="rb-lead">{t.notCollected}</p>}
        {d.dataState === "zero" && <p className="rb-lead">{t.measuredZero}</p>}

        <section>
          <h2>{t.summary}</h2>
          <div className="rb-kpis">
            <div className="rb-kpi">
              <div className="n">{f.int(d.clicks.recent)}</div>
              <div className="rpt-label">{f.plural(d.clicks.recent, t.clicks)}</div>
              {/* The one directional comparison gets the compact caret chip;
                  the non-directional shapes (no prior window, prior-with-no-
                  clicks, flat) are stated in full below, never as a 0%. */}
              {d.hasPriorWindow && d.clicks.deltaPct !== null && d.clicks.deltaPct !== 0 && (
                <div className="rb-delta">
                  <Caret up={d.clicks.deltaPct > 0} />
                  {f.percent(Math.abs(d.clicks.deltaPct) / 100)}
                </div>
              )}
            </div>
            <div className="rb-kpi">
              <div className="n">{f.int(d.impressions)}</div>
              <div className="rpt-label">{f.plural(d.impressions, t.impressions)}</div>
            </div>
            <div className="rb-kpi">
              <div className="n">{d.avgPosition === null ? "—" : f.decimal(d.avgPosition)}</div>
              <div className="rpt-label">{t.avgPosition}</div>
            </div>
          </div>
          {/* Three shapes, three sentences, no silence: no prior window at all,
              a prior window with no clicks to divide by, and a flat comparison. */}
          {!d.hasPriorWindow
            ? d.measuredStart && (
                <p className="rb-note">
                  {t.noPrior(f.date(d.measuredStart))}
                </p>
              )
            : d.clicks.deltaPct === null ? (
                <p className="rb-note">
                  {t.colClicks}: {t.noPriorClicks}
                </p>
              ) : (
                d.clicks.deltaPct === 0 && (
                  <p className="rb-note">
                    {t.colClicks}: {t.noChange}
                  </p>
                )
              )}
        </section>

        <section>
          <h2>{t.growth}</h2>
          {d.growth === null ? (
            <p className="rb-lead">{t.growthEmpty}</p>
          ) : (
            <>
              <p className="rb-lead">
                {t.growthLead(
                  `${f.int(Math.round(d.growth.durationDays / 30))} ${f.plural(
                    Math.round(d.growth.durationDays / 30),
                    t.months
                  )}`
                )}
              </p>
              <div className="rb-growth">
                <GrowthRow
                  label={t.growthClicks}
                  before={f.int(d.growth.clicks.before)}
                  after={f.int(d.growth.clicks.after)}
                  deltaPct={d.growth.clicks.deltaPct}
                  newLabel={t.growthNew}
                  percent={f.percent}
                />
                <GrowthRow
                  label={t.growthImpressions}
                  before={f.int(d.growth.impressions.before)}
                  after={f.int(d.growth.impressions.after)}
                  deltaPct={d.growth.impressions.deltaPct}
                  newLabel={t.growthNew}
                  percent={f.percent}
                />
                <GrowthRow
                  label={t.growthPosition}
                  before={d.growth.position.before === null ? "—" : f.decimal(d.growth.position.before)}
                  after={d.growth.position.after === null ? "—" : f.decimal(d.growth.position.after)}
                  newLabel={t.growthNew}
                  percent={f.percent}
                />
              </div>
            </>
          )}
        </section>

        <section>
          <h2>{t.trend}</h2>
          {d.trend.length > 1 ? (
            <ReportChart points={d.trend} lang={lang} />
          ) : (
            <p className="rb-lead">{t.trendEmpty}</p>
          )}
        </section>

        <section>
          <h2>{t.opportunities}</h2>
          {d.opportunities.length === 0 ? (
            <p className="rb-lead">{t.opportunitiesEmpty}</p>
          ) : (
            <>
              <p className="rb-lead">{t.opportunitiesLead}</p>
              <ReportTable
                head={[t.colQuery, t.colPosition, t.colImpressions, t.colCtr]}
                numeric={[false, true, true, true]}
                rows={d.opportunities.map((o) => [
                  o.query,
                  f.decimal(o.position),
                  f.int(o.impressions),
                  f.percent(o.ctr),
                ])}
              />
            </>
          )}
        </section>

        <section>
          <h2>{t.movement}</h2>
          {d.rising.length === 0 && d.declining.length === 0 ? (
            <p className="rb-lead">{t.movementEmpty}</p>
          ) : (
            <dl className="rb-moves">
              <dt>{t.movementRising}</dt>
              <dd>
                {d.rising.length === 0 ? t.movementNone : d.rising.map((e) => e.query).join(", ")}
              </dd>
              <dt>{t.movementDeclining}</dt>
              <dd>
                {d.declining.length === 0
                  ? t.movementNone
                  : d.declining.map((e) => e.query).join(", ")}
              </dd>
            </dl>
          )}
        </section>

        <section>
          <h2>{t.sources}</h2>
          <ReportTable
            head={["", t.colImpressions, ""]}
            numeric={[false, true, true]}
            rows={[
              [
                t.sourceBrand,
                f.int(d.breakdown.brandImpressions),
                share(d.breakdown.brandImpressions, d.breakdown.totalImpressions, f.percent),
              ],
              [
                t.sourceNonBrand,
                f.int(d.breakdown.nonBrandImpressions),
                share(d.breakdown.nonBrandImpressions, d.breakdown.totalImpressions, f.percent),
              ],
              [
                t.sourceAnonymous,
                f.int(d.breakdown.anonymizedImpressions),
                share(d.breakdown.anonymizedImpressions, d.breakdown.totalImpressions, f.percent),
              ],
            ]}
          />
          <p className="rb-note">{t.sourcesNote}</p>
        </section>

        <section>
          <h2>{t.pages}</h2>
          {d.topPages.length === 0 ? (
            <p className="rb-lead">{t.pagesEmpty}</p>
          ) : (
            <ReportTable
              head={[t.colPage, t.colClicks, t.colImpressions, t.colPosition]}
              numeric={[false, true, true, true]}
              rows={d.topPages.map((p) => [
                pathOf(p.page),
                f.int(p.clicks),
                f.int(p.impressions),
                f.decimal(p.position),
              ])}
            />
          )}
        </section>

        <section>
          <h2>{t.demand}</h2>
          {d.demand.notCollected || d.demand.gaps.length === 0 ? (
            <p className="rb-lead">{t.demandEmpty}</p>
          ) : (
            <>
              <p className="rb-lead">
                {t.demandLead(d.demand.gaps.length, f.plural(d.demand.gaps.length, t.keywords))}
              </p>
              <ReportTable
                head={[t.colQuery, ""]}
                rows={d.demand.gaps.slice(0, 20).map((g) => [g.keyword, t.demandIntent[g.intent]])}
              />
            </>
          )}
        </section>

        <section>
          <h2>{t.competitors}</h2>
          {d.serpState === "not-checked" ? (
            <p className="rb-lead">{t.competitorsEmpty}</p>
          ) : d.competitors.length === 0 ? (
            <p className="rb-lead">{t.competitorsEmptySerp}</p>
          ) : (
            <>
              <p className="rb-lead">{t.competitorsLead}</p>
              <ReportTable
                head={[t.colDomain, t.colAppearances, t.colBest]}
                numeric={[false, true, true]}
                rows={d.competitors
                  .slice(0, 10)
                  .map((c) => [c.domain, f.int(c.appearances), f.int(c.bestPosition)])}
              />
            </>
          )}
        </section>

        <footer className="rb-foot rpt-label">
          <span>{t.authorSite}</span>
          <span>{d.siteName}</span>
        </footer>
      </div>
    </div>
  );
}
