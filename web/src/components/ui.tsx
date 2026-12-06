import { animate, AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ChevronDown, Info, TriangleAlert } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

// ------------------------------------------------------------------------------------------- layout
export function Container({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("mx-auto w-full max-w-[1200px] px-5 sm:px-8", className)}>{children}</div>;
}

export function PageHeader({ eyebrow, title, children }: { eyebrow?: string; title: ReactNode; children?: ReactNode }) {
  return (
    <header className="pt-10 pb-8 sm:pt-16 sm:pb-10">
      {eyebrow && <div className="eyebrow mb-3">{eyebrow}</div>}
      <h1 className="text-[2.1rem] leading-[1.08] font-semibold tracking-[-0.035em] text-ink sm:text-5xl">{title}</h1>
      {children && <div className="mt-4 max-w-2xl text-[1.05rem] leading-relaxed text-ink-2">{children}</div>}
    </header>
  );
}

export function Section({ id, title, kicker, children, aside, className }: {
  id?: string; title: ReactNode; kicker?: ReactNode; children: ReactNode; aside?: ReactNode; className?: string;
}) {
  return (
    <section id={id} className={cx("scroll-mt-24 py-10 sm:py-14", className)}>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <h2 className="text-2xl font-semibold tracking-[-0.025em] text-ink sm:text-[1.75rem]">{title}</h2>
          {kicker && <div className="mt-2 leading-relaxed text-ink-2">{kicker}</div>}
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

export function Card({ children, className, as: As = "div" }: { children: ReactNode; className?: string; as?: "div" | "section" | "article" }) {
  return <As className={cx("card", className)}>{children}</As>;
}

export function CardTitle({ title, sub, right }: { title: ReactNode; sub?: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-4 flex items-start justify-between gap-3">
      <div>
        <h3 className="text-[1.05rem] font-semibold tracking-[-0.01em] text-ink">{title}</h3>
        {sub && <p className="mt-1 text-sm leading-relaxed text-ink-3">{sub}</p>}
      </div>
      {right}
    </div>
  );
}

// ------------------------------------------------------------------------------------------- controls
export interface Option<T extends string> { value: T; label: ReactNode; hint?: string }

export function Segmented<T extends string>({ options, value, onChange, label, size = "md", className }: {
  options: Option<T>[]; value: T; onChange: (v: T) => void; label: string; size?: "sm" | "md"; className?: string;
}) {
  const id = useId();
  return (
    <div role="radiogroup" aria-label={label} className={cx("scroll-x relative inline-flex max-w-full rounded-xl bg-sunk p-1", className)}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            title={o.hint}
            onClick={() => onChange(o.value)}
            className={cx(
              "relative z-0 flex-1 rounded-lg font-medium whitespace-nowrap transition-colors",
              size === "sm" ? "px-2.5 py-1 text-[0.8rem]" : "px-3.5 py-1.5 text-sm",
              on ? "text-ink" : "text-ink-3 hover:text-ink-2",
            )}
          >
            {on && (
              <motion.span
                layoutId={`seg-${id}`}
                className="absolute inset-0 -z-10 rounded-lg bg-surface shadow-[0_1px_2px_rgb(17_23_20/0.08),0_0_0_1px_rgb(17_23_20/0.06)]"
                transition={{ type: "spring", stiffness: 500, damping: 38 }}
              />
            )}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function Field({ label, hint, children, htmlFor, right }: {
  label: ReactNode; hint?: ReactNode; children: ReactNode; htmlFor?: string; right?: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <label htmlFor={htmlFor} className="text-[0.8rem] font-medium text-ink-2">{label}</label>
        {right}
      </div>
      {children}
      {hint && <div className="mt-1.5 text-xs text-ink-3">{hint}</div>}
    </div>
  );
}

export function Select({ value, onChange, children, id, className, ariaLabel }: {
  value: string; onChange: (v: string) => void; children: ReactNode; id?: string; className?: string; ariaLabel?: string;
}) {
  return (
    <div className={cx("relative", className)}>
      <select
        id={id}
        aria-label={ariaLabel}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-11 w-full appearance-none rounded-xl border border-line bg-surface pr-9 pl-3.5 text-[0.95rem] text-ink transition-colors outline-none hover:border-line-strong focus-visible:border-brand focus-visible:ring-3 focus-visible:ring-brand/15"
      >
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-ink-3" />
    </div>
  );
}

export function Chip({ on, onClick, children, title }: { on: boolean; onClick: () => void; children: ReactNode; title?: string }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      title={title}
      onClick={onClick}
      className={cx(
        "h-9 rounded-full border px-3.5 text-sm font-medium tnum transition-all duration-200",
        on ? "border-brand bg-brand text-white shadow-[0_4px_12px_-4px_rgb(11_93_59/0.5)]" : "border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink",
      )}
    >
      {children}
    </button>
  );
}

export function Disclosure({ title, children, defaultOpen = false, badge }: { title: ReactNode; children: ReactNode; defaultOpen?: boolean; badge?: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border-t border-line">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}
        className="group flex w-full items-center justify-between gap-3 py-4 text-left">
        <span className="flex items-center gap-2 text-sm font-medium text-ink">{title}{badge}</span>
        <ChevronDown className={cx("size-4 text-ink-3 transition-transform duration-300", open && "rotate-180")} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }} className="overflow-hidden">
            <div className="pb-5">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// ------------------------------------------------------------------------------------------- display
export function Stat({ label, value, note, className }: { label: ReactNode; value: ReactNode; note?: ReactNode; className?: string }) {
  return (
    <div className={cx("card p-5", className)}>
      <div className="text-[0.8rem] font-medium text-ink-3">{label}</div>
      <div className="mt-1.5 text-[1.85rem] leading-none font-semibold tracking-[-0.03em] text-ink">{value}</div>
      {note && <div className="mt-2 text-[0.8rem] leading-snug text-ink-3">{note}</div>}
    </div>
  );
}

export function Note({ children, tone = "info", className }: { children: ReactNode; tone?: "info" | "warn"; className?: string }) {
  const Icon = tone === "warn" ? TriangleAlert : Info;
  return (
    <div className={cx(
      "flex gap-2.5 rounded-xl px-3.5 py-3 text-sm leading-relaxed",
      tone === "warn" ? "bg-warn-soft text-warn-ink" : "bg-sunk text-ink-2", className,
    )}>
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div>{children}</div>
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx("animate-pulse rounded-lg bg-sunk", className)} />;
}

/** A number that glides to its new value. `format` turns the in-between values into text. */
export function AnimatedNumber({ value, format, className }: { value: number; format: (n: number) => string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const last = useRef(value);
  const reduce = useReducedMotion();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const from = last.current;
    last.current = value;
    if (reduce || !Number.isFinite(from) || !Number.isFinite(value) || from === value) {
      el.textContent = format(value);
      return;
    }
    const c = animate(from, value, { duration: 0.55, ease: [0.22, 1, 0.36, 1], onUpdate: (v) => (el.textContent = format(v)) });
    return () => c.stop();
  }, [value, format, reduce]);
  return <span ref={ref} className={className}>{format(value)}</span>;
}

export function FadeIn({ children, delay = 0, className }: { children: ReactNode; delay?: number; className?: string }) {
  return (
    <motion.div className={className} initial={{ opacity: 0, y: 14 }} whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-40px" }} transition={{ duration: 0.6, delay, ease: [0.22, 1, 0.36, 1] }}>
      {children}
    </motion.div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded-md border border-line bg-surface px-1.5 py-0.5 font-sans text-[0.7rem] font-medium text-ink-3">{children}</kbd>;
}
