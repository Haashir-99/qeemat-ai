"""Qeemat AI: the demo app.   Run from the project folder:  streamlit run app/streamlit_app.py"""
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import plotly.express as px
import plotly.graph_objects as go
import streamlit as st

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from qeemat import config                                         # noqa: E402
from qeemat.data import load_clean                                # noqa: E402
from qeemat.features import EQUIPMENT, TEXT_SIGNALS              # noqa: E402
from qeemat.predict import Predictor, InputError, lakh            # noqa: E402

st.set_page_config(page_title="Qeemat AI · Used-car prices", page_icon="🚗", layout="wide")

TEAL, AMBER, INK, GREEN, RED = "#0f766e", "#f59e0b", "#0f172a", "#16a34a", "#dc2626"
SIGNAL_NAMES = {"says_accident_free": "Accident free", "says_accidented": "Accident mentioned",
                "says_genuine_paint": "Genuine paint", "says_paint_work": "Paint work / shower",
                "says_first_owner": "First owner", "says_urgent_sale": "Urgent sale"}

# ----------------------------------------------------------------------------------------------- styling
st.markdown("""
<style>
@import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap');
html, body, [class*="css"], .stMarkdown, .stButton button { font-family: 'Inter', sans-serif; }
.block-container { padding-top: 2rem; max-width: 1250px; }
@keyframes rise { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: none; } }
@keyframes grow { from { width: 0; } }
@keyframes shine { 0% { background-position: 0% 50%; } 100% { background-position: 200% 50%; } }
.hero { background: linear-gradient(120deg, #0f766e, #134e4a 45%, #0f172a); color: #fff; border-radius: 22px;
        padding: 2.4rem 2.6rem; animation: rise .6s ease-out both; position: relative; overflow: hidden; }
.hero:after { content: ""; position: absolute; right: -80px; top: -80px; width: 320px; height: 320px;
              border-radius: 50%; background: radial-gradient(circle, rgba(245,158,11,.35), transparent 70%); }
.hero h1 { font-size: 2.6rem; font-weight: 800; margin: 0 0 .4rem 0; color: #fff; letter-spacing: -.02em; }
.hero p { font-size: 1.08rem; opacity: .9; max-width: 720px; margin: 0; }
.tag { display: inline-block; background: rgba(255,255,255,.14); border: 1px solid rgba(255,255,255,.25);
       padding: .2rem .7rem; border-radius: 999px; font-size: .78rem; margin-bottom: .9rem; }
.card { background: #fff; border: 1px solid #e2e8f0; border-radius: 16px; padding: 1.2rem 1.3rem;
        box-shadow: 0 1px 2px rgba(15,23,42,.04), 0 8px 24px rgba(15,23,42,.05);
        animation: rise .5s ease-out both; transition: transform .2s ease, box-shadow .2s ease; height: 100%; }
.card:hover { transform: translateY(-3px); box-shadow: 0 12px 30px rgba(15,23,42,.09); }
.kpi-label { color: #64748b; font-size: .8rem; font-weight: 600; text-transform: uppercase; letter-spacing: .05em; }
.kpi-value { font-size: 1.9rem; font-weight: 800; color: #0f172a; letter-spacing: -.02em; }
.kpi-note { color: #64748b; font-size: .82rem; }
.price-card { background: linear-gradient(135deg, #ecfdf5, #fff 60%); border: 1px solid #a7f3d0; border-radius: 20px;
              padding: 1.6rem 1.8rem; animation: rise .5s ease-out both; }
.price-big { font-size: 3rem; font-weight: 800; color: #065f46; letter-spacing: -.03em; line-height: 1.1; }
.range-track { position: relative; height: 12px; border-radius: 999px; background: #e2e8f0; margin: 1.6rem 0 .5rem; }
.range-fill { position: absolute; height: 12px; border-radius: 999px;
              background: linear-gradient(90deg, #5eead4, #0f766e, #5eead4); background-size: 200% 100%;
              animation: grow .9s ease-out both, shine 3s linear infinite; }
.range-dot { position: absolute; top: -6px; width: 24px; height: 24px; border-radius: 50%; background: #fff;
             border: 4px solid #0f172a; transform: translateX(-50%); animation: rise .8s ease-out both; }
.range-label { position: absolute; top: -26px; transform: translateX(-50%); font-size: .75rem; font-weight: 700; color: #0f172a; white-space: nowrap; }
.step { text-align: center; padding: 1rem .6rem; }
.step .num { width: 38px; height: 38px; line-height: 38px; border-radius: 50%; margin: 0 auto .5rem;
             background: #ccfbf1; color: #0f766e; font-weight: 800; }
.step b { display: block; margin-bottom: .2rem; }
.step span { color: #64748b; font-size: .82rem; }
.chip { display: inline-block; padding: .25rem .7rem; border-radius: 999px; font-size: .8rem; font-weight: 600;
        margin: 0 .35rem .35rem 0; animation: rise .4s ease-out both; }
.chip.on { background: #ccfbf1; color: #115e59; } .chip.off { background: #f1f5f9; color: #94a3b8; }
.verdict { border-radius: 20px; padding: 1.5rem 1.8rem; color: #fff; animation: rise .5s ease-out both; }
.verdict h2 { color: #fff; margin: 0; font-size: 2rem; font-weight: 800; }
.warn { background: #fffbeb; border: 1px solid #fde68a; color: #92400e; border-radius: 12px; padding: .7rem 1rem; margin-top: .6rem; font-size: .9rem; }
.small { color: #64748b; font-size: .85rem; }
div[data-testid="stMetric"] { background: #fff; border: 1px solid #e2e8f0; border-radius: 14px; padding: .8rem 1rem; }
</style>
""", unsafe_allow_html=True)


# ----------------------------------------------------------------------------------------------- cached data
@st.cache_resource(show_spinner="Loading the trained models...")
def predictor():
    return Predictor()


@st.cache_data(show_spinner="Loading the PakWheels listings...")
def listings():
    df = load_clean()
    return df.drop(columns=["description", "features"])


@st.cache_data
def report():
    return json.loads((config.REPORTS_DIR / "metrics.json").read_text(encoding="utf-8"))


@st.cache_data
def table(name):
    return pd.read_csv(config.REPORTS_DIR / "tables" / f"{name}.csv")


@st.cache_data
def test_predictions():
    return pd.read_parquet(config.REPORTS_DIR / "test_predictions.parquet")


def kpi(col, label, value, note=""):
    col.markdown(f'<div class="card"><div class="kpi-label">{label}</div><div class="kpi-value">{value}</div>'
                 f'<div class="kpi-note">{note}</div></div>', unsafe_allow_html=True)


def range_bar(low, mid, high, marker=None, marker_label=None):
    """Animated bar: the fair range, the estimate, and (optionally) an asking price."""
    lo_edge, hi_edge = low * 0.8, high * 1.2
    if marker is not None:
        lo_edge, hi_edge = min(lo_edge, marker * 0.92), max(hi_edge, marker * 1.08)
    pos = lambda v: 100 * (v - lo_edge) / (hi_edge - lo_edge)
    dot = f'<div class="range-dot" style="left:{pos(mid):.1f}%"></div><div class="range-label" style="left:{pos(mid):.1f}%">estimate</div>'
    ask = ""
    if marker is not None:
        ask = (f'<div class="range-dot" style="left:{pos(marker):.1f}%;border-color:{AMBER}"></div>'
               f'<div class="range-label" style="left:{pos(marker):.1f}%;top:22px;color:#b45309">{marker_label}</div>')
    return (f'<div class="range-track"><div class="range-fill" style="left:{pos(low):.1f}%;width:{pos(high) - pos(low):.1f}%"></div>'
            f'{dot}{ask}</div><div style="display:flex;justify-content:space-between;margin-top:{"1.9rem" if marker is not None else "0"}" class="small">'
            f'<span>fair range from <b>{lakh(low)}</b></span><span>to <b>{lakh(high)}</b></span></div>')


# ----------------------------------------------------------------------------------------------- the car form
def car_form(key, with_asking=False):
    """Inputs for one car. Menus only offer what exists in the data, so most mistakes are impossible."""
    p = predictor()
    models = p.catalog["models"]
    c1, c2, c3 = st.columns(3)
    makes = sorted(models, key=lambda m: -sum(v["listings"] for v in models[m].values()))
    make = c1.selectbox("Make", makes, key=f"{key}_make")
    model_names = sorted(models[make], key=lambda m: -models[make][m]["listings"])
    model = c2.selectbox("Model", model_names, key=f"{key}_model")
    info = models[make][model]
    lo, hi = info["years"]
    year = c3.slider("Model year", min(lo, 2021), 2021, value=min(max(2016, lo), hi), key=f"{key}_year")

    c1, c2, c3 = st.columns(3)
    typical_km = int(round(info["km_per_year"] * max(2021 - year, 1), -3)) if np.isfinite(info["km_per_year"]) else 80_000
    mileage = c1.number_input("Mileage (km)", 0, 1_000_000, value=typical_km, step=5_000, key=f"{key}_km",
                              help="Pre-filled with a typical value for this model and age.")
    cc = c2.selectbox("Engine (cc)", info["engine_cc"], key=f"{key}_cc")
    city = c3.selectbox("City", p.catalog["cities"], index=p.catalog["cities"].index("Lahore"), key=f"{key}_city")

    with st.expander("More details (optional: fuel, gearbox, colour, equipment, ad text)"):
        d1, d2, d3, d4 = st.columns(4)
        fuel = d1.selectbox("Fuel", info["fuel"], key=f"{key}_fuel")
        trans = d2.selectbox("Gearbox", info["transmission"], key=f"{key}_trans")
        assembly = d3.selectbox("Assembly", info["assembly"], key=f"{key}_asm")
        color = d4.selectbox("Colour", p.catalog["colors"], key=f"{key}_color")
        reg = st.selectbox("Registered in", p.catalog["registered_in"],
                           index=p.catalog["registered_in"].index(city) if city in p.catalog["registered_in"] else 0,
                           key=f"{key}_reg")
        equipment = st.multiselect("Equipment", EQUIPMENT, default=info["equipment"], key=f"{key}_eq",
                                   help="Pre-filled with what most ads for this model list.")
        description = st.text_area("Seller's description (paste the ad text)", key=f"{key}_desc",
                                   placeholder="e.g. Total genuine, first owner, non accidental, urgent sale")
        found = Predictor.signals_in(description)
        st.markdown("".join(f'<span class="chip {"on" if v else "off"}">{SIGNAL_NAMES[k]}</span>'
                            for k, v in found.items()), unsafe_allow_html=True)
    asking = None
    if with_asking:
        asking = st.number_input("Asking price (PKR)", 100_000, 100_000_000, value=int(round(info["median_price"], -4)),
                                 step=25_000, key=f"{key}_ask")
    car = {"make": make, "model": model, "year": year, "mileage": mileage, "engine_cc": cc, "fuel": fuel,
           "transmission": trans, "assembly": assembly, "color": color, "city": city, "registered_in": reg,
           "equipment": equipment, "description": description}
    return car, asking


def explain_chart(result):
    """Waterfall: from the average car to this car, one factor at a time (multiplicative, so it adds up exactly)."""
    factors = result["explanation"]["factors"]
    top, rest = factors[:7], factors[7:]
    running = result["explanation"]["base_price"]
    labels, values = ["Average car in the data"], [running]
    for f in top:
        step = running * (np.exp(f["log_effect"]) - 1)
        labels.append(f["factor"]); values.append(step); running += step
    if rest:
        step = running * (np.exp(sum(f["log_effect"] for f in rest)) - 1)
        labels.append("All other factors"); values.append(step); running += step
    labels.append("This car"); values.append(running)
    fig = go.Figure(go.Waterfall(
        orientation="v", measure=["absolute"] + ["relative"] * (len(values) - 2) + ["total"], x=labels,
        y=[v / 1e5 for v in values], text=[f"{v / 1e5:+.1f}" if 0 < i < len(values) - 1 else f"{v / 1e5:.1f}"
                                          for i, v in enumerate(values)],
        textposition="outside", connector={"line": {"color": "#cbd5e1"}},
        increasing={"marker": {"color": GREEN}}, decreasing={"marker": {"color": RED}},
        totals={"marker": {"color": TEAL}}))
    fig.update_layout(height=420, margin=dict(t=30, b=10, l=10, r=10), yaxis_title="lakh PKR",
                      plot_bgcolor="white", showlegend=False)
    fig.update_yaxes(gridcolor="#eef2f6")
    return fig


# =============================================================================================== pages
def page_home():
    rep, p = report(), predictor()
    lgb_m = rep["test_metrics"]["LightGBM (gradient boosting)"]
    base_m = rep["test_metrics"]["Baseline: median of same model + year"]
    st.markdown(f"""
    <div class="hero"><span class="tag">AI Semester Project · Category A: Machine Learning</span>
    <h1>Qeemat AI</h1>
    <p>What is this used car really worth? A machine learning model trained on <b>{p.meta['rows']['clean']:,}</b> real
    PakWheels listings estimates a fair price, gives an honest price range, explains its reasoning and tells you
    whether an ad is a good deal.</p></div>""", unsafe_allow_html=True)
    st.write("")
    c = st.columns(4)
    kpi(c[0], "Listings used", f"{p.meta['rows']['clean']:,}", "after cleaning 55,675 raw ads")
    kpi(c[1], "Car models covered", f"{sum(len(v) for v in p.catalog['models'].values())}",
        f"{len(p.catalog['models'])} makes, {len(p.catalog['cities'])} city groups")
    kpi(c[2], "Typical error", f"{lgb_m['Median APE (%)']:.1f}%",
        f"median on unseen test cars (baseline {base_m['Median APE (%)']:.1f}%)")
    kpi(c[3], "Range reliability", f"{rep['interval']['calibrated coverage on test (%)']:.0f}%",
        "of real prices fall in our 80% range")
    st.write("")
    st.subheader("How it works")
    steps = [("Data", "55k PakWheels ads from Kaggle"), ("Clean", "duplicates, typos, fake mileage"),
             ("Features", "car facts, equipment, ad text"), ("Models", "baseline → linear → forest → LightGBM"),
             ("Range", "quantile models + conformal calibration"), ("Explain", "SHAP: why this price")]
    cols = st.columns(len(steps))
    for i, (col, (title, text)) in enumerate(zip(cols, steps), 1):
        col.markdown(f'<div class="card step" style="animation-delay:{i * 0.07:.2f}s"><div class="num">{i}</div>'
                     f'<b>{title}</b><span>{text}</span></div>', unsafe_allow_html=True)
    st.write("")
    st.info("Prices are **2021 asking prices** (when the data was collected), not today's prices. "
            "See the *Responsible AI* page for what this model can and cannot do.", icon="ℹ️")


def page_estimate():
    st.title("💰 Price estimator")
    st.caption("Pick a car; the estimate updates instantly.")
    car, _ = car_form("est")
    p = predictor()
    try:
        r = p.estimate(car)
    except InputError as e:
        st.error(str(e)); return
    left, right = st.columns([1, 1.25])
    with left:
        st.markdown(f"""<div class="price-card"><div class="kpi-label">Estimated price (2021 market)</div>
        <div class="price-big">{lakh(r['price'])}</div><div class="small">PKR {r['price']:,.0f}</div>
        {range_bar(r['low'], r['price'], r['high'])}
        <div class="small" style="margin-top:.8rem">8 out of 10 similar cars sell for an asking price inside this range
        (checked on {p.meta['rows']['test']:,} unseen test ads).</div></div>""", unsafe_allow_html=True)
        for w in r["warnings"]:
            st.markdown(f'<div class="warn">⚠️ {w}</div>', unsafe_allow_html=True)
    with right:
        st.markdown("**Why this price?** Each bar shows how one factor moves the price, starting from the average car.")
        st.plotly_chart(explain_chart(r), width="stretch", config={"displayModeBar": False})

    st.subheader("How the value changes with age")
    dep = p.depreciation(car)
    fig = go.Figure()
    fig.add_trace(go.Scatter(x=list(dep["year"]) + list(dep["year"])[::-1],
                             y=list(dep["high"] / 1e5) + list(dep["low"] / 1e5)[::-1], fill="toself",
                             fillcolor="rgba(15,118,110,.12)", line=dict(width=0), name="fair range", hoverinfo="skip"))
    fig.add_trace(go.Scatter(x=dep["year"], y=dep["price"] / 1e5, mode="lines+markers", name="estimate",
                             line=dict(color=TEAL, width=3)))
    fig.add_trace(go.Scatter(x=[car["year"]], y=[r["price"] / 1e5], mode="markers", name="your car",
                             marker=dict(size=14, color=AMBER, line=dict(color=INK, width=2))))
    fig.update_layout(height=340, margin=dict(t=10, b=10, l=10, r=10), yaxis_title="lakh PKR", xaxis_title="model year",
                      plot_bgcolor="white", legend=dict(orientation="h", y=1.1))
    fig.update_yaxes(gridcolor="#eef2f6")
    st.plotly_chart(fig, width="stretch", config={"displayModeBar": False})
    st.caption("Same car, other model years, with the typical mileage for that age.")

    st.subheader("Real ads for similar cars")
    df = listings()
    comp = df[(df.make == car["make"]) & (df.model == car["model"]) & (df.year.between(car["year"] - 1, car["year"] + 1))]
    if comp.empty:
        st.write("No ads for this model within one year of your car.")
    else:
        st.caption(f"{len(comp)} PakWheels ads for a {car['make']} {car['model']} from {car['year'] - 1}–{car['year'] + 1}. "
                   f"Median asking price: **{lakh(comp['price'].median())}**.")
        show = comp[["year", "mileage", "engine_cc", "transmission", "city", "price"]].sort_values("price").copy()
        show["price"] = show["price"].map(lambda v: f"{v:,.0f}")
        st.dataframe(show.head(200), hide_index=True, width="stretch")


def page_deal():
    st.title("🔎 Deal checker")
    st.caption("Found an ad? Enter it with its asking price to see if it is fairly priced.")
    car, asking = car_form("deal", with_asking=True)
    p = predictor()
    try:
        r = p.estimate(car)
    except InputError as e:
        st.error(str(e)); return
    d = p.deal(asking, r)
    colour = {"Great deal": GREEN, "Fair price": TEAL, "Overpriced": RED}[d["label"]]
    emoji = {"Great deal": "🟢", "Fair price": "🔵", "Overpriced": "🔴"}[d["label"]]
    msg = {"Great deal": "The asking price is below the fair range. Check the car carefully: very cheap can also mean hidden problems.",
           "Fair price": "The asking price is inside the range where similar cars are normally listed.",
           "Overpriced": "The asking price is above the fair range. There is room to negotiate."}[d["label"]]
    c1, c2 = st.columns([1, 1.3])
    c1.markdown(f'<div class="verdict" style="background:linear-gradient(135deg,{colour},{INK})">'
                f'<div class="kpi-label" style="color:#e2e8f0">Verdict</div><h2>{emoji} {d["label"]}</h2>'
                f'<div style="margin-top:.4rem">Asking {lakh(asking)} is <b>{abs(d["diff_pct"]):.1f}% '
                f'{"above" if d["diff_pct"] > 0 else "below"}</b> our estimate of {lakh(r["price"])}.</div></div>',
                unsafe_allow_html=True)
    c2.markdown(f'<div class="card">{range_bar(r["low"], r["price"], r["high"], asking, "asking")}'
                f'<div class="small" style="margin-top:1.4rem">{msg}</div></div>', unsafe_allow_html=True)
    for w in r["warnings"]:
        st.markdown(f'<div class="warn">⚠️ {w}</div>', unsafe_allow_html=True)

    st.subheader("Deals the model found in the test set")
    t = test_predictions()
    t = t[(t.make == car["make"]) & (t.model == car["model"])]
    if t.empty:
        st.write("No test-set ads for this model.")
        return
    counts = t["deal"].value_counts()
    m = st.columns(3)
    for col, lab in zip(m, ["Great deal", "Fair price", "Overpriced"]):
        kpi(col, lab, f"{int(counts.get(lab, 0)):,}", f"{100 * counts.get(lab, 0) / len(t):.0f}% of {len(t):,} test ads")
    fig = px.scatter(t, x="year", y=t["price"] / 1e5, color="deal", hover_data={"mileage": ":,.0f", "city": True},
                     color_discrete_map={"Great deal": GREEN, "Fair price": TEAL, "Overpriced": RED},
                     labels={"y": "asking price (lakh)", "year": "model year"})
    fig.update_traces(marker=dict(size=8, opacity=.75, line=dict(width=.5, color="white")))
    fig.update_layout(height=380, margin=dict(t=10, b=10, l=10, r=10), plot_bgcolor="white", legend_title=None)
    st.plotly_chart(fig, width="stretch", config={"displayModeBar": False})


def page_market():
    st.title("📊 Market insights")
    df = listings()
    tab1, tab2 = st.tabs(["Explore a model", "What can I buy?"])
    with tab1:
        c1, c2 = st.columns(2)
        makes = df["make"].value_counts().index.tolist()
        make = c1.selectbox("Make", makes, key="mk_make")
        model = c2.selectbox("Model", df[df.make == make]["model"].value_counts().index.tolist(), key="mk_model")
        d = df[(df.make == make) & (df.model == model)]
        k = st.columns(4)
        k[0].metric("Ads", f"{len(d):,}")
        k[1].metric("Median price", lakh(d["price"].median()))
        k[2].metric("Median mileage", f"{d['mileage'].median():,.0f} km")
        k[3].metric("Automatic", f"{100 * (d['transmission'] == 'Automatic').mean():.0f}%")
        a, b = st.columns(2)
        by_year = d.groupby("year")["price"].agg(["median", "size"]).reset_index()
        fig = px.bar(by_year, x="year", y=by_year["median"] / 1e5, hover_data={"size": True},
                     labels={"y": "median price (lakh)", "size": "ads"}, color_discrete_sequence=[TEAL])
        fig.update_layout(height=330, title="Median asking price by model year", plot_bgcolor="white", margin=dict(t=40, b=10))
        a.plotly_chart(fig, width="stretch", config={"displayModeBar": False})
        fig = px.scatter(d.sample(min(len(d), 2500), random_state=0), x="mileage", y="price", color="year",
                         color_continuous_scale="Tealgrn", labels={"price": "price (PKR)"}, log_y=True, opacity=.6)
        fig.update_layout(height=330, title="Price vs mileage", plot_bgcolor="white", margin=dict(t=40, b=10))
        b.plotly_chart(fig, width="stretch", config={"displayModeBar": False})
        cities = d["city"].value_counts().index[:8]
        fig = px.box(d[d.city.isin(cities)], x="city", y=d[d.city.isin(cities)]["price"] / 1e5, points=False,
                     color_discrete_sequence=[AMBER], labels={"y": "price (lakh)"})
        fig.update_layout(height=320, title="Price spread by city (all years)", plot_bgcolor="white", margin=dict(t=40, b=10))
        st.plotly_chart(fig, width="stretch", config={"displayModeBar": False})
    with tab2:
        budget = st.slider("Your budget (lakh PKR)", 3, 150, 25)
        tol = st.select_slider("Flexibility", ["±5%", "±10%", "±20%"], value="±10%")
        f = {"±5%": .05, "±10%": .10, "±20%": .20}[tol]
        g = df.groupby(["make", "model", "year"])["price"].agg(["median", "size"]).reset_index()
        g = g[(g["size"] >= 5) & g["median"].between(budget * 1e5 * (1 - f), budget * 1e5 * (1 + f))]
        g = g.sort_values(["year", "size"], ascending=[False, False]).drop_duplicates(["make", "model"]).head(15)
        if g.empty:
            st.write("No common car fits this budget. Try more flexibility.")
        else:
            st.caption("The newest model year of each car whose typical 2021 asking price fits your budget "
                       "(at least 5 ads).")
            g["car"] = g["make"] + " " + g["model"] + " " + g["year"].astype(str)
            fig = px.bar(g[::-1], x=g["median"][::-1] / 1e5, y="car", orientation="h", text=g["size"][::-1],
                         labels={"x": "median asking price (lakh)", "car": ""}, color_discrete_sequence=[TEAL])
            fig.update_traces(texttemplate="%{text} ads", textposition="outside")
            fig.update_layout(height=max(300, 34 * len(g)), plot_bgcolor="white", margin=dict(t=10, b=10))
            st.plotly_chart(fig, width="stretch", config={"displayModeBar": False})


def page_lab():
    st.title("🧪 Model lab")
    st.caption("How the models were compared, and a live experiment you can run yourself.")
    rep = report()
    m = pd.DataFrame(rep["test_metrics"]).T
    tab1, tab2, tab3, tab4 = st.tabs(["Results", "Errors & ranges", "Experiments", "Run it live"])
    with tab1:
        st.markdown("**Test set results** (15% of the data, never used for training or tuning).")
        show = m[["MAE (PKR)", "MAPE (%)", "Median APE (%)", "Within 10% (%)", "Within 20% (%)", "R2 (log price)"]].copy()
        show["MAE (PKR)"] = show["MAE (PKR)"].map(lambda v: f"{v:,.0f}")
        st.dataframe(show.round(3), width="stretch")
        mm = m.drop(index="Baseline: overall median")      # 47% error: it would squash every other bar
        fig = go.Figure(go.Bar(x=mm["Median APE (%)"], y=mm.index, orientation="h",
                               marker_color=["#94a3b8", AMBER, AMBER, TEAL],
                               text=mm["Median APE (%)"].round(2), textposition="outside"))
        fig.update_layout(height=280, xaxis_title=f"median % error on the test set (lower is better; the overall-median baseline, "
                                      f"{m.loc['Baseline: overall median', 'Median APE (%)']:.1f}%, is left out)", plot_bgcolor="white",
                          margin=dict(t=10, b=10), yaxis=dict(autorange="reversed"))
        st.plotly_chart(fig, width="stretch", config={"displayModeBar": False})
        cv_m, cv_s = rep["cv_mean"], rep["cv_std"]
        st.markdown(f"**5-fold cross-validation** of the final LightGBM settings: MAPE "
                    f"{cv_m['MAPE (%)']:.2f}% ± {cv_s['MAPE (%)']:.2f}, R² (log price) "
                    f"{cv_m['R2 (log price)']:.4f} ± {cv_s['R2 (log price)']:.4f}. Small spread = stable model.")
    with tab2:
        t = test_predictions()
        fig = px.scatter(t, x="price", y="predicted", log_x=True, log_y=True, opacity=.3,
                         hover_data=["make", "model", "year", "city"], color_discrete_sequence=[TEAL],
                         labels={"price": "real asking price (PKR)", "predicted": "predicted (PKR)"})
        lim = [t["price"].min(), t["price"].max()]
        fig.add_trace(go.Scatter(x=lim, y=lim, mode="lines", line=dict(color=RED, dash="dash"), name="perfect"))
        fig.update_layout(height=430, plot_bgcolor="white", margin=dict(t=10, b=10), showlegend=False)
        st.plotly_chart(fig, width="stretch", config={"displayModeBar": False})
        seg = st.selectbox("Break the errors down by", ["price", "age", "city", "make", "assembly", "transmission"])
        tab = pd.read_csv(config.REPORTS_DIR / "tables" / f"segment_{seg}.csv")
        st.dataframe(tab, hide_index=True, width="stretch")
        iv = rep["interval"]
        st.markdown(f"**Price range calibration.** Raw quantile models covered {iv['raw quantile coverage on test (%)']:.1f}% "
                    f"of test prices; after conformal calibration on the validation set: "
                    f"**{iv['calibrated coverage on test (%)']:.1f}%** (target {iv['target coverage (%)']:.0f}%).")
    with tab3:
        st.markdown("**Ablation:** what happens when a group of features is removed (validation set).")
        st.dataframe(table("ablation").round(3), hide_index=True, width="stretch")
        st.markdown("**LightGBM settings tried** (validation set, sorted by MAPE):")
        st.dataframe(table("lightgbm_grid").round(3), hide_index=True, width="stretch")
        st.markdown("**Ridge regression alpha** (validation set):")
        st.dataframe(table("ridge_grid").round(3), hide_index=True, width="stretch")
    with tab4:
        live_experiment()


@st.cache_resource(show_spinner="Preparing the training data...")
def live_data():
    from qeemat.features import build_features, target
    from qeemat.models import split, to_lgb
    train, val, _ = split(load_clean())
    Xtr, cats = to_lgb(build_features(train))
    Xva, _ = to_lgb(build_features(val), cats)
    return Xtr, target(train).to_numpy(), Xva, target(val).to_numpy()


def live_experiment():
    """Retrain LightGBM with your own settings and compare with the tuned model (validation set only)."""
    from qeemat.features import FEATURE_GROUPS
    from qeemat.models import train_lgb, price_metrics
    st.markdown("Change a setting, press **Train**, and the model is retrained from scratch on the training set "
                "(about 34,000 ads) and scored on the validation set. The test set is never used here.")
    c1, c2, c3 = st.columns(3)
    nl = c1.select_slider("num_leaves (tree size)", [4, 8, 15, 31, 63, 127, 255], value=63)
    lr = c2.select_slider("learning_rate", [0.01, 0.03, 0.05, 0.08, 0.15, 0.3, 0.6], value=0.08)
    trees = c3.select_slider("number of trees", [10, 50, 100, 300, 600, 1000, 2000], value=600)
    groups = st.multiselect("Feature groups", list(FEATURE_GROUPS), default=list(FEATURE_GROUPS))
    if st.button("Train", type="primary", disabled=not groups):
        Xtr, ytr, Xva, yva = live_data()
        cols = [c for g in groups for c in FEATURE_GROUPS[g]]
        with st.spinner("Training..."):
            b = train_lgb(Xtr[cols], ytr, Xva[cols], yva, {"num_leaves": nl, "learning_rate": lr},
                          rounds=trees, early_stopping=False)
            res_va = price_metrics(yva, b.predict(Xva[cols]))
            res_tr = price_metrics(ytr, b.predict(Xtr[cols]))
        ref = report()["validation_metrics"]["LightGBM (gradient boosting)"]
        k = st.columns(3)
        k[0].metric("Validation median error", f"{res_va['Median APE (%)']:.2f}%",
                    f"{res_va['Median APE (%)'] - ref['Median APE (%)']:+.2f} vs tuned model", delta_color="inverse")
        k[1].metric("Validation within 20%", f"{res_va['Within 20% (%)']:.1f}%",
                    f"{res_va['Within 20% (%)'] - ref['Within 20% (%)']:+.1f} vs tuned model")
        gap = res_va["Median APE (%)"] - res_tr["Median APE (%)"]
        k[2].metric("Training median error", f"{res_tr['Median APE (%)']:.2f}%",
                    f"{gap:.2f} points better than on validation", delta_color="off")
        if gap > 2:
            st.warning("The model is much better on the training data than on new data: it is memorising (overfitting). "
                       "Try smaller trees, a lower learning rate or fewer trees.")
        elif res_va["Median APE (%)"] > ref["Median APE (%)"] + 1 and gap < 0.5:
            st.info("Training and validation errors are both high: the model is too simple (underfitting). "
                    "Try bigger trees or more trees.")
        else:
            st.success("Training and validation errors are close: the model generalises well to new cars.")


def page_responsible():
    st.title("⚖️ Limitations & responsible AI")
    rep = report()
    city = pd.read_csv(config.REPORTS_DIR / "tables" / "segment_city.csv")
    price = pd.read_csv(config.REPORTS_DIR / "tables" / "segment_price.csv")
    st.markdown(f"""
- **2021 prices.** The ads were collected around September 2021. Car prices in Pakistan have changed a lot since then,
  so the rupee amounts are a 2021 snapshot. The *relative* patterns (age, mileage, model) are what carry over.
- **Asking price, not selling price.** The data contains what sellers asked for, not what buyers finally paid.
- **Not equally good for every car.** The median error is {price['Median APE (%)'].min():.1f}% to
  {price['Median APE (%)'].max():.1f}% depending on the price band, and differs by city (table below).
  Rare and very expensive cars have fewer ads, so their estimates are less reliable.
- **Only 105 car models.** Models with fewer than 30 ads are refused instead of guessed.
- **The description rules are simple keyword checks.** A seller can write "accident free" on an accidented car;
  the model only knows what the seller claims.
- **Misuse.** A dealer could use a low estimate to pressure a seller. The app always shows a *range*, not one number,
  and the deal verdict says that a very cheap car should be inspected.
- **Privacy.** The app never shows names, phone numbers or ad texts. A few ad descriptions contain phone numbers;
  they are only used inside the keyword rules.
""")
    st.markdown("**Error by city (test set)**")
    st.dataframe(city, hide_index=True, width="stretch")


def page_about():
    st.title("ℹ️ About")
    p = predictor()
    st.markdown(f"""
**Dataset:** *Pakistan's Largest PakWheels Automobiles Listings* by Asim Zahid, Kaggle
(`{config.KAGGLE_DATASET}`): 55,675 used-car ads scraped from pakwheels.com in 2021.

**Pipeline:** cleaning → feature engineering (car facts, 28 equipment flags, 6 description signals) →
70/15/15 split → baseline, Ridge, random forest and LightGBM → tuning on validation → quantile LightGBM with
conformal calibration for the price range → SHAP explanations → one final test.

**Final model:** LightGBM, {p.meta['trees']} trees, settings {p.meta['best_params']}.

**Code:** `qeemat/` package, `notebooks/` for the full analysis, `tests/` for automated checks. See the README.
""")


pages = [st.Page(page_home, title="Home", icon="🏠", default=True),
         st.Page(page_estimate, title="Price estimator", icon="💰", url_path="estimate"),
         st.Page(page_deal, title="Deal checker", icon="🔎", url_path="deal"),
         st.Page(page_market, title="Market insights", icon="📊", url_path="market"),
         st.Page(page_lab, title="Model lab", icon="🧪", url_path="lab"),
         st.Page(page_responsible, title="Responsible AI", icon="⚖️", url_path="responsible"),
         st.Page(page_about, title="About", icon="ℹ️", url_path="about")]
st.navigation(pages).run()
