// The car being priced: form state, URL (shareable links) and the input the Predictor receives.
import type { Car } from "../engine/predictor";
import { MODELS, SITE, modelEntry, typicalKm, type ModelEntry } from "./data";

export interface CarState {
  make: string;
  model: string;
  year: number;
  mileage: number | null; // null = "I don't know"
  kmAuto: boolean; // mileage follows the typical value for the year until the user edits it
  engine_cc: number;
  city: string;
  fuel: string;
  transmission: string;
  assembly: string;
  body: string;
  color: string;
  registered_in: string; // "" = the usual registration for the city (the Predictor's default)
}

export function defaultYear(m: ModelEntry) {
  const [lo, hi] = m.years;
  return Math.max(lo, Math.min(hi, SITE.dataYear - 6));
}

export function carFor(m: ModelEntry, prev?: Partial<CarState>): CarState {
  const [lo, hi] = m.years;
  const year = prev?.year && prev.year >= lo && prev.year <= hi ? prev.year : defaultYear(m);
  const kmAuto = prev?.kmAuto ?? true;
  return {
    make: m.make,
    model: m.model,
    year,
    kmAuto,
    mileage: kmAuto || prev?.mileage === undefined ? typicalKm(m, year) : prev.mileage,
    engine_cc: m.engine_cc[0],
    city: prev?.city ?? SITE.rules.defaultCity,
    fuel: m.fuel[0],
    transmission: prev?.transmission && m.transmission.includes(prev.transmission) ? prev.transmission : m.transmission[0],
    assembly: m.assembly[0],
    body: m.body,
    color: prev?.color ?? SITE.rules.defaultColor,
    registered_in: prev?.registered_in ?? "",
  };
}

export const DEFAULT_CAR = carFor(MODELS.find((m) => m.model === "Corolla") ?? MODELS[0]);

/** What the Predictor gets. "Auto" fields are left out so the Predictor's own defaults apply. */
export function toCar(s: CarState): Car {
  const car: Car = {
    make: s.make, model: s.model, year: s.year, mileage: s.mileage, engine_cc: s.engine_cc, city: s.city,
    fuel: s.fuel, transmission: s.transmission, assembly: s.assembly, body: s.body, color: s.color,
  };
  if (s.registered_in) car.registered_in = s.registered_in;
  return car;
}

const KEYS: Record<string, keyof CarState> = {
  make: "make", model: "model", year: "year", km: "mileage", cc: "engine_cc", city: "city", fuel: "fuel",
  gear: "transmission", asm: "assembly", body: "body", color: "color", reg: "registered_in",
};

/** Read a car from the URL. Anything missing or invalid falls back to a sensible value for the chosen model. */
export function fromQuery(q: Record<string, string>, fallback: CarState = DEFAULT_CAR): CarState {
  const m = modelEntry(q.make, q.model);
  if (!q.make && !q.model) return fallback;
  if (!m) {
    // keep the unknown model so the page can explain why it can't be priced
    return { ...fallback, make: q.make ?? fallback.make, model: q.model ?? "", year: Number(q.year) || fallback.year };
  }
  const base = carFor(m);
  const s: CarState = { ...base };
  const num = (v?: string) => (v === undefined || v === "" || Number.isNaN(Number(v)) ? undefined : Number(v));
  const year = num(q.year);
  if (year !== undefined) s.year = Math.round(year);
  if (q.km === "unknown") { s.mileage = null; s.kmAuto = false; }
  else if (num(q.km) !== undefined) { s.mileage = num(q.km)!; s.kmAuto = false; }
  else s.mileage = typicalKm(m, s.year);
  if (num(q.cc) !== undefined) s.engine_cc = num(q.cc)!;
  for (const k of ["city", "fuel", "gear", "asm", "body", "color", "reg"]) {
    if (q[k]) (s as unknown as Record<string, string>)[KEYS[k]] = q[k];
  }
  return s;
}

export function toQuery(s: CarState, extra: Record<string, string | number | undefined> = {}): string {
  const m = modelEntry(s.make, s.model);
  const p = new URLSearchParams();
  p.set("make", s.make);
  p.set("model", s.model);
  p.set("year", String(s.year));
  if (s.mileage === null) p.set("km", "unknown");
  else if (!s.kmAuto) p.set("km", String(Math.round(s.mileage)));
  if (!m || s.engine_cc !== m.engine_cc[0]) p.set("cc", String(s.engine_cc));
  if (s.city !== SITE.rules.defaultCity) p.set("city", s.city);
  if (!m || s.fuel !== m.fuel[0]) p.set("fuel", s.fuel);
  if (!m || s.transmission !== m.transmission[0]) p.set("gear", s.transmission);
  if (!m || s.assembly !== m.assembly[0]) p.set("asm", s.assembly);
  if (!m || s.body !== m.body) p.set("body", s.body);
  if (s.color !== SITE.rules.defaultColor) p.set("color", s.color);
  if (s.registered_in) p.set("reg", s.registered_in);
  for (const [k, v] of Object.entries(extra)) if (v !== undefined && v !== "") p.set(k, String(v));
  return p.toString();
}

export function describeCar(s: Pick<CarState, "make" | "model" | "year">) {
  return `${s.year} ${s.make} ${s.model}`;
}
