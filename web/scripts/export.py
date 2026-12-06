"""Export the trained Qeemat models and report artifacts as static files for the website.

    npm run export                      (from web/; uses the project's .venv)
    python web/scripts/export.py        (from the repo root, with the project venv active)

Reads (never writes) the project's artifacts:
    models/lgb_point.txt, lgb_low.txt, lgb_high.txt, models/meta.json   via qeemat.predict.Predictor
    reports/metrics.json, reports/tables/*.csv, reports/test_predictions.parquet
    the cleaned training listings                                          via qeemat.data.load_clean()

Writes:
    web/src/generated/site.json        bundled into the app: features, categories, catalog, rules, file manifest
    web/public/model/*.bin             the three LightGBM models as compact, gzipped typed arrays
    web/public/data/*.json             reports, test-set predictions, market aggregates, per-model ads

Everything is data-driven: the feature list, categories and drop-down catalog come from meta.json, and every
CSV in reports/tables/ is exported, so a retrained model only needs `npm run export` again.
"""
import argparse
import gzip
import hashlib
import json
import math
import re
import shutil
import struct
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd

WEB = Path(__file__).resolve().parents[1]
ROOT_DEFAULT = WEB.parent

# Input rules that live as constants inside qeemat/predict.py (Predictor.check / _frame / depreciation).
# Mirrored here once so the browser applies the same rules; the parity test fails if they drift apart.
PREDICTOR_RULES = {
    "maxMileage": 700_000,          # above this the mileage is treated as unknown (with a warning)
    "minEngineCc": 600,
    "maxEngineCc": 6000,
    "defaultKmPerYear": 12_000,     # used by depreciation() when a model has no mileage data
    "defaultCity": "Lahore",
    "defaultColor": "White",
    "otherLabel": "Other",
}

# The 2023 file writes only the first word of some city names. Display names only; the model value is unchanged.
CITY_DISPLAY = {
    "Wah": "Wah Cantt", "Rahim": "Rahim Yar Khan", "Mandi": "Mandi Bahauddin", "Mian": "Mian Channu",
    "Mirpur": "Mirpur (AJK)", "D.G.Khan": "D.G. Khan", "Dera": "Dera Ismail Khan", "Toba": "Toba Tek Singh",
}


# --------------------------------------------------------------------------------------------- helpers
def clean_json(x):
    """NaN/inf -> None and numpy scalars -> Python, so the output is strict JSON."""
    if isinstance(x, dict):
        return {str(k): clean_json(v) for k, v in x.items()}
    if isinstance(x, (list, tuple)):
        return [clean_json(v) for v in x]
    if isinstance(x, (np.integer,)):
        return int(x)
    if isinstance(x, (np.floating, float)):
        x = float(x)
        return x if math.isfinite(x) else None
    if isinstance(x, np.bool_):
        return bool(x)
    return x


def dumps(obj):
    return json.dumps(clean_json(obj), ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def short_hash(data: bytes):
    return hashlib.sha256(data).hexdigest()[:10]


def slug(*parts):
    return re.sub(r"[^a-z0-9]+", "-", " ".join(parts).lower()).strip("-")


# --------------------------------------------------------------------------------------------- model -> binary
DTYPES = {"u8": (np.uint8, 1), "i8": (np.int8, 1), "u16": (np.uint16, 2), "i16": (np.int16, 2),
          "u32": (np.uint32, 4), "i32": (np.int32, 4), "f64": (np.float64, 8)}


def _uint_type(max_value):
    return "u8" if max_value < 2 ** 8 else "u16" if max_value < 2 ** 16 else "u32"


def _int_type(lo, hi):
    return "i8" if -2 ** 7 <= lo and hi < 2 ** 7 else "i16" if -2 ** 15 <= lo and hi < 2 ** 15 else "i32"


def compile_booster(booster, feature_names, with_counts):
    """LightGBM Booster -> flat typed arrays (the same node layout LightGBM uses internally).

    Internal nodes are numbered per tree by split_index; a child < 0 is a leaf (~child = leaf index), exactly as
    in LightGBM's Tree::left_child_. Numeric thresholds are de-duplicated into one float64 table; categorical
    splits keep LightGBM's uint32 bitsets. Leaf values stay float64 so the browser sums the same doubles.
    """
    dump = booster.dump_model()
    if dump["feature_names"] != feature_names:
        raise SystemExit(f"model features {dump['feature_names']} != meta features {feature_names}")
    if dump.get("num_tree_per_iteration", 1) != 1 or dump.get("average_output"):
        raise SystemExit("only single-output, non-averaged (gbdt) models are supported")
    if dump.get("linear_tree"):
        raise SystemExit("linear trees are not supported")

    thr_table, thr_index = [], {}
    cat_bounds, cat_bits, cat_index = [0], [], {}
    feat, thr, left, right, flags, icount = [], [], [], [], [], []
    leaf_value, lcount = [], []
    node_off, leaf_off, max_depth = [0], [0], []
    missing_code = {"None": 0, "Zero": 1, "NaN": 2}

    for t in dump["tree_info"]:
        nl = t["num_leaves"]
        n_int = nl - 1
        base_n, base_l = len(feat), len(leaf_value)
        feat.extend([0] * n_int); thr.extend([0] * n_int); left.extend([0] * n_int); right.extend([0] * n_int)
        flags.extend([0] * n_int); icount.extend([0] * n_int)
        leaf_value.extend([0.0] * nl); lcount.extend([0] * nl)
        deepest = 0
        stack = [(t["tree_structure"], 0)]
        while stack:
            node, depth = stack.pop()
            if "leaf_index" in node:
                li = node["leaf_index"]
                leaf_value[base_l + li] = float(node["leaf_value"])
                lcount[base_l + li] = int(node.get("leaf_count", 0))
                deepest = max(deepest, depth)
                continue
            i = base_n + node["split_index"]
            feat[i] = node["split_feature"]
            f = missing_code[node["missing_type"]] << 2 | (2 if node["default_left"] else 0)
            if node["decision_type"] == "==":
                cats = [int(c) for c in str(node["threshold"]).split("||")]
                words = [0] * (max(cats) // 32 + 1)
                for c in cats:
                    words[c // 32] |= 1 << (c % 32)
                key = tuple(words)
                if key not in cat_index:
                    cat_index[key] = len(cat_bounds) - 1
                    cat_bits.extend(words)
                    cat_bounds.append(len(cat_bits))
                thr[i] = cat_index[key]
                f |= 1
            elif node["decision_type"] == "<=":
                v = float(node["threshold"])
                key = struct.pack("<d", v)
                if key not in thr_index:
                    thr_index[key] = len(thr_table)
                    thr_table.append(v)
                thr[i] = thr_index[key]
            else:
                raise SystemExit(f"unsupported decision type {node['decision_type']}")
            flags[i] = f
            icount[i] = int(node.get("internal_count", 0))
            for side, arr in (("left_child", left), ("right_child", right)):
                child = node[side]
                arr[i] = child["split_index"] if "split_index" in child else ~child["leaf_index"]
                stack.append((child, depth + 1))
        node_off.append(len(feat))
        leaf_off.append(len(leaf_value))
        max_depth.append(deepest)

    child_lo = min(min(left, default=0), min(right, default=0))
    child_hi = max(max(left, default=0), max(right, default=0))
    arrays = {
        "nodeOffset": ("u32", node_off),
        "leafOffset": ("u32", leaf_off),
        "maxDepth": (_uint_type(max(max_depth, default=0)), max_depth),
        "feature": (_uint_type(max(feat, default=0)), feat),
        "threshold": (_uint_type(max(thr, default=0)), thr),
        "left": (_int_type(child_lo, child_hi), left),
        "right": (_int_type(child_lo, child_hi), right),
        "flags": ("u8", flags),
        "leafValue": ("f64", leaf_value),
        "thresholds": ("f64", thr_table),
        "catBounds": ("u32", cat_bounds),
        "catBits": ("u32", cat_bits),
    }
    if with_counts:    # only the point model needs data counts (for TreeSHAP)
        arrays["internalCount"] = (_uint_type(max(icount, default=0)), icount)
        arrays["leafCount"] = (_uint_type(max(lcount, default=0)), lcount)

    header = {"format": "qeemat-trees", "version": 1, "objective": dump["objective"],
              "numTrees": len(dump["tree_info"]), "numFeatures": dump["max_feature_idx"] + 1,
              "featureNames": dump["feature_names"], "arrays": []}
    blobs, offset = [], 0
    for name, (dt, values) in arrays.items():
        np_type, size = DTYPES[dt]
        data = np.asarray(values, dtype=np_type).tobytes()
        if dt == "f64":     # byte-shuffle doubles: the exponent bytes line up and compress far better
            data = np.frombuffer(data, dtype=np.uint8).reshape(-1, 8).T.tobytes()
        pad = (-offset) % 8
        blobs.append(b"\0" * pad)
        offset += pad
        header["arrays"].append({"name": name, "dtype": dt, "offset": offset, "length": len(values),
                                 "shuffled": dt == "f64"})
        blobs.append(data)
        offset += len(data)
    head = json.dumps(header, separators=(",", ":")).encode("utf-8")
    head += b" " * ((-len(head)) % 8)
    body = b"QMDL" + struct.pack("<I", len(head)) + head + b"".join(blobs)
    return gzip.compress(body, compresslevel=9, mtime=0), {
        "trees": header["numTrees"], "internalNodes": len(feat), "leaves": len(leaf_value), "rawBytes": len(body)}


# --------------------------------------------------------------------------------------------- data exports
def csv_table(path):
    df = pd.read_csv(path)
    first = df.columns[0]
    if first.startswith("Unnamed"):
        df = df.rename(columns={first: ""})
    return {"columns": list(df.columns), "rows": df.astype(object).where(df.notna(), None).values.tolist()}


def columnar(df, cols, lookups):
    """DataFrame -> {column: list}; text columns become indexes into `lookups` lists (smaller files)."""
    out = {}
    for c in cols:
        s = df[c]
        if c in lookups:
            idx = {v: i for i, v in enumerate(lookups[c])}
            out[c] = [idx.get(v, -1) for v in s.astype(str)]
        elif pd.api.types.is_float_dtype(s):
            out[c] = [None if pd.isna(v) else (int(v) if float(v).is_integer() else round(float(v), 2)) for v in s]
        else:
            out[c] = s.tolist()
    return out


def quantiles(s, qs=(0.1, 0.25, 0.5, 0.75, 0.9)):
    s = s.dropna()
    return [float(s.quantile(q)) for q in qs] if len(s) else [None] * len(qs)


def market_aggregates(df, data_year):
    """Everything the market pages need, aggregated once here instead of shipping 70k rows to the browser."""
    df = df.copy()
    df["age"] = data_year - df["year"]
    models = {}
    for (make, model), g in df.groupby(["make", "model"]):
        by_year = []
        for y, gy in g.groupby("year"):
            p = gy["price"]
            by_year.append([int(y), int(len(gy)), *[round(v) for v in quantiles(p, (0.25, 0.5, 0.75))],
                            None if gy["mileage"].isna().all() else round(float(gy["mileage"].median()))])
        cities = g["city"].value_counts()
        models[f"{make}|{model}"] = {
            "make": make, "model": model, "n": int(len(g)),
            "price": [round(v) for v in quantiles(g["price"])],
            "km": None if g["mileage"].isna().all() else round(float(g["mileage"].median())),
            "auto": round(float((g["transmission"] == "Automatic").mean()), 3),
            "imported": round(float((g["assembly"] == "Imported").mean()), 3),
            "body": g["body"].mode().iat[0],
            "fuel": g["fuel"].value_counts(normalize=True).round(3).to_dict(),
            "byYear": by_year,
            "byCity": [[c, int(n), round(float(g.loc[g["city"] == c, "price"].median()))]
                       for c, n in cities.items() if n >= 8][:10],
            # per model year and gearbox, for the budget finder: [year, gearbox, ads, median price]
            "byYearGear": [[int(y), t, int(len(gt)), round(float(gt["price"].median()))]
                           for (y, t), gt in g.groupby(["year", "transmission"])],
        }
    edges = np.logspace(np.log10(max(df["price"].min(), 1e5)), np.log10(df["price"].max()), 41)
    hist, _ = np.histogram(df["price"], bins=edges)
    count = lambda col, top=None: [[k, int(v)] for k, v in df[col].value_counts().head(top).items()]
    return {
        "rows": int(len(df)),
        "medianPrice": float(df["price"].median()),
        "medianKm": float(df["mileage"].median()),
        "priceHistogram": {"edges": [round(float(e)) for e in edges], "counts": hist.tolist()},
        "makes": count("make"), "cities": count("city"), "bodies": count("body"), "fuels": count("fuel"),
        "transmissions": count("transmission"), "assemblies": count("assembly"), "colors": count("color"),
        "years": [[int(k), int(v)] for k, v in df["year"].value_counts().sort_index().items()],
        "models": models,
    }


def ads_for_model(g, lookups):
    g = g.sort_values(["year", "price"])
    return columnar(g, ["year", "price", "mileage", "engine_cc", "transmission", "fuel", "assembly", "body",
                        "color", "city", "registered_in"], lookups)


# --------------------------------------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--root", type=Path, default=ROOT_DEFAULT, help="project root (folder with qeemat/, models/)")
    args = ap.parse_args()
    root = args.root.resolve()
    sys.path.insert(0, str(root))
    t0 = time.time()

    from qeemat import config
    from qeemat import predict as predict_mod
    from qeemat.data import load_clean

    p = predict_mod.Predictor(root / "models")
    meta = p.meta
    features = meta["features"]
    categories = meta["categories"]
    friendly = getattr(predict_mod, "FRIENDLY", {})

    out_model = WEB / "public" / "model"
    out_data = WEB / "public" / "data"
    out_gen = WEB / "src" / "generated"
    for d in (out_model, out_data):
        if d.exists():
            shutil.rmtree(d)
        d.mkdir(parents=True)
    (out_data / "ads").mkdir()
    out_gen.mkdir(parents=True, exist_ok=True)
    manifest = {}

    def write(rel, data: bytes, key):
        stem, ext = rel.rsplit(".", 1)
        name = f"{stem}.{short_hash(data)}.{ext}"
        (WEB / "public" / name).write_bytes(data)
        manifest[key] = "/" + name
        return name

    # ---------------------------------------------------------------- models
    model_stats = {}
    for name, booster in (("point", p.point), ("low", p.low), ("high", p.high)):
        blob, stats = compile_booster(booster, features, with_counts=(name == "point"))
        write(f"model/{name}.bin", blob, f"model:{name}")
        stats["gzipBytes"] = len(blob)
        model_stats[name] = stats
        print(f"  model {name:5s} {stats['trees']:5d} trees  {stats['rawBytes'] / 1e6:5.2f} MB raw  "
              f"{len(blob) / 1e6:5.2f} MB gzip")

    # ---------------------------------------------------------------- reports
    reports_dir = root / "reports"
    metrics = json.loads((reports_dir / "metrics.json").read_text(encoding="utf-8"))
    tables = {f.stem: csv_table(f) for f in sorted((reports_dir / "tables").glob("*.csv"))}
    write("data/reports.json", dumps({"metrics": metrics, "tables": tables}).encode("utf-8"), "data:reports")

    # ---------------------------------------------------------------- test-set predictions (honest, out-of-sample)
    test = pd.read_parquet(reports_dir / "test_predictions.parquet")
    test_lookups = {c: sorted(test[c].astype(str).unique().tolist())
                    for c in ["make", "model", "city", "assembly", "transmission", "fuel", "deal"] if c in test}
    tcols = [c for c in ["make", "model", "year", "price", "mileage", "city", "assembly", "transmission", "fuel",
                         "predicted", "range_low", "range_high", "deal"] if c in test]
    test_out = columnar(test.round({"predicted": 0, "range_low": 0, "range_high": 0}), tcols, test_lookups)
    write("data/test.json", dumps({"n": len(test), "lookups": test_lookups, "columns": test_out}).encode("utf-8"),
          "data:test")

    # ---------------------------------------------------------------- listings: market aggregates + per-model ads
    df = load_clean()
    df = df[[c for c in ["make", "model", "year", "price", "mileage", "engine_cc", "fuel", "transmission", "assembly",
                         "body", "color", "registered_in", "city"] if c in df]].copy()
    write("data/market.json", dumps(market_aggregates(df, meta["data_year"])).encode("utf-8"), "data:market")
    lookups = {c: sorted(df[c].astype(str).unique().tolist())
               for c in ["transmission", "fuel", "assembly", "body", "color", "city", "registered_in"]}
    write("data/ads/lookups.json", dumps(lookups).encode("utf-8"), "ads:lookups")
    for (make, model), g in df.groupby(["make", "model"]):
        write(f"data/ads/{slug(make, model)}.json", dumps(ads_for_model(g, lookups)).encode("utf-8"),
              f"ads:{make}|{model}")

    # ---------------------------------------------------------------- the bundled site description
    datasets = getattr(config, "DATASETS", None) or {meta["data_year"]: {"kaggle": getattr(config, "KAGGLE_DATASET", "")}}
    metrics_lgb = metrics.get("test_metrics", {}).get("LightGBM (gradient boosting)", {})
    site = {
        "generatedAt": time.strftime("%Y-%m-%d %H:%M"),
        "dataYear": meta["data_year"],
        "minYear": config.MIN_YEAR,
        "minModelListings": config.MIN_MODEL_LISTINGS,
        "coverage": meta.get("coverage", config.INTERVAL_COVERAGE),
        "conformalMargin": meta["conformal_margin"],
        "trees": meta.get("trees"),
        "bestParams": meta.get("best_params"),
        "rows": meta.get("rows"),
        "features": features,
        "categories": categories,
        "catalog": meta["catalog"],
        "friendly": friendly,
        "rules": PREDICTOR_RULES,
        "cityDisplay": {k: v for k, v in CITY_DISPLAY.items() if k in meta["catalog"].get("cities", [])},
        "datasets": {str(y): {"kaggle": d.get("kaggle", ""), "title": d.get("title", d.get("kaggle", ""))}
                     for y, d in datasets.items()},
        "mainYear": getattr(config, "MAIN_YEAR", meta["data_year"]),
        "headline": {
            "medianApe": metrics_lgb.get("Median APE (%)"),
            "mape": metrics_lgb.get("MAPE (%)"),
            "within20": metrics_lgb.get("Within 20% (%)"),
            "coverage": metrics.get("interval", {}).get("calibrated coverage on test (%)"),
            "rawListings": (metrics.get("cleaning_log") or [[None, None]])[0][1],
            "baselineMedianApe": metrics.get("test_metrics", {}).get(
                "Baseline: median of same model + year", {}).get("Median APE (%)"),
        },
        "modelFiles": model_stats,
        "files": manifest,
    }
    (out_gen / "site.json").write_text(dumps(site), encoding="utf-8")
    total = sum(f.stat().st_size for f in (WEB / "public").rglob("*") if f.is_file()
                and ("model" in f.parts or "data" in f.parts))
    print(f"Exported {len(manifest)} files ({total / 1e6:.1f} MB) + src/generated/site.json "
          f"in {time.time() - t0:.0f}s")


if __name__ == "__main__":
    main()
