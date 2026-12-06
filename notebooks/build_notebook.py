"""Writes notebooks/qeemat_analysis.ipynb (run once; the notebook is what you open and present)."""
import nbformat as nbf
from pathlib import Path

nb = nbf.v4.new_notebook()
C = []
md = lambda s: C.append(nbf.v4.new_markdown_cell(s.strip()))
code = lambda s: C.append(nbf.v4.new_code_cell(s.strip()))

md("""
# Qeemat AI: Used-Car Price Estimation for Pakistan
**AI Semester Project · Category A: Machine Learning** · Instructors: Asif Ahsan | M. Ahsan Shakeel

**Group members:** Arifa Hassan (70145488) · Aamna Zainab (70146279) · Haashir Azhar (70145442)

**Data:** three PakWheels snapshots from Kaggle. **2023** (*Pakistan Used Car Prices 2023*, `talhabarkaatahmad/pakistan-used-car-prices-2023`, 77,878 ads) trains and tests the model. **2021** (`asimzahid/pakistans-largest-pakwheels-automobiles-listings`, 55,675 ads) and **2025** (`asarli/pakwheels-cars-data-mldl-ready-python-scraped`, 5,772 ads) are used for the market timeline and to measure how fast a price model goes out of date.

This notebook runs the whole project step by step. The same code lives in the `qeemat/` package, which the website and the tests use.

**How to run:** `pip install -r requirements.txt`, then *Run All* (about 10 minutes). The datasets download from Kaggle automatically the first time (no login needed). All outputs are already saved in this notebook, so it can also just be read.
""")
md("""
## Problem definition
**Task:** given a used car's details (make, model, year, mileage, engine, fuel, gearbox, local/imported, body, colour, city, registration), predict its **asking price** in PKR, give a **fair price range**, and **explain** the estimate.

**Why it matters:** used-car buyers and sellers in Pakistan have no neutral price guide. Prices depend on many things at once (age, mileage, local vs imported, city), so people guess, and dealers profit from that.

**Scope:** 125 car models that have at least 30 ads (97% of the market), model years 1990 to 2022, 2023 asking prices.

**Success measure:** the model must clearly beat a common-sense baseline (the median price of the same model and year), and the price range must contain the real price as often as it promises (80%).
""")
md("## Step 0: Settings\nChange a value and run all cells again to see its effect (useful in the viva).")
code("""
import sys, json, time
from pathlib import Path
for folder in (Path.cwd(), Path.cwd().parent):   # find the qeemat package next to this notebook or one level up
    if (folder / "qeemat").is_dir():
        sys.path.insert(0, str(folder))

import numpy as np
import pandas as pd
import matplotlib.pyplot as plt
from IPython.display import Image, display

from qeemat import config
config.RANDOM_STATE = 42          # seed for the split
config.INTERVAL_COVERAGE = 0.80   # how often the price range should contain the real price
pd.set_option("display.max_columns", 50)
""")

md("## Step 1: Load the data\nThe file is downloaded from Kaggle the first time (public dataset, no login needed).")
code("""
from qeemat.data import tidy_2023, clean
raw = tidy_2023()          # reads the 2023 file into our common column names (downloads it the first time)
print(raw.shape)
raw.head()
""")
md("""
## Step 2: Cleaning
Problems found while exploring the raw file, and what we did about each:

| Problem | Example | Fix |
|---|---|---|
| The same car posted twice under different ad numbers | identical make, model, year, mileage, price, city | keep one copy |
| Missing price or model year | about 5,000 ads | removed (cannot be used to train) |
| Fake mileage | `1 km` on an old car | treat as **unknown** (not deleted) |
| Very old cars | before 1990, very few ads, collector prices | keep 1990 onwards |
| Price typos, scrap and exotic cars | under 2 lakh, over 10 crore | removed |
| CNG / missing fuel, impossible engine sizes | e.g. `3 cc` | removed |
| Car models with very few ads | 340 models with under 30 ads | removed (the website refuses them instead of guessing) |
| Locally assembled cars left blank | `assembly` empty for 53,689 ads | blank means `Local` |
| Many names for one colour | `Super White`, `Taffeta White`, `Solid White` | joined into `White` |
| Rare cities and registrations | hundreds of small values | grouped as `Other` |
""")
code("""
df, log = clean(raw)
pd.DataFrame(log, columns=["Step", "Listings left"])
""")
code("""
df[["make", "model", "year", "price", "mileage", "engine_cc", "fuel", "transmission", "assembly", "color", "city", "registered_in"]].describe(include="all").T
""")

md("## Step 3: Exploring the data\nFigures are produced by `qeemat/figures.py` and saved in `reports/figures/` for the report.")
code("""
for f in ["02_price_distribution", "03_market_composition", "04_price_by_year"]:
    display(Image(config.FIGURES_DIR / f"{f}.png", width=850))
""")
md("""
**Observations**
* Prices are very skewed (a few Land Cruisers cost 50 times more than a Mehran). We therefore predict **log(price)**: the distribution becomes bell-shaped and an error in log space is a *percentage* error, which is what matters for cars of very different prices.
* Toyota, Suzuki and Honda make up most of the market; Lahore, Karachi and Islamabad most of the ads.
* Price falls steadily with age for every model, but the curves are not straight lines, and each model has its own level. This suggests tree models will beat a linear model.
""")

md("""
## Step 4: Feature engineering
12 features, all things a buyer can read off the ad (`qeemat/features.py`):
* **9 categories:** make, model, fuel, gearbox, local/imported, body type, colour, city of the ad, registration place.
* **3 numbers:** age (= 2023 − model year), mileage (km, may be unknown), engine size (cc).
""")
code("""
from qeemat.features import build_features, target, FEATURE_GROUPS
""")
code("""
X_all = build_features(df)
print(X_all.shape)
X_all.head(3)
""")

md("""
## Step 5: Train / validation / test split
70% train (learn), 15% validation (choose settings, calibrate the range), 15% test (**used once**, at the end).
The split is stratified by price decile so that every part has cheap and expensive cars.
Everything that learns from data (category lists, medians, model settings, the range calibration) is fitted on train or validation only, never on test.
""")
code("""
from qeemat.models import split, price_metrics
train, val, test = split(df, seed=config.RANDOM_STATE)
X_tr, X_va, X_te = (build_features(d) for d in (train, val, test))
y_tr, y_va, y_te = (target(d).to_numpy() for d in (train, val, test))
print(f"train {len(train):,} | validation {len(val):,} | test {len(test):,}")
""")
md("""
**Metrics.** Models predict log(price); we convert back to rupees and report:
* **MAE**: average error in rupees. **MAPE / Median APE**: average / typical error in percent (fair across cheap and expensive cars).
* **Within 10% / 20%**: share of cars whose estimate is that close (easy to explain to a non-expert).
* **R²**: share of the variation in (log) price that the model explains.
""")

md("## Step 6: Baselines\nA model is only useful if it beats common sense.")
code("""
from qeemat.models import GroupMedianBaseline
results = {}
results["Baseline: overall median"] = price_metrics(y_te, np.full(len(test), np.median(y_tr)))
base = GroupMedianBaseline().fit(train, y_tr)
results["Baseline: median of same model + year"] = price_metrics(y_te, base.predict(test))
pd.DataFrame(results).T.round(2)
""")

md("## Step 7: Linear regression (Ridge)\nOne-hot encoded categories + scaled numbers. `alpha` (regularisation strength) is chosen on the validation set.")
code("""
from qeemat.models import make_linear
rows = []
for a in [0.001, 0.01, 0.1, 1, 10, 100]:
    m = make_linear(a).fit(X_tr, y_tr)
    rows.append({"alpha": a, **price_metrics(y_va, m.predict(X_va))})
ridge_grid = pd.DataFrame(rows); display(ridge_grid.round(3))
best_alpha = ridge_grid.sort_values("MAPE (%)").iloc[0]["alpha"]   # chosen on the unrounded numbers
print("best alpha:", best_alpha)
ridge = make_linear(best_alpha).fit(X_tr, y_tr)
""")

md("## Step 8: Random forest\nMany decision trees, each trained on a random sample of rows and features; their predictions are averaged.")
code("""
from qeemat.models import make_random_forest
t = time.time()
rf = make_random_forest().fit(X_tr, y_tr)
print(f"trained in {time.time() - t:.0f}s;  validation:", {k: round(v, 3) for k, v in price_metrics(y_va, rf.predict(X_va)).items()})
""")

md("""
## Step 9: LightGBM (gradient boosting)
Trees are added one at a time, each one correcting the errors of the trees before it. LightGBM handles text categories directly and treats unknown mileage as "missing" on its own.

We try 12 combinations of three settings on the validation set. Each run stops adding trees once the validation error has not improved for 200 trees (**early stopping**), so the number of trees is chosen automatically.
* `num_leaves`: how complex each tree can be. `learning_rate`: how big each correction step is. `min_child_samples`: the fewest ads allowed in a leaf (bigger = smoother).
""")
code("""
from itertools import product
from qeemat.models import to_lgb, train_lgb
from qeemat.train import LGB_GRID
L_tr, cats = to_lgb(X_tr); L_va, _ = to_lgb(X_va, cats); L_te, _ = to_lgb(X_te, cats)
rows = []
for nl, lr, mcs in product(*LGB_GRID.values()):
    params = {"num_leaves": nl, "learning_rate": lr, "min_child_samples": mcs}
    b = train_lgb(L_tr, y_tr, L_va, y_va, params)
    rows.append({**params, "trees": b.best_iteration, **price_metrics(y_va, b.predict(L_va, num_iteration=b.best_iteration))})
lgb_grid = pd.DataFrame(rows).sort_values("MAPE (%)").reset_index(drop=True)
lgb_grid.round(3)
""")
code("""
best = lgb_grid.iloc[0]
best_params = {"num_leaves": int(best.num_leaves), "learning_rate": float(best.learning_rate), "min_child_samples": int(best.min_child_samples)}
point = train_lgb(L_tr, y_tr, L_va, y_va, best_params)
print("chosen:", best_params, "| trees:", point.best_iteration)
""")

md("## Step 10: Final comparison on the test set (used once)")
code("""
results["Linear regression (Ridge)"] = price_metrics(y_te, ridge.predict(X_te))
results["Random forest"] = price_metrics(y_te, rf.predict(X_te))
pred_te = point.predict(L_te, num_iteration=point.best_iteration)
results["LightGBM (gradient boosting)"] = price_metrics(y_te, pred_te)
comparison = pd.DataFrame(results).T
comparison.round(3)
""")
code("""display(Image(config.FIGURES_DIR / "05_model_comparison.png", width=900)); display(Image(config.FIGURES_DIR / "06_predicted_vs_actual.png", width=480))""")
md("""
**Why the results look like this**
* The **overall median** is useless (it ignores everything about the car). The **model + year median** is already strong, because model and age explain most of a car's price; this is the bar to beat.
* **Ridge** is limited because price effects are not additive in a straight line: an extra year costs a Land Cruiser a different percentage than a Mehran, and mileage matters differently for old and new cars. A linear model cannot represent these interactions unless we add them by hand.
* **Tree models** learn interactions automatically. **LightGBM** beats the random forest because boosting fixes the remaining errors step by step instead of averaging independent trees.
* The remaining error is mostly information the data does not have: the real condition of the car, accident history the seller did not mention, and sellers who simply ask too much.
""")

md("## Step 11: Ablation: which features matter?\nThe tuned LightGBM is retrained without one group of features at a time (validation set).")
code("""
from qeemat.features import ALL_FEATURES, FEATURE_GROUPS
sets = {"All features": ALL_FEATURES}
for gname, gcols in FEATURE_GROUPS.items():
    sets[f"Without {gname}"] = [c for c in ALL_FEATURES if c not in gcols]
sets["Only make, model, age and mileage"] = ["make", "model", "age", "mileage"]
rows = []
for name, cols in sets.items():
    b = train_lgb(L_tr[cols], y_tr, L_va[cols], y_va, best_params)
    rows.append({"Feature set": name, "features": len(cols), **price_metrics(y_va, b.predict(L_va[cols], num_iteration=b.best_iteration))})
pd.DataFrame(rows).round(3)
""")

md("""
## Step 12: A fair price **range**, not just one number
One number hides uncertainty. We train two extra LightGBM models with the **quantile loss** to predict the 10th and 90th percentile price, which should give an 80% range.

Quantile models are often *over-confident* on new data, so we use **conformalized quantile regression** (Romano et al., 2019): on the validation set we measure how far real prices fall outside the range, then widen the range by exactly the amount needed so that 80% of validation prices fall inside. The test set then checks whether the promise holds on data the calibration never saw.
""")
code("""
from qeemat.models import conformal_margin, coverage
a_lo, a_hi = (1 - config.INTERVAL_COVERAGE) / 2, 1 - (1 - config.INTERVAL_COVERAGE) / 2
q_lo = train_lgb(L_tr, y_tr, L_va, y_va, best_params, objective="quantile", alpha=a_lo)
q_hi = train_lgb(L_tr, y_tr, L_va, y_va, best_params, objective="quantile", alpha=a_hi)
lo_va, hi_va = q_lo.predict(L_va, num_iteration=q_lo.best_iteration), q_hi.predict(L_va, num_iteration=q_hi.best_iteration)
lo_te, hi_te = q_lo.predict(L_te, num_iteration=q_lo.best_iteration), q_hi.predict(L_te, num_iteration=q_hi.best_iteration)
margin = conformal_margin(y_va, lo_va, hi_va)
print(f"raw quantile range covers      {100 * coverage(y_te, lo_te, hi_te):.1f}% of test prices")
print(f"after conformal calibration    {100 * coverage(y_te, lo_te - margin, hi_te + margin):.1f}%  (target {100 * config.INTERVAL_COVERAGE:.0f}%)")
print(f"margin added: {margin:+.4f} in log units = range edges moved by {100 * (np.exp(abs(margin)) - 1):.1f}%")
""")
code("""display(Image(config.FIGURES_DIR / "10_price_ranges.png", width=850))""")

md("## Step 13: Is the result stable? 5-fold cross-validation\nOne test score could be lucky. We repeat training and scoring on 5 different splits of the train + validation data.")
code("""
from sklearn.model_selection import KFold
trval = pd.concat([train, val]); X_cv, y_cv = build_features(trval), target(trval).to_numpy()
rows = []
for fold, (a, b) in enumerate(KFold(5, shuffle=True, random_state=config.RANDOM_STATE).split(X_cv)):
    La, c = to_lgb(X_cv.iloc[a]); Lb, _ = to_lgb(X_cv.iloc[b], c)
    m = train_lgb(La, y_cv[a], Lb, y_cv[b], best_params, rounds=point.best_iteration, early_stopping=False)
    rows.append({"fold": fold + 1, **price_metrics(y_cv[b], m.predict(Lb))})
cv = pd.DataFrame(rows).round(3)
display(cv); print("mean ± std:"); display(cv.drop(columns="fold").agg(["mean", "std"]).round(3))
""")

md("""
## Step 14: Explaining predictions (SHAP)
LightGBM can split every prediction into one contribution per feature (**SHAP values**, Lundberg & Lee 2017). In log-price space the contributions add up exactly: `log(price) = average + sum of contributions`, so each contribution is a percentage effect on the price.
""")
code("""display(Image(config.FIGURES_DIR / "08_feature_importance.png", width=650))""")
code("""
from qeemat.predict import Predictor, lakh
p = Predictor()
car = {"make": "Toyota", "model": "Corolla", "year": 2016, "mileage": 90000, "engine_cc": 1300, "fuel": "Petrol",
       "transmission": "Manual", "assembly": "Local", "city": "Lahore"}
r = p.estimate(car)
print(f"Estimate {lakh(r['price'])}  (range {lakh(r['low'])} to {lakh(r['high'])});  average car: {lakh(r['explanation']['base_price'])}")
pd.DataFrame(r["explanation"]["factors"]).head(8).round(3)
""")

md("## Step 15: Error analysis (where does the model do worse?)")
code("""
from qeemat.train import segment_table
an = test[["make", "model", "year", "price", "city", "assembly"]].copy()
an["predicted"] = np.exp(pred_te)
an["ape"] = (an["predicted"] - an["price"]).abs() / an["price"]
an["within20"] = an["ape"] <= 0.2
an["in_range"] = (y_te >= lo_te - margin) & (y_te <= hi_te + margin)
an["price band"] = pd.cut(an["price"], [0, 1e6, 2e6, 4e6, 8e6, 1e9], labels=["< 10 lakh", "10-20 lakh", "20-40 lakh", "40-80 lakh", "80 lakh +"])
display(segment_table(an, "price band"))
display(segment_table(an, "assembly"))
""")
code("""display(Image(config.FIGURES_DIR / "07_error_by_segment.png", width=950))""")
code("""
an["error %"] = 100 * (an["predicted"] - an["price"]) / an["price"]
print("Largest errors (often typos or unusual ads):")
an.reindex(an["ape"].sort_values(ascending=False).index).head(8)[["make", "model", "year", "city", "price", "predicted", "error %"]].round(0)
""")
md("""
## Step 16: Market timeline: how fast does a price model go out of date?
We repeat the analysis on two other PakWheels snapshots. Comparing **the same model at the same age** shows pure market change. Then the same LightGBM is trained on **2021** ads and tested on **2023** ads, and our final 2023 model is tested on the **2025** ads (only 1300cc cars in Lahore, Karachi and Islamabad, some fields missing).
""")
code("""
from qeemat.timeline import run as run_timeline
tl = run_timeline(verbose=False)
display(pd.read_csv(config.REPORTS_DIR / "tables" / "timeline_price_change.csv"))
display(pd.read_csv(config.REPORTS_DIR / "tables" / "timeline_model_ageing.csv")[["model", "tested on", "MAPE (%)", "Median APE (%)", "Within 20% (%)"]])
print(f"The 2021 model under-prices 2023 ads by a median of {-tl['median_bias_2021_model_on_2023 (%)']:.1f}%")
""")
code("""display(Image(config.FIGURES_DIR / "12_market_timeline.png", width=750)); display(Image(config.FIGURES_DIR / "13_model_ageing.png", width=800))""")
md("""
**What this means:** the *patterns* a model learns (older = cheaper, imported = more expensive) stay true, but the *rupee amounts* go out of date fast when prices rise by double digits each year. One average inflation factor only partly fixes it, because different models gained value at different speeds. A real price tool must be retrained on fresh ads regularly. This is why we trained on the newest complete dataset (2023).
""")
md("""
## Step 17: Limitations and responsible AI
* **Asking prices, and they age.** The data holds what sellers *asked*, not what buyers paid, and the rupee amounts reflect the 2023 market (Step 16 shows how fast they move).
* **Uneven accuracy.** Errors are larger for old cars, imported cars and rare expensive cars (fewer ads, more variation); see Step 15. Smaller cities are grouped as "Other", so local differences there are lost.
* **Coverage.** Only 125 models; the website refuses the rest instead of guessing.
* **Failure cases.** Ads with typos, accident-damaged or modified cars: the model cannot see these problems.
* **Misuse.** A low estimate could be used to pressure sellers. The website shows a range and warns that a very cheap car should be inspected.
* **Privacy.** The datasets have no names or phone numbers; nothing a user enters is stored.
""")

md("## Step 18: Working demo\nThe same `Predictor` powers the CLI (`python -m qeemat.cli ...`); the website runs the same exported model in the browser.")
code("""
def demo(**car):
    r = p.estimate(car)
    print(f"{car['make']} {car['model']} {car['year']}: {lakh(r['price'])}  (fair range {lakh(r['low'])} - {lakh(r['high'])})")
    for w in r["warnings"]:
        print("  warning:", w)
    return r

r = demo(make="Suzuki", model="Mehran", year=2015, mileage=80000, engine_cc=800, city="Karachi")
r = demo(make="Honda", model="Civic", year=2019, mileage=30000, engine_cc=1800, transmission="Automatic", city="Islamabad")
print(p.deal(2_500_000, r))
try:
    demo(make="Ferrari", model="F40", year=2000)
except Exception as e:
    print("Refused:", e)
""")
md("""
### Viva tips: things you can change live
* **Step 0:** `RANDOM_STATE` (a different split) or `INTERVAL_COVERAGE` (e.g. 0.9 for a wider, safer range). Then *Run all*.
* **Step 7:** add more `alpha` values. **Step 9:** edit `LGB_GRID` in `qeemat/train.py`.
* **Step 11:** remove other feature groups. **Step 18:** price any car.
""")

nb["cells"] = C
nb["metadata"]["kernelspec"] = {"display_name": "Python 3", "language": "python", "name": "python3"}
out = Path(__file__).with_name("Qeemat_AI_Analysis.ipynb")
nbf.write(nb, out)
print("wrote", out)
