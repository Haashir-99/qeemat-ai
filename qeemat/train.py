"""Full experiment: train every model, tune, evaluate once on the test set, save everything the app needs.

Run from the project folder:  python -m qeemat.train
"""
import json
import time
from itertools import product

import joblib
import numpy as np
import pandas as pd
from sklearn.model_selection import KFold

from . import config
from .data import load_clean, load_raw, clean
from .features import build_features, target, FEATURE_GROUPS, ALL_FEATURES, CATEGORICAL, EQUIPMENT_COLS, TEXT_COLS
from .models import (split, price_metrics, GroupMedianBaseline, make_linear, make_random_forest,
                     to_lgb, train_lgb, conformal_margin, coverage, DEFAULT_LGB)

# Settings tried for LightGBM on the validation set (a small, explainable grid).
LGB_GRID = {
    "num_leaves": [31, 63, 127],
    "learning_rate": [0.03, 0.08],
    "min_child_samples": [10, 40],
}


def deal_label(price, lo, hi):
    """Compare an asking price with the fair range."""
    return np.where(price < lo, "Great deal", np.where(price > hi, "Overpriced", "Fair price"))


def segment_table(frame, by, coverage_cols=True):
    """Error and range coverage for each group (used for the error analysis / responsible AI section)."""
    g = frame.groupby(by, observed=True)
    out = pd.DataFrame({
        "listings": g.size(),
        "median price (PKR)": g["price"].median(),
        "MAPE (%)": g["ape"].mean() * 100,
        "Median APE (%)": g["ape"].median() * 100,
        "Within 20% (%)": g["within20"].mean() * 100,
    })
    if coverage_cols:
        out["Range coverage (%)"] = g["in_range"].mean() * 100
    return out.round(1)


def run(rebuild_data=False, verbose=True):
    t0 = time.time()
    say = print if verbose else (lambda *a, **k: None)
    config.MODELS_DIR.mkdir(exist_ok=True)
    config.REPORTS_DIR.mkdir(exist_ok=True)

    # ---------------------------------------------------------------- data
    if rebuild_data or not config.CLEAN_PARQUET.exists():
        df, log = clean(load_raw())
        df.to_parquet(config.CLEAN_PARQUET, index=False)
    else:
        df = load_clean()
        log = None
    train, val, test = split(df)
    say(f"Rows: train {len(train):,} | validation {len(val):,} | test {len(test):,}")

    X_tr, X_va, X_te = (build_features(d) for d in (train, val, test))
    y_tr, y_va, y_te = (target(d).to_numpy() for d in (train, val, test))

    results, val_results = {}, {}

    # ---------------------------------------------------------------- baselines
    glob = np.full(len(test), np.median(y_tr))
    results["Baseline: overall median"] = price_metrics(y_te, glob)
    base = GroupMedianBaseline().fit(train, y_tr)
    results["Baseline: median of same model + year"] = price_metrics(y_te, base.predict(test))
    val_results["Baseline: median of same model + year"] = price_metrics(y_va, base.predict(val))

    # ---------------------------------------------------------------- linear regression (Ridge)
    ridge_rows = []
    for a in [0.001, 0.01, 0.1, 1, 10, 100]:
        m = make_linear(a).fit(X_tr, y_tr)
        ridge_rows.append({"alpha": a, **price_metrics(y_va, m.predict(X_va))})
    ridge_grid = pd.DataFrame(ridge_rows)
    best_alpha = float(ridge_grid.sort_values("MAPE (%)").iloc[0]["alpha"])
    ridge = make_linear(best_alpha).fit(X_tr, y_tr)
    results["Linear regression (Ridge)"] = price_metrics(y_te, ridge.predict(X_te))
    val_results["Linear regression (Ridge)"] = price_metrics(y_va, ridge.predict(X_va))
    say(f"Ridge done (alpha={best_alpha})  {time.time() - t0:.0f}s")

    # ---------------------------------------------------------------- random forest
    rf = make_random_forest().fit(X_tr, y_tr)
    results["Random forest"] = price_metrics(y_te, rf.predict(X_te))
    val_results["Random forest"] = price_metrics(y_va, rf.predict(X_va))
    say(f"Random forest done  {time.time() - t0:.0f}s")

    # ---------------------------------------------------------------- LightGBM: tune on validation
    L_tr, cats = to_lgb(X_tr)
    L_va, _ = to_lgb(X_va, cats)
    L_te, _ = to_lgb(X_te, cats)
    grid_rows = []
    for nl, lr, mcs in product(*LGB_GRID.values()):
        params = {"num_leaves": nl, "learning_rate": lr, "min_child_samples": mcs}
        b = train_lgb(L_tr, y_tr, L_va, y_va, params)
        grid_rows.append({**params, "trees": b.best_iteration,
                          **price_metrics(y_va, b.predict(L_va, num_iteration=b.best_iteration))})
    lgb_grid = pd.DataFrame(grid_rows).sort_values("MAPE (%)").reset_index(drop=True)
    best = lgb_grid.iloc[0]
    best_params = {"num_leaves": int(best.num_leaves), "learning_rate": float(best.learning_rate),
                   "min_child_samples": int(best.min_child_samples)}
    point = train_lgb(L_tr, y_tr, L_va, y_va, best_params)
    pred_te = point.predict(L_te, num_iteration=point.best_iteration)
    results["LightGBM (gradient boosting)"] = price_metrics(y_te, pred_te)
    val_results["LightGBM (gradient boosting)"] = price_metrics(
        y_va, point.predict(L_va, num_iteration=point.best_iteration))
    say(f"LightGBM tuned {best_params}, {point.best_iteration} trees  {time.time() - t0:.0f}s")

    # ---------------------------------------------------------------- ablation: which feature groups matter?
    ablation = []
    groups = {
        "All features": ALL_FEATURES,
        "Without seller's description signals": [c for c in ALL_FEATURES if c not in TEXT_COLS],
        "Without equipment": [c for c in ALL_FEATURES if c not in EQUIPMENT_COLS + ["equipment_count"]],
        "Car facts only": FEATURE_GROUPS["Car facts"],
        "Make, model, age and mileage only": ["make", "model", "age", "mileage"],
    }
    for name, cols in groups.items():
        b = train_lgb(L_tr[cols], y_tr, L_va[cols], y_va, best_params)
        ablation.append({"Feature set": name, "features": len(cols),
                         **price_metrics(y_va, b.predict(L_va[cols], num_iteration=b.best_iteration))})
    ablation = pd.DataFrame(ablation)
    say(f"Ablation done  {time.time() - t0:.0f}s")

    # ---------------------------------------------------------------- price range: quantile models + conformal
    lo_alpha, hi_alpha = (1 - config.INTERVAL_COVERAGE) / 2, 1 - (1 - config.INTERVAL_COVERAGE) / 2
    q_lo = train_lgb(L_tr, y_tr, L_va, y_va, best_params, objective="quantile", alpha=lo_alpha)
    q_hi = train_lgb(L_tr, y_tr, L_va, y_va, best_params, objective="quantile", alpha=hi_alpha)
    lo_va, hi_va = q_lo.predict(L_va, num_iteration=q_lo.best_iteration), q_hi.predict(L_va, num_iteration=q_hi.best_iteration)
    lo_te, hi_te = q_lo.predict(L_te, num_iteration=q_lo.best_iteration), q_hi.predict(L_te, num_iteration=q_hi.best_iteration)
    margin = conformal_margin(y_va, lo_va, hi_va)
    interval = {
        "target coverage (%)": 100 * config.INTERVAL_COVERAGE,
        "raw quantile coverage on test (%)": 100 * coverage(y_te, lo_te, hi_te),
        "calibrated coverage on test (%)": 100 * coverage(y_te, lo_te - margin, hi_te + margin),
        "conformal margin (log units)": margin,
        "median range width (% of price)": 100 * float(np.median(np.exp(hi_te + margin) - np.exp(lo_te - margin))
                                                      / np.median(np.exp(y_te))),
    }
    say(f"Price range: {interval}")

    # ---------------------------------------------------------------- 5-fold cross-validation (stability)
    trval = pd.concat([train, val])
    X_cv, y_cv = build_features(trval), target(trval).to_numpy()
    cv_rows = []
    for fold, (a, b) in enumerate(KFold(5, shuffle=True, random_state=config.RANDOM_STATE).split(X_cv)):
        La, c = to_lgb(X_cv.iloc[a])
        Lb, _ = to_lgb(X_cv.iloc[b], c)
        m = train_lgb(La, y_cv[a], Lb, y_cv[b], best_params, rounds=point.best_iteration, early_stopping=False)
        cv_rows.append({"fold": fold + 1, **price_metrics(y_cv[b], m.predict(Lb))})
    cv = pd.DataFrame(cv_rows)
    say(f"Cross-validation done  {time.time() - t0:.0f}s")

    # ---------------------------------------------------------------- test-set analysis
    lo_p, hi_p = np.exp(lo_te - margin), np.exp(hi_te + margin)
    analysis = test[["make", "model", "year", "price", "city", "assembly", "transmission", "fuel", "mileage"]].copy()
    analysis["predicted"] = np.exp(pred_te)
    analysis["range_low"], analysis["range_high"] = lo_p, hi_p
    analysis["ape"] = np.abs(analysis["predicted"] - analysis["price"]) / analysis["price"]
    analysis["within20"] = analysis["ape"] <= 0.20
    analysis["in_range"] = (analysis["price"] >= lo_p) & (analysis["price"] <= hi_p)
    analysis["deal"] = deal_label(analysis["price"].to_numpy(), lo_p, hi_p)
    analysis["price band"] = pd.cut(analysis["price"], [0, 1e6, 2e6, 4e6, 8e6, 1e9],
                                    labels=["< 10 lakh", "10-20 lakh", "20-40 lakh", "40-80 lakh", "80 lakh +"])
    analysis["age band"] = pd.cut(config.DATA_YEAR - analysis["year"], [-1, 3, 7, 12, 20, 40],
                                  labels=["0-3 yrs", "4-7 yrs", "8-12 yrs", "13-20 yrs", "21+ yrs"])
    top_cities = analysis.loc[analysis["city"] != "Other", "city"].value_counts().index[:8]
    analysis["city (top 8)"] = analysis["city"].where(analysis["city"].isin(top_cities), "Other cities")
    top_makes = analysis["make"].value_counts().index[:6]
    analysis["make (top 6)"] = analysis["make"].where(analysis["make"].isin(top_makes), "Other makes")
    segments = {col: segment_table(analysis, col) for col in
                ["price band", "age band", "assembly", "city (top 8)", "make (top 6)", "transmission"]}

    # ---------------------------------------------------------------- what drives the price? (SHAP from LightGBM)
    contrib = point.predict(L_te, num_iteration=point.best_iteration, pred_contrib=True)[:, :-1]
    importance = (pd.Series(np.abs(contrib).mean(axis=0), index=L_te.columns).sort_values(ascending=False))

    # ---------------------------------------------------------------- save everything
    point.save_model(str(config.MODELS_DIR / "lgb_point.txt"), num_iteration=point.best_iteration)
    q_lo.save_model(str(config.MODELS_DIR / "lgb_low.txt"), num_iteration=q_lo.best_iteration)
    q_hi.save_model(str(config.MODELS_DIR / "lgb_high.txt"), num_iteration=q_hi.best_iteration)
    joblib.dump({"ridge": ridge, "baseline": base}, config.MODELS_DIR / "other_models.joblib")

    catalog = _catalog(df)
    meta = {
        "features": ALL_FEATURES, "categories": cats, "best_params": best_params,
        "trees": int(point.best_iteration), "conformal_margin": margin,
        "coverage": config.INTERVAL_COVERAGE, "data_year": config.DATA_YEAR,
        "rows": {"clean": len(df), "train": len(train), "validation": len(val), "test": len(test)},
        "catalog": catalog,
    }
    (config.MODELS_DIR / "meta.json").write_text(json.dumps(meta, indent=1), encoding="utf-8")

    report = {
        "cleaning_log": log, "test_metrics": results, "validation_metrics": val_results,
        "best_ridge_alpha": best_alpha, "best_lgb_params": best_params, "lgb_trees": int(point.best_iteration),
        "interval": interval, "cv_mean": cv.drop(columns="fold").mean().to_dict(),
        "cv_std": cv.drop(columns="fold").std().to_dict(),
        "deal_share_test (%)": (analysis["deal"].value_counts(normalize=True) * 100).round(1).to_dict(),
        "runtime_seconds": round(time.time() - t0),
    }
    (config.REPORTS_DIR / "metrics.json").write_text(json.dumps(report, indent=1, default=float), encoding="utf-8")
    tables = config.REPORTS_DIR / "tables"
    tables.mkdir(exist_ok=True)
    pd.DataFrame(results).T.round(3).to_csv(tables / "test_metrics.csv")
    pd.DataFrame(val_results).T.round(3).to_csv(tables / "validation_metrics.csv")
    ridge_grid.round(3).to_csv(tables / "ridge_grid.csv", index=False)
    lgb_grid.round(3).to_csv(tables / "lightgbm_grid.csv", index=False)
    ablation.round(3).to_csv(tables / "ablation.csv", index=False)
    cv.round(3).to_csv(tables / "cross_validation.csv", index=False)
    importance.round(5).to_csv(tables / "feature_importance.csv", header=["mean |SHAP| (log price)"])
    for name, t in segments.items():
        t.to_csv(tables / f"segment_{name.split(' ')[0]}.csv")
    analysis.drop(columns=["ape", "within20"]).to_parquet(config.REPORTS_DIR / "test_predictions.parquet")
    say(f"Saved models to {config.MODELS_DIR} and reports to {config.REPORTS_DIR}  ({time.time() - t0:.0f}s total)")
    return report


def _catalog(df):
    """Everything the app needs to build its drop-down menus, taken from the cleaned data."""
    cat = {}
    for (make, model), g in df.groupby(["make", "model"]):
        cat.setdefault(make, {})[model] = {
            "listings": int(len(g)),
            "years": [int(g["year"].min()), int(g["year"].max())],
            "engine_cc": [int(x) for x in g["engine_cc"].value_counts().index[:6]],
            "fuel": g["fuel"].value_counts().index[:4].tolist(),
            "transmission": g["transmission"].value_counts().index.tolist(),
            "assembly": g["assembly"].value_counts().index.tolist(),
            "body": g["body"].mode().iat[0],
            "median_price": float(g["price"].median()),
            "km_per_year": float(np.nanmedian(g["mileage"] / np.maximum(config.DATA_YEAR - g["year"], 1))),
            "equipment": [e for e, share in
                          pd.Series([f for fs in g["features"] for f in fs]).value_counts().div(len(g)).items()
                          if share >= 0.5],
        }
    return {
        "models": cat,
        "cities": sorted(df["city"].unique().tolist()),
        "province_of_city": df.groupby("city")["province"].agg(lambda s: s.mode().iat[0]).to_dict(),
        "registered_in": sorted(df["registered_in"].unique().tolist()),
        "colors": df["color"].value_counts().index.tolist(),
    }


if __name__ == "__main__":
    run(rebuild_data=True)
