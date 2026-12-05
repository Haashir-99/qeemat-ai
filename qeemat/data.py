"""Loading and cleaning the PakWheels listings (three snapshots: 2021, 2023, 2025).

Each snapshot comes in its own format. tidy_<year>() turns it into one common table, and clean() applies the
same cleaning rules to every snapshot, returning a log of how many rows each step removed.
"""
import json
import re
import shutil

import numpy as np
import pandas as pd

from . import config

COLUMNS = ["ad_ref", "make", "model", "year", "price", "mileage", "engine_cc", "fuel", "transmission",
           "assembly", "body", "color", "registered_in", "city"]

BASE_COLORS = ["white", "silver", "black", "grey", "blue", "red", "maroon", "green", "gold", "beige", "brown",
               "bronze", "burgundy"]


# ---------------------------------------------------------------------------------------------- download
def raw_path(year):
    return config.RAW_DIR / config.DATASETS[year]["local"]


def download(year):
    """Download one snapshot from Kaggle (public datasets, no login needed) into data/raw/."""
    import kagglehub
    info = config.DATASETS[year]
    folder = kagglehub.dataset_download(info["kaggle"])
    config.RAW_DIR.mkdir(parents=True, exist_ok=True)
    shutil.copy(f"{folder}/{info['file']}", raw_path(year))
    return raw_path(year)


def _ensure(year):
    if not raw_path(year).exists():
        download(year)
    return raw_path(year)


# ---------------------------------------------------------------------------------------------- helpers
def _number(series):
    """'42,000 km' -> 42000.0, '1300 cc' -> 1300.0; anything without digits -> NaN."""
    digits = series.astype(str).str.replace(r"[^0-9.]", "", regex=True).str.rstrip(".")
    return pd.to_numeric(digits, errors="coerce")


def base_color(series):
    """'Super White', 'Taffeta White' -> 'White'; 'Gray' -> 'Grey'; unknown shades -> 'Other'."""
    s = series.fillna("").astype(str).str.lower().str.replace("gray", "grey")
    out = pd.Series("Other", index=series.index)
    for c in BASE_COLORS[::-1]:            # first colour word in the list wins
        out[s.str.contains(rf"\b{c}\b")] = c.title()
    out[s.str.strip() == ""] = "Unknown"
    return out


def _lakh_price(text):
    """'PKR 28.25lacs' -> 2825000, 'PKR 1.2crore' -> 12000000."""
    t = str(text).lower().replace(",", "")
    m = re.search(r"([\d.]+)\s*(lac|lakh|crore|cr)", t)
    if not m:
        return np.nan
    return float(m.group(1)) * (1e7 if m.group(2).startswith("cr") else 1e5)


def _group_rare(series, min_count, other="Other"):
    counts = series.value_counts()
    return series.where(series.isin(counts.index[counts >= min_count]), other)


# ---------------------------------------------------------------------------------------------- per-snapshot readers
def tidy_2021():
    with open(_ensure(2021), encoding="utf-8") as f:
        raw = pd.json_normalize(json.load(f)["usedCars"])
    city = raw["sellerLocation"].astype(str).str.strip().str.replace(
        r"\s*(Punjab|Sindh|Islamabad|KPK|Balochistan|Azad Kashmir|Gilgit Baltistan|Federally Administered Tribal Areas)$",
        "", regex=True).str.split(",").str[-1].str.strip()
    return pd.DataFrame({
        "ad_ref": raw["extraFeatures.AdRef#"].astype(str), "make": raw["manufacturer"], "model": raw["model"],
        "year": pd.to_numeric(raw["modelDate"], errors="coerce"), "price": pd.to_numeric(raw["price"], errors="coerce"),
        "mileage": _number(raw["mileageFromOdometer"]), "engine_cc": _number(raw["vehicleEngine.engineDisplacement"]),
        "fuel": raw["fuelType"], "transmission": raw["vehicleTransmission"], "assembly": raw["extraFeatures.Assembly"],
        "body": raw["bodyType"].fillna(raw["extraFeatures.BodyType"]).replace("N/A", np.nan),
        "color": raw["extraFeatures.Color"], "registered_in": raw["extraFeatures.RegisteredIn"], "city": city,
    })


def tidy_2023():
    raw = pd.read_csv(_ensure(2023))
    return pd.DataFrame({
        "ad_ref": raw["addref"].astype(str), "make": raw["make"], "model": raw["model"], "year": raw["year"],
        "price": raw["price"], "mileage": raw["mileage"].astype(float), "engine_cc": raw["engine"],
        "fuel": raw["fuel"], "transmission": raw["transmission"],
        "assembly": raw["assembly"].fillna("Local"),          # the file leaves locally assembled cars blank
        "body": raw["body"], "color": raw["color"], "registered_in": raw["registered"], "city": raw["city"],
    })


def tidy_2025():
    """Only 1300cc cars in Lahore, Karachi and Islamabad. The car name holds make, model and year."""
    raw = pd.read_csv(_ensure(2025))
    name = raw["Car Name"].astype(str).str.replace(r"\s+", " ", regex=True).str.strip()
    parts = name.str.extract(r"^(?P<make>\S+) (?P<rest>.*?) (?P<year>(19|20)\d{2})\b")
    return pd.DataFrame({
        "ad_ref": raw.index.astype(str), "make": parts["make"], "model": parts["rest"],
        "year": pd.to_numeric(parts["year"], errors="coerce"), "price": raw["Price"].map(_lakh_price),
        "mileage": _number(raw["Mileage"]), "engine_cc": _number(raw["Engine"].where(raw["Engine"].str.contains("cc"))),
        "fuel": raw["Fuel Type"], "transmission": raw["Transmission"], "assembly": np.nan, "body": np.nan,
        "color": np.nan, "registered_in": np.nan, "city": raw["City"],
    })


def match_models(df, known):
    """The 2025 file writes 'City 5th (GM2) Generation' where the others write 'City'.
    Map each model text to the longest known model name of the same make that it starts with."""
    out = df["model"].copy()
    for make, models in known.items():
        rows = df["make"] == make
        for i in df.index[rows]:
            text = str(df.at[i, "model"])
            hits = [m for m in models if text == m or text.startswith(m + " ")]
            out[i] = max(hits, key=len) if hits else np.nan
    return out


# ---------------------------------------------------------------------------------------------- cleaning
def standardise(df):
    """Same spelling everywhere: trimmed text, title case, one name per colour, 'Unregistered'."""
    df = df.copy()
    for c in ["make", "model", "fuel", "transmission", "assembly", "body", "registered_in", "city"]:
        df[c] = df[c].astype("string").str.strip().str.replace(r"\s+", " ", regex=True)
    df["fuel"] = df["fuel"].str.title().replace({"Cng": "CNG", "Lpg": "LPG"})
    df["registered_in"] = df["registered_in"].replace({"Un-Registered": "Unregistered"})
    df["color"] = base_color(df["color"])
    df["body"] = df["body"].fillna("Unknown")
    return df


def clean(df, min_model_listings=config.MIN_MODEL_LISTINGS, data_year=config.DATA_YEAR, group_rare=True):
    """Apply every cleaning rule in order. Returns (clean_df, log); log lists the rows left after each step."""
    df = standardise(df[COLUMNS])
    log = [("Raw listings", len(df))]

    def step(name, mask):
        nonlocal df
        df = df[mask].copy()
        log.append((name, len(df)))

    step("Remove repeated ads (same ad reference)", ~df.duplicated("ad_ref"))
    same_car = ["make", "model", "year", "mileage", "price", "city", "color", "engine_cc"]
    step("Remove the same car posted twice", ~df.duplicated(same_car))
    step("Keep ads with a price, model year and make/model",
         df["price"].notna() & df["year"].notna() & df["make"].notna() & df["model"].notna())
    step(f"Keep cars from {config.MIN_YEAR} onwards", df["year"] >= config.MIN_YEAR)
    step(f"Keep prices between {config.MIN_PRICE / 1e5:.0f} lakh and {config.MAX_PRICE / 1e7:.0f} crore",
         df["price"].between(config.MIN_PRICE, config.MAX_PRICE))
    step("Keep petrol, diesel and hybrid cars", df["fuel"].isin(["Petrol", "Diesel", "Hybrid"]))
    step("Keep realistic engine sizes (600 to 6,000 cc)", df["engine_cc"].between(600, 6000))

    # Mileage: '1 km' on an old car is a placeholder, not a real reading. Treat such values as unknown
    # (the model handles unknown values) instead of deleting the whole ad.
    fake_low = (df["mileage"] < 100) & (df["year"] < data_year - 1)
    df["mileage_known"] = ~(fake_low | (df["mileage"] > 700_000) | df["mileage"].isna())
    df.loc[~df["mileage_known"], "mileage"] = np.nan

    if min_model_listings:
        counts = df.groupby(["make", "model"])["price"].transform("size")
        step(f"Keep car models with at least {min_model_listings} ads", counts >= min_model_listings)
    if group_rare:
        df["city"] = _group_rare(df["city"].fillna("Other"), config.MIN_CITY_LISTINGS)
        df["registered_in"] = _group_rare(df["registered_in"].fillna("Other"), config.MIN_REG_LISTINGS)
    df["year"] = df["year"].astype(int)
    for c in ["make", "model", "fuel", "transmission", "assembly", "body", "registered_in", "city"]:
        df[c] = df[c].astype(object)
    return df.reset_index(drop=True), log


def load_clean(rebuild=False):
    """The cleaned 2023 table used for training (built and cached on first use)."""
    if config.CLEAN_PARQUET.exists() and not rebuild:
        return pd.read_parquet(config.CLEAN_PARQUET)
    df, _ = clean(tidy_2023())
    config.PROCESSED_DIR.mkdir(parents=True, exist_ok=True)
    df.to_parquet(config.CLEAN_PARQUET, index=False)
    return df


def load_snapshot(year, known_models=None):
    """A cleaned snapshot for the market timeline. 2021 and 2025 are aged from their own collection year."""
    if year == 2023:
        return load_clean()
    if year == 2021:
        df, _ = clean(tidy_2021(), data_year=2021, group_rare=False)
        return df
    raw = tidy_2025()
    if known_models is not None:
        raw["model"] = match_models(raw, known_models)
    df, _ = clean(raw, min_model_listings=0, data_year=2025, group_rare=False)
    return df
