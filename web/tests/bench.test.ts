// Speed check for the in-browser engine (run: npx vitest run tests/bench.test.ts)
import { it } from "vitest";
import { loadPredictor } from "./support/node-load";
import { contributions, predictRaw } from "../src/engine/trees";

it("engine speed", () => {
  const t0 = performance.now();
  const P = loadPredictor();
  const lines = [`load + decode all three models: ${(performance.now() - t0).toFixed(0)} ms`];
  const cars = Object.entries(P.meta.catalog.models).flatMap(([mk, ms]) =>
    Object.entries(ms).map(([md, info]) => ({ make: mk, model: md, year: info.years[1] - 2, engine_cc: info.engine_cc[0], mileage: 60000 })));
  const xs = cars.map((c) => P.featureRow(c));
  for (let rep = 0; rep < 3; rep++) {
    let t = performance.now();
    for (const x of xs) contributions(P.point, x);
    const shap = (performance.now() - t) / xs.length;
    t = performance.now();
    for (const x of xs) { predictRaw(P.point, x); predictRaw(P.low!, x); predictRaw(P.high!, x); }
    lines.push(`SHAP ${shap.toFixed(2)} ms/car, price + range ${((performance.now() - t) / xs.length).toFixed(3)} ms/car`);
  }
  process.stdout.write(lines.join("\n") + "\n");
});
