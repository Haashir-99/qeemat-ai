"""Tests for cleaning rules, features and predictions (run: python -m pytest -q)."""
import numpy as np
import pandas as pd
import pytest

from qeemat import config
from qeemat.data import _number, _split_location
from qeemat.features import text_signals, build_features, ALL_FEATURES
from qeemat.models import conformal_margin, coverage, GroupMedianBaseline
from qeemat.predict import Predictor, InputError, lakh

CAR = {"make": "Toyota", "model": "Corolla", "year": 2016, "mileage": 90_000, "engine_cc": 1300,
       "fuel": "Petrol", "transmission": "Manual", "assembly": "Local", "city": "Lahore"}

models_ready = pytest.mark.skipif(not (config.MODELS_DIR / "meta.json").exists(), reason="run python -m qeemat.train first")


# ---------------------------------------------------------------- cleaning helpers
def test_number_parsing():
    assert _number(pd.Series(["42,000 km", "1300cc", "N/A"])).tolist()[:2] == [42000, 1300]
    assert np.isnan(_number(pd.Series(["N/A"]))[0])


def test_location_split():
    city, prov = _split_location(pd.Series([" DHA Defence, Lahore Punjab", " Islamabad Islamabad", "Quetta Balochistan"]))
    assert city.tolist() == ["Lahore", "Islamabad", "Quetta"]
    assert prov.tolist() == ["Punjab", "Islamabad", "Balochistan"]


@pytest.mark.parametrize("text, free, accidented", [
    ("Non accidental car", 1, 0), ("non-accidental", 1, 0), ("totally nonaccidental", 1, 0),
    ("accidental car", 0, 1), ("Accidented. urgent sale", 0, 1), ("no accident at all", 1, 0),
])
def test_accident_rules(text, free, accidented):
    s = text_signals([text]).iloc[0]
    assert (s["says_accident_free"], s["says_accidented"]) == (free, accidented)


def test_feature_columns_fixed():
    df = pd.DataFrame([{"make": "Toyota", "model": "Corolla", "year": 2016, "mileage": np.nan, "engine_cc": 1300,
                        "fuel": "Petrol", "transmission": "Manual", "assembly": "Local", "body": "Sedan",
                        "color": "White", "city": "Lahore", "province": "Punjab", "registered_in": "Lahore",
                        "features": ["ABS", "Air Bags"], "description": "first owner"}])
    X = build_features(df)
    assert list(X.columns) == ALL_FEATURES
    assert X["has_abs"].iat[0] == 1 and X["equipment_count"].iat[0] == 2 and X["says_first_owner"].iat[0] == 1
    assert X["age"].iat[0] == config.DATA_YEAR - 2016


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
    r = Predictor().estimate({**CAR, "mileage": 900_000, "engine_cc": 2000, "city": "Chitral", "mileage": None})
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
