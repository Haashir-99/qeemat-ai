"""Models, metrics and the calibrated price range.

Every model predicts log(price). Metrics are reported in rupees after converting back with exp().
"""
import numpy as np
import pandas as pd
import lightgbm as lgb
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import RandomForestRegressor
from sklearn.impute import SimpleImputer
from sklearn.linear_model import Ridge
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.model_selection import train_test_split
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import OneHotEncoder, OrdinalEncoder, StandardScaler

from . import config
from .features import CATEGORICAL, ALL_FEATURES


# ----------------------------------------------------------------------------------------------- splits
def split(df, seed=config.RANDOM_STATE):
    """70% train / 15% validation / 15% test.

    Stratified by price decile so that cheap and expensive cars appear in every part.
    Train = learn, validation = choose settings and calibrate the price range, test = final check, used once.
    """
    bins = pd.qcut(df["price"], 10, labels=False)
    train_val, test = train_test_split(df, test_size=config.TEST_SIZE, random_state=seed, stratify=bins)
    val_share = config.VAL_SIZE / (1 - config.TEST_SIZE)
    train, val = train_test_split(train_val, test_size=val_share, random_state=seed,
                                  stratify=bins.loc[train_val.index])
    return train, val, test


# ---------------------------------------------------------------------------------------------- metrics
def price_metrics(y_true_log, y_pred_log):
    """Errors in rupees and in percent. y values are log(price)."""
    true, pred = np.exp(y_true_log), np.exp(y_pred_log)
    ape = np.abs(pred - true) / true
    return {
        "MAE (PKR)": mean_absolute_error(true, pred),
        "RMSE (PKR)": float(np.sqrt(mean_squared_error(true, pred))),
        "MAPE (%)": 100 * ape.mean(),
        "Median APE (%)": 100 * np.median(ape),
        "R2 (price)": r2_score(true, pred),
        "R2 (log price)": r2_score(y_true_log, y_pred_log),
        "Within 10% (%)": 100 * (ape <= 0.10).mean(),
        "Within 20% (%)": 100 * (ape <= 0.20).mean(),
    }


# -------------------------------------------------------------------------------------------- baselines
class GroupMedianBaseline:
    """The 'common sense' benchmark: the median price of the same make + model + year in the training data.

    Falls back to make + model, then to the overall median, when a combination was never seen.
    A machine learning model is only worth using if it clearly beats this.
    """

    levels = (["make", "model", "year"], ["make", "model"])

    def fit(self, df, y_log):
        d = df.assign(_y=np.asarray(y_log))
        self.tables_ = [d.groupby(cols)["_y"].median() for cols in self.levels]
        self.global_ = float(np.median(y_log))
        return self

    def predict(self, df):
        pred = pd.Series(np.nan, index=df.index)
        for cols, table in zip(self.levels, self.tables_):
            keys = pd.MultiIndex.from_frame(df[cols])
            found = pd.Series(table.reindex(keys).to_numpy(), index=df.index)
            pred = pred.fillna(found)
        return pred.fillna(self.global_).to_numpy()


# ------------------------------------------------------------------------------------- sklearn models
def _numeric_cols():
    return [c for c in ALL_FEATURES if c not in CATEGORICAL]


def make_linear(alpha=1.0):
    """Ridge regression on one-hot encoded categories + scaled numbers."""
    pre = ColumnTransformer([
        ("cat", OneHotEncoder(handle_unknown="ignore", min_frequency=5), CATEGORICAL),
        ("num", make_pipeline(SimpleImputer(strategy="median"), StandardScaler()), _numeric_cols()),
    ])
    return make_pipeline(pre, Ridge(alpha=alpha))


def make_random_forest(n_estimators=200, min_samples_leaf=2, seed=config.RANDOM_STATE):
    """Random forest. Categories become integer codes (trees only need to split them, not measure distance)."""
    pre = ColumnTransformer([
        ("cat", OrdinalEncoder(handle_unknown="use_encoded_value", unknown_value=-1), CATEGORICAL),
        ("num", SimpleImputer(strategy="median"), _numeric_cols()),
    ])
    rf = RandomForestRegressor(n_estimators=n_estimators, min_samples_leaf=min_samples_leaf,
                               max_features=0.5, n_jobs=-1, random_state=seed)
    return make_pipeline(pre, rf)


# ------------------------------------------------------------------------------------------- LightGBM
DEFAULT_LGB = dict(learning_rate=0.05, num_leaves=63, min_child_samples=20, feature_fraction=0.8,
                   bagging_fraction=0.8, bagging_freq=1, lambda_l2=1.0, cat_smooth=10)


def to_lgb(X, categories=None):
    """LightGBM reads pandas 'category' columns directly. The category list is fixed from the training data
    so that the same text always maps to the same code at prediction time."""
    X = X.copy()
    if categories is None:
        categories = {c: sorted(X[c].unique()) for c in CATEGORICAL}
    for c in CATEGORICAL:
        X[c] = pd.Categorical(X[c], categories=categories[c])
    return X, categories


def train_lgb(X_tr, y_tr, X_va, y_va, params=None, objective="regression", alpha=None,
              rounds=5000, seed=config.RANDOM_STATE, early_stopping=True):
    """Gradient-boosted trees. Stops adding trees when the validation error has not improved for 200 rounds."""
    p = {**DEFAULT_LGB, **(params or {}), "objective": objective, "verbose": -1, "seed": seed,
         "deterministic": True, "force_row_wise": True, "num_threads": 4}
    if alpha is not None:
        p["alpha"] = alpha
    dtr = lgb.Dataset(X_tr, y_tr)
    dva = lgb.Dataset(X_va, y_va, reference=dtr)
    callbacks = [lgb.early_stopping(200, verbose=False)] if early_stopping else []
    return lgb.train(p, dtr, num_boost_round=rounds, valid_sets=[dva], callbacks=callbacks)


# ----------------------------------------------------------------------------------- price range (CQR)
def conformal_margin(y_val, lo_val, hi_val, coverage=config.INTERVAL_COVERAGE):
    """Conformalized quantile regression (Romano et al., 2019).

    Two LightGBM models predict the 10th and 90th percentile price. On the validation set we measure how far
    real prices fall outside that range, and widen (or shrink) the range by exactly enough so that the chosen
    share of validation prices falls inside. Returns the margin in log-price units.
    """
    scores = np.maximum(lo_val - y_val, y_val - hi_val)
    n = len(scores)
    q = min(1.0, np.ceil((n + 1) * coverage) / n)
    return float(np.quantile(scores, q, method="higher"))


def coverage(y, lo, hi):
    return float(np.mean((y >= lo) & (y <= hi)))
