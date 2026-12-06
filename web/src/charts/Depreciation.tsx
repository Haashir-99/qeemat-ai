import { scaleLinear } from "d3-scale";
import { area, curveMonotoneX, line } from "d3-shape";
import { motion } from "motion/react";
import { useState } from "react";
import type { PriceRange } from "../engine/predictor";
import { lakh, shortPkr } from "../lib/format";
import { C, Legend, niceTicks, Tooltip, TipRow, useWidth, type TipState } from "./common";

type Row = PriceRange & { year: number };

/** Estimated value of the same car by model year (typical mileage for each age), with the fair range as a band. */
export function DepreciationChart({ rows, year, price }: { rows: Row[]; year: number; price: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<TipState | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const h = 260, m = { t: 16, r: 14, b: 30, l: 46 };
  if (rows.length < 2) return <p className="text-sm text-ink-3">Only one model year in the data, so there is no curve to draw.</p>;

  const hasRange = rows.every((r) => Number.isFinite(r.low));
  const years = rows.map((r) => r.year);
  const yMax = Math.max(...rows.map((r) => (hasRange ? r.high : r.price)), price) * 1.06;
  const x = scaleLinear().domain([years[0], years[years.length - 1]]).range([m.l, width - m.r]);
  const y = scaleLinear().domain([0, yMax]).range([h - m.b, m.t]);
  const ticks = niceTicks(0, yMax, 4);
  const xTicks = niceTicks(years[0], years[years.length - 1], Math.max(2, Math.floor(width / 70))).filter(Number.isInteger);
  const band = area<Row>().x((d) => x(d.year)).y0((d) => y(d.low)).y1((d) => y(d.high)).curve(curveMonotoneX);
  const path = line<Row>().x((d) => x(d.year)).y((d) => y(d.price)).curve(curveMonotoneX);
  const inRange = year >= years[0] && year <= years[years.length - 1];

  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const rect = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
    const px = e.clientX - rect.left;
    const yr = Math.round(x.invert(px));
    const r = rows.find((d) => d.year === yr);
    if (!r) return;
    setHover(yr);
    setTip({
      x: x(yr), y: y(r.price),
      content: (
        <>
          <div className="mb-1 font-semibold text-ink">{yr} model</div>
          <TipRow color={C.s1} line label="estimate" value={lakh(r.price)} />
          {hasRange && <TipRow label="fair range" value={`${shortPkr(r.low)}–${shortPkr(r.high)}`} />}
        </>
      ),
    });
  };

  const hr = rows.find((r) => r.year === hover);
  return (
    <div>
      <div ref={ref} className="relative min-w-0">
        <svg width={width} height={h} className="block overflow-visible" role="img" aria-label="Estimated price by model year">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={m.l} x2={width - m.r} y1={y(t)} y2={y(t)} stroke={C.grid} />
              <text x={m.l - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-ink-3 text-[11px] tnum">{t === 0 ? "0" : shortPkr(t)}</text>
            </g>
          ))}
          {xTicks.map((t) => (
            <text key={t} x={x(t)} y={h - 8} textAnchor="middle" className="fill-ink-3 text-[11px] tnum">{t}</text>
          ))}
          {hasRange && <motion.path d={band(rows) ?? ""} fill={C.s1} fillOpacity={0.1} initial={false} animate={{ d: band(rows) ?? "" }} transition={{ duration: 0.5 }} />}
          <motion.path d={path(rows) ?? ""} fill="none" stroke={C.s1} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"
            initial={{ pathLength: 0 }} animate={{ pathLength: 1, d: path(rows) ?? "" }} transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }} />
          {hr && <line x1={x(hr.year)} x2={x(hr.year)} y1={m.t} y2={h - m.b} stroke={C.axis} />}
          {hr && <circle cx={x(hr.year)} cy={y(hr.price)} r={4.5} fill={C.s1} stroke={C.surface} strokeWidth={2} />}
          {inRange && (
            <motion.g initial={false} animate={{ x: x(year), y: y(price) }} transition={{ type: "spring", stiffness: 180, damping: 22 }}>
              <circle r={7} fill={C.gold} stroke={C.surface} strokeWidth={2.5} />
              <text y={-14} textAnchor="middle" className="fill-ink text-[11px] font-semibold">your car</text>
            </motion.g>
          )}
          <rect x={m.l} y={m.t} width={Math.max(0, width - m.l - m.r)} height={h - m.t - m.b} fill="transparent"
            onPointerMove={onMove} onPointerLeave={() => { setTip(null); setHover(null); }} />
        </svg>
        <Tooltip tip={tip} width={width} />
      </div>
      <div className="mt-3">
        <Legend items={[
          { label: "estimate for each model year", color: C.s1, shape: "line" },
          ...(hasRange ? [{ label: "fair range", color: "rgb(14 138 99 / 0.18)", shape: "band" as const }] : []),
          ...(inRange ? [{ label: "your car", color: C.gold }] : []),
        ]} />
      </div>
    </div>
  );
}

/** Typical yearly loss of value: the median year-on-year change along the curve. */
export function yearlyDrop(rows: Row[]): number | null {
  const ratios: number[] = [];
  for (let i = 1; i < rows.length; i++) ratios.push(rows[i - 1].price / rows[i].price);
  if (!ratios.length) return null;
  ratios.sort((a, b) => a - b);
  const mid = ratios[Math.floor(ratios.length / 2)];
  return 100 * (1 - mid);
}
