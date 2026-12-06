/// <reference lib="webworker" />
// The prediction engine runs here, off the main thread: downloading and decoding the models, and the
// ~40 ms SHAP explanation, never block scrolling, typing or dragging a slider.
import { decodeModel, type TreeModel } from "./trees";
import { InputError, Predictor, type Car, type PredictorMeta } from "./predictor";

declare const self: DedicatedWorkerGlobalScope;

type Files = { point: string; low: string; high: string };
type Sizes = { point: number; low: number; high: number };

let meta: PredictorMeta | null = null;
const models: Partial<Record<keyof Files, TreeModel>> = {};
let predictor: Predictor | null = null;
let waiting: (() => void)[] = [];
const loaded: Record<string, number> = {};

function post(msg: unknown) {
  self.postMessage(msg);
}

async function fetchModel(key: keyof Files, url: string, size: number) {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`Could not download the ${key} model (${res.status})`);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded[key] = (loaded[key] ?? 0) + value.byteLength;
    post({ type: "progress", loaded: Object.values(loaded).reduce((a, b) => a + b, 0), key, size });
  }
  const stream = new Blob(chunks as BlobPart[]).stream().pipeThrough(new DecompressionStream("gzip"));
  const model = decodeModel(await new Response(stream).arrayBuffer());
  models[key] = model;
  rebuild();
}

function rebuild() {
  if (!meta || !models.point) return;
  predictor = new Predictor(meta, models.point, models.low ?? null, models.high ?? null);
  const stage = predictor.hasRange ? "ready" : "point";
  post({ type: "stage", stage });
  const w = waiting;
  waiting = [];
  w.forEach((f) => f());
}

function whenReady(): Promise<Predictor> {
  return predictor ? Promise.resolve(predictor) : new Promise((res) => waiting.push(() => res(predictor!)));
}

function run(p: Predictor, op: string, args: { car?: Car; cars?: Car[]; explain?: boolean; years?: number[] }) {
  switch (op) {
    case "estimate":
      return { ...p.estimate(args.car!, { explain: args.explain !== false }), hasRange: p.hasRange };
    case "analyze": {
      const estimate = { ...p.estimate(args.car!), hasRange: p.hasRange };
      const car = { ...args.car! };
      [car.make, car.model] = p.resolve(car.make, car.model);
      return { estimate, depreciation: p.depreciation(car, args.years) };
    }
    case "predictMany":
      return { rows: p.predictMany(args.cars!), hasRange: p.hasRange };
    default:
      throw new Error(`unknown op ${op}`);
  }
}

self.onmessage = async (e: MessageEvent) => {
  const msg = e.data;
  if (msg.type === "init") {
    meta = msg.meta as PredictorMeta;
    const files = msg.files as Files, sizes = msg.sizes as Sizes;
    post({ type: "stage", stage: "loading", total: sizes.point + sizes.low + sizes.high });
    try {
      // the point model first (the estimate), then the two range models
      await fetchModel("point", files.point, sizes.point);
      await Promise.all([fetchModel("low", files.low, sizes.low), fetchModel("high", files.high, sizes.high)]);
    } catch (err) {
      post({ type: "stage", stage: "error", message: String((err as Error).message ?? err) });
    }
    return;
  }
  if (msg.type === "run") {
    const p = await whenReady();
    try {
      post({ type: "result", id: msg.id, ok: true, result: run(p, msg.op, msg.args) });
    } catch (err) {
      const input = err instanceof InputError;
      post({ type: "result", id: msg.id, ok: false, error: { message: (err as Error).message, input } });
    }
  }
};
