"use client";

import { createContext, useContext } from "react";

import { Legend, LegendItem, LegendLabel, LegendProgress, useLegendItem } from "./charts/legend";
import { RANKED_BAR_FILL } from "./RankedBars";

export interface Meter {
  label: string;
  /** Position of the bar, 0..max. */
  value: number;
  max: number;
  /** The figure as people should read it, e.g. "12.5%" or "1 of 7 sessions". */
  display: string;
}

const DisplayContext = createContext<string[]>([]);

/** The row's figure as text, from the display strings MeterList provides. */
function MeterFigure() {
  const { index } = useLegendItem();
  const displays = useContext(DisplayContext);
  return <span className="ml-auto text-sm tabular-nums text-foreground">{displays[index]}</span>;
}

/**
 * Several independent ratios, one per row, each against its own whole: a name,
 * a figure and a bar. Built on Bklit's legend with its progress track, the same
 * parts LighthouseRings uses beside its rings. Meters rather than one ring or
 * gauge per row: the rows are unrelated shares, read best side by side on a
 * common 0-100 length.
 *
 * One hue: the label names each row, so colour carries no identity here.
 */
export default function MeterList({ rows }: { rows: Meter[] }) {
  const items = rows.map((row) => ({
    label: row.label,
    value: row.value,
    maxValue: row.max,
    color: RANKED_BAR_FILL,
  }));

  return (
    <DisplayContext.Provider value={rows.map((row) => row.display)}>
      <Legend items={items}>
        <LegendItem className="flex flex-col gap-1.5">
          <div className="flex items-center gap-2 text-sm">
            <LegendLabel className="text-sm" />
            <MeterFigure />
          </div>
          <LegendProgress />
        </LegendItem>
      </Legend>
    </DisplayContext.Provider>
  );
}
