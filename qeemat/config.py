"""All fixed settings in one place, so they are easy to find and change."""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RAW_JSON = ROOT / "data" / "raw" / "usedCars.json"
CLEAN_PARQUET = ROOT / "data" / "processed" / "cars_clean.parquet"
MODELS_DIR = ROOT / "models"
REPORTS_DIR = ROOT / "reports"
FIGURES_DIR = REPORTS_DIR / "figures"

KAGGLE_DATASET = "asimzahid/pakistans-largest-pakwheels-automobiles-listings"

# The listings were scraped in 2021, so a car's age is measured from 2021.
DATA_YEAR = 2021

# Scope of the project (see the cleaning steps in qeemat/data.py)
MIN_YEAR = 1990              # older cars are collectors' items with very few listings
MIN_PRICE = 150_000          # PKR; below this the ads are scrap or typing mistakes
MAX_PRICE = 60_000_000       # PKR; above this only a handful of exotic cars remain
MIN_MODEL_LISTINGS = 30      # a model needs at least this many ads to be learned reliably
MIN_CITY_LISTINGS = 150      # smaller cities are grouped as "Other"
MIN_REG_LISTINGS = 150       # same for the registration place
TOP_COLORS = 10              # rarer colours are grouped as "Other"

# Splits
RANDOM_STATE = 42
TEST_SIZE = 0.15
VAL_SIZE = 0.15

# Price range (prediction interval) coverage we aim for: 80% means
# "8 out of 10 real prices should fall inside the range we show".
INTERVAL_COVERAGE = 0.80
