"""Market timeline and model ageing, using three PakWheels snapshots (2021, 2023, 2025).

Two questions:
1. How much did used-car prices change between the snapshots?
2. How fast does a price model go out of date? We train the same LightGBM on 2021 ads and test it on 2023 ads,
   and test the 2023 model on 2025 ads.

Run:  python -m qeemat.timeline   (after python -m qeemat.train)
"""
import json

import numpy as np
import pandas as pd

from . import config
from .data import load_snapshot
from .features import build_features, target
from .models import split, to_lgb, train_lgb, price_metrics
from .predict import Predictor

SCOPE_2025 = {"cities": ["Lahore", "Karachi", "Islamabad"], "engine_cc": (1290, 1330)}   # what the 2025 file covers


def _median_change(a, b, keys, min_ads=5):
    """Median price change between two snapshots for the same group of cars (e.g. same model + model year)."""
    ga = a.groupby(keys)["price"].agg(["median", "size"])
    gb = b.groupby(keys)["price"].agg(["median", "size"])
    j = ga.join(gb, lsuffix="_a", rsuffix="_b", how="inner")
    j = j[(j["size_a"] >= min_ads) & (j["size_b"] >= min_ads)]
    ratio = j["median_b"] / j["median_a"]
    weights = np.minimum(j["size_a"], j["size_b"])
    return {"groups compared": int(len(j)),
            "median change (%)": float(100 * (np.median(ratio) - 1)),
            "weighted mean change (%)": float(100 * (np.average(ratio, weights=weights) - 1))}, j


def run(verbose=True):
    say = print if verbose else (lambda *a, **k: None)
    d23 = load_snapshot(2023)
    known = {m: sorted(g["model"].unique()) for m, g in d23.groupby("make")}
    d21 = load_snapshot(2021)
    d25 = load_snapshot(2025, known)
    say(f"Snapshots: 2021 {len(d21):,} ads | 2023 {len(d23):,} ads | 2025 {len(d25):,} ads (1300cc, 3 cities)")

    # ---------------------------------------------------------------- 1. price change between snapshots
    for d, y in ((d21, 2021), (d23, 2023), (d25, 2025)):
        d["age"] = y - d["year"]
    in_scope = lambda d: d[d["city"].isin(SCOPE_2025["cities"]) & d["engine_cc"].between(*SCOPE_2025["engine_cc"])]
    rows, detail = [], {}
    for (ya, a), (yb, b), scoped in [((2021, d21), (2023, d23), False), ((2023, in_scope(d23)), (2025, d25), True),
                                     ((2021, in_scope(d21)), (2025, d25), True)]:
        for kind, keys in [("same model, same model year", ["make", "model", "year"]),
                           ("same model, same age", ["make", "model", "age"])]:
            stats, j = _median_change(a, b, keys)
            rows.append({"from": ya, "to": yb, "comparison": kind,
                         "scope": "1300cc, Lahore/Karachi/Islamabad" if scoped else "all cars", **stats})
            detail[(ya, yb, kind)] = j
    change = pd.DataFrame(rows)
    say(change.round(1).to_string(index=False))

    # most-listed models: median price of a 5-year-old car in each snapshot (same age = pure market change)
    top = ["Corolla", "City", "Civic", "Cultus", "Mehran", "Swift", "Alto", "Vitz", "Wagon R", "Yaris"]
    pts = []
    for y, d in ((2021, d21), (2023, d23), (2025, d25)):
        for m in top:
            g = d[(d["model"] == m) & d["age"].between(4, 6)]
            if len(g) >= 5:
                pts.append({"snapshot": y, "model": m, "median price (PKR)": float(g["price"].median()), "ads": len(g)})
    five_year_old = pd.DataFrame(pts)

    # ---------------------------------------------------------------- 2. model ageing
    rep = json.loads((config.REPORTS_DIR / "metrics.json").read_text(encoding="utf-8"))
    params = rep["best_lgb_params"]

    def lgb_on(df, data_year):
        tr, va, te = split(df)
        Xtr, cats = to_lgb(build_features(tr, data_year))
        Xva, _ = to_lgb(build_features(va, data_year), cats)
        m = train_lgb(Xtr, target(tr).to_numpy(), Xva, target(va).to_numpy(), params)
        return m, cats, te

    def score(model, cats, df, data_year, factor=1.0):
        X, _ = to_lgb(build_features(df, data_year), cats)
        pred = model.predict(X, num_iteration=model.best_iteration) + np.log(factor)
        return price_metrics(target(df).to_numpy(), pred)

    m21, cats21, test21 = lgb_on(d21, 2021)
    _, _, test23 = split(d23)                     # exactly the same 2023 test set as train.py
    p = Predictor()
    cats23 = p.meta["categories"]
    inflation_21_23 = 1 + change.query("`from` == 2021 and to == 2023 and comparison == 'same model, same age'")[
        "median change (%)"].iat[0] / 100
    ageing = [
        {"model": "trained on 2021 ads", "tested on": "2021 ads (same year)", **score(m21, cats21, test21, 2021)},
        {"model": "trained on 2021 ads", "tested on": "2023 ads (2 years later)", **score(m21, cats21, test23, 2023)},
        {"model": "trained on 2021 ads + one inflation factor", "tested on": "2023 ads (2 years later)",
         **score(m21, cats21, test23, 2023, inflation_21_23)},
        {"model": "trained on 2023 ads (final model)", "tested on": "2023 ads (same year)",
         **score(p.point, cats23, test23, 2023)},
        {"model": "trained on 2023 ads (final model)", "tested on": "2025 ads (2 years later)*",
         **score(p.point, cats23, d25, 2025)},
    ]
    ageing = pd.DataFrame(ageing)
    say(ageing[["model", "tested on", "MAPE (%)", "Median APE (%)", "Within 20% (%)"]].round(2).to_string(index=False))
    # signed bias: does the old model under-price new ads?
    X23, _ = to_lgb(build_features(test23, 2023), cats21)
    bias_21_on_23 = float(100 * np.median(np.exp(m21.predict(X23, num_iteration=m21.best_iteration))
                                          / test23["price"].to_numpy() - 1))
    X25, _ = to_lgb(build_features(d25, 2025), cats23)
    bias_23_on_25 = float(100 * np.median(np.exp(p.point.predict(X25)) / d25["price"].to_numpy() - 1))

    # ---------------------------------------------------------------- save
    tables = config.REPORTS_DIR / "tables"
    change.round(2).to_csv(tables / "timeline_price_change.csv", index=False)
    five_year_old.round(0).to_csv(tables / "timeline_five_year_old.csv", index=False)
    ageing.round(3).to_csv(tables / "timeline_model_ageing.csv", index=False)
    rep["timeline"] = {
        "snapshot_sizes": {"2021": len(d21), "2023": len(d23), "2025": len(d25)},
        "price_change": change.round(2).to_dict("records"),
        "model_ageing": ageing.round(3).to_dict("records"),
        "median_bias_2021_model_on_2023 (%)": bias_21_on_23,
        "median_bias_2023_model_on_2025 (%)": bias_23_on_25,
        "inflation_factor_2021_to_2023": inflation_21_23,
    }
    (config.REPORTS_DIR / "metrics.json").write_text(json.dumps(rep, indent=1, default=float), encoding="utf-8")
    say(f"bias: 2021 model on 2023 ads {bias_21_on_23:+.1f}% | 2023 model on 2025 ads {bias_23_on_25:+.1f}%")
    return rep["timeline"]


if __name__ == "__main__":
    run()
