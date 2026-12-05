"""Loading and cleaning the PakWheels listings.

clean() returns the tidy table plus a log of how many rows each step removed,
so the cleaning can be reported honestly.
"""
import json
import re

import numpy as np
import pandas as pd

from . import config

PROVINCES = ["Punjab", "Sindh", "Islamabad", "KPK", "Balochistan", "Azad Kashmir",
             "Gilgit Baltistan", "Federally Administered Tribal Areas"]
_PROVINCE_RE = re.compile(r"\s*(" + "|".join(PROVINCES) + r")$")


def download_raw():
    """Download the dataset from Kaggle (public, no login needed) into data/raw/."""
    import shutil
    import kagglehub

    folder = kagglehub.dataset_download(config.KAGGLE_DATASET)
    config.RAW_JSON.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy(f"{folder}/usedCars.json", config.RAW_JSON)
    return config.RAW_JSON


def load_raw(path=config.RAW_JSON):
    """Read the raw JSON file into a flat table (one row per ad)."""
    with open(path, encoding="utf-8") as f:
        ads = json.load(f)["usedCars"]
    return pd.json_normalize(ads)


def _number(series):
    """'42,000 km' -> 42000.0, '1300cc' -> 1300.0; anything without digits -> NaN."""
    digits = series.astype(str).str.replace(r"[^0-9]", "", regex=True)
    return pd.to_numeric(digits, errors="coerce")


def _split_location(location):
    """' DHA Defence, Lahore Punjab' -> ('Lahore', 'Punjab')."""
    loc = location.astype(str).str.strip()
    province = loc.str.extract(_PROVINCE_RE)[0].fillna("Unknown")
    city = loc.str.replace(_PROVINCE_RE, "", regex=True).str.split(",").str[-1].str.strip()
    city = city.where(city != "", province)
    return city, province


def _group_rare(series, min_count=None, top_n=None, other="Other"):
    """Replace rare categories with 'Other' (either by a minimum count or by keeping the top N)."""
    counts = series.value_counts()
    keep = counts.index[:top_n] if top_n else counts.index[counts >= min_count]
    return series.where(series.isin(keep), other)


def tidy(raw):
    """Pick and rename the useful columns. No rows are removed here."""
    df = pd.DataFrame({
        "ad_ref": raw["extraFeatures.AdRef#"].astype(str),
        "make": raw["manufacturer"].str.strip(),
        "model": raw["model"].str.strip(),
        "year": pd.to_numeric(raw["modelDate"], errors="coerce"),
        "price": pd.to_numeric(raw["price"], errors="coerce"),
        "mileage": _number(raw["mileageFromOdometer"]),
        "engine_cc": _number(raw["vehicleEngine.engineDisplacement"]),
        "fuel": raw["fuelType"].str.strip().str.title(),
        "transmission": raw["vehicleTransmission"].str.strip(),
        "assembly": raw["extraFeatures.Assembly"].str.strip(),
        "body": raw["bodyType"].fillna(raw["extraFeatures.BodyType"]).replace("N/A", np.nan),
        "color": raw["extraFeatures.Color"].str.strip().str.title(),
        "registered_in": raw["extraFeatures.RegisteredIn"].str.strip()
                         .replace({"Un-Registered": "Unregistered"}),
        "features": raw["features"].apply(lambda x: x if isinstance(x, list) else []),
        "description": raw["description"].fillna(""),
        "ad_date": pd.to_datetime(raw["adLastUpdated"], format="%b %d, %Y", errors="coerce"),
    })
    df["city"], df["province"] = _split_location(raw["sellerLocation"])
    df["body"] = df["body"].fillna("Unknown")
    return df


def clean(raw):
    """Apply every cleaning rule in order. Returns (clean_df, log) where log lists rows left after each step."""
    df = tidy(raw)
    log = [("Raw listings", len(df))]

    def step(name, mask):
        nonlocal df
        df = df[mask].copy()
        log.append((name, len(df)))

    step("Remove repeated ads (same ad reference)", ~df.duplicated("ad_ref"))
    same_car = ["make", "model", "year", "mileage", "price", "city", "color", "engine_cc"]
    step("Remove the same car posted twice", ~df.duplicated(same_car))
    step("Keep complete price, year and engine size",
         df["price"].notna() & df["year"].notna() & df["engine_cc"].notna())
    step(f"Keep cars from {config.MIN_YEAR} onwards", df["year"] >= config.MIN_YEAR)
    step(f"Keep prices between {config.MIN_PRICE:,} and {config.MAX_PRICE:,} PKR",
         df["price"].between(config.MIN_PRICE, config.MAX_PRICE))
    step("Remove electric and LPG cars (only 28 ads)", df["fuel"].isin(["Petrol", "Diesel", "Hybrid", "Cng"]))
    step("Keep realistic engine sizes (600 to 6,000 cc)", df["engine_cc"].between(600, 6000))

    # Mileage: '1 km' on an old car is a placeholder, not a real reading. Treat such values as unknown
    # (the model handles unknown values) instead of deleting the whole ad.
    fake_low = (df["mileage"] < 100) & (df["year"] < config.DATA_YEAR - 1)
    df["mileage_known"] = ~(fake_low | (df["mileage"] > 700_000) | df["mileage"].isna())
    df.loc[~df["mileage_known"], "mileage"] = np.nan

    counts = df.groupby(["make", "model"])["price"].transform("size")
    step(f"Keep car models with at least {config.MIN_MODEL_LISTINGS} ads", counts >= config.MIN_MODEL_LISTINGS)

    df["city"] = _group_rare(df["city"], min_count=config.MIN_CITY_LISTINGS)
    df["registered_in"] = _group_rare(df["registered_in"], min_count=config.MIN_REG_LISTINGS)
    df["color"] = _group_rare(df["color"], top_n=config.TOP_COLORS)
    df["fuel"] = df["fuel"].replace({"Cng": "CNG"})
    df["year"] = df["year"].astype(int)
    return df.reset_index(drop=True), log


def load_clean(rebuild=False):
    """Load the cleaned table from disk (builds it the first time)."""
    if config.CLEAN_PARQUET.exists() and not rebuild:
        return pd.read_parquet(config.CLEAN_PARQUET)
    if not config.RAW_JSON.exists():
        download_raw()
    df, _ = clean(load_raw())
    config.CLEAN_PARQUET.parent.mkdir(parents=True, exist_ok=True)
    df.to_parquet(config.CLEAN_PARQUET, index=False)
    return df
