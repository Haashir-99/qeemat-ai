# Qeemat AI: Used-Car Price Estimation for Pakistan

> What is this used car really worth? A machine learning model trained on 48,410 real PakWheels listings gives a fair price, an honest price range, an explanation, and a deal rating.

**AI Semester Project · Category A: Machine Learning** · The University of Lahore · Instructors: Asif Ahsan, M. Ahsan Shakeel

| Member | SAP ID |
|---|---|
| Arifa Hassan | 70145488 |
| Fakhra Hassan | 70145629 |
| Haashir Azhar | 70145442 |

## Quick start (Windows)

```bash
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt

python -m qeemat.train            # downloads the data (first run), cleans it, trains and evaluates every model (~13 min)
streamlit run app/streamlit_app.py
```

The trained models are already in `models/` and the results in `reports/`, so the app works straight after `pip install`.
The dataset is downloaded automatically from Kaggle the first time it is needed (public, no login).

| Command | What it does |
|---|---|
| `streamlit run app/streamlit_app.py` | the web app (http://localhost:8501) |
| `python -m qeemat.cli --make Toyota --model Corolla --year 2016 --mileage 90000 --cc 1300 --city Lahore` | price one car from the terminal |
| `python -m qeemat.cli --make Honda --model Civic --year 2018 --cc 1800 --asking 3500000` | ... and rate an asking price |
| `python -m qeemat.train` | full experiment: cleaning, 5 models, tuning, price range, cross-validation, error analysis |
| `python -m qeemat.figures` | regenerate the report figures in `reports/figures/` |
| `python -m pytest -q` | run the automated tests |
| `jupyter notebook notebooks/qeemat_analysis.ipynb` | the full analysis, step by step |

## Dataset

**Pakistan's Largest PakWheels Automobiles Listings**, Asim Zahid, Kaggle:
https://www.kaggle.com/datasets/asimzahid/pakistans-largest-pakwheels-automobiles-listings
55,675 used-car ads scraped from pakwheels.com in 2021 (make, model, year, price, mileage, engine, fuel, gearbox, city, registration, assembly, equipment list, seller's description).

After cleaning (duplicates, typos, fake "1 km" mileage, out-of-scope cars): **48,410 listings, 105 car models, model years 1990-2021.**

## Method

1. **Cleaning** (`qeemat/data.py`): every rule and the number of rows it removed is logged (see `reports/figures/01_cleaning_funnel.png`).
2. **Features** (`qeemat/features.py`): car facts, 28 equipment flags, and 6 signals from the seller's description found with keyword rules ("non accidental", "shower", "first owner", ...).
3. **Split:** 70% train / 15% validation / 15% test, stratified by price. Test used once.
4. **Models** (`qeemat/models.py`), all predicting log(price): two baselines, Ridge regression, random forest, LightGBM (12 settings tried on validation, early stopping).
5. **Price range:** quantile LightGBM (10th/90th percentile) + **conformal calibration** on the validation set, so the 80% range really covers about 80% of new cars.
6. **Explanations:** SHAP values from LightGBM, shown as a waterfall in the app.
7. **Checks:** 5-fold cross-validation, ablation of feature groups, error analysis by price, age, city, make and assembly.

## Results (test set, 7,262 listings never used for training or tuning)

| Model | MAE (PKR) | MAPE | Median % error | Within 20% | R² (log price) |
|---|---|---|---|---|---|
| Baseline: overall median | 1,392,028 | 73.05% | 46.88% | 19.0% | -0.000 |
| Baseline: median of same model + year | 220,668 | 9.81% | 6.25% | 89.1% | 0.963 |
| Linear regression (Ridge) | 261,771 | 9.77% | 6.71% | 89.0% | 0.967 |
| Random forest | 173,114 | 7.75% | 4.96% | 92.8% | 0.977 |
| LightGBM (gradient boosting) | 158,448 | 7.09% | 4.77% | 94.3% | 0.982 |

* Final model: LightGBM, 2318 trees, num_leaves=31, learning_rate=0.03, min_child_samples=10.
* 5-fold cross-validation: MAPE 7.13% ± 0.09, R² (log) 0.9813 ± 0.0007.
* Price range: raw quantile models covered 73.2% of test prices; after conformal calibration **79.4%** (target 80%). Median range width: 18.2% of the price.

All tables are in `reports/tables/`, all figures in `reports/figures/`, the raw numbers in `reports/metrics.json`.

## Project structure

```
qeemat/           the package: config, data cleaning, features, models, training, prediction, figures, CLI
app/              Streamlit web app (estimator, deal checker, market insights, model lab, responsible AI)
notebooks/        qeemat_analysis.ipynb (full analysis) + build_notebook.py (generates it)
models/           trained LightGBM models + meta.json (categories, calibration margin, drop-down catalog)
reports/          metrics.json, tables/, figures/, test-set predictions
tests/            pytest tests: cleaning rules, keyword rules, calibration, predictions, bad inputs
```

## Limitations

2021 asking prices (not today's prices, not final selling prices); 105 models only (others are refused); weaker on very old and very rare cars; description signals are the seller's claims. See the *Responsible AI* page in the app and the report.

## Libraries and references

pandas, NumPy, scikit-learn, LightGBM, Streamlit, Plotly, Matplotlib, PyArrow, joblib, kagglehub, pytest.
* Ke et al. (2017), *LightGBM: A Highly Efficient Gradient Boosting Decision Tree*, NeurIPS.
* Romano, Patterson & Candès (2019), *Conformalized Quantile Regression*, NeurIPS.
* Lundberg & Lee (2017), *A Unified Approach to Interpreting Model Predictions* (SHAP), NeurIPS.

## AI assistance disclosure

As allowed by the project guidelines, an AI coding assistant (Claude) was used to help write and debug parts of the code. Every part of the code has been reviewed, run and understood by the group, and we can explain and modify any line. The report was written by the group without AI writing tools.
