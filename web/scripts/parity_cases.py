"""Ground truth for the parity test: thousands of cars priced by the real Python Predictor.

    npm run test:parity          (runs this, then tests/parity.test.ts)

Writes web/tests/.cache/parity.json with, for every case, what qeemat.predict.Predictor returns:
estimate() (price, range, explanation, warnings) or the InputError message, plus the raw model inputs and
raw outputs (feature codes, log-price scores, pred_contrib SHAP values) so a mismatch can be pinned down.
Cases: random cars over the whole catalogue (including omitted fields, unknown values and odd mileage),
hand-written edge cases, and real cars from the held-out test set. Also depreciation curves and deal ratings.
"""
import argparse
import json
import math
import random
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd

WEB = Path(__file__).resolve().parents[1]


def jsonable(x):
    if isinstance(x, dict):
        return {str(k): jsonable(v) for k, v in x.items()}
    if isinstance(x, (list, tuple)):
        return [jsonable(v) for v in x]
    if isinstance(x, np.integer):
        return int(x)
    if isinstance(x, (float, np.floating)):
        x = float(x)
        return x if math.isfinite(x) else {"nan": True} if math.isnan(x) else {"inf": 1 if x > 0 else -1}
    return x


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", type=Path, default=WEB.parent)
    ap.add_argument("--random", type=int, default=3000)
    ap.add_argument("--real", type=int, default=800)
    ap.add_argument("--seed", type=int, default=7)
    a = ap.parse_args()
    sys.path.insert(0, str(a.root.resolve()))
    from qeemat import config
    from qeemat.predict import Predictor, InputError, FRIENDLY

    t0 = time.time()
    p = Predictor(a.root / "models")
    cat, cats = p.catalog, p.meta["categories"]
    rng = random.Random(a.seed)
    makes_models = [(mk, md) for mk, ms in cat["models"].items() for md in ms]
    weights = [math.sqrt(cat["models"][mk][md]["listings"]) for mk, md in makes_models]
    Y = p.data_year

    def mangle(s):
        r = rng.random()
        return s.upper() if r < 0.3 else ("  " + s.lower().replace(" ", "   ") + " ") if r < 0.6 else s.lower()

    def random_car():
        mk, md = rng.choices(makes_models, weights)[0]
        info = cat["models"][mk][md]
        lo, hi = info["years"]
        car = {"make": mk, "model": md}
        if rng.random() < 0.1:
            car["make"], car["model"] = mangle(mk), mangle(md)
        car["year"] = min(Y, max(config.MIN_YEAR, rng.randint(lo - 3, hi + 1)))
        r = rng.random()
        rate = info["km_per_year"] if info["km_per_year"] and math.isfinite(info["km_per_year"]) else 12000
        if r < 0.10:
            car["mileage"] = None
        elif r < 0.13:
            car["mileage"] = 0
        elif r < 0.15:
            car["mileage"] = rng.choice([700_001, 750_000, 2_000_000])
        elif r < 0.17:
            car["mileage"] = float("nan")
        elif r < 0.19:
            car["mileage"] = rng.choice([1, 5, 99, 700_000, 123_456.5])
        else:
            car["mileage"] = round(rate * max(Y - car["year"], 0.5) * math.exp(rng.gauss(0, 0.5)))
        r = rng.random()
        car["engine_cc"] = (rng.choice(info["engine_cc"]) if r < 0.8 else rng.randint(600, 6000) if r < 0.97
                            else None)
        for f in ("fuel", "transmission", "assembly"):
            r = rng.random()
            if r < 0.3:
                car[f] = rng.choice(info[f])
            elif r < 0.38:
                car[f] = rng.choice(cats[f])
            elif r < 0.40:
                car[f] = "Electric" if f == "fuel" else "Unknown-" + f
        r = rng.random()
        if r < 0.25:
            car["body"] = rng.choice(cats["body"])
        elif r < 0.28:
            car["body"] = "Limousine"
        r = rng.random()
        if r < 0.6:
            car["color"] = rng.choice(cat["colors"])
        elif r < 0.7:
            car["color"] = rng.choice(["Pink", "Purple", "Champagne"])
        r = rng.random()
        if r < 0.75:
            car["city"] = rng.choice(cat["cities"])
        elif r < 0.9:
            car["city"] = rng.choice(["Murree", "Chiniot", "Gwadar", "Other"])
        r = rng.random()
        if r < 0.4:
            car["registered_in"] = rng.choice(cat["registered_in"])
        elif r < 0.5:
            car["registered_in"] = rng.choice(["Swat", "Gilgit"])
        return car

    corolla = next((mk, md) for mk, md in makes_models if md == "Corolla")
    base = {"make": corolla[0], "model": corolla[1], "year": 2016, "mileage": 90_000,
            "engine_cc": cat["models"][corolla[0]][corolla[1]]["engine_cc"][0], "city": "Lahore"}
    rare_mk, rare_md = min(makes_models, key=lambda m: cat["models"][m[0]][m[1]]["listings"])
    rare = {"make": rare_mk, "model": rare_md, "year": cat["models"][rare_mk][rare_md]["years"][1],
            "engine_cc": cat["models"][rare_mk][rare_md]["engine_cc"][0]}
    edge = [
        base,
        {**base, "make": "toyota", "model": "  corolla "},                      # resolve()
        {**base, "model": "Corolla Cross Hybrid 9000"},                         # not covered -> error
        {**base, "make": "Tesla", "model": "Model 3"},                          # not covered -> error
        {**base, "make": None, "model": None},
        {**base, "year": config.MIN_YEAR - 1},                                  # error
        {**base, "year": Y + 1},                                                # error
        {**base, "year": None},                                                 # error
        {**base, "year": config.MIN_YEAR},                                      # extrapolation warning
        {**base, "year": Y},
        {**base, "mileage": -5},                                                # error
        {**base, "mileage": 0},
        {**base, "mileage": 700_000}, {**base, "mileage": 700_001},             # unknown above 7 lakh
        {**base, "mileage": None}, {**base, "mileage": float("nan")},
        {**base, "mileage": 1e9},
        {**base, "engine_cc": None}, {**base, "engine_cc": 599}, {**base, "engine_cc": 6001},   # errors
        {**base, "engine_cc": 600}, {**base, "engine_cc": 6000}, {**base, "engine_cc": 1299.9},
        {**base, "city": "Karachi"}, {**base, "city": "Murree"}, {**base, "city": None}, {**base, "city": ""},
        {**base, "city": "Other"},
        {**base, "color": "Pink"}, {**base, "color": ""}, {**base, "color": "Unknown"}, {**base, "color": "Other"},
        {**base, "registered_in": "Unregistered"}, {**base, "registered_in": "Swat"},
        {**base, "registered_in": "Sindh"}, {**base, "registered_in": None},
        {**base, "fuel": "Electric"}, {**base, "fuel": "Hybrid"}, {**base, "fuel": "Diesel"},
        {**base, "transmission": "Automatic"}, {**base, "assembly": "Imported"},
        {**base, "body": "Limousine"}, {**base, "body": "SUV"}, {**base, "body": "Unknown"},
        {"make": base["make"], "model": base["model"], "year": 2010, "engine_cc": 1300},   # minimal input
        rare, {**rare, "year": config.MIN_YEAR}, {**rare, "mileage": 650_000, "city": "Quetta"},
    ]
    for mk, md in makes_models:                     # every model at its newest and oldest year
        info = cat["models"][mk][md]
        edge.append({"make": mk, "model": md, "year": info["years"][1], "engine_cc": info["engine_cc"][0]})
        edge.append({"make": mk, "model": md, "year": info["years"][0], "engine_cc": info["engine_cc"][-1],
                     "mileage": 250_000, "city": "Karachi", "transmission": info["transmission"][-1]})

    test = pd.read_parquet(a.root / "reports" / "test_predictions.parquet")
    real = []
    for _, r in test.sample(min(a.real, len(test)), random_state=a.seed).iterrows():
        info = cat["models"].get(r["make"], {}).get(r["model"])
        real.append({"make": r["make"], "model": r["model"], "year": int(r["year"]),
                     "mileage": None if pd.isna(r["mileage"]) else float(r["mileage"]),
                     "engine_cc": info["engine_cc"][0] if info else 1300, "fuel": r["fuel"],
                     "transmission": r["transmission"], "assembly": r["assembly"], "city": r["city"]})

    cases = ([("edge", c) for c in edge] + [("random", random_car()) for _ in range(a.random)]
             + [("real", c) for c in real])
    # 1. resolve + check every case (the cheap, pure-Python part of estimate())
    out, valid = [], []
    for kind, car in cases:
        rec = {"kind": kind, "input": dict(car)}
        resolved = dict(car)
        resolved["make"], resolved["model"] = p.resolve(car.get("make"), car.get("model"))
        try:
            rec["warnings"] = p.check(resolved)
            valid.append((rec, resolved))
        except InputError as e:
            rec["error"] = str(e)
        out.append(rec)

    # 2. the model part in one batch: predict_many() and pred_contrib, exactly what estimate() calls per car
    cars = [c for _, c in valid]
    X = p._frame(cars)
    prices = p.predict_many(cars)
    raw = {k: b.predict(X) for k, b in (("point", p.point), ("low", p.low), ("high", p.high))}
    contrib = p.point.predict(X, pred_contrib=True)
    feats = list(X.columns)
    codes = {c: X[c].cat.codes.to_numpy() for c in feats if hasattr(X[c], "cat")}
    for i, (rec, _) in enumerate(valid):
        xs = [(None if codes[c][i] < 0 else int(codes[c][i])) if c in codes
              else (None if math.isnan(float(X[c].iat[i])) else float(X[c].iat[i])) for c in feats]
        factors = sorted(({"factor": FRIENDLY.get(k, k), "feature": k, "log_effect": float(contrib[i][j]),
                           "effect_pct": float(100 * (np.exp(contrib[i][j]) - 1))} for j, k in enumerate(feats)),
                         key=lambda f: -abs(f["log_effect"]))
        r = {"price": float(prices["price"].iat[i]), "low": float(prices["low"].iat[i]),
             "high": float(prices["high"].iat[i])}
        rec.update({**r, "base_price": float(np.exp(contrib[i][-1])), "factors": factors, "x": xs,
                    "raw": {k: float(v[i]) for k, v in raw.items()}, "contrib": contrib[i].tolist()})
        asking = r["price"] * rng.choice([0.7, 0.9, 1.0, 1.1, 1.4])
        rec["deal"] = {"asking": asking, **p.deal(asking, r)}

    # 3. self-check: the full public estimate() gives exactly the batch answers (on a sample of cases)
    sample = [o for o in out if o["kind"] == "edge"] + rng.sample(out, min(300, len(out)))
    for o in sample:
        try:
            r = p.estimate(o["input"])
        except InputError as e:
            assert o.get("error") == str(e), (o, e)
            continue
        assert "error" not in o and r["warnings"] == o["warnings"], o
        for k in ("price", "low", "high"):
            assert abs(r[k] / o[k] - 1) < 1e-12, (k, r[k], o[k])
        assert abs(r["explanation"]["base_price"] / o["base_price"] - 1) < 1e-12
        mine = {f["feature"]: f for f in o["factors"]}
        for f in r["explanation"]["factors"]:
            g = mine[f.get("feature", f["factor"])]
            assert f["factor"] == g["factor"] and abs(f["log_effect"] - g["log_effect"]) < 1e-12, (f, g)
    print(f"estimate() == batch path on {len(sample)} sampled cases")

    ok = [o for o in out if "error" not in o]
    dep = []
    for o in rng.sample(ok, min(150, len(ok))):
        car = dict(o["input"])
        car["make"], car["model"] = p.resolve(car.get("make"), car.get("model"))
        d = p.depreciation(car)
        dep.append({"input": car, "rows": d.to_dict("records")})

    cache = WEB / "tests" / ".cache"
    cache.mkdir(parents=True, exist_ok=True)
    payload = {"features": p.meta["features"], "cases": out, "depreciation": dep,
               "generated": time.strftime("%Y-%m-%d %H:%M:%S")}
    (cache / "parity.json").write_text(json.dumps(jsonable(payload), allow_nan=False), encoding="utf-8")
    print(f"parity cases: {len(out)} ({len(ok)} priced, {len(out) - len(ok)} refused), "
          f"{len(dep)} depreciation curves  [{time.time() - t0:.0f}s]")


if __name__ == "__main__":
    main()
