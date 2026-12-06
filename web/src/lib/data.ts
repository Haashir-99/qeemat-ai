// Static data written by scripts/export.py: the bundled site description and lazily fetched JSON files.
import { useEffect, useState } from "react";
import siteJson from "../generated/site.json";
import type { Catalog, ModelInfo, PredictorMeta } from "../engine/predictor";

export interface Site extends PredictorMeta {
  generatedAt: string;
  coverage: number;
  trees: number;
  bestParams: Record<string, number>;
  rows: { clean: number; train: number; validation: number; test: number };
  catalog: Catalog;
  cityDisplay: Record<string, string>;
  datasets: Record<string, { kaggle: string; title: string }>;
  mainYear: number;
  headline: {
    medianApe: number; mape: number; within20: number; coverage: number; rawListings: number;
    baselineMedianApe: number;
  };
  modelFiles: Record<"point" | "low" | "high", { trees: number; internalNodes: number; leaves: number; rawBytes: number; gzipBytes: number }>;
  files: Record<string, string>;
}

export const SITE = siteJson as unknown as Site;

// ------------------------------------------------------------------------------------------- catalogue helpers
export interface ModelEntry extends ModelInfo { make: string; model: string; key: string }

export const MODELS: ModelEntry[] = Object.entries(SITE.catalog.models)
  .flatMap(([make, ms]) => Object.entries(ms).map(([model, info]) => ({ ...info, make, model, key: `${make}|${model}` })))
  .sort((a, b) => b.listings - a.listings);

export const MAKES: { make: string; listings: number; models: ModelEntry[] }[] = Object.keys(SITE.catalog.models)
  .map((make) => {
    const models = MODELS.filter((m) => m.make === make);
    return { make, listings: models.reduce((s, m) => s + m.listings, 0), models };
  })
  .sort((a, b) => b.listings - a.listings);

const norm = (s?: string | null) => String(s ?? "").toLowerCase().split(/\s+/).filter(Boolean).join(" ");

/** Look up a covered model; like Predictor.resolve, capitals and extra spaces don't matter. */
export function modelEntry(make?: string | null, model?: string | null): ModelEntry | undefined {
  return MODELS.find((m) => m.make === make && m.model === model)
    ?? MODELS.find((m) => norm(m.make) === norm(make) && norm(m.model) === norm(model));
}

export function typicalKm(info: ModelInfo, year: number): number {
  const rate = Number.isFinite(info.km_per_year) && info.km_per_year ? info.km_per_year : SITE.rules.defaultKmPerYear;
  return Math.round((rate * Math.max(SITE.dataYear - year, 0.5)) / 1000) * 1000;
}

// ------------------------------------------------------------------------------------------- lazy JSON
export interface Table { columns: string[]; rows: (string | number | null)[][] }
export interface Reports {
  metrics: Record<string, any>;
  tables: Record<string, Table>;
}
export interface MarketModel {
  make: string; model: string; n: number; price: number[]; km: number | null; auto: number; imported: number;
  body: string; fuel: Record<string, number>;
  byYear: [year: number, n: number, q1: number, median: number, q3: number, km: number | null][];
  byCity: [city: string, n: number, median: number][];
  byYearGear: [year: number, gearbox: string, n: number, median: number][];
}
export interface Market {
  rows: number; medianPrice: number; medianKm: number;
  priceHistogram: { edges: number[]; counts: number[] };
  makes: [string, number][]; cities: [string, number][]; bodies: [string, number][]; fuels: [string, number][];
  transmissions: [string, number][]; assemblies: [string, number][]; colors: [string, number][];
  years: [number, number][];
  models: Record<string, MarketModel>;
}
export interface TestSet {
  n: number;
  lookups: Record<string, string[]>;
  columns: Record<string, (number | null)[]>;
}
export interface Ads {
  year: number[]; price: number[]; mileage: (number | null)[]; engine_cc: (number | null)[];
  transmission: number[]; fuel: number[]; assembly: number[]; body: number[]; color: number[]; city: number[];
  registered_in: number[];
}
export type AdLookups = Record<"transmission" | "fuel" | "assembly" | "body" | "color" | "city" | "registered_in", string[]>;

const cache = new Map<string, Promise<unknown>>();

export function loadJson<T>(key: string): Promise<T> {
  const url = SITE.files[key];
  if (!url) return Promise.reject(new Error(`No data file for ${key}`));
  if (!cache.has(key)) {
    const p = fetch(url).then((r) => {
      if (!r.ok) throw new Error(`Could not load ${url} (${r.status})`);
      return r.json();
    });
    p.catch(() => cache.delete(key));
    cache.set(key, p);
  }
  return cache.get(key) as Promise<T>;
}

export function useJson<T>(key: string | null): { data?: T; error?: Error } {
  const [state, setState] = useState<{ key: string | null; data?: T; error?: Error }>({ key: null });
  useEffect(() => {
    if (!key) return;
    let live = true;
    loadJson<T>(key).then(
      (data) => live && setState({ key, data }),
      (error) => live && setState({ key, error }),
    );
    return () => void (live = false);
  }, [key]);
  return state.key === key ? state : {};
}

/** Columnar test-set rows -> objects (decoding lookup indexes). */
export function testRows(t: TestSet) {
  const c = t.columns, L = t.lookups;
  const dec = (col: string, i: number) => {
    const v = c[col]?.[i];
    return L[col] && typeof v === "number" ? L[col][v] : v;
  };
  return Array.from({ length: t.n }, (_, i) => ({
    make: dec("make", i) as string,
    model: dec("model", i) as string,
    year: c.year[i] as number,
    price: c.price[i] as number,
    mileage: c.mileage?.[i] ?? null,
    city: dec("city", i) as string,
    assembly: dec("assembly", i) as string,
    transmission: dec("transmission", i) as string,
    fuel: dec("fuel", i) as string,
    predicted: c.predicted[i] as number,
    low: c.range_low[i] as number,
    high: c.range_high[i] as number,
    deal: dec("deal", i) as "Great deal" | "Fair price" | "Overpriced",
  }));
}
export type TestRow = ReturnType<typeof testRows>[number];
