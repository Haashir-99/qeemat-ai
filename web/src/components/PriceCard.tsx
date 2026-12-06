import { CircleAlert, Cpu } from "lucide-react";
import { motion } from "motion/react";
import type { EngineError, EstimateResult } from "../engine/client";
import { useEngineStatus } from "../engine/client";
import { SITE } from "../lib/data";
import { lakhParts, rupees } from "../lib/format";
import { RangeBar } from "./RangeBar";
import { AnimatedNumber, cx } from "./ui";

const fmtValue = (unit: string) => (v: number) => (unit === "crore" ? (v / 1e7).toFixed(2) : (v / 1e5).toFixed(1));

export function LoadingModel({ dark = false }: { dark?: boolean }) {
  const s = useEngineStatus();
  const pct = s.total ? Math.min(100, (100 * s.loaded) / s.total) : 0;
  const mb = (SITE.modelFiles.point.gzipBytes + SITE.modelFiles.low.gzipBytes + SITE.modelFiles.high.gzipBytes) / 1e6;
  return (
    <div className={cx("flex items-center gap-3 text-sm", dark ? "text-white/70" : "text-ink-3")} role="status">
      <Cpu className="size-4 shrink-0" />
      <div className="flex-1">
        {s.stage === "error" ? `The model could not be loaded: ${s.message}` : `Loading the model into your browser (${mb.toFixed(1)} MB, once)…`}
        <div className={cx("mt-2 h-1 overflow-hidden rounded-full", dark ? "bg-white/10" : "bg-sunk")}>
          <motion.div className={cx("h-full rounded-full", dark ? "bg-gold" : "bg-brand")} animate={{ width: `${pct}%` }} transition={{ duration: 0.25 }} />
        </div>
      </div>
    </div>
  );
}

/** The headline: the estimate, its fair range and any warnings. Dark, because it is the one thing to look at. */
export function PriceCard({ result, error, busy, title }: { result?: EstimateResult; error?: EngineError; busy?: boolean; title?: string }) {
  if (error) {
    return (
      <div className="card p-6 sm:p-8">
        <div className="flex items-start gap-3">
          <CircleAlert className="mt-0.5 size-5 shrink-0 text-bad" />
          <div>
            <h2 className="text-lg font-semibold text-ink">{error.input ? "This car can't be priced" : "Something went wrong"}</h2>
            <p className="mt-1.5 leading-relaxed text-ink-2">{error.message}</p>
            {error.input && <p className="mt-3 text-sm text-ink-3">Pick a covered model from the list: every model there has at least {SITE.minModelListings} ads to learn from.</p>}
          </div>
        </div>
      </div>
    );
  }
  const parts = result ? lakhParts(result.price) : null;
  return (
    <div className="grain relative overflow-hidden rounded-[1.5rem] bg-brand-deep p-6 text-white shadow-[0_30px_60px_-30px_rgb(6_58_37/0.7)] sm:p-8">
      <div className="pointer-events-none absolute -top-24 -right-20 size-72 rounded-full bg-[radial-gradient(circle,rgb(232_176_75/0.28),transparent_65%)]" />
      <div className="pointer-events-none absolute -bottom-32 -left-16 size-72 rounded-full bg-[radial-gradient(circle,rgb(95_199_156/0.18),transparent_65%)]" />
      <div className="relative">
        <div className="text-xs font-semibold tracking-[0.08em] text-white/55 uppercase">{title ?? `Estimated asking price · ${SITE.dataYear} market`}</div>
        {result && parts ? (
          <>
            <div className={cx("mt-3 flex items-baseline gap-2.5 transition-opacity duration-200", busy && "opacity-80")}>
              <AnimatedNumber value={result.price} format={fmtValue(parts.unit)} className="text-[3.4rem] leading-none font-semibold tracking-[-0.045em] sm:text-[4.2rem]" />
              <span className="text-2xl font-medium text-white/80">{parts.unit}</span>
            </div>
            <div className="mt-2 text-sm text-white/55 tnum">{rupees(result.price)}</div>
            <RangeBar dark low={result.low} price={result.price} high={result.high} />
            <p className="mt-5 text-sm leading-relaxed text-white/65">
              The fair range is where similar cars are usually listed. On {SITE.rows.test.toLocaleString("en-US")} test ads the model never saw,{" "}
              <b className="font-semibold text-white">{SITE.headline.coverage.toFixed(1)}%</b> of real asking prices fell inside their range (target {Math.round(SITE.coverage * 100)}%).
            </p>
            {result.warnings.length > 0 && (
              <ul className="mt-4 grid gap-2">
                {result.warnings.map((w) => (
                  <li key={w} className="flex gap-2 rounded-xl bg-white/8 px-3 py-2.5 text-sm text-[#f6d79b]">
                    <CircleAlert className="mt-0.5 size-4 shrink-0" />{w}
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : (
          <div className="mt-5"><LoadingModel dark /></div>
        )}
      </div>
    </div>
  );
}
