"use client";

import { useState } from "react";
import type { ReactNode } from "react";

/**
 * The first `limit` rows of a list, and a last row that reveals the rest.
 * Goes inside the caller's own <ul>, <tbody> or <div>; `as` names the row
 * element that parent needs.
 */
export default function ShowMoreRows({
  rows,
  limit = 10,
  as: Row = "li",
  colSpan,
}: {
  rows: ReactNode[];
  limit?: number;
  as?: "li" | "div" | "tr";
  /** Columns the last row spans when `as` is "tr". */
  colSpan?: number;
}) {
  const [open, setOpen] = useState(false);
  const hidden = rows.length - limit;
  if (hidden <= 0) return rows;

  const button = (
    <button
      type="button"
      aria-expanded={open}
      onClick={() => setOpen(!open)}
      className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
    >
      {open ? "Show fewer" : `Show ${hidden} more`}
    </button>
  );

  return (
    <>
      {open ? rows : rows.slice(0, limit)}
      {Row === "tr" ? (
        <tr>
          <td colSpan={colSpan} className="pt-2">
            {button}
          </td>
        </tr>
      ) : (
        <Row className="col-span-full pt-2">{button}</Row>
      )}
    </>
  );
}
