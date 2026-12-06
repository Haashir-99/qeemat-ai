/**
 * The Qeemat Predictor in TypeScript: the same inputs, defaults, checks and outputs as qeemat/predict.py.
 *
 *   Python                          here
 *   Predictor.resolve               resolve
 *   Predictor.check                 check            (same messages, same order of checks)
 *   Predictor._frame + to_lgb       featureRow       (same defaults for omitted fields)
 *   Predictor.predict_many          predictMany
 *   Predictor.estimate / explain    estimate
 *   Predictor.deal                  deal
 *   Predictor.depreciation          depreciation
 *
 * Everything model-specific (features, categories, catalog, data year) comes from the exported site.json,
 * so a retrained model needs no code change here.
 */
import { contributions, predictRaw, type TreeModel } from "./trees";

export interface ModelInfo {
  listings: number;
  years: [number, number];
  engine_cc: number[];
  fuel: string[];
  transmission: string[];
  assembly: string[];
  body: string;
  median_price: number;
  km_per_year: number | null;
  [k: string]: unknown;
}

export interface Catalog {
  models: Record<string, Record<string, ModelInfo>>;
  cities: string[];
  registered_in: string[];
  colors: string[];
  registration_of_city?: Record<string, string>;
  [k: string]: unknown;
}

export interface PredictorMeta {
  dataYear: number;
  minYear: number;
  minModelListings: number;
  conformalMargin: number;
  features: string[];
  categories: Record<string, string[]>;
  catalog: Catalog;
  friendly: Record<string, string>;
  rules: {
    maxMileage: number; minEngineCc: number; maxEngineCc: number; defaultKmPerYear: number;
    defaultCity: string; defaultColor: string; otherLabel: string;
  };
}

/** One listing. Every field but make/model/year is optional; omitted fields get the Predictor's defaults. */
export interface Car {
  make?: string | null;
  model?: string | null;
  year?: number | null;
  mileage?: number | null;
  engine_cc?: number | null;
  fuel?: string | null;
  transmission?: string | null;
  assembly?: string | null;
  body?: string | null;
  color?: string | null;
  city?: string | null;
  registered_in?: string | null;
  [k: string]: unknown;
}

export interface PriceRange { price: number; low: number; high: number }
export interface Factor { factor: string; feature: string; log_effect: number; effect_pct: number }
export interface Estimate extends PriceRange {
  explanation: { base_price: number; factors: Factor[] };
  warnings: string[];
}
export type DealLabel = "Great deal" | "Fair price" | "Overpriced";

export class InputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InputError";
  }
}

/** Python truthiness (`x or default`): None, 0, "" and False are falsy; NaN is truthy. */
const truthy = (v: unknown) => !(v === null || v === undefined || v === 0 || v === "" || v === false);
const str = (v: unknown) => (v === null || v === undefined ? "None" : String(v));

export class Predictor {
  readonly meta: PredictorMeta;
  readonly point: TreeModel;
  readonly low: TreeModel | null;
  readonly high: TreeModel | null;
  private catIndex: Record<string, Map<string, number>>;

  /** `low`/`high` may be null while they are still downloading: estimates then come without a range. */
  constructor(meta: PredictorMeta, point: TreeModel, low: TreeModel | null, high: TreeModel | null) {
    this.meta = meta;
    this.point = point;
    this.low = low;
    this.high = high;
    for (const m of [point, low, high]) {
      if (m && m.featureNames.join("|") !== meta.features.join("|")) {
        throw new Error("Model file and site.json disagree on the feature list: run `npm run export` again.");
      }
    }
    this.catIndex = Object.fromEntries(
      Object.entries(meta.categories).map(([k, values]) => [k, new Map(values.map((v, i) => [v, i]))]),
    );
  }

  get hasRange() {
    return this.low !== null && this.high !== null;
  }

  // ------------------------------------------------------------------------------------------ input handling
  /** Match make and model names without caring about capitals or extra spaces ('toyota  corolla'). */
  resolve(make: unknown, model: unknown): [string, string] {
    const norm = (s: unknown) => String(s || "").toLowerCase().split(/\s+/).filter(Boolean).join(" ");
    const models = this.meta.catalog.models;
    const makes = new Map(Object.keys(models).map((m) => [norm(m), m]));
    const mk = makes.get(norm(make)) ?? (make as string);
    const ofMake = new Map(Object.keys(models[mk] ?? {}).map((m) => [norm(m), m]));
    return [mk, ofMake.get(norm(model)) ?? (model as string)];
  }

  modelInfo(make: unknown, model: unknown): ModelInfo {
    const models = this.meta.catalog.models;
    const byMake = Object.hasOwn(models, String(make)) ? models[String(make)] : undefined;
    const info = byMake && Object.hasOwn(byMake, String(model)) ? byMake[String(model)] : undefined;
    if (!info) {
      throw new InputError(
        `${str(make)} ${str(model)} is not covered: the project only prices car models with at least ` +
          `${this.meta.minModelListings} PakWheels ads, so there is too little data for it.`,
      );
    }
    return info;
  }

  /** Validate one listing. Returns warnings; throws InputError when it cannot be priced. */
  check(car: Car): string[] {
    const { minYear, dataYear, rules, catalog } = this.meta;
    const info = this.modelInfo(car.make, car.model);
    const warnings: string[] = [];
    const year = car.year;
    if (year === null || year === undefined || !(minYear <= Math.trunc(year) && Math.trunc(year) <= dataYear)) {
      throw new InputError(`Year must be between ${minYear} and ${dataYear} (the data was collected in ${dataYear}).`);
    }
    const [lo, hi] = info.years;
    if (!(lo <= Math.trunc(year) && Math.trunc(year) <= hi)) {
      warnings.push(
        `No ${car.model} from ${year} was in the data (we saw ${lo}-${hi}). ` +
          "The estimate is an extrapolation, treat it with care.",
      );
    }
    const km = car.mileage;
    if (km !== null && km !== undefined && !Number.isNaN(km)) {
      if (km < 0) throw new InputError("Mileage cannot be negative.");
      if (km > rules.maxMileage) warnings.push("Mileage above 7 lakh km is very unusual; it was treated as unknown.");
    }
    const cc = car.engine_cc;
    if (cc === null || cc === undefined || !(rules.minEngineCc <= cc && cc <= rules.maxEngineCc)) {
      throw new InputError("Engine size must be between 600 and 6,000 cc.");
    }
    if (!info.engine_cc.includes(Math.trunc(cc))) {
      warnings.push(
        `${Math.trunc(cc)} cc is unusual for a ${car.model} (common: ${info.engine_cc.slice(0, 3).join(", ")} cc).`,
      );
    }
    if (car.city && !catalog.cities.includes(car.city)) {
      warnings.push(`${car.city} is a smaller market; it was grouped with other small cities.`);
    }
    return warnings;
  }

  /** The cleaned-data-shaped row the model sees, with the Predictor's defaults filled in (Predictor._frame). */
  frame(car: Car): Record<string, string | number> {
    const { catalog, rules } = this.meta;
    const info = this.modelInfo(car.make, car.model);
    const city = car.city || rules.defaultCity;
    let km: number | null | undefined = car.mileage;
    if (km !== null && km !== undefined && (Number.isNaN(km) || km > rules.maxMileage)) km = NaN;
    const reg = car.registered_in;
    return {
      make: car.make as string,
      model: car.model as string,
      year: Math.trunc(car.year as number),
      mileage: km === null || km === undefined ? NaN : km,
      engine_cc: truthy(car.engine_cc) ? Number(car.engine_cc) : info.engine_cc[0],
      fuel: car.fuel || info.fuel[0],
      transmission: car.transmission || info.transmission[0],
      assembly: car.assembly || info.assembly[0],
      body: car.body || info.body,
      color: car.color && catalog.colors.includes(car.color) ? car.color : car.color ? rules.otherLabel : rules.defaultColor,
      city: catalog.cities.includes(city) ? city : rules.otherLabel,
      registered_in:
        reg && catalog.registered_in.includes(reg)
          ? reg
          : reg
            ? rules.otherLabel
            : (catalog.registration_of_city?.[city] ?? rules.otherLabel),
    };
  }

  /** Model input vector in meta.features order (build_features + to_lgb: categories become codes, unknown = NaN). */
  featureRow(car: Car): Float64Array {
    const row = this.frame(car);
    const x = new Float64Array(this.meta.features.length);
    this.meta.features.forEach((f, j) => {
      const cats = this.catIndex[f];
      if (cats) x[j] = cats.get(String(row[f])) ?? NaN;
      else if (f === "age") x[j] = this.meta.dataYear - (row.year as number);
      else {
        const v = row[f] ?? (car as Record<string, unknown>)[f];
        x[j] = v === null || v === undefined || v === "" ? NaN : Number(v);
      }
    });
    return x;
  }

  // ------------------------------------------------------------------------------------------ predictions
  private rangeOf(x: Float64Array): PriceRange {
    const mid = Math.exp(predictRaw(this.point, x));
    if (!this.low || !this.high) return { price: mid, low: NaN, high: NaN };
    const low = Math.exp(predictRaw(this.low, x) - this.meta.conformalMargin);
    const high = Math.exp(predictRaw(this.high, x) + this.meta.conformalMargin);
    // the quantile models are trained separately, so make sure the range always contains the estimate
    return { price: mid, low: Math.min(low, mid), high: Math.max(high, mid) };
  }

  /** Predicted price and fair range (PKR) for many listings (no checks, like Python's predict_many). */
  predictMany(cars: Car[]): PriceRange[] {
    return cars.map((c) => this.rangeOf(this.featureRow(c)));
  }

  /** Raw SHAP values (log-price units) in meta.features order + the bias, like pred_contrib=True. */
  rawContributions(car: Car): Float64Array {
    return contributions(this.point, this.featureRow(car));
  }

  /** Price, range, explanation and warnings for one listing (Predictor.estimate). */
  estimate(input: Car, opts: { explain?: boolean } = {}): Estimate {
    const car = { ...input };
    [car.make, car.model] = this.resolve(car.make, car.model);
    const warnings = this.check(car);
    const x = this.featureRow(car);
    const r = this.rangeOf(x);
    const explanation = opts.explain === false ? { base_price: NaN, factors: [] } : this.explain(x);
    return { ...r, explanation, warnings };
  }

  explain(x: Float64Array) {
    const contrib = contributions(this.point, x);
    const n = this.meta.features.length;
    const factors: Factor[] = this.meta.features.map((k, j) => ({
      factor: this.meta.friendly[k] ?? k,
      feature: k,
      log_effect: contrib[j],
      effect_pct: 100 * (Math.exp(contrib[j]) - 1),
    }));
    factors.sort((a, b) => Math.abs(b.log_effect) - Math.abs(a.log_effect));
    return { base_price: Math.exp(contrib[n]), factors };
  }

  /** Rate an asking price against the fair range (Predictor.deal). */
  static deal(asking: number, result: PriceRange): { label: DealLabel; diff_pct: number } {
    const diff = (100 * (asking - result.price)) / result.price;
    const label: DealLabel = asking < result.low ? "Great deal" : asking > result.high ? "Overpriced" : "Fair price";
    return { label, diff_pct: diff };
  }

  /** Estimated price of the same car from other model years, mileage growing with age (Predictor.depreciation). */
  depreciation(car: Car, years?: number[]): (PriceRange & { year: number })[] {
    const info = this.modelInfo(car.make, car.model);
    const [lo, hi] = info.years;
    const ys = years && years.length ? years : range(Math.max(lo, this.meta.minYear), hi + 1);
    const rate = Number.isFinite(info.km_per_year) ? (info.km_per_year as number) : this.meta.rules.defaultKmPerYear;
    const cars = ys.map((y) => ({ ...car, year: y, mileage: rate * Math.max(this.meta.dataYear - y, 0.5) }));
    return this.predictMany(cars).map((r, i) => ({ year: ys[i], ...r }));
  }
}

function range(a: number, b: number) {
  return Array.from({ length: Math.max(0, b - a) }, (_, i) => a + i);
}
