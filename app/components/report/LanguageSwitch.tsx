import { Fragment } from "react";

import { REPORT_LANGUAGES, type ReportLanguage } from "../../lib/report/language";

/**
 * SR / EN links for the report. Plain links that change `?lang=`, so the PDF
 * button and a reload keep the choice. Lives in the report's screen-only
 * toolbar, so it never prints.
 */
export default function LanguageSwitch({
  current,
  hrefFor,
}: {
  current: ReportLanguage;
  hrefFor: (lang: ReportLanguage) => string;
}) {
  return (
    <nav aria-label="Report language" className="rpt-label flex items-center">
      {REPORT_LANGUAGES.map((lang, i) => (
        <Fragment key={lang}>
          {i > 0 && <span aria-hidden="true">/</span>}
          <a
            href={hrefFor(lang)}
            aria-current={lang === current ? "true" : undefined}
            className={
              lang === current ? "p-2 text-white" : "p-2 text-neutral-400 hover:text-white"
            }
          >
            {lang.toUpperCase()}
          </a>
        </Fragment>
      ))}
    </nav>
  );
}
