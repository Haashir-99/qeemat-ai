"""Tests for cleaning rules, features and predictions (run: python -m pytest -q)."""
import numpy as np
import pandas as pd
import pytest

from qeemat import config
from qeemat.data import _number, base_color, _lakh_price, match_models
from qeemat.features import build_features, ALL_FEATURES
from qeemat.models import conformal_margin, coverage, GroupMedianBaseline
from qeemat.predict import Predictor, InputError, lakh

CAR = {"make": "Toyota", "model": "Corolla", "year": 2016, "mileage": 90_000, "engine_cc": 1300,
       "fuel": "Petrol", "transmission": "Manual", "assembly": "Local", "city": "Lahore"}

models_ready = pytest.mark.skipif(not (config.MODELS_DIR / "meta.json").exists(), reason="run python -m qeemat.train first")


# ---------------------------------------------------------------- cleaning helpers
def test_number_parsing():
    assert _number(pd.Series(["42,000 km", "1300cc", "N/A"])).tolist()[:2] == [42000, 1300]
    assert np.isnan(_number(pd.Series(["N/A"]))[0])


def test_colour_names_are_joined():
    out = base_color(pd.Series(["Super White", "Taffeta White", "Gray", "Silver Metallic", "Pearl", None]))
    assert out.tolist() == ["White", "White", "Grey", "Silver", "Other", "Unknown"]


def test_lakh_prices():
    assert _lakh_price("PKR 28.25lacs") == 2_825_000 and _lakh_price("PKR 1.2crore") == 12_000_000
    assert np.isnan(_lakh_price("Call for price"))


def test_2025_model_names_are_matched():
    df = pd.DataFrame({"make": ["Honda", "Toyota", "Toyota"], "model": ["City 5th (GM2) Generation", "Corolla", "Prado X"]})
    out = match_models(df, {"Honda": ["City", "Civic"], "Toyota": ["Corolla", "Land Cruiser"]})
    assert out.iloc[0] == "City" and out.iloc[1] == "Corolla" and pd.isna(out.iloc[2])


def test_feature_columns_fixed():
    df = pd.DataFrame([{"make": "Toyota", "model": "Corolla", "year": 2016, "mileage": np.nan, "engine_cc": 1300,
                        "fuel": "Petrol", "transmission": "Manual", "assembly": "Local", "body": "Sedan",
                        "color": "White", "city": "Lahore", "registered_in": "Lahore"}])
    X = build_features(df)
    assert list(X.columns) == ALL_FEATURES
    assert X["age"].iat[0] == config.DATA_YEAR - 2016 and np.isnan(X["mileage"].iat[0])


# ---------------------------------------------------------------- model helpers
def test_conformal_margin_reaches_target_coverage():
    rng = np.random.default_rng(0)
    y = rng.normal(size=5000)
    lo, hi = np.full_like(y, -0.5), np.full_like(y, 0.5)       # deliberately too narrow
    m = conformal_margin(y, lo, hi, coverage=0.8)
    assert m > 0 and coverage(y, lo - m, hi + m) >= 0.8


def test_baseline_falls_back():
    tr = pd.DataFrame({"make": ["A", "A", "B"], "model": ["x", "x", "y"], "year": [2010, 2010, 2015]})
    b = GroupMedianBaseline().fit(tr, np.log([100, 200, 400]))
    te = pd.DataFrame({"make": ["A", "A", "C"], "model": ["x", "x", "z"], "year": [2010, 2012, 2000]})
    p = np.exp(b.predict(te))
    assert p[0] == pytest.approx(np.sqrt(100 * 200))   # same year: median of logs
    assert p[1] == pytest.approx(np.sqrt(100 * 200))   # unseen year: falls back to make+model
    assert p[2] == pytest.approx(200)                  # unseen model: overall median


def test_lakh_format():
    assert lakh(1_650_000) == "16.5 lakh" and lakh(12_500_000) == "1.25 crore"


# ---------------------------------------------------------------- predictions (need trained models)
@models_ready
def test_estimate_is_sane():
    r = Predictor().estimate(CAR)
    assert 5e5 < r["price"] < 1e7
    assert r["low"] <= r["price"] <= r["high"]


@models_ready
def test_newer_and_lower_mileage_is_worth_more():
    p = Predictor()
    old = p.estimate({**CAR, "year": 2008})["price"]
    new = p.estimate({**CAR, "year": 2019})["price"]
    assert new > old


@models_ready
def test_explanation_adds_up():
    p = Predictor()
    r = p.estimate(CAR)
    total = np.log(r["explanation"]["base_price"]) + sum(f["log_effect"] for f in r["explanation"]["factors"])
    assert np.exp(total) == pytest.approx(r["price"], rel=1e-6)


@models_ready
@pytest.mark.parametrize("bad, message", [
    ({"model": "Spaceship"}, "not covered"),
    ({"year": 2030}, "Year must be"),
    ({"year": 1970}, "Year must be"),
    ({"mileage": -5}, "negative"),
    ({"engine_cc": 50}, "Engine size"),
])
def test_bad_inputs_are_rejected(bad, message):
    with pytest.raises(InputError, match=message):
        Predictor().estimate({**CAR, **bad})


@models_ready
def test_unusual_inputs_give_warnings_not_crashes():
    r = Predictor().estimate({**CAR, "engine_cc": 2000, "city": "Chitral", "mileage": None})
    assert r["price"] > 0 and len(r["warnings"]) >= 1


@models_ready
def test_deal_rating():
    r = {"price": 100, "low": 90, "high": 110}
    assert Predictor.deal(80, r)["label"] == "Great deal"
    assert Predictor.deal(100, r)["label"] == "Fair price"
    assert Predictor.deal(130, r)["label"] == "Overpriced"


@models_ready
def test_names_are_case_insensitive():
    p = Predictor()
    assert p.estimate({**CAR, "make": "toyota", "model": "  COROLLA "})["price"] == pytest.approx(p.estimate(CAR)["price"])


@models_ready
def test_cli_refuses_unknown_car_cleanly(capsys):
    from qeemat.cli import main
    assert main(["--make", "Ferrari", "--model", "F40", "--year", "2000"]) == 2
    assert "not covered" in capsys.readouterr().out
