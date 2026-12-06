// Loads the exported site.json and model files from disk (for tests and scripts running in Node).
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { decodeModel } from "../../src/engine/trees";
import { Predictor, type PredictorMeta } from "../../src/engine/predictor";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

export function loadSite() {
  return JSON.parse(readFileSync(resolve(WEB, "src", "generated", "site.json"), "utf-8"));
}

export function loadModelFile(publicPath: string) {
  const gz = readFileSync(resolve(WEB, "public", publicPath.replace(/^\//, "")));
  const raw = gunzipSync(gz);
  return decodeModel(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);
}

export function loadPredictor() {
  const site = loadSite();
  const f = site.files;
  return new Predictor(site as PredictorMeta, loadModelFile(f["model:point"]), loadModelFile(f["model:low"]),
    loadModelFile(f["model:high"]));
}
