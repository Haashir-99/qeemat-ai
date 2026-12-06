// Number formatting the way Pakistani buyers read prices: lakh and crore.
import site from "../generated/site.json";

const LAKH = 1e5;
const CRORE = 1e7;

/** Same rule as qeemat.predict.lakh(): 16.5 lakh, 1.25 crore. */
export function lakh(pkr: number): string {
  if (!Number.isFinite(pkr)) return "–";
  return pkr >= CRORE ? `${(pkr / CRORE).toFixed(2)} crore` : `${(pkr / LAKH).toFixed(1)} lakh`;
}

/** Split for typography: { value: "38.8", unit: "lakh" }. */
export function lakhParts(pkr: number, digits?: number): { value: string; unit: string } {
  if (!Number.isFinite(pkr)) return { value: "–", unit: "" };
  if (pkr >= CRORE) return { value: (pkr / CRORE).toFixed(digits ?? 2), unit: "crore" };
  return { value: (pkr / LAKH).toFixed(digits ?? 1), unit: "lakh" };
}

/** Short axis/label form: 850k → "8.5L", 1.2cr → "1.2Cr". */
export function shortPkr(pkr: number): string {
  if (!Number.isFinite(pkr)) return "–";
  if (pkr >= CRORE) return `${+(pkr / CRORE).toFixed(pkr >= 10 * CRORE ? 0 : 2)} Cr`;
  if (pkr >= LAKH) return `${+(pkr / LAKH).toFixed(pkr >= 10 * LAKH ? 0 : 1)} L`;
  return `${Math.round(pkr / 1000)}k`;
}

const inr = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
/** Full rupees with lakh grouping: Rs 38,79,888. */
export function rupees(pkr: number): string {
  return Number.isFinite(pkr) ? `Rs ${inr.format(Math.round(pkr))}` : "–";
}

const western = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
export function km(n: number | null | undefined): string {
  return n === null || n === undefined || !Number.isFinite(n) ? "unknown" : `${western.format(Math.round(n))} km`;
}
export function int(n: number): string {
  return western.format(Math.round(n));
}

export function pct(n: number, digits = 1, signed = false): string {
  if (!Number.isFinite(n)) return "–";
  const s = n.toFixed(digits);
  return `${signed && n > 0 ? "+" : ""}${s.replace("-", "−")}%`;
}

/** Parse what people type for a price: "38.5 lakh", "1.2 crore", "38,50,000", "3850000", "38.5". */
export function parsePrice(text: string): number | null {
  const t = text.toLowerCase().replace(/,/g, "").replace(/rs\.?|pkr/g, "").trim();
  if (!t) return null;
  const m = t.match(/^(\d+(?:\.\d+)?)\s*(lakh|lac|lacs|l|crore|cr|k)?$/);
  if (!m) return null;
  const v = parseFloat(m[1]);
  const unit = m[2];
  if (unit?.startsWith("c")) return v * CRORE;
  if (unit === "k") return v * 1000;
  if (unit) return v * LAKH;
  return v < 1000 ? v * LAKH : v; // "38.5" on its own means lakh
}

export function cityName(c: string): string {
  return (site.cityDisplay as Record<string, string>)[c] ?? c;
}

export function plural(n: number, one: string, many = one + "s") {
  return `${int(n)} ${n === 1 ? one : many}`;
}
