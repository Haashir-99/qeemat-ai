# Qeemat AI: Used-Car Price Estimation for Pakistan

> What is this used car really worth? A machine learning model trained on 69,318 real PakWheels ads (2023) gives a fair price, an honest price range, an explanation, and a deal rating.

**Live website: https://qeemat-ai.vercel.app/**

**AI Semester Project · Category A: Machine Learning** · The University of Lahore · Instructors: Asif Ahsan, M. Ahsan Shakeel

| Member | SAP ID |
|---|---|
| Arifa Hassan | 70145488 |
| Aamna Zainab | 70146279 |
| Haashir Azhar | 70145442 |

## Quick start (Windows)

```bash
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt

python -m qeemat.train            # downloads the data (first run), cleans it, trains and evaluates every model (~13 min)

cd web && npm install && npm run dev   # the website: http://localhost:5173 (needs Node.js 20+)
```

The trained models are already in `models/` and the results in `reports/`, and the website already contains its exported copy of them, so the site works straight after `npm install` (no Python needed to run it).
The dataset is downloaded automatically from Kaggle the first time it is needed (public, no login).

| Command | What it does |
|---|---|
| `cd web && npm run dev` | the website (http://localhost:5173); see [Website](#website-web) |
| `python -m qeemat.cli --make Toyota --model Corolla --year 2016 --mileage 90000 --cc 1300 --city Lahore` | price one car from the terminal |
| `python -m qeemat.cli --make Honda --model Civic --year 2018 --cc 1800 --asking 3500000` | ... and rate an asking price |
| `python -m qeemat.train` | full experiment: cleaning, 5 models, tuning, price range, cross-validation, error analysis |
| `python -m qeemat.figures` | regenerate the report figures in `reports/figures/` |
| `python -m pytest -q` | run the automated tests |
| `jupyter notebook notebooks/Qeemat_AI_Analysis.ipynb` | the full analysis, step by step |

## Data

Three public PakWheels snapshots from Kaggle (downloaded automatically, no login):

| Snapshot | Dataset | Ads | Used for |
|---|---|---|---|
| 2023 | [Pakistan Used Car Prices 2023](https://www.kaggle.com/datasets/talhabarkaatahmad/pakistan-used-car-prices-2023), Talha Barkaat Ahmad | 77,878 | training and testing the model |
| 2021 | [Pakistan's Largest PakWheels Automobiles Listings](https://www.kaggle.com/datasets/asimzahid/pakistans-largest-pakwheels-automobiles-listings), Asim Zahid | 55,675 | market timeline, model ageing |
| 2025 | [PakWheels Cars Data (ML/DL ready)](https://www.kaggle.com/datasets/asarli/pakwheels-cars-data-mldl-ready-python-scraped), Asarli | 5,772 | market timeline (1300cc, Lahore/Karachi/Islamabad) |

After cleaning the 2023 snapshot (duplicates, missing prices/years, fake "1 km" mileage, colour spellings, out-of-scope cars): **69,318 ads, 125 car models, model years 1990-2022.**

## Method

1. **Cleaning** (`qeemat/data.py`): every rule and the number of rows it removed is logged (`reports/figures/01_cleaning_funnel.png`).
2. **Features** (`qeemat/features.py`): 12 facts a buyer can read off an ad: make, model, age, mileage, engine cc, fuel, gearbox, assembly, body, colour, city, registration.
3. **Split:** 70% train / 15% validation / 15% test, stratified by price. Test used once.
4. **Models** (`qeemat/models.py`), all predicting log(price): two baselines, Ridge regression, random forest, LightGBM (12 settings tried on validation, early stopping).
5. **Price range:** quantile LightGBM (10th/90th percentile) + **conformal calibration** on the validation set, so the 80% range really covers about 80% of new cars.
6. **Explanations:** SHAP values from LightGBM, shown as a waterfall on the website.
7. **Checks:** 5-fold cross-validation, ablation of feature groups, error analysis by price, age, city, make and assembly.
8. **Market timeline** (`qeemat/timeline.py`): price change between 2021, 2023 and 2025, and how a model trained on one year performs on a later year.

## Results (test set, 10,398 ads never used for training or tuning)

| Model | MAE (PKR) | MAPE | Median % error | Within 20% | R² (log price) |
|---|---|---|---|---|---|
| Baseline: overall median | 2,211,733 | 82.20% | 47.57% | 20.6% | -0.001 |
| Baseline: median of same model + year | 403,649 | 11.45% | 7.72% | 84.5% | 0.951 |
| Linear regression (Ridge) | 498,152 | 12.14% | 8.62% | 82.1% | 0.953 |
| Random forest | 315,731 | 8.70% | 5.66% | 90.1% | 0.972 |
| LightGBM (gradient boosting) | 300,596 | 8.31% | 5.43% | 91.5% | 0.975 |

* Final model: LightGBM, 599 trees, num_leaves=127, learning_rate=0.03, min_child_samples=10.
* 5-fold cross-validation: MAPE 8.43% ± 0.12, R² (log) 0.9761 ± 0.0011.
* Price range: raw quantile models covered 71.0% of test prices; after conformal calibration **79.7%** (target 80%). Median range width: 22.0% of the price.
* Market timeline: the same model at the same age was listed a median **52% higher in 2023 than in 2021**, and 21% higher again in 2025 (1300cc cars). A LightGBM trained on 2021 ads goes from 4.8% median error on 2021 ads to 35.7% on 2023 ads.

All tables are in `reports/tables/`, all figures in `reports/figures/`, the raw numbers in `reports/metrics.json`.

## Project structure

```
qeemat/           the package: config, data cleaning, features, models, training, prediction, figures, CLI
web/              the website (estimator, deal checker, market insights, model lab, responsible AI); see below
notebooks/        Qeemat_AI_Analysis.ipynb (full analysis) + build_notebook.py (generates it)
models/           trained LightGBM models + meta.json (categories, calibration margin, drop-down catalog)
reports/          metrics.json, tables/, figures/, test-set predictions
tests/            pytest tests: cleaning rules, keyword rules, calibration, predictions, bad inputs
```

## Website (`web/`)

The demo is a static website (React + TypeScript + Vite + Tailwind CSS). The trained LightGBM models run **inside the
browser**, so every estimate is instant and there is no server: it deploys to Vercel (or any static host) as plain files.

```bash
cd web
npm install
npm run dev          # development server: http://localhost:5173
npm start            # production build + preview: http://localhost:4173
```

| Page | What it does |
|---|---|
| `/` | live quick estimate, headline results, the market-timeline story |
| `/estimate` | price estimate with the fair range, a SHAP waterfall that adds up to the estimate, value by model year, and similar real ads; shareable URL |
| `/deal` | rate an asking price (great deal / fair / overpriced), offer guidance, and how sellers price that model in the held-out test set |
| `/market` | explore a model (price by year, price vs mileage, by city), budget finder, market overview |
| `/lab` | model comparison, predicted vs real, errors by segment, range calibration, ablation, tuning, cross-validation, the 2021 / 2023 / 2025 market drift and model-ageing study, every result table |
| `/responsible`, `/about` | limitations with measured numbers; team, instructors, datasets, method |

**How it works.** `web/scripts/export.py` reads the project's artifacts (`models/`, `reports/`, the cleaned listings)
through `qeemat.predict.Predictor` and writes them as static files: the three LightGBM models as compact gzipped
typed arrays (`web/public/model/`), the reports, test-set predictions, market aggregates and per-model ads as JSON
(`web/public/data/`), and the feature list, categories and drop-down catalogue (`web/src/generated/site.json`).
Nothing is hard-coded: the form, features and numbers all come from these files. A TypeScript engine
(`web/src/engine/`) evaluates the trees exactly like LightGBM (categorical bitsets, missing values) and computes
`pred_contrib` with the same TreeSHAP algorithm, in a Web Worker.

**After retraining** run `npm run export` in `web/` (it uses `../.venv`) and commit the regenerated files.

**Parity test.** `npm test` prices about 4,000 cars (random cars across the whole catalogue with omitted, unknown and
extreme values, hand-written edge cases, and real test-set cars) with the Python `Predictor`
(`web/scripts/parity_cases.py`) and with the website's engine (`web/tests/parity.test.ts`), and requires the same
accept/refuse decision, the same error and warning messages, the same model input vector, identical tree scores and
SHAP values, and prices, ranges, explanations and depreciation curves within 1e-9 relative. Measured: tree scores and
SHAP values are bit-identical; prices differ by at most about 2e-16 relative (the last bit of `exp`). Takes about 12 minutes.

**Browser check.** With the dev server running: `python web/scripts/check_site.py` (needs `pip install playwright` and
Google Chrome) opens every page at desktop and 390 px phone width, fails on console errors or horizontal scrolling,
and saves screenshots to `web/tests/.cache/shots/`.

**Deploy to Vercel.** In Vercel choose *Add New → Project*, import this repository and press *Deploy*. Nothing needs
changing: the root `vercel.json` installs and builds `web/` and serves `web/dist`, with the page rewrite and long-term
caching for the model and data files. No environment variables. (`.vercelignore` keeps the Python side out of the upload.)

## Limitations

2023 asking prices (not final selling prices, and they go out of date as the market moves); 125 models only (others are refused); weaker on old, imported and rare cars. See the *Responsible AI* page in the app and the report.

## Libraries and references

pandas, NumPy, scikit-learn, LightGBM, Matplotlib, PyArrow, joblib, kagglehub, pytest. Website: React, TypeScript, Vite, Tailwind CSS, Motion, d3-scale, Vitest.
* Ke et al. (2017), *LightGBM: A Highly Efficient Gradient Boosting Decision Tree*, NeurIPS.
* Romano, Patterson & Candès (2019), *Conformalized Quantile Regression*, NeurIPS.
* Lundberg & Lee (2017), *A Unified Approach to Interpreting Model Predictions* (SHAP), NeurIPS.

## AI assistance disclosure

We used an AI assistant (Claude) to help write and debug the code in this repository. Every part of the code has been run, reviewed and understood by the group, and we can explain and change any line.
In the report, AI help was used for the methodology (Sections 3.3 to 3.6), the results (Sections 4.1, 4.2 and 4.6), the discussion and the conclusion; all numbers and figures come from our own runs of this code.
