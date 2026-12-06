import { motion } from "motion/react";
import { shortPkr, pct } from "../lib/format";
import { C } from "./common";

export interface SnapPoint { snapshot: number; price: number; ads: number }

/** One model's median price in each market snapshot: a small multiple (same layout for every model). */
export function SnapshotMini({ title, points, snapshots, delay = 0, limited = [] }: {
  title: string; points: SnapPoint[]; snapshots: number[]; delay?: number; limited?: number[];
}) {
  const w = 220, h = 92, m = { l: 10, r: 10, t: 22, b: 18 };
  const max = Math.max(...points.map((p) => p.price)) * 1.08;
  const x = (s: number) => m.l + ((w - m.l - m.r) * (snapshots.indexOf(s))) / Math.max(1, snapshots.length - 1);
  const y = (v: number) => h - m.b - ((h - m.t - m.b) * v) / max;
  const pts = [...points].sort((a, b) => a.snapshot - b.snapshot);
  // the headline change only compares snapshots with the same coverage (limited ones are marked, not compared)
  const full = pts.filter((p) => !limited.includes(p.snapshot));
  const first = full[0], last = full[full.length - 1];
  const change = full.length > 1 ? 100 * (last.price / first.price - 1) : null;
  const d = pts.map((p, i) => `${i ? "L" : "M"}${x(p.snapshot)},${y(p.price)}`).join("");
  const dashFrom = pts.findIndex((p) => limited.includes(p.snapshot));
  return (
    <div className="card p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <div className="font-medium text-ink">{title}</div>
        {change !== null && (
          <div className="text-sm font-semibold text-ink tnum">{pct(change, 0, true)}<span className="ml-1 text-xs font-normal text-ink-3">{first.snapshot}→{last.snapshot}</span></div>
        )}
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} className="mt-1 w-full" role="img" aria-label={`${title}: ${pts.map((p) => `${p.snapshot} ${shortPkr(p.price)}`).join(", ")}`}>
        <line x1={m.l} x2={w - m.r} y1={h - m.b} y2={h - m.b} stroke={C.grid} />
        {dashFrom > 0 && (
          <path d={`M${x(pts[dashFrom - 1].snapshot)},${y(pts[dashFrom - 1].price)}L${x(pts[dashFrom].snapshot)},${y(pts[dashFrom].price)}`}
            fill="none" stroke={C.s1} strokeOpacity={0.45} strokeWidth={1.5} strokeDasharray="3 3" />
        )}
        {pts.length > 1 && (
          <motion.path d={dashFrom > 0 ? pts.slice(0, dashFrom).map((p, i) => `${i ? "L" : "M"}${x(p.snapshot)},${y(p.price)}`).join("") : d} fill="none" stroke={C.s1} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"
            initial={{ pathLength: 0 }} whileInView={{ pathLength: 1 }} viewport={{ once: true }} transition={{ duration: 0.9, delay, ease: [0.22, 1, 0.36, 1] }} />
        )}
        {snapshots.map((s) => (
          <text key={s} x={x(s)} y={h - 3} textAnchor={s === snapshots[0] ? "start" : s === snapshots[snapshots.length - 1] ? "end" : "middle"} className="fill-ink-3 text-[10px] tnum">{s}</text>
        ))}
        {pts.map((p) => (
          <g key={p.snapshot}>
            {limited.includes(p.snapshot)
              ? <circle cx={x(p.snapshot)} cy={y(p.price)} r={3.5} fill={C.surface} stroke={C.s1} strokeWidth={2} />
              : <circle cx={x(p.snapshot)} cy={y(p.price)} r={4} fill={C.s1} stroke={C.surface} strokeWidth={2} />}
            <text x={x(p.snapshot)} y={y(p.price) - 9} textAnchor={p.snapshot === snapshots[0] ? "start" : p.snapshot === snapshots[snapshots.length - 1] ? "end" : "middle"}
              className="fill-ink-2 text-[10px] font-medium tnum">{shortPkr(p.price)}</text>
          </g>
        ))}
      </svg>
    </div>
  );
}

/** reports/tables/timeline_five_year_old.csv -> per model points. */
export function fiveYearOld(rows: (string | number | null)[][], columns: string[]) {
  const iS = columns.indexOf("snapshot"), iM = columns.indexOf("model"), iP = columns.findIndex((c) => c.startsWith("median price")), iA = columns.indexOf("ads");
  const by = new Map<string, SnapPoint[]>();
  for (const r of rows) {
    const k = String(r[iM]);
    if (!by.has(k)) by.set(k, []);
    by.get(k)!.push({ snapshot: Number(r[iS]), price: Number(r[iP]), ads: Number(r[iA]) });
  }
  const snapshots = [...new Set(rows.map((r) => Number(r[iS])))].sort();
  return { by, snapshots };
}
