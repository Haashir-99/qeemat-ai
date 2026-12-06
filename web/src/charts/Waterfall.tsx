import { motion } from "motion/react";
import { useMemo, useState } from "react";
import type { Factor } from "../engine/predictor";
import type { CarState } from "../lib/car";
import { SITE } from "../lib/data";
import { cityName, km, pct } from "../lib/format";
import { cx } from "../components/ui";

const TOP = 7;

/** What the car "is" for each feature, shown next to the factor name. */
function valueOf(feature: string, car: CarState): string {
  switch (feature) {
    case "age": {
      const age = SITE.dataYear - car.year;
      return `${age} ${age === 1 ? "year" : "years"} (${car.year})`;
    }
    case "mileage": return car.mileage === null ? "unknown" : km(car.mileage);
    case "engine_cc": return `${car.engine_cc} cc`;
    case "city": return cityName(car.city);
    case "registered_in": {
      const r = car.registered_in || (SITE.catalog.registration_of_city ?? {})[car.city] || "Other";
      return cityName(r);
    }
    default: return String((car as unknown as Record<string, unknown>)[feature] ?? "");
  }
}

interface Row { key: string; label: string; value: string; from: number; to: number; logEffect: number; dispFrom: number; dispTo: number }

/**
 * The explanation as a waterfall: from the typical ad in the data to this car, one factor at a time.
 * SHAP values are additive in log-price, so each factor multiplies the price; the steps telescope exactly to
 * the estimate. Displayed lakh amounts are rounded on the running total, so the printed steps add up too.
 */
export function Waterfall({ base, factors, price, car }: { base: number; factors: Factor[]; price: number; car: CarState }) {
  const [all, setAll] = useState(false);
  const rows = useMemo(() => {
    const shown = all ? factors : factors.slice(0, TOP);
    const rest = all ? [] : factors.slice(TOP);
    const groups: { key: string; label: string; value: string; logEffect: number }[] = shown.map((f) => ({
      key: f.feature, label: f.factor, value: valueOf(f.feature, car), logEffect: f.log_effect,
    }));
    if (rest.length) {
      groups.push({ key: "rest", label: `${rest.length} smaller factors`, value: rest.map((f) => f.factor.toLowerCase()).join(", "),
        logEffect: rest.reduce((s, f) => s + f.log_effect, 0) });
    }
    const tenth = (v: number) => Math.round(v / 1e4); // running totals in tenths of a lakh
    let running = base;
    const out: Row[] = [];
    for (const g of groups) {
      const next = running * Math.exp(g.logEffect);
      out.push({ ...g, from: running, to: next, dispFrom: tenth(running), dispTo: tenth(next) });
      running = next;
    }
    // the product of the steps is the estimate (up to floating-point rounding, ~1e-15)
    return { out, end: running };
  }, [factors, all, car, base]);

  const values = [base, price, ...rows.out.map((r) => r.to)];
  const lo = Math.min(...values), hi = Math.max(...values);
  const pad = (hi - lo) * 0.08 || hi * 0.05;
  const x = (v: number) => (100 * (v - (lo - pad))) / (hi - lo + 2 * pad);
  const spring = { type: "spring" as const, stiffness: 160, damping: 24 };
  const fmtTenths = (t: number) => `${(t / 10).toFixed(1)} lakh`;
  const fmtDelta = (t: number) => `${t > 0 ? "+" : t < 0 ? "−" : "±"}${(Math.abs(t) / 10).toFixed(1)}`;

  return (
    <div>
      <div className="grid gap-0.5" role="table" aria-label="How each factor moves the price">
        <Line label="Typical ad in the data" value="the model's starting point" right={fmtTenths(Math.round(base / 1e4))} at={x(base)} kind="start" />
        {rows.out.map((r, i) => {
          const up = r.to >= r.from;
          const d = r.dispTo - r.dispFrom;
          return (
            <motion.div key={r.key} role="row" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.04 * i, duration: 0.35 }}
              className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 rounded-lg px-1 py-1.5 hover:bg-sunk/60 sm:grid-cols-[minmax(0,15rem)_1fr_5.5rem]">
              <div role="cell" className="min-w-0">
                <div className="truncate text-sm font-medium text-ink">{r.label}</div>
                <div className="truncate text-xs text-ink-3" title={r.value}>{r.value}</div>
              </div>
              <div role="cell" className="relative order-3 col-span-2 h-5 sm:order-none sm:col-span-1">
                <motion.div className="absolute top-1/2 h-3 -translate-y-1/2 rounded-[3px]"
                  style={{ background: up ? "var(--color-s1)" : "var(--color-s2)" }}
                  initial={false}
                  animate={{ left: `${x(Math.min(r.from, r.to))}%`, width: `${Math.max(0.4, Math.abs(x(r.to) - x(r.from)))}%` }}
                  transition={spring} />
                <motion.div className="absolute top-[calc(50%+6px)] h-[13px] w-px bg-ink-3/40" initial={false} animate={{ left: `${x(r.to)}%` }} transition={spring} />
              </div>
              <div role="cell" className="text-right tnum">
                <div className={cx("text-sm font-semibold", up ? "text-[#0a6b4c]" : "text-[#a8461a]")}>{fmtDelta(d)}</div>
                <div className="text-xs text-ink-3">{pct(100 * (Math.exp(r.logEffect) - 1), 1, true)}</div>
              </div>
            </motion.div>
          );
        })}
        <Line label="This car" value="the estimate" right={fmtTenths(Math.round(price / 1e4))} at={x(price)} kind="end" />
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs text-ink-3">
        <span className="flex items-center gap-3">
          <span className="flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-sm bg-s1" />raises the price</span>
          <span className="flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-sm bg-s2" />lowers it</span>
          <span>amounts in lakh</span>
        </span>
        {factors.length > TOP && (
          <button type="button" onClick={() => setAll(!all)} className="font-medium text-brand hover:underline">
            {all ? "Group the small factors" : `Show all ${factors.length} factors`}
          </button>
        )}
      </div>
    </div>
  );
}

function Line({ label, value, right, at, kind }: { label: string; value: string; right: string; at: number; kind: "start" | "end" }) {
  return (
    <div role="row" className={cx("grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 px-1 py-2 sm:grid-cols-[minmax(0,15rem)_1fr_5.5rem]", kind === "end" ? "mt-1 border-t border-line pt-3" : "border-b border-line pb-3 mb-1")}>
      <div role="cell">
        <div className={cx("text-sm", kind === "end" ? "font-semibold text-ink" : "font-medium text-ink-2")}>{label}</div>
        <div className="text-xs text-ink-3">{value}</div>
      </div>
      <div role="cell" className="relative order-3 col-span-2 h-5 sm:order-none sm:col-span-1">
        <div className="absolute inset-x-0 top-1/2 h-px bg-line" />
        <motion.div className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2" initial={false} animate={{ left: `${at}%` }}
          transition={{ type: "spring", stiffness: 160, damping: 24 }}>
          <div className={cx("rounded-full ring-2 ring-surface", kind === "end" ? "size-3.5 bg-ink" : "size-3 bg-ink-3")} />
        </motion.div>
      </div>
      <div role="cell" className={cx("text-right text-sm tnum", kind === "end" ? "font-semibold text-ink" : "text-ink-2")}>{right}</div>
    </div>
  );
}
