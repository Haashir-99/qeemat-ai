import { useEffect, useMemo, useState } from "react";
import { BarList } from "../charts/Bars";
import { CanvasScatter } from "../charts/MarketCharts";
import { fiveYearOld, SnapshotMini } from "../charts/Snapshots";
import { TipRow } from "../charts/common";
import { DataTable, rowsOf } from "../components/DataTable";
import { Card, CardTitle, Container, Note, PageHeader, Section, Segmented, Select, Skeleton, Stat, cx } from "../components/ui";
import { SITE, testRows, useJson, type Reports, type Table, type TestSet } from "../lib/data";
import { cityName, int, km, lakh, pct, shortPkr } from "../lib/format";
import { useLimitedSnapshots, type Ageing, type PriceChange, type Timeline } from "../lib/hooks";

const SECTIONS = [
  { id: "accuracy", label: "Accuracy" },
  { id: "errors", label: "Errors" },
  { id: "range", label: "Price range" },
  { id: "experiments", label: "Experiments" },
  { id: "drift", label: "Market drift" },
  { id: "data", label: "Data" },
];
const FINAL = "LightGBM (gradient boosting)";
const SHORT: Record<string, string> = {
  "Baseline: overall median": "Overall median price",
  "Baseline: median of same model + year": "Median of same model + year",
  "Linear regression (Ridge)": "Linear regression (Ridge)",
  "Random forest": "Random forest",
  [FINAL]: "LightGBM (final model)",
};
type Metric = "Median APE (%)" | "MAPE (%)" | "Within 20% (%)" | "MAE (PKR)";
const METRICS: { value: Metric; label: string; lowerBetter: boolean; fmt: (v: number) => string; explain: string }[] = [
  { value: "Median APE (%)", label: "Typical error", lowerBetter: true, fmt: (v) => pct(v, 2), explain: "Median absolute percentage error: half the test cars are priced closer than this." },
  { value: "MAPE (%)", label: "Mean error", lowerBetter: true, fmt: (v) => pct(v, 2), explain: "Mean absolute percentage error: the average miss, in percent of the real price." },
  { value: "Within 20% (%)", label: "Within 20%", lowerBetter: false, fmt: (v) => pct(v, 1), explain: "Share of test cars priced within 20% of their real asking price." },
  { value: "MAE (PKR)", label: "Rupee error", lowerBetter: true, fmt: (v) => shortPkr(v), explain: "Mean absolute error in rupees: dominated by expensive cars." },
];
const SEGMENTS: { key: string; label: string }[] = [
  { key: "segment_price", label: "Price band" }, { key: "segment_age", label: "Age" }, { key: "segment_city", label: "City" },
  { key: "segment_make", label: "Make" }, { key: "segment_assembly", label: "Local / imported" }, { key: "segment_transmission", label: "Gearbox" },
];

function SubNav() {
  const [active, setActive] = useState("accuracy");
  useEffect(() => {
    const io = new IntersectionObserver((es) => {
      const vis = es.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
      if (vis) setActive(vis.target.id);
    }, { rootMargin: "-30% 0px -60% 0px" });
    SECTIONS.forEach((s) => { const el = document.getElementById(s.id); if (el) io.observe(el); });
    return () => io.disconnect();
  }, []);
  return (
    <nav aria-label="Sections" className="sticky top-16 z-20 -mx-5 bg-paper/85 px-5 py-3 backdrop-blur-xl sm:mx-0 sm:px-0">
      <div className="scroll-x flex gap-1">
        {SECTIONS.map((s) => (
          <a key={s.id} href={`#${s.id}`} onClick={(e) => { e.preventDefault(); document.getElementById(s.id)?.scrollIntoView({ behavior: "smooth" }); history.replaceState(null, "", `#${s.id}`); }}
            className={cx("shrink-0 rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors", active === s.id ? "bg-ink text-paper" : "text-ink-3 hover:bg-sunk hover:text-ink")}>
            {s.label}
          </a>
        ))}
      </div>
    </nav>
  );
}

// ------------------------------------------------------------------------------------------- accuracy
function Accuracy({ r }: { r: Reports }) {
  const [metric, setMetric] = useState<Metric>("Median APE (%)");
  const test = r.metrics.test_metrics as Record<string, Record<string, number>>;
  const M = METRICS.find((m) => m.value === metric)!;
  const names = Object.keys(test);
  const items = names.map((n) => ({ key: n, label: SHORT[n] ?? n, value: test[n][metric], display: M.fmt(test[n][metric]), emphasis: n === FINAL }));
  const zoom = metric !== "Within 20% (%)" ? items.filter((i) => i.key !== "Baseline: overall median") : items;
  const dropped = items.length - zoom.length;
  const tRows = useJson<TestSet>("data:test").data;
  const pts = useMemo(() => (tRows ? testRows(tRows) : []), [tRows]);
  const scatter = useMemo(() => pts.map((p) => ({ x: p.price, y: p.predicted, group: 0 })), [pts]);
  const final = test[FINAL];
  const cvm = r.metrics.cv_mean, cvs = r.metrics.cv_std;
  const base = test["Baseline: median of same model + year"];

  return (
    <Section id="accuracy" title="How accurate is it?" kicker={<>Every number here is measured on the <b>test set</b>: {int(SITE.rows.test)} ads ({Math.round(100 * SITE.rows.test / SITE.rows.clean)}% of the data) that were set aside before training and used exactly once.</>}>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Typical error" value={pct(final["Median APE (%)"], 1)} note="median % error on unseen ads" />
        <Stat label="Within 20%" value={pct(final["Within 20% (%)"], 1)} note="of test cars" />
        <Stat label="R² on log price" value={final["R2 (log price)"].toFixed(3)} note="1.0 would be perfect" />
        <Stat label="Beats the rule of thumb by" value={pct(100 * (1 - final["Median APE (%)"] / base["Median APE (%)"]), 0)} note={`median of same model + year: ${pct(base["Median APE (%)"], 1)}`} />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-[1.1fr_1fr]">
        <Card className="p-5 sm:p-7">
          <CardTitle title="Five models, one test" sub={M.explain + (M.lowerBetter ? " Lower is better." : " Higher is better.")} />
          <Segmented label="Metric" size="sm" value={metric} onChange={setMetric} className="mb-6 max-w-full" options={METRICS.map((m) => ({ value: m.value, label: m.label }))} />
          <BarList labelWidth="12.5rem" items={zoom} />
          {dropped > 0 && <p className="mt-4 text-xs text-ink-3">Not drawn: the overall median ({M.fmt(test["Baseline: overall median"][metric])}), which would squash every other bar.</p>}
        </Card>
        <Card className="p-5 sm:p-7">
          <CardTitle title="Predicted against real price" sub="Each dot is one test ad. On the line = perfect. Both axes are logarithmic, so the spread is a percentage spread." />
          {pts.length ? (
            <CanvasScatter points={scatter} diagonal logX logY xLabel="real asking price" yLabel="predicted price" xFormat={shortPkr} yFormat={shortPkr}
              colorOf={() => "var(--color-s1)"} height={330}
              describe={(i) => { const p = pts[i]; return (<><div className="mb-1 font-semibold text-ink">{p.year} {p.make} {p.model}</div><TipRow label="real" value={lakh(p.price)} /><TipRow label="predicted" value={lakh(p.predicted)} /><TipRow label="error" value={pct(100 * (p.predicted / p.price - 1), 1, true)} /><TipRow label="mileage" value={km(p.mileage)} /><TipRow label="city" value={cityName(p.city)} /></>); }} />
          ) : <Skeleton className="h-80" />}
        </Card>
      </div>
      <Card className="mt-6 p-5 sm:p-7">
        <CardTitle title="All test metrics" sub={`Validation scores (used to choose settings) are in the data section. 5-fold cross-validation of the final settings: mean error ${pct(cvm["MAPE (%)"], 2)} ± ${cvs["MAPE (%)"].toFixed(2)}, R² ${cvm["R2 (log price)"].toFixed(4)} ± ${cvs["R2 (log price)"].toFixed(4)}: a small spread, so the result is not luck of the split.`} />
        {r.tables.test_metrics && <DataTable table={r.tables.test_metrics} highlight={(row) => row[0] === FINAL} caption="Test metrics per model" />}
      </Card>
    </Section>
  );
}

// ------------------------------------------------------------------------------------------- errors & range
function useSegment(r: Reports, key: string) {
  const t = r.tables[key];
  return useMemo(() => {
    if (!t) return null;
    const rows = rowsOf(t);
    const labelCol = t.columns[0];
    return rows.map((row) => ({ label: String(row[labelCol]), listings: Number(row.listings), medianApe: Number(row["Median APE (%)"]), mape: Number(row["MAPE (%)"]), within20: Number(row["Within 20% (%)"]), coverage: Number(row["Range coverage (%)"]) }));
  }, [t]);
}

function Errors({ r }: { r: Reports }) {
  const [seg, setSeg] = useState("segment_price");
  const rows = useSegment(r, seg);
  const avail = SEGMENTS.filter((s) => r.tables[s.key]);
  const label = (s: string) => (seg === "segment_city" && s !== "Other cities" ? cityName(s) : s);
  return (
    <Section id="errors" title="Where it errs" kicker="The same test set, split into groups. Rare, very old and very expensive cars have fewer ads to learn from, and it shows.">
      <Card className="p-5 sm:p-7">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-[1.05rem] font-semibold text-ink">Typical error by group</h3>
          <Select ariaLabel="Group by" value={seg} onChange={setSeg} className="w-56">{avail.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</Select>
        </div>
        {rows && (
          <div className="grid gap-8 lg:grid-cols-2">
            <div>
              <div className="mb-3 text-xs font-medium text-ink-3">Median % error (lower is better)</div>
              <BarList labelWidth="9rem" items={rows.map((x) => ({ key: x.label, label: label(x.label), sub: `${int(x.listings)} test ads`, value: x.medianApe, display: pct(x.medianApe, 1) }))}
                reference={Number(r.metrics.test_metrics[FINAL]["Median APE (%)"])} referenceLabel="all test ads" />
            </div>
            <div>
              <div className="mb-3 text-xs font-medium text-ink-3">Priced within 20% (higher is better)</div>
              <BarList labelWidth="9rem" max={100} items={rows.map((x) => ({ key: x.label, label: label(x.label), sub: `mean error ${pct(x.mape, 1)}`, value: x.within20, display: pct(x.within20, 1) }))} />
            </div>
          </div>
        )}
      </Card>
    </Section>
  );
}

function Range({ r }: { r: Reports }) {
  const iv = r.metrics.interval as Record<string, number>;
  const [seg, setSeg] = useState("segment_age");
  const rows = useSegment(r, seg);
  const target = iv["target coverage (%)"];
  const avail = SEGMENTS.filter((s) => r.tables[s.key]);
  return (
    <Section id="range" title="Can you trust the range?" kicker={<>The fair range should contain the real price {target}% of the time. Two quantile models give a first range; <b>conformal calibration</b> on the validation set then widens it by exactly enough to keep that promise.</>}>
      <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
        <Card className="p-5 sm:p-7">
          <CardTitle title="Coverage on the test set" sub="Share of test ads whose real price fell inside their range." />
          <BarList labelWidth="10rem" max={100} reference={target} referenceLabel={`target: ${target}%`} items={[
            { key: "raw", label: "Quantile models alone", sub: "10th–90th percentile", value: iv["raw quantile coverage on test (%)"], display: pct(iv["raw quantile coverage on test (%)"], 1), muted: true },
            { key: "cal", label: "After calibration", sub: `widened by ${(100 * (Math.exp(iv["conformal margin (log units)"]) - 1)).toFixed(1)}% each side`, value: iv["calibrated coverage on test (%)"], display: pct(iv["calibrated coverage on test (%)"], 1), emphasis: true },
          ]} />
          <p className="mt-6 text-sm leading-relaxed text-ink-2">
            The calibrated range is {pct(iv["median range width (% of price)"], 1)} of the price wide for a typical car: honest, without being so wide it says nothing.
            A car outside its range is what the deal checker calls a great deal or overpriced.
          </p>
        </Card>
        <Card className="p-5 sm:p-7">
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-[1.05rem] font-semibold text-ink">Coverage by group</h3>
            <Select ariaLabel="Group by" value={seg} onChange={setSeg} className="w-52">{avail.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</Select>
          </div>
          {rows && <BarList labelWidth="9rem" max={100} reference={target} referenceLabel={`target ${target}%`}
            items={rows.map((x) => ({ key: x.label, label: seg === "segment_city" ? cityName(x.label) : x.label, sub: `${int(x.listings)} test ads`, value: x.coverage, display: pct(x.coverage, 1) }))} />}
          <p className="mt-4 text-xs leading-relaxed text-ink-3">Calibration is guaranteed on average, not for every group: older and imported cars sit a few points under the target.</p>
        </Card>
      </div>
    </Section>
  );
}

// ------------------------------------------------------------------------------------------- experiments
function Experiments({ r }: { r: Reports }) {
  const abl = r.tables.ablation ? rowsOf(r.tables.ablation) : [];
  const allRow = abl.find((a) => String(a["Feature set"]).startsWith("All"));
  const imp = r.tables.feature_importance ? rowsOf(r.tables.feature_importance) : [];
  const impCol = r.tables.feature_importance?.columns[1] ?? "";
  const cv = r.tables.cross_validation ? rowsOf(r.tables.cross_validation) : [];
  const bp = r.metrics.best_lgb_params as Record<string, number>;
  return (
    <Section id="experiments" title="What we tried" kicker="Settings were chosen on the validation set only; the test set stayed untouched until the end.">
      <div className="grid gap-6 lg:grid-cols-2">
        {abl.length > 0 && (
          <Card className="p-5 sm:p-7">
            <CardTitle title="Ablation: remove one group of facts" sub="The model retrained without each group. The bigger the jump in error, the more that group matters (validation set)." />
            <BarList labelWidth="13rem" reference={allRow ? Number(allRow["Median APE (%)"]) : undefined} referenceLabel="with every feature"
              items={abl.map((a) => ({ key: String(a["Feature set"]), label: String(a["Feature set"]), sub: `${a.features} features`, value: Number(a["Median APE (%)"]), display: pct(Number(a["Median APE (%)"]), 2), emphasis: a === allRow }))} />
          </Card>
        )}
        {imp.length > 0 && (
          <Card className="p-5 sm:p-7">
            <CardTitle title="What drives the price" sub="Average size of each feature's SHAP value on the test set (in log-price units): how far it typically moves an estimate." />
            <BarList labelWidth="9rem" items={imp.map((x) => ({ key: String(x[""]), label: SITE.friendly[String(x[""])] ?? String(x[""]), value: Number(x[impCol]), display: Number(x[impCol]).toFixed(3) }))} />
          </Card>
        )}
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        {r.tables.lightgbm_grid && (
          <Card className="p-5 sm:p-7">
            <CardTitle title="LightGBM settings tried" sub={`Sorted by validation error. Chosen: ${Object.entries(bp).map(([k, v]) => `${k} ${v}`).join(", ")}, ${int(r.metrics.lgb_trees)} trees (early stopping).`} />
            <DataTable table={r.tables.lightgbm_grid} highlight={(row) => row === r.tables.lightgbm_grid.rows[0]}
              columns={["num_leaves", "learning_rate", "min_child_samples", "trees", "Median APE (%)", "MAPE (%)", "Within 20% (%)"]} />
          </Card>
        )}
        <div className="grid gap-6">
          {cv.length > 0 && (
            <Card className="p-5 sm:p-7">
              <CardTitle title="Cross-validation" sub="The final settings on 5 different splits: stable." />
              <BarList labelWidth="4.5rem" max={Math.max(...cv.map((c) => Number(c["MAPE (%)"]))) * 1.15}
                items={cv.map((c) => ({ key: String(c.fold), label: `Fold ${c.fold}`, value: Number(c["MAPE (%)"]), display: pct(Number(c["MAPE (%)"]), 2) }))} />
              <p className="mt-3 text-xs text-ink-3">Mean % error per fold.</p>
            </Card>
          )}
          {r.tables.ridge_grid && (
            <Card className="p-5 sm:p-7">
              <CardTitle title="Ridge regression" sub={`Regularisation strength tried; chosen alpha ${r.metrics.best_ridge_alpha}.`} />
              <DataTable table={r.tables.ridge_grid} columns={["alpha", "Median APE (%)", "MAPE (%)"]} highlight={(row) => row[0] === r.metrics.best_ridge_alpha} />
            </Card>
          )}
        </div>
      </div>
    </Section>
  );
}

// ------------------------------------------------------------------------------------------- drift
function Drift({ r }: { r: Reports }) {
  const t = r.metrics.timeline as Timeline | undefined;
  const limited = useLimitedSnapshots();
  const five = useMemo(() => (r.tables.timeline_five_year_old ? fiveYearOld(r.tables.timeline_five_year_old.rows, r.tables.timeline_five_year_old.columns) : null), [r]);
  if (!t) return null;
  const sizes = t.snapshot_sizes;
  const age = t.model_ageing as Ageing[];
  const find = (model: RegExp, tested: RegExp) => age.find((a) => model.test(a.model) && tested.test(String(a["tested on"])));
  const old = find(/2021 ads$/, /^2021/), oldLater = find(/2021 ads$/, /^2023/), fixed = find(/inflation/, /^2023/);
  const now = find(/2023/, /^2023/), nowLater = find(/2023/, /^2025/);
  const bias21 = t["median_bias_2021_model_on_2023 (%)"] as number | undefined;
  const bias23 = t["median_bias_2023_model_on_2025 (%)"] as number | undefined;
  const infl = t.inflation_factor_2021_to_2023 as number | undefined;
  const ch = (from: number, to: number) => t.price_change.filter((p) => p.from === from && p.to === to);
  const pairs: [number, number][] = [...new Set(t.price_change.map((p) => `${p.from}-${p.to}`))].map((s) => s.split("-").map(Number) as [number, number]);
  const ape = (a?: Ageing) => (a ? Number(a["Median APE (%)"]) : NaN);
  const scope25 = t.price_change.find((p) => p.to === 2025)?.scope;

  return (
    <Section id="drift" title="The market moves; models age" kicker={<>Three PakWheels snapshots: 2021 ({int(sizes["2021"] ?? 0)} ads), 2023 ({int(sizes["2023"] ?? 0)}) and 2025 ({int(sizes["2025"] ?? 0)}{scope25 ? `, ${scope25} only` : ""}). How much did prices change, and how fast does a price model go out of date?</>}>
      <div className="grid gap-6 lg:grid-cols-[1fr_1.15fr]">
        <Card className="p-5 sm:p-7">
          <CardTitle title="How much prices rose" sub="Median change in asking price for the same group of cars, between two snapshots (groups with 5+ ads in both)." />
          <div className="grid gap-5">
            {pairs.map(([a, b]) => (
              <div key={`${a}-${b}`}>
                <div className="mb-2 flex items-baseline justify-between gap-2 text-sm"><b className="text-ink">{a} → {b}</b><span className="text-xs text-ink-3">{ch(a, b)[0]?.scope}</span></div>
                <BarList labelWidth="12rem" max={Math.max(...t.price_change.map((p) => p["median change (%)"])) * 1.1}
                  items={ch(a, b).map((p: PriceChange) => ({ key: p.comparison, label: p.comparison[0].toUpperCase() + p.comparison.slice(1), sub: `${int(p["groups compared"])} groups compared`, value: p["median change (%)"], display: pct(p["median change (%)"], 1, true), emphasis: p.comparison.includes("same age") }))} />
              </div>
            ))}
          </div>
          <p className="mt-5 text-xs leading-relaxed text-ink-3">"Same age" compares like with like (a 5-year-old car in each snapshot), so it is the pure market change. "Same model year" mixes in the fact that the car got two years older.</p>
        </Card>
        <Card className="p-5 sm:p-7">
          <CardTitle title="A 2021 model, two years later" sub="The same LightGBM recipe trained on one snapshot and tested on a later one (typical % error)." />
          {old && oldLater && (
            <BarList labelWidth="14rem" items={[
              { key: "a", label: "2021 model on 2021 ads", sub: "what it was built for", value: ape(old), display: pct(ape(old), 1) },
              { key: "b", label: "2021 model on 2023 ads", sub: bias21 !== undefined ? `prices ${pct(Math.abs(bias21), 0)} too low (median)` : undefined, value: ape(oldLater), display: pct(ape(oldLater), 1), emphasis: true },
              ...(fixed ? [{ key: "c", label: "… times one inflation factor", sub: infl ? `every price × ${infl.toFixed(2)}` : undefined, value: ape(fixed), display: pct(ape(fixed), 1) }] : []),
              ...(now ? [{ key: "d", label: "2023 model on 2023 ads", sub: "the final model", value: ape(now), display: pct(ape(now), 1) }] : []),
              ...(nowLater ? [{ key: "e", label: "2023 model on 2025 ads", sub: bias23 !== undefined ? `${pct(Math.abs(bias23), 0)} too low; ${scope25 ?? "limited scope"}` : undefined, value: ape(nowLater), display: pct(ape(nowLater), 1) }] : []),
            ]} />
          )}
          <Note className="mt-6">
            Error grows about {old && oldLater ? Math.round(ape(oldLater) / ape(old)) : "several"}× in two years, almost all of it because prices rose, not because the market's logic changed.
            One inflation factor fixes much of it, but not all: some models rose more than others. This is why the site uses the {SITE.dataYear} model, and why its prices should be read as {SITE.dataYear} prices.
          </Note>
        </Card>
      </div>
      {five && (
        <div className="mt-6">
          <h3 className="mb-1 text-[1.05rem] font-semibold text-ink">A five-year-old car in each snapshot</h3>
          <p className="mb-4 text-sm text-ink-3">Median asking price of a 4–6 year old car of the most listed models.{limited.length ? ` Hollow dots: ${limited.join(", ")} covers ${scope25 ?? "a narrower scope"} only, so it is shown but not used for the change.` : ""}</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[...five.by.entries()].filter(([, pts]) => pts.length >= 2).map(([model, pts], i) => <SnapshotMini key={model} title={model} points={pts} snapshots={five.snapshots} delay={0.05 * i} limited={limited} />)}
          </div>
        </div>
      )}
    </Section>
  );
}

// ------------------------------------------------------------------------------------------- data
function DataSection({ r }: { r: Reports }) {
  const log = (r.metrics.cleaning_log ?? []) as [string, number][];
  const names = Object.keys(r.tables);
  const [pick, setPick] = useState(names.includes("validation_metrics") ? "validation_metrics" : names[0]);
  const human = (n: string) => n.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
  return (
    <Section id="data" title="Data and every result table" kicker={`From ${int(log[0]?.[1] ?? 0)} raw ads to ${int(SITE.rows.clean)} clean ones; then a 70 / 15 / 15 split into ${int(SITE.rows.train)} training, ${int(SITE.rows.validation)} validation and ${int(SITE.rows.test)} test ads, stratified by price.`}>
      <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
        <Card className="p-5 sm:p-7">
          <CardTitle title="Cleaning, step by step" sub="Ads left after each rule (each rule is logged in the code)." />
          <BarList labelWidth="15rem" max={log[0]?.[1]} items={log.map(([name, n], i) => ({
            key: name, label: name, sub: i ? `−${int(log[i - 1][1] - n)} ads` : "as downloaded", value: n, display: int(n), emphasis: i === log.length - 1,
          }))} />
        </Card>
        <Card className="p-5 sm:p-7">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-[1.05rem] font-semibold text-ink">Result tables</h3>
            <Select ariaLabel="Table" value={pick} onChange={setPick} className="w-64">{names.map((n) => <option key={n} value={n}>{human(n)}</option>)}</Select>
          </div>
          {r.tables[pick] && <DataTable table={r.tables[pick] as Table} caption={human(pick)} />}
          <p className="mt-4 text-xs text-ink-3">The same CSV files as in <code>reports/tables/</code> of the project, exported as they are. “Median error” is the median absolute percentage error, “mean error” the mean.</p>
        </Card>
      </div>
    </Section>
  );
}

export default function LabPage() {
  const { data: r, error } = useJson<Reports>("data:reports");
  useEffect(() => {
    if (r && window.location.hash) setTimeout(() => document.getElementById(window.location.hash.slice(1))?.scrollIntoView(), 80);
  }, [r]);
  return (
    <Container>
      <PageHeader eyebrow="Model lab" title="How good is the model, really?">
        The experiment behind the estimates: five models compared on the same unseen ads, where the errors are, whether the price range
        keeps its promise, and how fast a price model goes out of date.
      </PageHeader>
      <SubNav />
      {error ? <p className="py-10 text-ink-2">Could not load the results: {error.message}</p>
        : !r ? <div className="grid gap-4 py-10"><Skeleton className="h-28" /><Skeleton className="h-96" /></div>
          : (<><Accuracy r={r} /><Errors r={r} /><Range r={r} /><Experiments r={r} /><Drift r={r} /><DataSection r={r} /></>)}
    </Container>
  );
}
