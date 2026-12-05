"""Command-line demo.

    python -m qeemat.cli --make Toyota --model Corolla --year 2016 --mileage 90000 --cc 1300 --city Lahore
    python -m qeemat.cli --make Honda --model Civic --year 2018 --mileage 40000 --cc 1800 --asking 3500000
"""
import argparse
import sys

from .predict import Predictor, InputError, lakh


def main(argv=None):
    ap = argparse.ArgumentParser(description="Qeemat AI: estimate a used car's price in Pakistan (2021 market).")
    ap.add_argument("--make", required=True)
    ap.add_argument("--model", required=True)
    ap.add_argument("--year", type=int, required=True)
    ap.add_argument("--mileage", type=float, help="km on the odometer")
    ap.add_argument("--cc", type=float, help="engine size in cc")
    ap.add_argument("--fuel", choices=["Petrol", "Diesel", "Hybrid", "CNG"])
    ap.add_argument("--transmission", choices=["Manual", "Automatic"])
    ap.add_argument("--assembly", choices=["Local", "Imported"])
    ap.add_argument("--city", default="Lahore")
    ap.add_argument("--description", default="", help="the seller's ad text (optional)")
    ap.add_argument("--asking", type=float, help="asking price in PKR, to rate the deal")
    a = ap.parse_args(argv)

    p = Predictor()
    make, model = p.resolve(a.make, a.model)
    car = {"make": make, "model": model, "year": a.year, "mileage": a.mileage, "fuel": a.fuel,
           "transmission": a.transmission, "assembly": a.assembly, "city": a.city, "description": a.description,
           "engine_cc": a.cc}
    try:
        if car["engine_cc"] is None:     # not given: use the most common engine size for this model
            car["engine_cc"] = p.model_info(make, model)["engine_cc"][0]
        r = p.estimate(car)
    except InputError as e:
        print(f"Cannot price this car: {e}")
        return 2
    print(f"\n{make} {model} {a.year}")
    print(f"  Estimated price : PKR {r['price']:,.0f}  ({lakh(r['price'])})")
    print(f"  Fair range (80%): {lakh(r['low'])} to {lakh(r['high'])}")
    print("  Biggest factors :")
    for f in r["explanation"]["factors"][:5]:
        print(f"    {f['factor']:<32} {f['effect_pct']:+6.1f}%")
    for w in r["warnings"]:
        print(f"  ! {w}")
    if a.asking:
        d = p.deal(a.asking, r)
        print(f"  Asking {lakh(a.asking)}: {d['label']} ({d['diff_pct']:+.1f}% vs estimate)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
