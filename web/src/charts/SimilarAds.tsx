import { scaleLinear } from "d3-scale";
import { useMemo, useState } from "react";
import type { CarState } from "../lib/car";
import { useJson, type AdLookups, type Ads } from "../lib/data";
import { cityName, int, km, lakh, shortPkr } from "../lib/format";
import { Skeleton, cx } from "../components/ui";
import { C, Legend, niceTicks, Tooltip, TipRow, useWidth, type TipState } from "./common";

export interface Ad { year: number; price: number; mileage: number | null; cc: number | null; transmission: string; city: string; fuel: string; assembly: string }

export function decodeAds(a: Ads, L: AdLookups): Ad[] {
  return a.year.map((year, i) => ({
    year, price: a.price[i], mileage: a.mileage[i], cc: a.engine_cc[i],
    transmission: L.transmission[a.transmission[i]], city: L.city[a.city[i]], fuel: L.fuel[a.fuel[i]], assembly: L.assembly[a.assembly[i]],
  }));
}

export function useAds(make: string, model: string) {
  const ads = useJson<Ads>(`ads:${make}|${model}`);
  const lookups = useJson<AdLookups>("ads:lookups");
  return useMemo(() => (ads.data && lookups.data ? decodeAds(ads.data, lookups.data) : undefined), [ads.data, lookups.data]);
}

function median(v: number[]) {
  if (!v.length) return NaN;
  const s = [...v].sort((a, b) => a - b), k = s.length >> 1;
  return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2;
}

/** Real PakWheels ads for the same model around the same year, against our estimate and fair range. */
export function SimilarAds({ car, price, low, high }: { car: CarState; price: number; low: number; high: number }) {
  const all = useAds(car.make, car.model);
  const [ref, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<TipState | null>(null);

  const view = useMemo(() => {
    if (!all) return null;
    let span = 1;
    let near = all.filter((a) => Math.abs(a.year - car.year) <= span);
    while (near.length < 12 && span < 4) {
      span++;
      near = all.filter((a) => Math.abs(a.year - car.year) <= span);
    }
    const sameYear = all.filter((a) => a.year === car.year);
    const score = (a: Ad) =>
      Math.abs(a.year - car.year) * 1.2 +
      (a.mileage && car.mileage ? Math.abs(Math.log((a.mileage + 5000) / (car.mileage + 5000))) * 1.5 : 0.6) +
      (a.transmission === car.transmission ? 0 : 1) + (a.cc === car.engine_cc ? 0 : 0.5) + (a.city === car.city ? 0 : 0.25);
    const closest = [...near].sort((a, b) => score(a) - score(b)).slice(0, 8);
    return { near, span, sameYear, closest, med: median(sameYear.map((a) => a.price)) };
  }, [all, car]);

  if (!view) return <Skeleton className="h-72" />;
  if (!view.near.length) return <p className="text-sm text-ink-3">No ads for this model within a few years of {car.year}.</p>;

  const h = 250, m = { t: 12, r: 12, b: 30, l: 46 };
  // axes from the 1st-99th percentiles, so a few extreme ads don't squash everything else
  const q = (v: number[], p: number) => { const s = [...v].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))]; };
  const kms = view.near.filter((a) => a.mileage !== null).map((a) => a.mileage!);
  const xMax = Math.max(car.mileage ?? 0, kms.length ? q(kms, 0.99) : 0) * 1.08 || 100000;
  const ps = view.near.map((a) => a.price);
  const yLo = Math.min(q(ps, 0.01), Number.isFinite(low) ? low : price) * 0.94;
  const yHi = Math.max(q(ps, 0.99), Number.isFinite(high) ? high : price) * 1.05;
  const pts = view.near.filter((a) => a.mileage !== null && a.mileage <= xMax && a.price >= yLo && a.price <= yHi);
  const hidden = view.near.length - pts.length;
  const x = scaleLinear().domain([0, xMax]).range([m.l, width - m.r]);
  const y = scaleLinear().domain([yLo, yHi]).range([h - m.b, m.t]);
  const yt = niceTicks(yLo, yHi, 4), xt = niceTicks(0, xMax, Math.max(2, Math.floor(width / 90)));
  const light = "#9fd1bb";

  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const r = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
    const px = e.clientX - r.left, py = e.clientY - r.top;
    let best: Ad | null = null, bd = 30 * 30;
    for (const a of pts) {
      const d = (x(a.mileage!) - px) ** 2 + (y(a.price) - py) ** 2;
      if (d < bd) { bd = d; best = a; }
    }
    if (!best) return setTip(null);
    setTip({
      x: x(best.mileage!), y: y(best.price),
      content: (
        <>
          <div className="mb-1 font-semibold text-ink">{best.year} {car.model}</div>
          <TipRow label="asking" value={lakh(best.price)} />
          <TipRow label="mileage" value={km(best.mileage)} />
          <TipRow label="gearbox" value={best.transmission} />
          <TipRow label="city" value={cityName(best.city)} />
        </>
      ),
    });
  };

  return (
    <div>
      <div className="mb-4 flex flex-wrap gap-x-8 gap-y-2 text-sm">
        <div><span className="text-ink-3">Ads from {car.year}</span> <b className="text-ink tnum">{int(view.sameYear.length)}</b></div>
        {Number.isFinite(view.med) && <div><span className="text-ink-3">Their median asking price</span> <b className="text-ink tnum">{lakh(view.med)}</b></div>}
        <div><span className="text-ink-3">Shown</span> <b className="text-ink tnum">{int(view.near.length)}</b> <span className="text-ink-3">ads from {car.year - view.span}–{car.year + view.span}</span></div>
      </div>
      <div ref={ref} className="relative min-w-0">
        <svg width={width} height={h} className="block" role="img" aria-label="Asking price against mileage for similar ads">
          {Number.isFinite(low) && <rect x={m.l} width={Math.max(0, width - m.l - m.r)} y={y(high)} height={Math.max(0, y(low) - y(high))} fill={C.gold} fillOpacity={0.13} />}
          {yt.map((t) => (
            <g key={t}>
              <line x1={m.l} x2={width - m.r} y1={y(t)} y2={y(t)} stroke={C.grid} />
              <text x={m.l - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-ink-3 text-[11px] tnum">{shortPkr(t)}</text>
            </g>
          ))}
          {xt.map((t) => <text key={t} x={x(t)} y={h - 8} textAnchor="middle" className="fill-ink-3 text-[11px] tnum">{t === 0 ? "0 km" : `${t / 1000}k`}</text>)}
          {pts.map((a, i) => (
            <circle key={i} cx={x(a.mileage!)} cy={y(a.price)} r={a.year === car.year ? 4 : 3.2}
              fill={a.year === car.year ? C.s1 : light} fillOpacity={a.year === car.year ? 0.85 : 0.75} stroke={C.surface} strokeWidth={1} />
          ))}
          <line x1={m.l} x2={width - m.r} y1={y(price)} y2={y(price)} stroke={C.gold} strokeWidth={1.5} />
          {car.mileage !== null && <circle cx={x(car.mileage)} cy={y(price)} r={6.5} fill={C.gold} stroke={C.surface} strokeWidth={2.5} />}
          <rect x={m.l} y={m.t} width={Math.max(0, width - m.l - m.r)} height={h - m.t - m.b} fill="transparent" onPointerMove={onMove} onPointerLeave={() => setTip(null)} />
        </svg>
        <Tooltip tip={tip} width={width} />
      </div>
      <div className="mt-3">
        <Legend items={[
          { label: `ads from ${car.year}`, color: C.s1 },
          { label: "nearby years", color: light },
          { label: "your estimate and fair range", color: C.gold },
        ]} />
        {hidden > 0 && <p className="mt-1.5 text-xs text-ink-3">{int(hidden)} ads with unknown or extreme mileage or price are not drawn.</p>}
      </div>
      <div className="mt-6">
        <div className="mb-2 text-[0.8rem] font-medium text-ink-2">Closest matches</div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[30rem] text-sm tnum">
            <thead>
              <tr className="border-b border-line text-left text-xs text-ink-3">
                <th className="py-2 pr-3 font-medium">Year</th><th className="py-2 pr-3 font-medium">Mileage</th>
                <th className="py-2 pr-3 font-medium">Engine</th><th className="py-2 pr-3 font-medium">Gearbox</th>
                <th className="py-2 pr-3 font-medium">City</th><th className="py-2 text-right font-medium">Asking</th>
              </tr>
            </thead>
            <tbody>
              {view.closest.map((a, i) => (
                <tr key={i} className="border-b border-line/60 last:border-0">
                  <td className={cx("py-2 pr-3", a.year === car.year ? "text-ink" : "text-ink-3")}>{a.year}</td>
                  <td className="py-2 pr-3 text-ink-2">{km(a.mileage)}</td>
                  <td className="py-2 pr-3 text-ink-2">{a.cc ? `${int(a.cc)} cc` : "–"}</td>
                  <td className="py-2 pr-3 text-ink-2">{a.transmission}</td>
                  <td className="py-2 pr-3 text-ink-2">{cityName(a.city)}</td>
                  <td className="py-2 text-right font-medium text-ink">{lakh(a.price)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
