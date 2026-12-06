import { motion } from "motion/react";
import { lakh, shortPkr } from "../lib/format";
import { cx } from "./ui";

/**
 * The fair price range as a bar, with the estimate (and optionally an asking price) marked on it.
 * The axis is logarithmic, like the model: equal distances are equal percentages.
 */
export function RangeBar({ low, price, high, asking, askingTone, dark = false }: {
  low: number; price: number; high: number; asking?: number | null; askingTone?: "good" | "bad" | "neutral"; dark?: boolean;
}) {
  const hasRange = Number.isFinite(low) && Number.isFinite(high);
  let lo = (hasRange ? low : price) * 0.82, hi = (hasRange ? high : price) * 1.18;
  if (asking && Number.isFinite(asking)) {
    lo = Math.min(lo, asking * 0.93);
    hi = Math.max(hi, asking * 1.07);
  }
  const pos = (v: number) => (100 * (Math.log(v) - Math.log(lo))) / (Math.log(hi) - Math.log(lo));
  const spring = { type: "spring" as const, stiffness: 170, damping: 24 };
  const tone = askingTone === "good" ? "var(--color-good)" : askingTone === "bad" ? "var(--color-bad)" : "var(--color-ink)";

  return (
    <div className="select-none">
      <div className={cx("relative mt-9 h-3 rounded-full", dark ? "bg-white/10" : "bg-sunk")}>
        {hasRange && (
          <motion.div
            className="absolute inset-y-0 rounded-full"
            style={{ background: dark ? "linear-gradient(90deg,#5fc79c,#e8b04b)" : "linear-gradient(90deg,#7fcfac,#0e8a63 50%,#7fcfac)" }}
            initial={false}
            animate={{ left: `${pos(low)}%`, width: `${pos(high) - pos(low)}%` }}
            transition={spring}
          />
        )}
        <motion.div className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2" initial={false} animate={{ left: `${pos(price)}%` }} transition={spring}>
          <div className={cx("size-5 rounded-full border-[3px] shadow-md", dark ? "border-white bg-brand-deep" : "border-ink bg-surface")} />
          <div className={cx("absolute bottom-[calc(100%+8px)] left-1/2 -translate-x-1/2 text-[0.7rem] font-semibold whitespace-nowrap", dark ? "text-white" : "text-ink")}>
            estimate
          </div>
        </motion.div>
        {asking && Number.isFinite(asking) ? (
          <motion.div className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2" initial={false} animate={{ left: `${pos(asking)}%` }} transition={spring}>
            <div className="h-7 w-[3px] rounded-full" style={{ background: tone }} />
            <div className="absolute top-[calc(100%+6px)] left-1/2 -translate-x-1/2 rounded-md px-1.5 py-0.5 text-[0.7rem] font-semibold whitespace-nowrap text-white" style={{ background: tone }}>
              asking {shortPkr(asking)}
            </div>
          </motion.div>
        ) : null}
      </div>
      <div className={cx("flex justify-between text-xs tnum", asking ? "mt-9" : "mt-3", dark ? "text-white/60" : "text-ink-3")}>
        {hasRange ? (
          <>
            <span>from <b className={dark ? "text-white" : "text-ink"}>{lakh(low)}</b></span>
            <span>to <b className={dark ? "text-white" : "text-ink"}>{lakh(high)}</b></span>
          </>
        ) : (
          <span>calculating the fair range…</span>
        )}
      </div>
    </div>
  );
}
