"""Using the trained models: price estimate, fair price range, explanation and deal rating.

    from qeemat.predict import Predictor
    p = Predictor()
    p.estimate({"make": "Toyota", "model": "Corolla", "year": 2016, "mileage": 90000, "engine_cc": 1300,
                "fuel": "Petrol", "transmission": "Manual", "assembly": "Local", "city": "Lahore"})
"""
import json

import lightgbm as lgb
import numpy as np
import pandas as pd

from . import config
from .features import build_features, EQUIPMENT_COLS, TEXT_COLS, TEXT_SIGNALS
from .models import to_lgb


class InputError(ValueError):
    """Raised when a listing cannot be priced (e.g. a car model the project does not cover)."""


def lakh(pkr):
    """Format rupees the way Pakistani buyers talk: 16.5 lakh, 1.25 crore."""
    pkr = float(pkr)
    if pkr >= 1e7:
        return f"{pkr / 1e7:.2f} crore"
    return f"{pkr / 1e5:.1f} lakh"


FRIENDLY = {
    "make": "Make", "model": "Model", "age": "Age of the car", "mileage": "Mileage", "engine_cc": "Engine size",
    "fuel": "Fuel", "transmission": "Gearbox", "assembly": "Local / imported", "body": "Body type",
    "color": "Colour", "city": "City", "province": "Province", "registered_in": "Registration",
    "equipment": "Equipment (ABS, air bags, ...)", "description": "Seller's description",
}


class Predictor:
    def __init__(self, models_dir=config.MODELS_DIR):
        self.meta = json.loads((models_dir / "meta.json").read_text(encoding="utf-8"))
        self.point = lgb.Booster(model_file=str(models_dir / "lgb_point.txt"))
        self.low = lgb.Booster(model_file=str(models_dir / "lgb_low.txt"))
        self.high = lgb.Booster(model_file=str(models_dir / "lgb_high.txt"))
        self.margin = self.meta["conformal_margin"]
        self.catalog = self.meta["catalog"]
        self.data_year = self.meta["data_year"]

    # ------------------------------------------------------------------ input handling
    def resolve(self, make, model):
        """Match make and model names without caring about capitals or extra spaces ('toyota  corolla')."""
        norm = lambda s: " ".join(str(s or "").lower().split())
        makes = {norm(m): m for m in self.catalog["models"]}
        mk = makes.get(norm(make), make)
        models = {norm(m): m for m in self.catalog["models"].get(mk, {})}
        return mk, models.get(norm(model), model)

    def model_info(self, make, model):
        try:
            return self.catalog["models"][make][model]
        except KeyError:
            raise InputError(f"{make} {model} is not covered: the project only prices car models with at least "
                             f"{config.MIN_MODEL_LISTINGS} PakWheels ads, so there is too little data for it.")

    def check(self, car):
        """Validate one listing. Returns a list of warnings; raises InputError when it cannot be priced."""
        info = self.model_info(car.get("make"), car.get("model"))
        warnings = []
        year = car.get("year")
        if year is None or not (config.MIN_YEAR <= int(year) <= self.data_year):
            raise InputError(f"Year must be between {config.MIN_YEAR} and {self.data_year} "
                             f"(the data was collected in {self.data_year}).")
        lo, hi = info["years"]
        if not lo <= int(year) <= hi:
            warnings.append(f"No {car['model']} from {year} was in the data (we saw {lo}-{hi}). "
                            "The estimate is an extrapolation, treat it with care.")
        km = car.get("mileage")
        if km is not None and not pd.isna(km):
            if km < 0:
                raise InputError("Mileage cannot be negative.")
            if km > 700_000:
                warnings.append("Mileage above 7 lakh km is very unusual; it was treated as unknown.")
        cc = car.get("engine_cc")
        if cc is None or not 600 <= float(cc) <= 6000:
            raise InputError("Engine size must be between 600 and 6,000 cc.")
        if int(cc) not in info["engine_cc"]:
            warnings.append(f"{int(cc)} cc is unusual for a {car['model']} (common: "
                            f"{', '.join(map(str, info['engine_cc'][:3]))} cc).")
        if car.get("city") and car["city"] not in self.catalog["cities"]:
            warnings.append(f"{car['city']} is a smaller market; it was grouped with other small cities.")
        return warnings

    def _frame(self, cars):
        """List of listing dicts -> cleaned-data-shaped table, filling sensible defaults for missing fields."""
        rows = []
        for car in cars:
            info = self.model_info(car["make"], car["model"])
            city = car.get("city") or "Lahore"
            km = car.get("mileage")
            if km is not None and (pd.isna(km) or km > 700_000):
                km = np.nan
            rows.append({
                "make": car["make"], "model": car["model"], "year": int(car["year"]),
                "mileage": np.nan if km is None else float(km),
                "engine_cc": float(car.get("engine_cc") or info["engine_cc"][0]),
                "fuel": car.get("fuel") or info["fuel"][0],
                "transmission": car.get("transmission") or info["transmission"][0],
                "assembly": car.get("assembly") or info["assembly"][0],
                "body": car.get("body") or info["body"],
                "color": car.get("color") if car.get("color") in self.catalog["colors"] else
                         ("Other" if car.get("color") else "White"),
                "city": city if city in self.catalog["cities"] else "Other",
                "province": self.catalog["province_of_city"].get(city, car.get("province", "Punjab")),
                "registered_in": car.get("registered_in") if car.get("registered_in") in self.catalog["registered_in"]
                                 else ("Other" if car.get("registered_in") else "Unregistered"),
                "features": list(car.get("equipment", info["equipment"])),
                "description": car.get("description", ""),
            })
        df = pd.DataFrame(rows)
        X, _ = to_lgb(build_features(df), self.meta["categories"])
        return X

    # ------------------------------------------------------------------ predictions
    def predict_many(self, cars):
        """Predicted price and fair range (PKR) for many listings at once."""
        X = self._frame(cars)
        mid = np.exp(self.point.predict(X))
        low = np.exp(self.low.predict(X) - self.margin)
        high = np.exp(self.high.predict(X) + self.margin)
        # quantile models are trained separately, so make sure the range always contains the estimate
        return pd.DataFrame({"price": mid, "low": np.minimum(low, mid), "high": np.maximum(high, mid)})

    def estimate(self, car):
        """Price, range, explanation and warnings for one listing."""
        car = dict(car)
        car["make"], car["model"] = self.resolve(car.get("make"), car.get("model"))
        warnings = self.check(car)
        X = self._frame([car])
        p = self.predict_many([car]).iloc[0]
        return {"price": float(p.price), "low": float(p.low), "high": float(p.high),
                "explanation": self.explain(X), "warnings": warnings,
                "signals": {k: int(v) for k, v in X[TEXT_COLS].iloc[0].items()}}

    def explain(self, X):
        """SHAP values from LightGBM, grouped into readable factors.

        In log-price space the contributions add up: log(price) = base + sum(contributions).
        So each factor multiplies the price by exp(contribution); we show that as a % change.
        """
        contrib = self.point.predict(X, pred_contrib=True)[0]
        base, parts = contrib[-1], pd.Series(contrib[:-1], index=X.columns)
        grouped = {
            "equipment": parts[EQUIPMENT_COLS + ["equipment_count"]].sum(),
            "description": parts[TEXT_COLS].sum(),
            **{c: parts[c] for c in parts.index if c not in EQUIPMENT_COLS + TEXT_COLS + ["equipment_count"]},
        }
        rows = [{"factor": FRIENDLY.get(k, k), "log_effect": float(v), "effect_pct": float(100 * (np.exp(v) - 1))}
                for k, v in grouped.items()]
        table = pd.DataFrame(rows).sort_values("log_effect", key=np.abs, ascending=False)
        return {"base_price": float(np.exp(base)), "factors": table.to_dict("records")}

    @staticmethod
    def deal(asking, result):
        """Rate an asking price against the fair range."""
        diff = 100 * (asking - result["price"]) / result["price"]
        if asking < result["low"]:
            label = "Great deal"
        elif asking > result["high"]:
            label = "Overpriced"
        else:
            label = "Fair price"
        return {"label": label, "diff_pct": float(diff)}

    def depreciation(self, car, years=None):
        """Estimated price of the same car if it were from a different year (mileage grows with age)."""
        info = self.model_info(car["make"], car["model"])
        lo, hi = info["years"]
        years = years or list(range(max(lo, config.MIN_YEAR), hi + 1))
        rate = info["km_per_year"] if np.isfinite(info["km_per_year"]) else 12_000
        cars = [{**car, "year": y, "mileage": rate * max(self.data_year - y, 0.5)} for y in years]
        out = self.predict_many(cars)
        out.insert(0, "year", years)
        return out

    @staticmethod
    def signals_in(text):
        """Which description keyword rules fire for this text (for showing in the app)."""
        import re
        low = (text or "").lower()
        return {name: bool(re.search(rx, low)) for name, rx in TEXT_SIGNALS.items()}
