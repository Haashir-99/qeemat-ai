import { scaleLinear, scaleLog } from "d3-scale";
import { useState } from "react";
import type { TestRow } from "../lib/data";
import { cityName, km, lakh, pct, shortPkr } from "../lib/format";
import { C, Legend, logTicks, niceTicks, quantile, Tooltip, TipRow, useWidth, type TipState } from "./common";

export const DEAL_COLOR: Record<TestRow["deal"], string> = {
  "Great deal": "var(--color-good)",
  "Fair price": "#9aa39e",
  Overpriced: "var(--color-bad)",
};

/** Held-out test ads: asking price by model year, coloured by the deal verdict the model gives them. */
export function DealScatter({ rows, highlight }: { rows: TestRow[]; highlight?: { year: number; price: number } }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<TipState | null>(null);
  const h = 280, m = { t: 14, r: 14, b: 30, l: 46 };
  const ys = rows.map((r) => r.year);
  const y0 = Math.min(...ys) - 0.6, y1 = Math.max(...ys) + 0.6;
  const prices = rows.map((r) => r.price);
  const pLo = Math.min(quantile(prices, 0.01), highlight?.price ?? Infinity) * 0.88;
  const pHi = Math.max(quantile(prices, 0.99), highlight?.price ?? 0) * 1.12;
  const shown = rows.filter((r) => r.price >= pLo && r.price <= pHi);
  const x = scaleLinear().domain([y0, y1]).range([m.l, width - m.r]);
  const y = scaleLog().domain([pLo, pHi]).range([h - m.b, m.t]);
  const ticks = logTicks(pLo, pHi, y);
  const xt = niceTicks(y0, y1, Math.max(2, Math.floor(width / 70))).filter(Number.isInteger);
  // deterministic horizontal jitter so ads from the same year don't sit on one line
  const jit = (i: number) => (((i * 2654435761) % 1000) / 1000 - 0.5) * 0.7;
  const order: TestRow["deal"][] = ["Fair price", "Great deal", "Overpriced"];
  const sorted = shown.map((r, i) => ({ r, i })).sort((a, b) => order.indexOf(a.r.deal) - order.indexOf(b.r.deal));

  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const b = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
    const px = e.clientX - b.left, py = e.clientY - b.top;
    let best: { r: TestRow; i: number } | null = null, bd = 28 * 28;
    for (const s of sorted) {
      const d = (x(s.r.year + jit(s.i)) - px) ** 2 + (y(s.r.price) - py) ** 2;
      if (d < bd) { bd = d; best = s; }
    }
    if (!best) return setTip(null);
    const r = best.r;
    setTip({
      x: x(r.year + jit(best.i)), y: y(r.price),
      content: (
        <>
          <div className="mb-1 font-semibold text-ink">{r.year} {r.model} · {r.deal}</div>
          <TipRow label="asking" value={lakh(r.price)} />
          <TipRow label="model's estimate" value={lakh(r.predicted)} />
          <TipRow label="difference" value={pct(100 * (r.price / r.predicted - 1), 1, true)} />
          <TipRow label="mileage" value={km(r.mileage)} />
          <TipRow label="city" value={cityName(r.city)} />
        </>
      ),
    });
  };

  return (
    <div>
      <div ref={ref} className="relative min-w-0">
        <svg width={width} height={h} className="block" role="img" aria-label="Test-set ads by year and asking price, coloured by deal verdict">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={m.l} x2={width - m.r} y1={y(t)} y2={y(t)} stroke={C.grid} />
              <text x={m.l - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-ink-3 text-[11px] tnum">{shortPkr(t)}</text>
            </g>
          ))}
          {xt.map((t) => <text key={t} x={x(t)} y={h - 8} textAnchor="middle" className="fill-ink-3 text-[11px] tnum">{t}</text>)}
          {sorted.map(({ r, i }) => (
            <circle key={i} cx={x(r.year + jit(i))} cy={y(r.price)} r={r.deal === "Fair price" ? 3 : 4}
              fill={DEAL_COLOR[r.deal]} fillOpacity={r.deal === "Fair price" ? 0.55 : 0.9} stroke={C.surface} strokeWidth={1} />
          ))}
          {highlight && (
            <g transform={`translate(${x(highlight.year)},${y(highlight.price)})`}>
              <circle r={7} fill={C.gold} stroke={C.surface} strokeWidth={2.5} />
              <text y={-13} textAnchor="middle" className="fill-ink text-[11px] font-semibold">this ad</text>
            </g>
          )}
          <rect x={m.l} y={m.t} width={Math.max(0, width - m.l - m.r)} height={h - m.t - m.b} fill="transparent" onPointerMove={onMove} onPointerLeave={() => setTip(null)} />
        </svg>
        <Tooltip tip={tip} width={width} />
      </div>
      <div className="mt-3">
        <Legend items={[
          { label: "great deal (below the fair range)", color: DEAL_COLOR["Great deal"] },
          { label: "fair price", color: DEAL_COLOR["Fair price"] },
          { label: "overpriced (above it)", color: DEAL_COLOR.Overpriced },
          ...(highlight ? [{ label: "the ad you entered", color: C.gold }] : []),
        ]} />
        {rows.length > shown.length && <p className="mt-1.5 text-xs text-ink-3">{rows.length - shown.length} ads with extreme prices are outside the chart.</p>}
      </div>
    </div>
  );
}
