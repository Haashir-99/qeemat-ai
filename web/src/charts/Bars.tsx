import { motion } from "motion/react";
import type { ReactNode } from "react";
import { cx } from "../components/ui";

export interface BarItem { key: string; label: ReactNode; value: number; display: ReactNode; sub?: ReactNode; emphasis?: boolean; muted?: boolean }

/**
 * Horizontal bars in plain HTML (labels wrap nicely on a phone, text stays crisp). One series, one colour;
 * an emphasised bar gets the full colour and the rest a lighter step, so the story reads at a glance.
 */
export function BarList({ items, max, color = "var(--color-s1)", reference, referenceLabel, labelWidth = "11rem" }: {
  items: BarItem[]; max?: number; color?: string; reference?: number; referenceLabel?: string; labelWidth?: string;
}) {
  const top = max ?? Math.max(...items.map((i) => i.value), reference ?? 0) * 1.04;
  const anyEmphasis = items.some((i) => i.emphasis);
  return (
    <div className="relative">
      <ul className="grid gap-2.5">
        {items.map((it, i) => (
          <li key={it.key} className="grid grid-cols-1 items-center gap-x-4 gap-y-1 sm:grid-cols-[var(--lw)_minmax(0,1fr)]" style={{ ["--lw" as string]: labelWidth }}>
            <div className="min-w-0 text-sm leading-tight">
              <div className={cx("line-clamp-2", it.emphasis ? "font-semibold text-ink" : "text-ink-2")}>{it.label}</div>
              {it.sub && <div className="truncate text-xs text-ink-3">{it.sub}</div>}
            </div>
            <div className="relative flex h-6 items-center gap-2">
              <div className="relative h-full flex-1">
                {reference !== undefined && (
                  <div className="absolute inset-y-[-4px] w-px bg-ink/50" style={{ left: `${(100 * reference) / top}%` }} aria-hidden />
                )}
                <motion.div
                  className="absolute top-1/2 left-0 h-[14px] -translate-y-1/2 rounded-r-[4px]"
                  style={{ background: color, opacity: it.muted ? 0.35 : anyEmphasis && !it.emphasis ? 0.45 : 1 }}
                  initial={{ width: 0 }}
                  whileInView={{ width: `${Math.max(0.5, (100 * it.value) / top)}%` }}
                  viewport={{ once: true }}
                  transition={{ duration: 0.7, delay: 0.03 * i, ease: [0.22, 1, 0.36, 1] }}
                />
              </div>
              <div className={cx("w-[4.8rem] shrink-0 text-right text-sm tnum", it.emphasis ? "font-semibold text-ink" : "text-ink-2")}>{it.display}</div>
            </div>
          </li>
        ))}
      </ul>
      {reference !== undefined && referenceLabel && (
        <div className="mt-3 flex items-center gap-1.5 text-xs text-ink-3"><span className="h-3 w-px bg-ink/50" />{referenceLabel}</div>
      )}
    </div>
  );
}
