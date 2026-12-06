import { scaleBand, scaleLinear, scaleLog } from "d3-scale";
import { motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import type { MarketModel } from "../lib/data";
import { int, km, lakh, shortPkr } from "../lib/format";
import { C, Legend, logTicks, niceTicks, quantile, Tooltip, TipRow, useWidth, type TipState } from "./common";

/** Asking prices by model year: the middle half of the ads (25th-75th percentile) as a bar, the median as a dot. */
export function YearPriceChart({ m }: { m: MarketModel }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<TipState | null>(null);
  const rows = m.byYear.filter((r) => r[1] >= 3);
  const h = 270, mg = { t: 14, r: 10, b: 30, l: 46 };
  const x = scaleBand<number>().domain(rows.map((r) => r[0])).range([mg.l, width - mg.r]).padding(0.35);
  const yMax = Math.max(...rows.map((r) => r[4])) * 1.08;
  const y = scaleLinear().domain([0, yMax]).range([h - mg.b, mg.t]);
  const every = Math.ceil(rows.length / Math.max(2, Math.floor(width / 46)));
  if (!rows.length) return <p className="text-sm text-ink-3">Too few ads per year to chart.</p>;
  return (
    <div>
      <div ref={ref} className="relative min-w-0">
        <svg width={width} height={h} className="block" role="img" aria-label="Asking price by model year">
          {niceTicks(0, yMax, 4).map((t) => (
            <g key={t}>
              <line x1={mg.l} x2={width - mg.r} y1={y(t)} y2={y(t)} stroke={C.grid} />
              <text x={mg.l - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-ink-3 text-[11px] tnum">{t ? shortPkr(t) : "0"}</text>
            </g>
          ))}
          {rows.map(([yr, n, q1, med, q3, kmv], i) => {
            const cx = (x(yr) ?? 0) + x.bandwidth() / 2, bw = Math.min(14, x.bandwidth());
            return (
              <g key={yr} onPointerEnter={() => setTip({ x: cx, y: y(q3), content: (
                <>
                  <div className="mb-1 font-semibold text-ink">{yr} model · {int(n)} ads</div>
                  <TipRow color={C.s1} label="median" value={lakh(med)} />
                  <TipRow label="middle half" value={`${shortPkr(q1)}–${shortPkr(q3)}`} />
                  <TipRow label="median mileage" value={km(kmv)} />
                </>
              ) })} onPointerLeave={() => setTip(null)}>
                <rect x={x(yr)} y={mg.t} width={x.bandwidth()} height={h - mg.t - mg.b} fill="transparent" />
                <motion.rect x={cx - bw / 2} width={bw} rx={3} fill={C.s1} fillOpacity={0.22}
                  initial={{ y: y(0), height: 0 }} whileInView={{ y: y(q3), height: Math.max(2, y(q1) - y(q3)) }} viewport={{ once: true }}
                  transition={{ duration: 0.6, delay: 0.015 * i, ease: [0.22, 1, 0.36, 1] }} />
                <motion.circle cx={cx} r={4.5} fill={C.s1} stroke={C.surface} strokeWidth={2}
                  initial={{ cy: y(0), opacity: 0 }} whileInView={{ cy: y(med), opacity: 1 }} viewport={{ once: true }}
                  transition={{ duration: 0.6, delay: 0.015 * i, ease: [0.22, 1, 0.36, 1] }} />
                {i % every === 0 && <text x={cx} y={h - 8} textAnchor="middle" className="fill-ink-3 text-[11px] tnum">{yr}</text>}
              </g>
            );
          })}
        </svg>
        <Tooltip tip={tip} width={width} />
      </div>
      <div className="mt-3"><Legend items={[{ label: "median asking price", color: C.s1 }, { label: "middle half of the ads", color: "rgb(14 138 99 / 0.25)", shape: "band" }]} /></div>
    </div>
  );
}

/** Thousands of points: drawn on a canvas, with a nearest-point hover layer. */
export function CanvasScatter({ points, xLabel, yLabel, xFormat, yFormat, logX = false, logY = false, diagonal = false, colorOf, legend, describe, height = 300 }: {
  points: { x: number; y: number; group: number }[];
  xLabel: string; yLabel: string; xFormat: (v: number) => string; yFormat: (v: number) => string;
  logX?: boolean; logY?: boolean; diagonal?: boolean; colorOf: (g: number) => string;
  legend?: { label: string; color: string }[]; describe: (i: number) => React.ReactNode; height?: number;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [tip, setTip] = useState<TipState | null>(null);
  const [hi, setHi] = useState<number | null>(null);
  const h = height, mg = { t: 12, r: 12, b: 40, l: 52 };
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  let x0 = quantile(xs, 0.002), x1 = quantile(xs, 0.998), y0 = quantile(ys, 0.002), y1 = quantile(ys, 0.998);
  if (diagonal) { x0 = y0 = Math.min(x0, y0); x1 = y1 = Math.max(x1, y1); }
  const pad = (a: number, b: number, log: boolean) => (log ? [a / 1.15, b * 1.15] : [Math.max(0, a - (b - a) * 0.03), b + (b - a) * 0.04]);
  const [xa, xb] = pad(x0, x1, logX), [ya, yb] = pad(y0, y1, logY);
  const xs_ = (logX ? scaleLog() : scaleLinear()).domain([xa, xb]).range([mg.l, width - mg.r]);
  const ys_ = (logY ? scaleLog() : scaleLinear()).domain([ya, yb]).range([h - mg.b, mg.t]);
  const xt = logX ? logTicks(xa, xb, xs_, 56) : niceTicks(xa, xb, Math.max(2, Math.floor(width / 90)));
  const yt = logY ? logTicks(ya, yb, ys_, 26) : niceTicks(ya, yb, 4);

  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = width * dpr;
    c.height = h * dpr;
    const ctx = c.getContext("2d")!;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, h);
    const css = getComputedStyle(c);
    const resolve = (v: string) => (v.startsWith("var(") ? css.getPropertyValue(v.slice(4, -1)).trim() : v);
    const colors = new Map<number, string>();
    ctx.globalAlpha = points.length > 3000 ? 0.4 : 0.65;
    for (const p of points) {
      if (p.x < xa || p.x > xb || p.y < ya || p.y > yb) continue;
      if (!colors.has(p.group)) colors.set(p.group, resolve(colorOf(p.group)));
      ctx.fillStyle = colors.get(p.group)!;
      ctx.beginPath();
      ctx.arc(xs_(p.x), ys_(p.y), points.length > 3000 ? 2 : 2.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }, [points, width, h, xa, xb, ya, yb]); // eslint-disable-line react-hooks/exhaustive-deps

  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const b = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
    const px = e.clientX - b.left, py = e.clientY - b.top;
    let best = -1, bd = 20 * 20;
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      if (p.x < xa || p.x > xb || p.y < ya || p.y > yb) continue;
      const d = (xs_(p.x) - px) ** 2 + (ys_(p.y) - py) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    setHi(best >= 0 ? best : null);
    setTip(best >= 0 ? { x: xs_(points[best].x), y: ys_(points[best].y), content: describe(best) } : null);
  };
  const hp = hi !== null ? points[hi] : null;
  return (
    <div>
      <div ref={ref} className="relative min-w-0">
        <canvas ref={canvas} className="absolute inset-0" style={{ width, height: h }} />
        <svg width={width} height={h} className="relative block" role="img" aria-label={`${yLabel} against ${xLabel}`}>
          {yt.map((t) => (
            <g key={`y${t}`}>
              <line x1={mg.l} x2={width - mg.r} y1={ys_(t)} y2={ys_(t)} stroke={C.grid} strokeOpacity={0.8} />
              <text x={mg.l - 8} y={ys_(t)} dy="0.32em" textAnchor="end" className="fill-ink-3 text-[11px] tnum">{yFormat(t)}</text>
            </g>
          ))}
          {xt.map((t) => <text key={`x${t}`} x={xs_(t)} y={h - 22} textAnchor="middle" className="fill-ink-3 text-[11px] tnum">{xFormat(t)}</text>)}
          <text x={(mg.l + width - mg.r) / 2} y={h - 4} textAnchor="middle" className="fill-ink-3 text-[11px]">{xLabel}</text>
          {diagonal && <line x1={xs_(xa)} y1={ys_(xa)} x2={xs_(xb)} y2={ys_(xb)} stroke={C.ink} strokeOpacity={0.55} strokeWidth={1.5} />}
          {hp && <circle cx={xs_(hp.x)} cy={ys_(hp.y)} r={5.5} fill={colorOf(hp.group)} stroke={C.surface} strokeWidth={2} />}
          <rect x={mg.l} y={mg.t} width={Math.max(0, width - mg.l - mg.r)} height={h - mg.t - mg.b} fill="transparent"
            onPointerMove={onMove} onPointerLeave={() => { setTip(null); setHi(null); }} />
        </svg>
        <Tooltip tip={tip} width={width} />
      </div>
      {legend && <div className="mt-2"><Legend items={legend} /></div>}
    </div>
  );
}

/** Distribution of asking prices on a log axis. */
export function PriceHistogram({ edges, counts }: { edges: number[]; counts: number[] }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<TipState | null>(null);
  const h = 220, mg = { t: 10, r: 10, b: 28, l: 10 };
  const x = scaleLog().domain([edges[0], edges[edges.length - 1]]).range([mg.l, width - mg.r]);
  const max = Math.max(...counts);
  const y = scaleLinear().domain([0, max]).range([h - mg.b, mg.t]);
  return (
    <div ref={ref} className="relative min-w-0">
      <svg width={width} height={h} className="block" role="img" aria-label="How many ads at each price">
        {counts.map((c, i) => {
          const a = x(edges[i]) + 1, b = x(edges[i + 1]) - 1;
          return (
            <motion.rect key={i} x={a} width={Math.max(1, b - a)} rx={2} fill={C.s1}
              initial={{ y: y(0), height: 0 }} whileInView={{ y: y(c), height: y(0) - y(c) }} viewport={{ once: true }}
              transition={{ duration: 0.6, delay: 0.01 * i }}
              onPointerEnter={() => setTip({ x: (a + b) / 2, y: y(c), content: <><div className="mb-1 font-semibold text-ink">{shortPkr(edges[i])}–{shortPkr(edges[i + 1])}</div><TipRow label="ads" value={int(c)} /></> })}
              onPointerLeave={() => setTip(null)} />
          );
        })}
        <line x1={mg.l} x2={width - mg.r} y1={y(0)} y2={y(0)} stroke={C.axis} />
        {logTicks(edges[0], edges[edges.length - 1], x, 60).map((t) => (
          <text key={t} x={x(t)} y={h - 8} textAnchor="middle" className="fill-ink-3 text-[11px] tnum">{shortPkr(t)}</text>
        ))}
      </svg>
      <Tooltip tip={tip} width={width} />
    </div>
  );
}
