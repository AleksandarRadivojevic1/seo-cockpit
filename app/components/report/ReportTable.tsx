/**
 * The report's one table shape.
 *
 * A plain server-rendered table with no sorting, no truncation and no
 * horizontal scroll: on paper none of those exist, and a column that only
 * works on screen is a column the client never sees.
 */
export default function ReportTable({
  head,
  rows,
  numeric = [],
}: {
  head: string[];
  rows: (string | number)[][];
  numeric?: boolean[];
}) {
  return (
    <table className="rb-table">
      <thead>
        <tr>
          {head.map((h, i) => (
            <th key={h || `col-${i}`} className={numeric[i] ? "num" : undefined}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={String(row[0])}>
            {row.map((cell, i) => (
              <td key={i} className={numeric[i] ? "num" : undefined}>
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
