"""Figures for the report, made from the saved results.  Run:  python -m qeemat.figures"""
import json

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

from . import config
from .data import load_clean
from .predict import Predictor

INK, ACCENT, ACCENT2, MUTED, GOOD, BAD = "#14213d", "#0f766e", "#f59e0b", "#94a3b8", "#16a34a", "#dc2626"
plt.rcParams.update({"figure.dpi": 150, "savefig.bbox": "tight", "axes.spines.top": False,
                     "axes.spines.right": False, "axes.titleweight": "bold", "axes.titlesize": 12,
                     "font.size": 10, "axes.edgecolor": "#64748b"})


def _save(fig, name):
    config.FIGURES_DIR.mkdir(parents=True, exist_ok=True)
    fig.savefig(config.FIGURES_DIR / f"{name}.png")
    plt.close(fig)


def make_all():
    df = load_clean()
    rep = json.loads((config.REPORTS_DIR / "metrics.json").read_text(encoding="utf-8"))
    tables = config.REPORTS_DIR / "tables"
    test = pd.read_parquet(config.REPORTS_DIR / "test_predictions.parquet")

    # 1. cleaning funnel
    log = rep["cleaning_log"]
    if log:
        fig, ax = plt.subplots(figsize=(8, 4))
        names, counts = [n for n, _ in log][::-1], [c for _, c in log][::-1]
        ax.barh(names, counts, color=ACCENT)
        for i, c in enumerate(counts):
            ax.text(c, i, f" {c:,}", va="center", fontsize=8)
        ax.set_xlabel("Listings left"); ax.set_title("Data cleaning: listings left after each step")
        ax.set_xlim(0, max(counts) * 1.15)
        _save(fig, "01_cleaning_funnel")

    # 2. price distribution
    fig, axes = plt.subplots(1, 2, figsize=(10, 3.6))
    axes[0].hist(df["price"] / 1e5, bins=80, color=ACCENT); axes[0].set_xlabel("Price (lakh PKR)")
    axes[0].set_title("Asking prices are heavily skewed")
    axes[1].hist(np.log10(df["price"]), bins=60, color=ACCENT2); axes[1].set_xlabel("log10(price)")
    axes[1].set_title("log(price) is close to bell-shaped")
    for a in axes: a.set_ylabel("Listings")
    _save(fig, "02_price_distribution")

    # 3. market composition
    fig, axes = plt.subplots(1, 2, figsize=(11, 3.8))
    df["make"].value_counts().head(10)[::-1].plot.barh(ax=axes[0], color=ACCENT)
    axes[0].set_title("Listings by make (top 10)"); axes[0].set_xlabel("Listings")
    df["city"].value_counts().head(10)[::-1].plot.barh(ax=axes[1], color=ACCENT2)
    axes[1].set_title("Listings by city (top 10)"); axes[1].set_xlabel("Listings")
    _save(fig, "03_market_composition")

    # 4. depreciation in the raw data
    fig, ax = plt.subplots(figsize=(8, 4))
    for (make, model), colour in zip([("Toyota", "Corolla"), ("Honda", "Civic"), ("Suzuki", "Mehran"),
                                      ("Honda", "City"), ("Suzuki", "Cultus")],
                                     [ACCENT, ACCENT2, INK, "#7c3aed", BAD]):
        g = df[(df.make == make) & (df.model == model) & (df.year >= 2000)].groupby("year")["price"].median() / 1e5
        ax.plot(g.index, g.values, marker="o", ms=3, label=f"{make} {model}", color=colour)
    ax.set_ylabel("Median asking price (lakh)"); ax.set_xlabel("Model year")
    ax.set_title("Median price by model year for the five most listed cars"); ax.legend(frameon=False)
    _save(fig, "04_price_by_year")

    # 5. model comparison
    m = pd.DataFrame(rep["test_metrics"]).T
    fig, axes = plt.subplots(1, 2, figsize=(11, 3.8))
    colours = [MUTED, MUTED, ACCENT2, ACCENT2, ACCENT]
    axes[0].barh(m.index[::-1], m["MAPE (%)"][::-1], color=colours[::-1])
    axes[0].set_title("Average % error on the test set (lower is better)"); axes[0].set_xlabel("MAPE (%)")
    axes[1].barh(m.index[::-1], m["Within 20% (%)"][::-1], color=colours[::-1])
    axes[1].set_title("Predictions within 20% of the real price"); axes[1].set_xlabel("% of test cars")
    axes[1].set_yticklabels([])
    for ax, col in zip(axes, ["MAPE (%)", "Within 20% (%)"]):
        for i, v in enumerate(m[col][::-1]):
            ax.text(v, i, f" {v:.1f}", va="center", fontsize=8)
    _save(fig, "05_model_comparison")

    # 6. predicted vs actual
    fig, ax = plt.subplots(figsize=(5.5, 5.5))
    ax.scatter(test["price"] / 1e5, test["predicted"] / 1e5, s=3, alpha=0.25, color=ACCENT)
    lim = [test["price"].min() / 1e5 * 0.8, test["price"].max() / 1e5 * 1.2]
    ax.plot(lim, lim, color=BAD, lw=1, label="perfect prediction")
    ax.set_xscale("log"); ax.set_yscale("log"); ax.set_xlim(lim); ax.set_ylim(lim)
    ax.set_xlabel("Real asking price (lakh, log scale)"); ax.set_ylabel("Predicted price (lakh, log scale)")
    ax.set_title("LightGBM on the test set"); ax.legend(frameon=False)
    _save(fig, "06_predicted_vs_actual")

    # 7. error by segment
    fig, axes = plt.subplots(1, 3, figsize=(13, 3.6))
    for ax, name, title in zip(axes, ["price", "age", "city"], ["Price band", "Age of the car", "City"]):
        t = pd.read_csv(tables / f"segment_{name}.csv", index_col=0)
        ax.bar(t.index.astype(str), t["Median APE (%)"], color=ACCENT)
        ax.set_title(f"Median % error by {title.lower()}"); ax.tick_params(axis="x", rotation=40)
        for i, (v, n) in enumerate(zip(t["Median APE (%)"], t["listings"])):
            ax.text(i, v, f"{v:.1f}\nn={n}", ha="center", va="bottom", fontsize=7)
        ax.set_ylim(0, t["Median APE (%)"].max() * 1.35)
    axes[0].set_ylabel("Median absolute % error")
    _save(fig, "07_error_by_segment")

    # 8. feature importance
    imp = pd.read_csv(tables / "feature_importance.csv", index_col=0).iloc[:, 0].sort_values()
    fig, ax = plt.subplots(figsize=(7, 4))
    ax.barh(imp.index, imp.values, color=ACCENT)
    ax.set_xlabel("Mean |SHAP value| (log-price units)")
    ax.set_title("What drives the predicted price")
    _save(fig, "08_feature_importance")

    # 9. ablation
    ab = pd.read_csv(tables / "ablation.csv")
    fig, ax = plt.subplots(figsize=(7.5, 3.2))
    ax.barh(ab["Feature set"][::-1], ab["MAPE (%)"][::-1], color=ACCENT2)
    for i, v in enumerate(ab["MAPE (%)"][::-1]):
        ax.text(v, i, f" {v:.2f}", va="center", fontsize=8)
    ax.set_xlabel("Validation MAPE (%)"); ax.set_title("Ablation: removing feature groups")
    _save(fig, "09_ablation")

    # 10. price ranges on a sample of test cars
    s = test.sample(40, random_state=1).sort_values("predicted").reset_index(drop=True)
    fig, ax = plt.subplots(figsize=(9, 4))
    ax.vlines(s.index, s["range_low"] / 1e5, s["range_high"] / 1e5, color=MUTED, lw=4, label="fair range (80%)")
    ax.scatter(s.index, s["predicted"] / 1e5, color=ACCENT, s=14, zorder=3, label="prediction")
    inside = s["in_range"]
    ax.scatter(s.index[inside], s["price"][inside] / 1e5, color=GOOD, marker="x", s=22, zorder=4, label="real price (inside)")
    ax.scatter(s.index[~inside], s["price"][~inside] / 1e5, color=BAD, marker="x", s=22, zorder=4, label="real price (outside)")
    ax.set_yscale("log"); ax.set_ylabel("lakh PKR (log scale)"); ax.set_xticks([])
    ax.set_title("Calibrated price ranges for 40 random test cars"); ax.legend(frameon=False, fontsize=8, ncol=2)
    _save(fig, "10_price_ranges")

    # 11. depreciation curve from the model
    p = Predictor()
    car = {"make": "Toyota", "model": "Corolla", "engine_cc": 1300, "transmission": "Manual",
           "fuel": "Petrol", "assembly": "Local", "city": "Lahore"}
    d = p.depreciation(car, years=list(range(2005, 2022)))
    fig, ax = plt.subplots(figsize=(8, 3.8))
    ax.fill_between(d["year"], d["low"] / 1e5, d["high"] / 1e5, color=ACCENT, alpha=0.15, label="fair range")
    ax.plot(d["year"], d["price"] / 1e5, color=ACCENT, marker="o", ms=3, label="predicted price")
    ax.set_xlabel("Model year"); ax.set_ylabel("lakh PKR")
    ax.set_title("Model's depreciation curve: Toyota Corolla 1300cc manual, Lahore")
    ax.legend(frameon=False)
    _save(fig, "11_depreciation_curve")

    # 12-13. market timeline and model ageing (three snapshots)
    if (tables / "timeline_five_year_old.csv").exists():
        t = pd.read_csv(tables / "timeline_five_year_old.csv")
        fig, ax = plt.subplots(figsize=(8, 4))
        piv = t.pivot(index="model", columns="snapshot", values="median price (PKR)") / 1e5
        piv = piv.dropna(subset=[2021, 2023]).sort_values(2023)
        y = np.arange(len(piv))
        for i, (snap, colour) in enumerate([(2021, MUTED), (2023, ACCENT), (2025, ACCENT2)]):
            if snap in piv:
                ax.barh(y + (i - 1) * 0.27, piv[snap], height=0.26, color=colour, label=str(snap))
        ax.set_yticks(y, piv.index); ax.set_xlabel("Median asking price of a 4-6 year old car (lakh)")
        ax.set_title("Same car, same age: the market in 2021, 2023 and 2025"); ax.legend(frameon=False)
        _save(fig, "12_market_timeline")
        a = pd.read_csv(tables / "timeline_model_ageing.csv")
        fig, ax = plt.subplots(figsize=(9, 4.6))
        labels = (a["model"].str.replace(" (final model)", "", regex=False).str.replace("trained on", "Trained on")
                  + chr(10) + "tested on " + a["tested on"])
        colours = [ACCENT, BAD, ACCENT2, ACCENT, BAD]
        ax.barh(labels[::-1], a["Median APE (%)"][::-1], color=colours[::-1])
        for i, v in enumerate(a["Median APE (%)"][::-1]):
            ax.text(v, i, f" {v:.1f}%", va="center", fontsize=10, fontweight="bold")
        ax.set_xlabel("Median % error"); ax.set_title("A price model goes out of date as prices rise")
        ax.tick_params(axis="y", labelsize=9.5); ax.set_xlim(0, a["Median APE (%)"].max() * 1.15)
        _save(fig, "13_model_ageing")
    return sorted(p.name for p in config.FIGURES_DIR.glob("*.png"))


if __name__ == "__main__":
    for f in make_all():
        print(f)
