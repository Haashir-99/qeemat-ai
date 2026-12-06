import { AnimatePresence, motion } from "motion/react";
import { Check, ChevronDown, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { MODELS, type ModelEntry } from "../lib/data";
import { int } from "../lib/format";
import { cx } from "./ui";

function matches(m: ModelEntry, q: string) {
  const hay = `${m.make} ${m.model}`.toLowerCase();
  return q.toLowerCase().split(/\s+/).filter(Boolean).every((t) => hay.includes(t));
}

/** Searchable make + model picker. Only models the project covers are offered, so nothing unpriceable can be picked. */
export function ModelPicker({ value, onChange, size = "lg", id }: {
  value: ModelEntry | undefined; onChange: (m: ModelEntry) => void; size?: "lg" | "md"; id?: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const input = useRef<HTMLInputElement>(null);

  const items = useMemo(() => {
    const hits = q.trim() ? MODELS.filter((m) => matches(m, q)) : MODELS;
    return hits.slice(0, 200);
  }, [q]);

  useEffect(() => setActive(0), [q]);
  useEffect(() => {
    if (!open) return;
    setQ("");
    const t = setTimeout(() => input.current?.focus(), 30);
    const onDown = (e: PointerEvent) => !wrap.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("pointerdown", onDown);
    return () => {
      clearTimeout(t);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [open]);
  useEffect(() => {
    const box = list.current, el = box?.querySelector<HTMLElement>(`[data-i="${active}"]`);
    if (box && el) {
      if (el.offsetTop < box.scrollTop) box.scrollTop = el.offsetTop - 6;
      else if (el.offsetTop + el.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = el.offsetTop + el.offsetHeight - box.clientHeight + 6;
    }
  }, [active]);

  const pick = (m: ModelEntry) => {
    onChange(m);
    setOpen(false);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(items.length - 1, a + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); if (items[active]) pick(items[active]); }
    else if (e.key === "Escape") setOpen(false);
  };

  return (
    <div ref={wrap} className="relative">
      <button
        id={id}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={cx(
          "group flex w-full items-center justify-between gap-3 rounded-2xl border bg-surface text-left transition-all",
          open ? "border-brand ring-3 ring-brand/12" : "border-line hover:border-line-strong",
          size === "lg" ? "px-4 py-3" : "px-3.5 py-2.5",
        )}
      >
        <span className="min-w-0">
          <span className="block text-xs font-medium text-ink-3">{value?.make ?? "Make"}</span>
          <span className={cx("block truncate font-semibold tracking-[-0.02em] text-ink", size === "lg" ? "text-[1.35rem] leading-tight" : "text-lg leading-tight")}>
            {value?.model ?? "Choose a car"}
          </span>
        </span>
        <span className="flex items-center gap-2 text-ink-3">
          {value && <span className="hidden text-xs sm:inline">{int(value.listings)} ads</span>}
          <ChevronDown className={cx("size-5 transition-transform duration-300", open && "rotate-180")} />
        </span>
      </button>

      <AnimatePresence>
        {open && (
          <>
            <motion.div className="fixed inset-0 z-40 bg-ink/25 sm:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
            <motion.div
              initial={{ opacity: 0, y: 10, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 6, scale: 0.98 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="fixed inset-x-0 bottom-0 z-50 flex max-h-[78dvh] flex-col overflow-hidden rounded-t-3xl border border-line bg-surface shadow-[var(--shadow-pop)] sm:absolute sm:inset-x-auto sm:top-[calc(100%+8px)] sm:bottom-auto sm:left-0 sm:max-h-[26rem] sm:w-full sm:min-w-[22rem] sm:rounded-2xl"
            >
              <div className="flex items-center gap-2 border-b border-line px-4 py-3">
                <Search className="size-4 text-ink-3" />
                <input
                  ref={input}
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  onKeyDown={onKey}
                  placeholder="Search 'corolla', 'honda city', 'alto'…"
                  className="h-8 w-full bg-transparent text-[0.95rem] text-ink outline-none placeholder:text-ink-3"
                  role="combobox"
                  aria-expanded="true"
                  aria-controls="model-list"
                  aria-activedescendant={items[active] ? `opt-${active}` : undefined}
                />
              </div>
              <ul ref={list} id="model-list" role="listbox" className="overflow-y-auto overscroll-contain p-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))]">
                {items.length === 0 && (
                  <li className="px-3 py-6 text-center text-sm text-ink-3">
                    No covered model matches “{q}”. The project only prices models with enough ads to learn from.
                  </li>
                )}
                {items.map((m, i) => {
                  const on = value?.key === m.key;
                  return (
                    <li
                      key={m.key}
                      id={`opt-${i}`}
                      data-i={i}
                      role="option"
                      aria-selected={on}
                      onPointerMove={() => setActive(i)}
                      onClick={() => pick(m)}
                      className={cx("flex cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-2.5", i === active && "bg-sunk")}
                    >
                      <span className="min-w-0">
                        <span className="text-[0.95rem] text-ink"><span className="text-ink-3">{m.make}</span> <span className="font-medium">{m.model}</span></span>
                        <span className="block text-xs text-ink-3 tnum">{m.years[0]}–{m.years[1]} · {int(m.listings)} ads</span>
                      </span>
                      {on && <Check className="size-4 shrink-0 text-brand" />}
                    </li>
                  );
                })}
              </ul>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
