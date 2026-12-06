/**
 * Parity: the website's TypeScript predictor must give the same answers as the Python Predictor.
 *
 * Ground truth comes from scripts/parity_cases.py (run `npm run test:parity`, which regenerates it), which
 * calls qeemat.predict.Predictor on thousands of cars. For every car we compare, here:
 *   - refused or not, and the exact error / warning messages,
 *   - the model input vector (category codes, NaN for unknown values),
 *   - raw scores of all three LightGBM models and all SHAP values (pred_contrib),
 *   - price, fair range, base price and every factor of the explanation (relative error <= 1e-9),
 *   - that the explanation adds up to the price, the deal rating, and depreciation curves.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { loadPredictor } from "./support/node-load";
import { InputError, Predictor, type Car } from "../src/engine/predictor";

const CACHE = resolve(__dirname, ".cache", "parity.json");
const TOL = 1e-9;

// NaN/inf were written as {"nan": true} / {"inf": ±1} (strict JSON).
const revive = (_k: string, v: unknown) =>
  v && typeof v === "object" && !Array.isArray(v) && "nan" in v ? NaN
    : v && typeof v === "object" && !Array.isArray(v) && "inf" in v ? (v as { inf: number }).inf * Infinity : v;

const rel = (a: number, b: number) => (a === b ? 0 : Math.abs(a - b) / Math.max(Math.abs(b), 1e-300));
const worst: Record<string, number> = {};
const report: string[] = [];
const track = (key: string, err: number) => { worst[key] = Math.max(worst[key] ?? 0, err); };

describe.skipIf(!existsSync(CACHE))("TypeScript predictor = Python predictor", () => {
  let data: any;
  let P: Predictor;
  beforeAll(() => {
    data = JSON.parse(readFileSync(CACHE, "utf-8"), revive);
    P = loadPredictor();
  });

  it("uses the same features", () => {
    expect(P.meta.features).toEqual(data.features);
  });

  it("matches estimate() on every case", () => {
    let priced = 0, refused = 0;
    const failures: string[] = [];
    for (const c of data.cases) {
      const tag = `${c.kind} ${JSON.stringify(c.input)}`;
      let r;
      try {
        r = P.estimate(c.input as Car);
      } catch (e) {
        if (!(e instanceof InputError)) throw e;
        if (c.error !== e.message) failures.push(`${tag}: TS refused with "${e.message}", Python: ${c.error ?? "priced it"}`);
        refused++;
        continue;
      }
      if (c.error) { failures.push(`${tag}: Python refused ("${c.error}") but TS priced it`); continue; }
      priced++;
      expect(r.warnings, tag).toEqual(c.warnings);

      const car = { ...c.input, make: P.resolve(c.input.make, c.input.model)[0], model: P.resolve(c.input.make, c.input.model)[1] };
      const x = P.featureRow(car);
      const xs = Array.from(x, (v) => (Number.isNaN(v) ? null : v));
      expect(xs, `${tag} feature vector`).toEqual(c.x);

      // raw scores: identical algorithm on identical doubles
      const { predictRaw, contributions } = trees;
      track("raw point (abs)", Math.abs(predictRaw(P.point, x) - c.raw.point));
      track("raw low (abs)", Math.abs(predictRaw(P.low!, x) - c.raw.low));
      track("raw high (abs)", Math.abs(predictRaw(P.high!, x) - c.raw.high));
      const phi = contributions(P.point, x);
      phi.forEach((v, j) => track("SHAP value (abs, log units)", Math.abs(v - c.contrib[j])));

      for (const k of ["price", "low", "high", "base_price"] as const) {
        const mine = k === "base_price" ? r.explanation.base_price : r[k];
        track(`${k} (relative)`, rel(mine, c[k]));
      }
      // explanation: same factors, same order (ties may swap), same values
      const py = new Map<string, any>(c.factors.map((f: any) => [f.feature, f]));
      expect(new Set(r.explanation.factors.map((f) => f.feature))).toEqual(new Set(py.keys()));
      for (const f of r.explanation.factors) {
        const g = py.get(f.feature);
        expect(f.factor).toBe(g.factor);
        track("factor log effect (abs)", Math.abs(f.log_effect - g.log_effect));
        track("factor % effect (abs, % points)", Math.abs(f.effect_pct - g.effect_pct));
      }
      const order = c.factors.map((f: any) => Math.abs(r!.explanation.factors.find((g) => g.feature === f.feature)!.log_effect));
      for (let i = 1; i < order.length; i++) expect(order[i] <= order[i - 1] + 1e-12, `${tag} factor order`).toBe(true);
      // the waterfall adds up: base price x every factor = the estimate
      const product = r.explanation.factors.reduce((acc, f) => acc * Math.exp(f.log_effect), r.explanation.base_price);
      track("waterfall closes (relative)", rel(product, r.price));
      // deal rating
      const d = Predictor.deal(c.deal.asking, r);
      // an asking price exactly on a range edge can flip on the last bit of a double; only compare clear cases
      const onEdge = rel(c.deal.asking, c.low) < TOL || rel(c.deal.asking, c.high) < TOL;
      if (!onEdge) expect(d.label, tag).toBe(c.deal.label);
      track("deal diff % (abs)", Math.abs(d.diff_pct - c.deal.diff_pct));
    }
    expect(failures, failures.slice(0, 5).join("\n")).toEqual([]);
    report.push(`${data.cases.length} cases from ${data.generated}: ${priced} priced, ${refused} refused, ` +
      `all with the same decision, messages and feature vector as Python`);
  });

  it("matches depreciation() curves", () => {
    for (const d of data.depreciation) {
      const mine = P.depreciation(d.input);
      expect(mine.map((r) => r.year)).toEqual(d.rows.map((r: any) => r.year));
      mine.forEach((r, i) => {
        for (const k of ["price", "low", "high"] as const) track(`depreciation ${k} (relative)`, rel(r[k], d.rows[i][k]));
      });
    }
  });

  it("stays within tolerance", () => {
    report.push(`${data.depreciation.length} depreciation curves`, "", "worst difference vs Python:");
    for (const [k, v] of Object.entries(worst)) report.push(`  ${k.padEnd(36)} ${v.toExponential(2)}`);
    const text = report.join("\n") + "\n";
    writeFileSync(resolve(__dirname, ".cache", "parity-report.txt"), text);
    process.stdout.write("\n" + text);
    for (const [k, v] of Object.entries(worst)) {
      if (k.includes("%")) expect(v, k).toBeLessThan(1e-7);
      else expect(v, k).toBeLessThanOrEqual(TOL);
    }
  });
});

import * as trees from "../src/engine/trees";
