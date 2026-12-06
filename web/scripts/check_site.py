"""Browser check of the website: every page at desktop and phone width, in real Chrome.

    python web/scripts/check_site.py [--base http://localhost:5173] [--out web/tests/.cache/shots] [--pages / /estimate]

Needs `pip install playwright` (uses the installed Chrome, channel="chrome"). For each page and width it waits for
`load`, lets the model finish, then records console errors, failed requests and horizontal overflow, and saves a
full-page screenshot. Exit code 1 if anything is wrong.
"""
import argparse
import re
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

PAGES = ["/", "/estimate", "/deal", "/market", "/lab", "/responsible", "/about"]
WIDTHS = {"desktop": (1440, 900), "phone": (390, 844)}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:5173")
    ap.add_argument("--out", default=str(Path(__file__).resolve().parents[1] / "tests" / ".cache" / "shots"))
    ap.add_argument("--pages", nargs="*", default=PAGES)
    ap.add_argument("--widths", nargs="*", default=list(WIDTHS))
    ap.add_argument("--wait", type=float, default=2.5, help="seconds to let animations and the model settle")
    a = ap.parse_args()
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    problems = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome")
        for wname in a.widths:
            w, h = WIDTHS[wname]
            ctx = browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=1,
                                      is_mobile=wname == "phone", has_touch=wname == "phone")
            ctx.route("**/*kaspersky-labs.com*/**", lambda route: route.abort())
            ctx.route("**kaspersky-labs.com**", lambda route: route.abort())
            page = ctx.new_page()
            errors = []
            page.on("console", lambda m: m.type == "error" and "kaspersky" not in (m.location or {}).get("url", "")
                    and errors.append(f"{m.text} [{(m.location or {}).get('url', '')}]"))
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on("requestfailed", lambda r: "kaspersky" not in r.url and errors.append(f"failed request {r.url}"))
            for path in a.pages:
                errors.clear()
                t0 = time.time()
                page.goto(a.base + path, wait_until="load")
                try:   # the price card shows a number once the model is loaded
                    page.wait_for_function("() => !document.querySelector('[role=status] .bg-gold, [role=status] .bg-brand') ", timeout=20000)
                except Exception:
                    pass
                page.wait_for_timeout(int(a.wait * 1000))
                # scroll through so whileInView animations fire, then back to the top
                page.evaluate("""async () => { for (let y = 0; y < document.body.scrollHeight; y += 500) {
                    window.scrollTo(0, y); await new Promise(r => setTimeout(r, 60)); } window.scrollTo(0, 0); }""")
                page.wait_for_timeout(600)
                overflow = page.evaluate("() => document.documentElement.scrollWidth - document.documentElement.clientWidth")
                slug = re.sub(r"[^a-z0-9]+", "_", path.lower()).strip("_") or "home"
                name = f"{wname}_{slug}"
                page.screenshot(path=str(out / f"{name}.png"), full_page=True)
                status = "ok"
                if overflow > 0:
                    problems.append(f"{wname} {path}: horizontal overflow {overflow}px")
                    status = f"overflow {overflow}px"
                if errors:
                    problems.extend(f"{wname} {path}: {e}" for e in errors)
                    status = f"{len(errors)} console errors"
                print(f"{wname:7s} {path:13s} {status:20s} {time.time() - t0:4.1f}s  -> {name}.png")
            ctx.close()
        browser.close()
    if problems:
        print("\nPROBLEMS:")
        for p in problems:
            print("  " + p)
        sys.exit(1)
    print("\nAll pages clean: no console errors, no horizontal scroll.")


if __name__ == "__main__":
    main()
