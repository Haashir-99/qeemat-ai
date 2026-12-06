import { ArrowRight, Search } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState } from "react";
import { ModelPicker } from "../components/ModelPicker";
import { Card, CardTitle, Container, Field, PageHeader, Segmented, Select, Skeleton, Stat, cx } from "../components/ui";
import { BarList } from "../charts/Bars";
import { CanvasScatter, PriceHistogram, YearPriceChart } from "../charts/MarketCharts";
import { useAds } from "../charts/SimilarAds";
import { TipRow } from "../charts/common";
import { carFor, toQuery } from "../lib/car";
import { MODELS, SITE, modelEntry, useJson, type Market } from "../lib/data";
import { cityName, int, km, lakh, parsePrice, pct, shortPkr } from "../lib/format";
import { Link, useQuery, useRouter } from "../lib/router";

type Tab = "explore" | "budget" | "overview";
const AGE_RAMP = ["#064e36", "#1f7a55", "#4fa47d", "#86c2a4"]; // validated ordinal ramp, newest = darkest
const AGE_BANDS = ["0–3 years", "4–7 years", "8–12 years", "13+ years"];
const ageBand = (age: number) => (age <= 3 ? 0 : age <= 7 ? 1 : age <= 12 ? 2 : 3);

function setParams(navigate: (to: string, o?: { replace?: boolean; scroll?: boolean }) => void, patch: Record<string, string | undefined>) {
  const p = new URLSearchParams(window.location.search);
  for (const [k, v] of Object.entries(patch)) (v === undefined ? p.delete(k) : p.set(k, v));
  navigate(`${window.location.pathname}?${p}`, { replace: true, scroll: false });
}

// ------------------------------------------------------------------------------------------- explore
function Explore({ market }: { market: Market }) {
  const q = useQuery();
  const { navigate } = useRouter();
  const m = modelEntry(q.make, q.model) ?? MODELS[0];
  const mm = market.models[m.key];
  const ads = useAds(m.make, m.model);
  const points = useMemo(() => (ads ?? []).filter((a) => a.mileage !== null).map((a) => ({ x: a.mileage!, y: a.price, group: ageBand(SITE.dataYear - a.year) })), [ads]);
  const withKm = useMemo(() => (ads ?? []).filter((a) => a.mileage !== null), [ads]);
  if (!mm) return null;
  return (
    <div className="grid gap-6">
      <div className="grid items-end gap-4 md:grid-cols-[minmax(0,22rem)_1fr]">
        <Field label="Model"><ModelPicker value={m} size="md" onChange={(e) => setParams(navigate, { make: e.make, model: e.model })} /></Field>
        <div className="flex flex-wrap gap-2 md:justify-end">
          <Link href={`/estimate?${toQuery(carFor(m))}`} className="inline-flex h-11 items-center gap-2 rounded-full bg-ink px-5 text-sm font-medium text-paper transition hover:scale-[1.02]">
            Estimate a {m.model} <ArrowRight className="size-4" />
          </Link>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Ads" value={int(mm.n)} note={`${m.years[0]}–${m.years[1]} models`} />
        <Stat label="Median asking price" value={shortPkr(mm.price[2])} note={`middle half ${shortPkr(mm.price[1])}–${shortPkr(mm.price[3])}`} />
        <Stat label="Median mileage" value={mm.km ? `${int(mm.km / 1000)}k` : "–"} note="km on the odometer" />
        <Stat label="Automatic" value={pct(100 * mm.auto, 0)} note="of the ads" />
        <Stat label="Imported" value={pct(100 * mm.imported, 0)} note={`body: ${mm.body}`} className="col-span-2 md:col-span-1" />
      </div>
      <Card className="p-5 sm:p-7">
        <CardTitle title="Asking price by model year" sub={`What ${m.make} ${m.model} sellers asked in ${SITE.dataYear}. Hover a year for the numbers.`} />
        <YearPriceChart m={mm} />
      </Card>
      <div className="grid gap-6 lg:grid-cols-[1.35fr_1fr]">
        <Card className="p-5 sm:p-7">
          <CardTitle title="Price against mileage" sub={`Every ${m.model} ad with a known mileage, coloured by the car's age.`} />
          {ads ? (
            <CanvasScatter points={points} xLabel="mileage (km)" yLabel="asking price" logY xFormat={(v) => (v ? `${v / 1000}k` : "0")} yFormat={shortPkr}
              colorOf={(g) => AGE_RAMP[g]} legend={AGE_BANDS.map((l, i) => ({ label: l, color: AGE_RAMP[i] }))}
              describe={(i) => {
                const a = withKm[i];
                return (<><div className="mb-1 font-semibold text-ink">{a.year} {m.model}</div><TipRow label="asking" value={lakh(a.price)} /><TipRow label="mileage" value={km(a.mileage)} /><TipRow label="city" value={cityName(a.city)} /></>);
              }} />
          ) : <Skeleton className="h-72" />}
        </Card>
        <Card className="p-5 sm:p-7">
          <CardTitle title="Median price by city" sub="All model years together, cities with 8 or more ads." />
          {mm.byCity.length ? (
            <BarList labelWidth="8rem" items={mm.byCity.map(([c, n, med]) => ({ key: c, label: cityName(c), sub: `${int(n)} ads`, value: med, display: shortPkr(med) }))} />
          ) : <p className="text-sm text-ink-3">Too few ads per city.</p>}
        </Card>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------------------- budget
interface Fit { key: string; make: string; model: string; year: number; years: number[]; median: number; n: number }

function Budget({ market }: { market: Market }) {
  const q = useQuery();
  const { navigate } = useRouter();
  const budget = Number(q.budget) || 30e5;
  const [text, setText] = useState(String(budget / 1e5));
  const [flex, setFlex] = useState<"5" | "10" | "20">("10");
  const [gear, setGear] = useState<"Any" | "Manual" | "Automatic">("Any");
  const [body, setBody] = useState("Any");
  const setBudget = (v: number) => setParams(navigate, { budget: String(Math.round(v)) });
  const lo = budget * (1 - Number(flex) / 100), hi = budget * (1 + Number(flex) / 100);
  const bodies = market.bodies.filter(([, n]) => n >= 300).map(([b]) => b);
  const MIN_ADS = 5;

  const fits = useMemo(() => {
    const out: Fit[] = [];
    for (const mm of Object.values(market.models)) {
      if (body !== "Any" && mm.body !== body) continue;
      const rows = gear === "Any"
        ? mm.byYear.map((r) => ({ year: r[0], n: r[1], median: r[3] }))
        : mm.byYearGear.filter((r) => r[1] === gear).map((r) => ({ year: r[0], n: r[2], median: r[3] }));
      const ok = rows.filter((r) => r.n >= MIN_ADS && r.median >= lo && r.median <= hi).sort((a, b) => b.year - a.year);
      if (!ok.length) continue;
      out.push({ key: `${mm.make}|${mm.model}`, make: mm.make, model: mm.model, year: ok[0].year, years: ok.map((r) => r.year), median: ok[0].median, n: ok[0].n });
    }
    return out.sort((a, b) => b.year - a.year || b.n - a.n).slice(0, 30);
  }, [market, lo, hi, gear, body]);

  const sliderMin = Math.log(3e5), sliderMax = Math.log(5e7);
  return (
    <div className="grid gap-6">
      <Card className="p-5 sm:p-7">
        <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
          <div>
            <label htmlFor="budget" className="mb-2 block text-[0.8rem] font-medium text-ink-2">Your budget</label>
            <div className="flex items-center gap-4">
              <input id="budget" value={text} inputMode="decimal" onChange={(e) => {
                setText(e.target.value);
                const v = parsePrice(e.target.value);
                if (v && v >= 1e5) setBudget(v);
              }} className="h-14 w-40 shrink-0 rounded-2xl border border-line bg-surface px-4 text-xl font-semibold tracking-tight text-ink outline-none focus-visible:border-brand focus-visible:ring-3 focus-visible:ring-brand/15" />
              <div className="min-w-0 flex-1">
                <div className="text-2xl font-semibold tracking-tight text-ink">{lakh(budget)}</div>
                <div className="text-xs text-ink-3 tnum">cars with a median asking price of {shortPkr(lo)}–{shortPkr(hi)}</div>
              </div>
            </div>
            <input type="range" className="q-range mt-4" min={sliderMin} max={sliderMax} step={0.005} value={Math.log(budget)} aria-label="Budget"
              style={{ ["--fill" as string]: `${(100 * (Math.log(budget) - sliderMin)) / (sliderMax - sliderMin)}%` }}
              onChange={(e) => { const v = Math.round(Math.exp(Number(e.target.value)) / 5e4) * 5e4; setText(String(v / 1e5)); setBudget(v); }} />
            <div className="flex justify-between text-xs text-ink-3"><span>3 lakh</span><span>5 crore</span></div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Flexibility"><Segmented label="Flexibility" value={flex} onChange={setFlex} className="w-full" options={[{ value: "5", label: "±5%" }, { value: "10", label: "±10%" }, { value: "20", label: "±20%" }]} /></Field>
            <Field label="Gearbox"><Segmented label="Gearbox" value={gear} onChange={setGear} className="w-full" size="sm" options={[{ value: "Any", label: "Any" }, { value: "Manual", label: "Manual" }, { value: "Automatic", label: "Auto" }]} /></Field>
            <Field label="Body type" htmlFor="bt">
              <Select id="bt" value={body} onChange={setBody}>
                <option value="Any">Any body type</option>
                {bodies.map((b) => <option key={b} value={b}>{b}</option>)}
              </Select>
            </Field>
          </div>
        </div>
      </Card>

      <div className="flex items-baseline justify-between">
        <h3 className="text-lg font-semibold tracking-tight text-ink">{fits.length ? `${fits.length}${fits.length === 30 ? "+" : ""} cars fit` : "Nothing fits"}</h3>
        <span className="text-xs text-ink-3">newest model year first · at least {MIN_ADS} ads behind every median</span>
      </div>
      {fits.length === 0 ? (
        <Card className="p-8 text-center text-ink-2"><Search className="mx-auto mb-3 size-6 text-ink-3" />No covered model has a typical price in that band. Try more flexibility or another budget.</Card>
      ) : (
        <motion.ul layout className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <AnimatePresence initial={false}>
            {fits.map((f) => {
              const m = modelEntry(f.make, f.model)!;
              const car = { ...carFor(m), year: f.year };
              if (gear !== "Any") car.transmission = gear;
              return (
                <motion.li key={f.key} layout initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.97 }} transition={{ duration: 0.25 }}>
                  <Link href={`/estimate?${toQuery({ ...car, mileage: car.mileage, kmAuto: true })}`} className="card group flex h-full flex-col p-5 transition hover:-translate-y-0.5 hover:shadow-[var(--shadow-pop)]">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs text-ink-3">{f.make}</div>
                        <div className="text-lg font-semibold tracking-tight text-ink">{f.model} <span className="text-ink-3">{f.year}</span></div>
                      </div>
                      <div className="text-right">
                        <div className="text-lg font-semibold tracking-tight text-ink">{shortPkr(f.median)}</div>
                        <div className="text-xs text-ink-3">{int(f.n)} ads</div>
                      </div>
                    </div>
                    <div className="mt-4 flex flex-wrap gap-1">
                      {f.years.slice(0, 8).sort().map((y) => (
                        <span key={y} className={cx("rounded-md px-1.5 py-0.5 text-[0.7rem] tnum", y === f.year ? "bg-brand text-white" : "bg-sunk text-ink-2")}>{y}</span>
                      ))}
                      {f.years.length > 8 && <span className="px-1 text-[0.7rem] text-ink-3">+{f.years.length - 8}</span>}
                    </div>
                    <div className="mt-auto flex items-center gap-1 pt-4 text-sm font-medium text-brand">Estimate this car <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" /></div>
                  </Link>
                </motion.li>
              );
            })}
          </AnimatePresence>
        </motion.ul>
      )}
    </div>
  );
}

// ------------------------------------------------------------------------------------------- overview
function Overview({ market }: { market: Market }) {
  const share = (rows: [string, number][]) => rows.map(([k, n]) => ({ k, n, p: (100 * n) / market.rows }));
  const auto = market.transmissions.find(([t]) => t === "Automatic")?.[1] ?? 0;
  const topModels = MODELS.slice(0, 10);
  return (
    <div className="grid gap-6">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Ads" value={int(market.rows)} note={`${SITE.dataYear} PakWheels, after cleaning`} />
        <Stat label="Median asking price" value={shortPkr(market.medianPrice)} />
        <Stat label="Median mileage" value={`${int(market.medianKm / 1000)}k km`} />
        <Stat label="Automatic" value={pct((100 * auto) / market.rows, 0)} note="of all ads" />
      </div>
      <Card className="p-5 sm:p-7">
        <CardTitle title="How many ads at each price" sub="A log scale: each step to the right is the same percentage more expensive." />
        <PriceHistogram edges={market.priceHistogram.edges} counts={market.priceHistogram.counts} />
      </Card>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-5 sm:p-7">
          <CardTitle title="Most listed models" />
          <BarList labelWidth="9rem" items={topModels.map((m) => ({ key: m.key, label: `${m.make} ${m.model}`, value: m.listings, display: int(m.listings) }))} />
        </Card>
        <Card className="p-5 sm:p-7">
          <CardTitle title="Where the ads are" sub="City of the ad; smaller cities are grouped as Other." />
          <BarList labelWidth="9rem" items={share(market.cities.slice(0, 10)).map(({ k, n, p }) => ({ key: k, label: k === "Other" ? "Other cities" : cityName(k), value: n, display: pct(p, 1) }))} />
        </Card>
        <Card className="p-5 sm:p-7">
          <CardTitle title="Makes" />
          <BarList labelWidth="9rem" items={share(market.makes.slice(0, 10)).map(({ k, n, p }) => ({ key: k, label: k, value: n, display: pct(p, 1) }))} />
        </Card>
        <Card className="p-5 sm:p-7">
          <CardTitle title="Body types" />
          <BarList labelWidth="9rem" items={share(market.bodies.slice(0, 10)).map(({ k, n, p }) => ({ key: k, label: k, value: n, display: pct(p, 1) }))} />
        </Card>
      </div>
    </div>
  );
}

export default function MarketPage() {
  const q = useQuery();
  const { navigate } = useRouter();
  const tab = (["explore", "budget", "overview"].includes(q.tab) ? q.tab : "explore") as Tab;
  const { data: market, error } = useJson<Market>("data:market");
  return (
    <Container>
      <PageHeader eyebrow="Market insights" title="What the market asks.">
        {int(SITE.rows.clean)} real {SITE.dataYear} PakWheels ads: prices by model, year and city, and a budget finder that shows what your money buys.
      </PageHeader>
      <div className="sticky top-16 z-20 -mx-5 mb-8 bg-paper/85 px-5 py-3 backdrop-blur-xl sm:mx-0 sm:px-0">
        <Segmented<Tab> label="Section" value={tab} onChange={(t) => setParams(navigate, { tab: t })}
          options={[{ value: "explore", label: "Explore a model" }, { value: "budget", label: "Budget finder" }, { value: "overview", label: "Overview" }]} />
      </div>
      {error ? <p className="text-ink-2">Could not load the market data: {error.message}</p>
        : !market ? <Skeleton className="h-96" />
          : (
            <AnimatePresence mode="wait">
              <motion.div key={tab} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.22 }}>
                {tab === "explore" ? <Explore market={market} /> : tab === "budget" ? <Budget market={market} /> : <Overview market={market} />}
              </motion.div>
            </AnimatePresence>
          )}
    </Container>
  );
}
