/**
 * LightGBM tree ensembles, evaluated in the browser.
 *
 * The model files are written by scripts/export.py from the trained LightGBM boosters. This module mirrors
 * LightGBM's own C++ code (src/io/tree.cpp, include/LightGBM/tree.h) operation by operation:
 *   - Tree::NumericalDecision / CategoricalDecision  (missing values, zero-as-missing, category bitsets)
 *   - GBDT::PredictRaw                                (sum of leaf values, tree by tree, from 0.0)
 *   - Tree::PredictContrib / TreeSHAP                 (the pred_contrib=True SHAP values, incl. ExpectedValue)
 * so the browser produces the same doubles as `booster.predict(X)` and `booster.predict(X, pred_contrib=True)`.
 * scripts/parity_cases.py + tests/parity.test.ts check this on thousands of cars.
 */

type Arr = Uint8Array | Int8Array | Uint16Array | Int16Array | Uint32Array | Int32Array | Float64Array;

export interface TreeModel {
  objective: string;
  numTrees: number;
  numFeatures: number;
  featureNames: string[];
  nodeOffset: Uint32Array; // tree t owns internal nodes [nodeOffset[t], nodeOffset[t+1])
  leafOffset: Uint32Array; // ... and leaves [leafOffset[t], leafOffset[t+1])
  maxDepth: Int32Array;
  feature: Int32Array;
  threshold: Int32Array; // numeric: index into `thresholds`; categorical: index into catBounds
  left: Int32Array; // >= 0: internal node (local index), < 0: leaf ~index
  right: Int32Array;
  flags: Uint8Array; // bit0 categorical, bit1 default_left, bits2-3 missing type (0 None, 1 Zero, 2 NaN)
  leafValue: Float64Array;
  thresholds: Float64Array;
  catBounds: Uint32Array;
  catBits: Uint32Array;
  internalCount?: Float64Array;
  leafCount?: Float64Array;
  globalMaxDepth: number;
}

const CTORS = {
  u8: Uint8Array, i8: Int8Array, u16: Uint16Array, i16: Int16Array, u32: Uint32Array, i32: Int32Array,
  f64: Float64Array,
} as const;

interface ArrayInfo { name: string; dtype: keyof typeof CTORS; offset: number; length: number; shuffled: boolean }

/** Decode an (already gunzipped) model file. */
export function decodeModel(buffer: ArrayBuffer): TreeModel {
  const bytes = new Uint8Array(buffer);
  const magic = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  if (magic !== "QMDL") throw new Error("Not a Qeemat model file");
  const headLen = new DataView(buffer).getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + headLen)));
  const dataStart = 8 + headLen;
  const arrays: Record<string, Arr> = {};
  for (const a of header.arrays as ArrayInfo[]) {
    const Ctor = CTORS[a.dtype];
    const start = dataStart + a.offset;
    if (a.shuffled) {
      // bytes were stored transposed (all byte-0s, then all byte-1s, ...) for better compression
      const n = a.length, size = Ctor.BYTES_PER_ELEMENT;
      const out = new Uint8Array(n * size);
      for (let k = 0; k < size; k++) {
        const src = bytes.subarray(start + k * n, start + (k + 1) * n);
        for (let i = 0; i < n; i++) out[i * size + k] = src[i];
      }
      arrays[a.name] = new Ctor(out.buffer);
    } else {
      arrays[a.name] = new Ctor(buffer, start, a.length);
    }
  }
  // One element type per field (Int32 / Float64) keeps every array access monomorphic, which matters a lot
  // for speed: the files use the smallest types (u8, i8, u16 ...) only to stay small on the wire.
  const i32 = (a: Arr) => (a instanceof Int32Array ? a : Int32Array.from(a));
  const f64 = (a?: Arr) => (a ? (a instanceof Float64Array ? a : Float64Array.from(a)) : undefined);
  const maxDepth = i32(arrays.maxDepth);
  let globalMaxDepth = 0;
  for (let i = 0; i < maxDepth.length; i++) globalMaxDepth = Math.max(globalMaxDepth, maxDepth[i]);
  return {
    objective: header.objective,
    numTrees: header.numTrees,
    numFeatures: header.numFeatures,
    featureNames: header.featureNames,
    nodeOffset: arrays.nodeOffset as Uint32Array,
    leafOffset: arrays.leafOffset as Uint32Array,
    maxDepth,
    feature: i32(arrays.feature),
    threshold: i32(arrays.threshold),
    left: i32(arrays.left),
    right: i32(arrays.right),
    flags: arrays.flags as Uint8Array,
    leafValue: arrays.leafValue as Float64Array,
    thresholds: arrays.thresholds as Float64Array,
    catBounds: arrays.catBounds as Uint32Array,
    catBits: arrays.catBits as Uint32Array,
    internalCount: f64(arrays.internalCount),
    leafCount: f64(arrays.leafCount),
    globalMaxDepth,
  };
}

// LightGBM's kZeroThreshold is the float 1e-35f.
const K_ZERO = Math.fround(1e-35);

/** One split decision. `i` is the global node index; returns the (local) child code. Mirrors Tree::Decision. */
function decide(m: TreeModel, i: number, fval: number): number {
  const flags = m.flags[i];
  if (flags & 1) {
    // CategoricalDecision: NaN and negative codes go right; otherwise left iff the category is in the bitset.
    if (Number.isNaN(fval)) return m.right[i];
    const iv = Math.trunc(fval);
    if (iv < 0) return m.right[i];
    const c = m.threshold[i];
    const start = m.catBounds[c], n = m.catBounds[c + 1] - start;
    const word = Math.floor(iv / 32);
    if (word < n && ((m.catBits[start + word] >>> (iv % 32)) & 1) === 1) return m.left[i];
    return m.right[i];
  }
  // NumericalDecision
  const missing = (flags >> 2) & 3;
  if (Number.isNaN(fval) && missing !== 2) fval = 0.0;
  if ((missing === 1 && fval >= -K_ZERO && fval <= K_ZERO) || (missing === 2 && Number.isNaN(fval))) {
    return flags & 2 ? m.left[i] : m.right[i];
  }
  return fval <= m.thresholds[m.threshold[i]] ? m.left[i] : m.right[i];
}

function leafIndex(m: TreeModel, t: number, x: ArrayLike<number>): number {
  const nb = m.nodeOffset[t];
  if (m.nodeOffset[t + 1] === nb) return 0; // a single-leaf tree
  let node = 0;
  while (node >= 0) node = decide(m, nb + node, x[m.feature[nb + node]]);
  return ~node;
}

/** Raw score (log price): sum of the leaf values, tree by tree, exactly like GBDT::PredictRaw. */
export function predictRaw(m: TreeModel, x: ArrayLike<number>): number {
  let out = 0.0;
  for (let t = 0; t < m.numTrees; t++) out += m.leafValue[m.leafOffset[t] + leafIndex(m, t, x)];
  return out;
}

// ------------------------------------------------------------------------------------------- TreeSHAP
// LightGBM keeps the path as an array of PathElement {feature_index, zero_fraction, one_fraction, pweight};
// here it is one Float64Array with 4 slots per element. A "segment" starts at element `b`, like PathElement*.
const FEAT = 0, ZERO = 1, ONE = 2, PW = 3;

function makePath(maxDepth: number): Float64Array {
  const len = maxDepth + 1;
  return new Float64Array(4 * ((len * (len + 1)) / 2 + len + 1));
}

function extendPath(P: Float64Array, b: number, depth: number, zero: number, one: number, fi: number) {
  const e = 4 * (b + depth);
  P[e + FEAT] = fi;
  P[e + ZERO] = zero;
  P[e + ONE] = one;
  P[e + PW] = depth === 0 ? 1 : 0;
  for (let i = depth - 1; i >= 0; i--) {
    const k = 4 * (b + i);
    P[k + 4 + PW] += one * P[k + PW] * (i + 1) / (depth + 1);
    P[k + PW] = zero * P[k + PW] * (depth - i) / (depth + 1);
  }
}

function unwindPath(P: Float64Array, b: number, depth: number, pathIndex: number) {
  const one = P[4 * (b + pathIndex) + ONE];
  const zero = P[4 * (b + pathIndex) + ZERO];
  let nextOne = P[4 * (b + depth) + PW];
  for (let i = depth - 1; i >= 0; --i) {
    const k = 4 * (b + i) + PW;
    if (one !== 0) {
      const tmp = P[k];
      P[k] = nextOne * (depth + 1) / ((i + 1) * one);
      nextOne = tmp - P[k] * zero * (depth - i) / (depth + 1);
    } else {
      P[k] = (P[k] * (depth + 1)) / (zero * (depth - i));
    }
  }
  for (let i = pathIndex; i < depth; ++i) {
    const k = 4 * (b + i);
    P[k + FEAT] = P[k + 4 + FEAT];
    P[k + ZERO] = P[k + 4 + ZERO];
    P[k + ONE] = P[k + 4 + ONE];
  }
}

function unwoundPathSum(P: Float64Array, b: number, depth: number, pathIndex: number): number {
  const one = P[4 * (b + pathIndex) + ONE];
  const zero = P[4 * (b + pathIndex) + ZERO];
  let nextOne = P[4 * (b + depth) + PW];
  let total = 0;
  for (let i = depth - 1; i >= 0; --i) {
    const pw = P[4 * (b + i) + PW];
    if (one !== 0) {
      const tmp = nextOne * (depth + 1) / ((i + 1) * one);
      total += tmp;
      nextOne = pw - tmp * zero * ((depth - i) / (depth + 1));
    } else {
      total += (pw / zero) / ((depth - i) / (depth + 1));
    }
  }
  return total;
}

function dataCount(m: TreeModel, t: number, child: number): number {
  return child >= 0 ? m.internalCount![m.nodeOffset[t] + child] : m.leafCount![m.leafOffset[t] + ~child];
}

function treeShap(
  m: TreeModel, t: number, x: ArrayLike<number>, phi: Float64Array, node: number, depth: number, P: Float64Array,
  parentBase: number, parentZero: number, parentOne: number, parentFeature: number,
) {
  const b = parentBase + depth;
  // copy the parent's `depth` path elements to this segment (std::copy in LightGBM)
  for (let i = 4 * parentBase, j = 4 * b, end = 4 * (parentBase + depth); i < end; i++, j++) P[j] = P[i];
  extendPath(P, b, depth, parentZero, parentOne, parentFeature);

  if (node < 0) {
    const value = m.leafValue[m.leafOffset[t] + ~node];
    for (let i = 1; i <= depth; ++i) {
      const w = unwoundPathSum(P, b, depth, i);
      const e = 4 * (b + i);
      phi[P[e + FEAT]] += w * (P[e + ONE] - P[e + ZERO]) * value;
    }
    return;
  }
  const gi = m.nodeOffset[t] + node;
  const split = m.feature[gi];
  const hot = decide(m, gi, x[split]);
  const cold = hot === m.left[gi] ? m.right[gi] : m.left[gi];
  const w = dataCount(m, t, node);
  const hotZero = dataCount(m, t, hot) / w;
  const coldZero = dataCount(m, t, cold) / w;
  let incZero = 1, incOne = 1;
  let pathIndex = 0;
  for (; pathIndex <= depth; ++pathIndex) if (P[4 * (b + pathIndex) + FEAT] === split) break;
  if (pathIndex !== depth + 1) {
    incZero = P[4 * (b + pathIndex) + ZERO];
    incOne = P[4 * (b + pathIndex) + ONE];
    unwindPath(P, b, depth, pathIndex);
    depth -= 1;
  }
  treeShap(m, t, x, phi, hot, depth + 1, P, b, hotZero * incZero, incOne, split);
  treeShap(m, t, x, phi, cold, depth + 1, P, b, coldZero * incZero, 0, split);
}

function expectedValue(m: TreeModel, t: number): number {
  const l0 = m.leafOffset[t], nl = m.leafOffset[t + 1] - l0;
  if (nl === 1) return m.leafValue[l0];
  const total = m.internalCount![m.nodeOffset[t]];
  let exp = 0.0;
  for (let i = 0; i < nl; i++) exp += (m.leafCount![l0 + i] / total) * m.leafValue[l0 + i];
  return exp;
}

const pathCache = new WeakMap<TreeModel, Float64Array>();

/**
 * SHAP contributions, the same as LightGBM's `predict(X, pred_contrib=True)` for one row:
 * an array of numFeatures + 1 values; the last one is the expected value (bias). They sum to predictRaw(x).
 */
export function contributions(m: TreeModel, x: ArrayLike<number>): Float64Array {
  if (!m.internalCount || !m.leafCount) throw new Error("This model file has no data counts (no SHAP)");
  let P = pathCache.get(m);
  if (!P) pathCache.set(m, (P = makePath(m.globalMaxDepth)));
  const phi = new Float64Array(m.numFeatures + 1);
  for (let t = 0; t < m.numTrees; t++) {
    phi[m.numFeatures] += expectedValue(m, t);
    if (m.leafOffset[t + 1] - m.leafOffset[t] > 1) treeShap(m, t, x, phi, 0, 0, P, 0, 1, 1, -1);
  }
  return phi;
}
