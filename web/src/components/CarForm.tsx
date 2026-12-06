import { ChevronLeft, ChevronRight, RotateCcw } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { carFor, type CarState } from "../lib/car";
import { SITE, modelEntry, typicalKm, useJson, type Market } from "../lib/data";
import { cityName, int } from "../lib/format";
import { ModelPicker } from "./ModelPicker";
import { Chip, Disclosure, Field, Segmented, Select, cx } from "./ui";

const SWATCH: Record<string, string> = {
  White: "#f4f4f1", Silver: "#c5c9cd", Black: "#1c1c1c", Grey: "#7d8186", Blue: "#2d5aa3", Red: "#b42a2f",
  Green: "#2f6b40", Gold: "#c9a45a", Maroon: "#6d1f2b", Beige: "#d8c7a5", Burgundy: "#7b2437", Brown: "#6a492d",
  Bronze: "#9a6a39",
};

// ------------------------------------------------------------------------------------------- year strip
/** Model years as a strip of columns; the column height is how many ads that year had (data density at a glance). */
export function YearStrip({ makeModel, value, onChange }: { makeModel: string; value: number; onChange: (y: number) => void }) {
  const m = modelEntry(...(makeModel.split("|") as [string, string]));
  const market = useJson<Market>("data:market").data;
  const counts = useMemo(() => {
    const byYear = market?.models[makeModel]?.byYear ?? [];
    return new Map(byYear.map((r) => [r[0], r[1]]));
  }, [market, makeModel]);
  const scroller = useRef<HTMLDivElement>(null);
  const lo = m ? Math.min(m.years[0], value) : value, hi = m ? Math.max(m.years[1], value) : value;
  const years = Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
  const max = Math.max(1, ...counts.values());

  useEffect(() => {
    const box = scroller.current;
    const el = box?.querySelector<HTMLElement>(`[data-year="${value}"]`);
    if (box && el) box.scrollTo({ left: el.offsetLeft - box.clientWidth / 2 + el.clientWidth / 2, behavior: "smooth" });
  }, [value, makeModel]);

  const step = (d: number) => onChange(Math.min(hi, Math.max(lo, value + d)));
  const n = counts.get(value);

  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between">
        <span className="text-[0.8rem] font-medium text-ink-2">Model year</span>
        <span className="text-xs text-ink-3 tnum">{market ? `${n ? int(n) : "no"} ads from ${value}` : ""}</span>
      </div>
      <div className="flex items-stretch gap-1.5">
        <button type="button" aria-label="Older" onClick={() => step(-1)} disabled={value <= lo}
          className="flex w-8 shrink-0 items-center justify-center rounded-xl border border-line text-ink-2 transition hover:border-line-strong disabled:opacity-35">
          <ChevronLeft className="size-4" />
        </button>
        <div ref={scroller} className="scroll-x relative flex min-w-0 flex-1 gap-[3px] rounded-xl border border-line bg-surface px-2 pt-2 pb-1.5 [mask-image:linear-gradient(90deg,transparent,#000_14px,#000_calc(100%-14px),transparent)]"
          role="radiogroup" aria-label="Model year"
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft") { e.preventDefault(); step(-1); }
            if (e.key === "ArrowRight") { e.preventDefault(); step(1); }
          }}>
          {years.map((y) => {
            const c = counts.get(y) ?? 0;
            const on = y === value;
            return (
              <button key={y} type="button" role="radio" aria-checked={on} aria-label={`${y}${market ? `, ${c} ads` : ""}`}
                tabIndex={on ? 0 : -1} data-year={y} onClick={() => onChange(y)}
                className="group flex min-w-[26px] flex-1 flex-col items-center gap-1 rounded-md outline-offset-1">
                <span className="flex h-10 w-full items-end justify-center">
                  <motion.span
                    className={cx("w-[70%] max-w-[18px] rounded-t-[3px]", on ? "bg-brand" : c ? "bg-[#b9d6c6] group-hover:bg-[#8fbfa5]" : "bg-line")}
                    initial={false}
                    animate={{ height: market ? Math.max(3, (40 * Math.sqrt(c)) / Math.sqrt(max)) : 12 }}
                    transition={{ type: "spring", stiffness: 300, damping: 30 }}
                  />
                </span>
                <span className={cx("text-[0.68rem] tnum transition-colors", on ? "font-semibold text-ink" : "text-ink-3 group-hover:text-ink-2")}>
                  {on ? y : `’${String(y).slice(2)}`}
                </span>
              </button>
            );
          })}
        </div>
        <button type="button" aria-label="Newer" onClick={() => step(1)} disabled={value >= hi}
          className="flex w-8 shrink-0 items-center justify-center rounded-xl border border-line text-ink-2 transition hover:border-line-strong disabled:opacity-35">
          <ChevronRight className="size-4" />
        </button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------------------- mileage
function MileageField({ car, onChange }: { car: CarState; onChange: (p: Partial<CarState>) => void }) {
  const m = modelEntry(car.make, car.model);
  const typical = m ? typicalKm(m, car.year) : 80000;
  const max = Math.min(SITE.rules.maxMileage, Math.max(300_000, Math.ceil((typical * 2.2) / 50_000) * 50_000));
  const unknown = car.mileage === null;
  const [text, setText] = useState(unknown ? "" : int(car.mileage!));
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) setText(car.mileage === null ? "" : int(car.mileage));
  }, [car.mileage, focused]);
  const v = car.mileage ?? typical;
  const fill = `${Math.min(100, (100 * v) / max)}%`;

  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <label htmlFor="km" className="text-[0.8rem] font-medium text-ink-2">Mileage</label>
        <label className="flex cursor-pointer items-center gap-1.5 text-xs text-ink-3 select-none">
          <input type="checkbox" checked={unknown} className="size-3.5 accent-[var(--color-brand)]"
            onChange={(e) => onChange(e.target.checked ? { mileage: null, kmAuto: false } : { mileage: typical, kmAuto: true })} />
          Don't know
        </label>
      </div>
      <div className={cx("flex flex-col gap-2 transition-opacity @xs:flex-row @xs:items-center @xs:gap-3", unknown && "opacity-45")}>
        <div className="relative h-11 w-full shrink-0 @xs:w-40">
          <input
            id="km"
            inputMode="numeric"
            disabled={unknown}
            value={unknown ? "unknown" : text}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onChange={(e) => {
              const digits = e.target.value.replace(/[^\d]/g, "");
              setText(digits ? int(Number(digits)) : "");
              if (digits) onChange({ mileage: Number(digits), kmAuto: false });
            }}
            className="h-full w-full rounded-xl border border-line bg-surface pr-10 pl-3.5 text-[0.95rem] text-ink tnum outline-none transition hover:border-line-strong focus-visible:border-brand focus-visible:ring-3 focus-visible:ring-brand/15"
          />
          <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-sm text-ink-3">km</span>
        </div>
        <div className="relative min-w-0 flex-1">
          <input type="range" className="q-range" min={0} max={max} step={1000} value={Math.min(v, max)} disabled={unknown}
            aria-label="Mileage slider" style={{ ["--fill" as string]: fill }}
            onChange={(e) => onChange({ mileage: Number(e.target.value), kmAuto: false })} />
          <span className="pointer-events-none absolute top-[3px] h-[22px] w-[2px] -translate-x-1/2 rounded bg-gold/90"
            style={{ left: `calc(11px + (100% - 22px) * ${Math.min(1, typical / max)})` }} aria-hidden />
        </div>
      </div>
      <div className="mt-1.5 flex items-center justify-between text-xs text-ink-3">
        <span><span className="mr-1 inline-block h-2 w-[2px] rounded bg-gold align-middle" />Typical for a {car.year} {car.model}: {int(typical)} km</span>
        {!car.kmAuto && !unknown && car.mileage !== typical && (
          <button type="button" onClick={() => onChange({ mileage: typical, kmAuto: true })}
            className="flex items-center gap-1 font-medium text-brand hover:underline"><RotateCcw className="size-3" /> use typical</button>
        )}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------------------- the form
export function CarForm({ car, onChange, compact = false }: { car: CarState; onChange: (c: CarState) => void; compact?: boolean }) {
  const m = modelEntry(car.make, car.model);
  const set = (p: Partial<CarState>) => {
    const next = { ...car, ...p };
    if (m && "year" in p && next.kmAuto) next.mileage = typicalKm(m, next.year);
    onChange(next);
  };
  const [otherCc, setOtherCc] = useState(false);
  useEffect(() => setOtherCc(!!m && !m.engine_cc.includes(car.engine_cc)), [m, car.engine_cc]);
  const cities = SITE.catalog.cities;
  const regOfCity = SITE.catalog.registration_of_city ?? {};
  const autoReg = regOfCity[car.city] ?? SITE.rules.otherLabel;
  const regLabel = (r: string) => (r === "Punjab" || r === "Sindh" ? `${r} (province)` : r === "Other" ? "Other place" : cityName(r));

  return (
    <div className="@container grid min-w-0 grid-cols-1 gap-6">
      <Field label="Car" htmlFor="model-picker">
        <ModelPicker id="model-picker" value={m} onChange={(e) => onChange(carFor(e, car))} />
      </Field>
      {m && <YearStrip makeModel={m.key} value={car.year} onChange={(year) => set({ year })} />}
      <MileageField car={car} onChange={set} />

      <div className="grid grid-cols-1 gap-6 @md:grid-cols-2">
        <Field label="Engine" right={<span className="text-xs text-ink-3">cc</span>}>
          <div className="flex flex-wrap gap-1.5">
            {(m?.engine_cc ?? []).slice().sort((a, b) => a - b).map((cc) => (
              <Chip key={cc} on={!otherCc && car.engine_cc === cc} onClick={() => { setOtherCc(false); set({ engine_cc: cc }); }}
                title={cc === m?.engine_cc[0] ? "Most common for this model" : undefined}>
                {int(cc)}{cc === m?.engine_cc[0] && <span className="ml-1 text-[0.6rem] opacity-60">●</span>}
              </Chip>
            ))}
            {otherCc ? (
              <input autoFocus type="number" min={SITE.rules.minEngineCc} max={SITE.rules.maxEngineCc} step={100}
                aria-label="Other engine size in cc" value={car.engine_cc}
                onChange={(e) => e.target.value && set({ engine_cc: Number(e.target.value) })}
                className="h-9 w-24 rounded-full border border-brand bg-surface px-3 text-sm tnum outline-none ring-3 ring-brand/12" />
            ) : (
              <Chip on={false} onClick={() => setOtherCc(true)}>Other</Chip>
            )}
          </div>
        </Field>
        <Field label="Gearbox">
          <Segmented label="Gearbox" value={car.transmission} onChange={(transmission) => set({ transmission })}
            className="w-full" options={(m?.transmission ?? ["Manual", "Automatic"]).map((t) => ({ value: t, label: t }))} />
        </Field>
      </div>

      <Field label="City of the ad" htmlFor="city">
        <Select id="city" value={car.city} onChange={(city) => set({ city })}>
          {cities.filter((c) => c !== "Other").map((c) => <option key={c} value={c}>{cityName(c)}</option>)}
          <option value="Other">Other (smaller city)</option>
        </Select>
      </Field>

      {!compact && (
        <Disclosure title="More details" badge={<span className="hidden text-xs font-normal text-ink-3 @xs:inline">fuel, assembly, body, colour, registration</span>}>
          <div className="grid grid-cols-1 gap-5">
            <div className="grid grid-cols-1 gap-5 @md:grid-cols-2">
              {m && m.fuel.length > 1 ? (
                <Field label="Fuel">
                  <Segmented label="Fuel" size="sm" value={car.fuel} onChange={(fuel) => set({ fuel })} className="w-full"
                    options={m.fuel.map((f) => ({ value: f, label: f }))} />
                </Field>
              ) : (
                <Field label="Fuel"><div className="flex h-9 items-center text-sm text-ink-2">{car.fuel} <span className="ml-2 text-xs text-ink-3">(the only fuel seen for this model)</span></div></Field>
              )}
              {m && m.assembly.length > 1 ? (
                <Field label="Assembly">
                  <Segmented label="Assembly" size="sm" value={car.assembly} onChange={(assembly) => set({ assembly })} className="w-full"
                    options={m.assembly.map((a) => ({ value: a, label: a === "Local" ? "Local" : "Imported" }))} />
                </Field>
              ) : (
                <Field label="Assembly"><div className="flex h-9 items-center text-sm text-ink-2">{car.assembly}</div></Field>
              )}
            </div>
            <div className="grid grid-cols-1 gap-5 @md:grid-cols-2">
              <Field label="Body type" htmlFor="body">
                <Select id="body" value={car.body} onChange={(body) => set({ body })}>
                  {SITE.categories.body.map((b) => <option key={b} value={b}>{b}{m && b === m.body ? " (usual)" : ""}</option>)}
                </Select>
              </Field>
              <Field label="Registered in" htmlFor="reg">
                <Select id="reg" value={car.registered_in} onChange={(registered_in) => set({ registered_in })}>
                  <option value="">Usual for {cityName(car.city)}: {regLabel(autoReg)}</option>
                  {SITE.catalog.registered_in.map((r) => <option key={r} value={r}>{regLabel(r)}</option>)}
                </Select>
              </Field>
            </div>
            <Field label="Colour" right={<span className="text-xs text-ink-3">{car.color}</span>}>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Colour">
                {SITE.catalog.colors.map((c) => {
                  const on = car.color === c;
                  const sw = SWATCH[c];
                  return (
                    <button key={c} type="button" role="radio" aria-checked={on} aria-label={c} title={c} onClick={() => set({ color: c })}
                      className={cx("relative size-8 rounded-full transition-transform hover:scale-110", on && "scale-110")}
                      style={{
                        background: sw ?? (c === "Other" ? "conic-gradient(#d9622b,#e8b04b,#0e8a63,#5b63d3,#b42a2f,#d9622b)" : "var(--color-sunk)"),
                        boxShadow: on ? "0 0 0 2px var(--color-surface), 0 0 0 4px var(--color-brand)" : "inset 0 0 0 1px rgb(17 23 20 / 0.14)",
                      }}>
                      {!sw && c !== "Other" && <span className="text-xs font-semibold text-ink-3">?</span>}
                    </button>
                  );
                })}
              </div>
            </Field>
          </div>
        </Disclosure>
      )}
    </div>
  );
}
