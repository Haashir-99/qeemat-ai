"""Turning a cleaned listing into model inputs.

Three kinds of features:
1. Car facts: make, model, age, mileage, engine size, fuel, gearbox, assembly, body, colour, city, registration.
2. Equipment: the 28 tick-box features from the ad (ABS, air bags, sunroof, ...).
3. Seller's description: a few yes/no signals found with simple keyword rules (e.g. "accident free").
"""
import re

import numpy as np
import pandas as pd

from . import config

EQUIPMENT = [
    "Air Conditioning", "AM/FM Radio", "Power Steering", "Power Locks", "Power Windows", "Power Mirrors",
    "CD Player", "ABS", "Keyless Entry", "Immobilizer Key", "Alloy Rims", "Air Bags", "DVD Player",
    "Navigation System", "Cruise Control", "Cassette Player", "Sun Roof", "CoolBox", "Front Speakers",
    "USB and Auxillary Cable", "Rear Speakers", "Rear Camera", "Steering Switches", "Climate Control",
    "Rear AC Vents", "Front Camera", "Heated Seats", "Rear Seat Entertainment",
]

# Keyword rules for the seller's description. Each rule is a regular expression checked on lower-case text.
TEXT_SIGNALS = {
    "says_accident_free": r"(?:non|no|zero|without)[\s-]*accident|accident[\s-]*free",
    # "accidental" only counts when it is NOT preceded by "non"/"no" ("non accidental" means accident free)
    "says_accidented": r"(?<!non )(?<!non-)(?<!no )(?<!non)\baccident(?:al|ed)\b|minor accident|had an accident|front hit|back hit",
    "says_genuine_paint": r"total genuine|bumper to bumper|full genuine|100\s*%\s*genuine|genuine paint|original paint",
    "says_paint_work": r"shower|repaint|touch[\s-]*up|paint work|piece paint",
    "says_first_owner": r"first owner|1st owner|single owner|one owner",
    "says_urgent_sale": r"urgent",
}

CATEGORICAL = ["make", "model", "fuel", "transmission", "assembly", "body", "color", "city", "province",
               "registered_in"]
NUMERIC = ["age", "mileage", "engine_cc", "equipment_count"]
EQUIPMENT_COLS = ["has_" + re.sub(r"[^a-z0-9]+", "_", e.lower()).strip("_") for e in EQUIPMENT]
TEXT_COLS = list(TEXT_SIGNALS)
ALL_FEATURES = CATEGORICAL + NUMERIC + EQUIPMENT_COLS + TEXT_COLS

FEATURE_GROUPS = {
    "Car facts": CATEGORICAL + ["age", "mileage", "engine_cc"],
    "Equipment": EQUIPMENT_COLS + ["equipment_count"],
    "Seller's description": TEXT_COLS,
}


def text_signals(descriptions):
    """Return a 0/1 table with one column per keyword rule."""
    text = pd.Series(descriptions, dtype="object").fillna("").str.lower()
    return pd.DataFrame({name: text.str.contains(rx, regex=True).astype(int) for name, rx in TEXT_SIGNALS.items()},
                        index=text.index)


def build_features(df):
    """Cleaned listings -> feature table (same columns, same order, every time)."""
    X = pd.DataFrame(index=df.index)
    for col in CATEGORICAL:
        X[col] = df[col].astype(str)
    X["age"] = config.DATA_YEAR - df["year"].astype(float)
    X["mileage"] = df["mileage"].astype(float)
    X["engine_cc"] = df["engine_cc"].astype(float)
    equipment = df["features"].apply(lambda xs: set(xs) if xs is not None else set())
    for name, col in zip(EQUIPMENT, EQUIPMENT_COLS):
        X[col] = equipment.apply(lambda s: int(name in s))
    X["equipment_count"] = X[EQUIPMENT_COLS].sum(axis=1)
    X = X.join(text_signals(df["description"]))
    return X[ALL_FEATURES]


def target(df):
    """We predict log(price): car prices are skewed, and errors in log space are percentage errors."""
    return np.log(df["price"].astype(float))
