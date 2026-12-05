"""Turning a cleaned listing into model inputs.

Every feature is something a buyer can read off the ad: make, model, age, mileage, engine size, fuel, gearbox,
local or imported, body type, colour, the city of the ad and where the car is registered.
"""
import numpy as np
import pandas as pd

from . import config

CATEGORICAL = ["make", "model", "fuel", "transmission", "assembly", "body", "color", "city", "registered_in"]
NUMERIC = ["age", "mileage", "engine_cc"]
ALL_FEATURES = CATEGORICAL + NUMERIC

FEATURE_GROUPS = {
    "Car identity (make, model)": ["make", "model"],
    "Age and mileage": ["age", "mileage"],
    "Specification (engine, fuel, gearbox, assembly, body)": ["engine_cc", "fuel", "transmission", "assembly", "body"],
    "Location (city, registration)": ["city", "registered_in"],
    "Colour": ["color"],
}


def build_features(df, data_year=config.DATA_YEAR):
    """Cleaned listings -> feature table (same columns, same order, every time)."""
    X = pd.DataFrame(index=df.index)
    for col in CATEGORICAL:
        X[col] = df[col].astype(str)
    X["age"] = data_year - df["year"].astype(float)
    X["mileage"] = df["mileage"].astype(float)
    X["engine_cc"] = df["engine_cc"].astype(float)
    return X[ALL_FEATURES]


def target(df):
    """We predict log(price): car prices are skewed, and errors in log space are percentage errors."""
    return np.log(df["price"].astype(float))
