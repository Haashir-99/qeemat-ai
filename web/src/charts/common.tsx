import { AnimatePresence, motion } from "motion/react";
import { useCallback, useRef, useState, type ReactNode } from "react";

/** Width of an element, kept up to date (charts redraw at the real size instead of scaling text).
 *  A callback ref, so it also works when the element only appears after data has loaded. */
export function useWidth<T extends HTMLElement>(initial = 320) {
  const [w, setW] = useState(initial);
  const ro = useRef<ResizeObserver | null>(null);
  const ref = useCallback((el: T | null) => {
    ro.current?.disconnect();
    ro.current = null;
    if (!el) return;
    setW(el.getBoundingClientRect().width);
    ro.current = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.current.observe(el);
  }, []);
  return [ref, w] as const;
}

export interface TipState { x: number; y: number; content: ReactNode }

/** A tooltip positioned inside a relative chart container; flips to stay inside it. */
export function Tooltip({ tip, width }: { tip: TipState | null; width: number }) {
  return (
    <AnimatePresence>
      {tip && (
        <motion.div
          key="tip"
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.12 }}
          className="pointer-events-none absolute z-20 min-w-[9rem] rounded-xl border border-line bg-surface/95 px-3 py-2 text-xs shadow-[var(--shadow-pop)] backdrop-blur"
          style={{
            left: Math.min(Math.max(tip.x + 14, 4), width - 170),
            top: Math.max(tip.y - 12, 0),
            transform: tip.x > width - 190 ? "translateX(calc(-100% - 28px))" : undefined,
          }}
        >
          {tip.content}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function TipRow({ color, label, value, line = false }: { color?: string; label: ReactNode; value: ReactNode; line?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4 py-0.5">
      <span className="flex items-center gap-1.5 text-ink-3">
        {color && <span className={line ? "h-[2px] w-3 rounded" : "size-2 rounded-full"} style={{ background: color }} />}
        {label}
      </span>
      <span className="font-semibold text-ink tnum">{value}</span>
    </div>
  );
}

export function Legend({ items }: { items: { label: ReactNode; color: string; shape?: "dot" | "line" | "band" }[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-ink-3">
      {items.map((it, i) => (
        <span key={i} className="flex items-center gap-1.5">
          {it.shape === "line" ? <span className="h-[2px] w-4 rounded" style={{ background: it.color }} />
            : it.shape === "band" ? <span className="h-2.5 w-4 rounded-sm" style={{ background: it.color }} />
              : <span className="size-2.5 rounded-full" style={{ background: it.color }} />}
          {it.label}
        </span>
      ))}
    </div>
  );
}

/** Nice round ticks for an axis. */
export function niceTicks(lo: number, hi: number, count = 5): number[] {
  if (!(hi > lo)) return [lo];
  const span = hi - lo;
  const step0 = span / count;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const err = step0 / mag;
  const step = (err >= 7.5 ? 10 : err >= 3.5 ? 5 : err >= 1.5 ? 2 : 1) * mag;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(+v.toFixed(10));
  return out;
}

/** Ticks for a log price axis: 1-2-5 steps in rupees, thinned so labels never sit closer than `minGap` px. */
export function logTicks(lo: number, hi: number, px: (v: number) => number, minGap = 22): number[] {
  const out: number[] = [];
  for (let e = Math.floor(Math.log10(lo)); e <= Math.ceil(Math.log10(hi)); e++) {
    for (const m of [1, 2, 3, 5]) {
      const v = m * 10 ** e;
      if (v >= lo && v <= hi) out.push(v);
    }
  }
  const kept: number[] = [];
  for (const v of out) if (!kept.length || Math.abs(px(v) - px(kept[kept.length - 1])) >= minGap) kept.push(v);
  return kept;
}

export function quantile(values: number[], p: number) {
  const s = [...values].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.max(0, Math.floor(p * (s.length - 1))))] : NaN;
}

export const C = {
  s1: "var(--color-s1)",
  s2: "var(--color-s2)",
  s3: "var(--color-s3)",
  grid: "var(--color-grid)",
  axis: "var(--color-axis)",
  ink: "var(--color-ink)",
  ink2: "var(--color-ink-2)",
  ink3: "var(--color-ink-3)",
  good: "var(--color-good)",
  bad: "var(--color-bad)",
  gold: "var(--color-gold)",
  surface: "var(--color-surface)",
};
