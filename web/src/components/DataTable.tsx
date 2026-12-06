import type { Table } from "../lib/data";
import { cx } from "./ui";

/** Format one cell by its column name: rupees with separators, percentages and R² with sensible decimals. */
export function formatCell(col: string, v: string | number | null): string {
  if (v === null || v === undefined || v === "") return "–";
  if (typeof v !== "number") return String(v);
  if (/R2|R²/.test(col)) return v.toFixed(3);
  if (/PKR|price|listings|ads|groups|trees|features|^fold$|rows/i.test(col)) return Math.round(v).toLocaleString("en-US");
  if (/%/.test(col)) return v.toFixed(Math.abs(v) >= 100 ? 0 : 1);
  if (Number.isInteger(v)) return String(v);
  return Math.abs(v) < 1 ? String(+v.toPrecision(3)) : v.toFixed(2);
}

const COLS: Record<string, string> = {
  "MAPE (%)": "Mean error (%)", "Median APE (%)": "Median error (%)", "MAE (PKR)": "Mean error, PKR", "RMSE (PKR)": "RMSE, PKR",
};
export const prettyCol = (c: string) => COLS[c] ?? c.replace("R2", "R²").replace(" (PKR)", ", PKR").replace(/_/g, " ");

/** A compact, readable table: left-aligned text, right-aligned numbers, one row optionally highlighted. */
export function DataTable({ table, highlight, columns, caption }: {
  table: Table; highlight?: (row: (string | number | null)[]) => boolean; columns?: string[]; caption?: string;
}) {
  const idx = (columns ?? table.columns).map((c) => table.columns.indexOf(c)).filter((i) => i >= 0);
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-max text-sm tnum">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr className="border-b border-line text-xs text-ink-3">
            {idx.map((i) => (
              <th key={i} scope="col" className={cx("py-2.5 pr-4 font-medium whitespace-nowrap last:pr-0", typeof table.rows[0]?.[i] === "number" ? "text-right" : "text-left")}>
                {prettyCol(table.columns[i]) || ""}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((r, k) => {
            const on = highlight?.(r);
            return (
              <tr key={k} className={cx("border-b border-line/60 last:border-0", on && "bg-brand-tint")}>
                {idx.map((i) => (
                  <td key={i} className={cx("py-2.5 pr-4 whitespace-nowrap last:pr-0", typeof r[i] === "number" ? "text-right" : "text-left",
                    on ? "font-semibold text-ink" : i === idx[0] ? "text-ink" : "text-ink-2")}>
                    {formatCell(table.columns[i], r[i])}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function rowsOf(t: Table): Record<string, string | number | null>[] {
  return t.rows.map((r) => Object.fromEntries(t.columns.map((c, i) => [c, r[i]])));
}
