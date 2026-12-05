"""All fixed settings in one place, so they are easy to find and change."""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RAW_DIR = ROOT / "data" / "raw"
PROCESSED_DIR = ROOT / "data" / "processed"
CLEAN_PARQUET = PROCESSED_DIR / "cars_2023_clean.parquet"
MODELS_DIR = ROOT / "models"
REPORTS_DIR = ROOT / "reports"
FIGURES_DIR = REPORTS_DIR / "figures"

# Three snapshots of the PakWheels market (all public Kaggle datasets, downloaded automatically).
# The 2023 snapshot trains the model; 2021 and 2025 are used for the market timeline / model ageing study.
DATASETS = {
    2021: {"kaggle": "asimzahid/pakistans-largest-pakwheels-automobiles-listings", "file": "usedCars.json",
           "local": "pakwheels_2021.json", "title": "Pakistan's Largest PakWheels Automobiles Listings (Asim Zahid)"},
    2023: {"kaggle": "talhabarkaatahmad/pakistan-used-car-prices-2023", "file": "pakwheels_used_car_data_v02.csv",
           "local": "pakwheels_2023.csv", "title": "Pakistan Used Car Prices 2023 (Talha Barkaat Ahmad)"},
    2025: {"kaggle": "asarli/pakwheels-cars-data-mldl-ready-python-scraped", "file": "pak_wheel.csv",
           "local": "pakwheels_2025.csv", "title": "PakWheels Cars Data, ML/DL ready (Asarli)"},
}
MAIN_YEAR = 2023     # the snapshot the model is trained on
DATA_YEAR = 2023     # a car's age is measured from the year its ad was collected

# Scope of the project (see the cleaning steps in qeemat/data.py)
MIN_YEAR = 1990              # older cars are collectors' items with very few listings
MIN_PRICE = 200_000          # PKR; below this the ads are scrap cars or typing mistakes
MAX_PRICE = 100_000_000      # PKR; above this only a handful of exotic cars remain
MIN_MODEL_LISTINGS = 30      # a model needs at least this many ads to be learned reliably
MIN_CITY_LISTINGS = 150      # smaller cities are grouped as "Other"
MIN_REG_LISTINGS = 150       # same for the registration place

# Splits
RANDOM_STATE = 42
TEST_SIZE = 0.15
VAL_SIZE = 0.15

# Price range (prediction interval) coverage we aim for: 80% means
# "8 out of 10 real prices should fall inside the range we show".
INTERVAL_COVERAGE = 0.80
