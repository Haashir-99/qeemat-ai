import { BadgeCheck, Scale, TrendingDown, TrendingUp } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { CarForm } from "../components/CarForm";
import { LoadingModel } from "../components/PriceCard";
import { RangeBar } from "../components/RangeBar";
import { Card, CardTitle, Container, Note, PageHeader, Skeleton, cx } from "../components/ui";
import { DealScatter } from "../charts/DealScatter";
import { useEstimate } from "../engine/client";
import { Predictor, type DealLabel } from "../engine/predictor";
import { toCar } from "../lib/car";
import { SITE, testRows, useJson, type TestSet } from "../lib/data";
import { cityName, int, km, lakh, parsePrice, pct, rupees } from "../lib/format";
import { useUrlCar } from "../lib/hooks";

const TONE: Record<DealLabel, { icon: typeof Scale; bg: string; ink: string; bar: "good" | "bad" | "neutral" }> = {
  "Great deal": { icon: TrendingDown, bg: "bg-good-soft", ink: "text-good-ink", bar: "good" },
  "Fair price": { icon: Scale, bg: "bg-sunk", ink: "text-ink", bar: "neutral" },
  Overpriced: { icon: TrendingUp, bg: "bg-bad-soft", ink: "text-bad-ink", bar: "bad" },
};

function AskingInput({ initial, onChange }: { initial: number | null; onChange: (v: number | null) => void }) {
  const [text, setText] = useState(initial ? `${+(initial / 1e5).toFixed(2)} lakh` : "");
  const parsed = parsePrice(text);
  useEffect(() => onChange(parsed && parsed >= 50_000 ? parsed : null), [text]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div>
      <label htmlFor="ask" className="mb-2 block text-[0.8rem] font-medium text-ink-2">Asking price in the ad</label>
      <div className="relative">
        <input id="ask" value={text} onChange={(e) => setText(e.target.value)} inputMode="decimal" autoComplete="off"
          placeholder="e.g. 42.5 lakh or 1.2 crore"
          className="h-14 w-full rounded-2xl border border-line bg-surface pr-16 pl-4 text-xl font-semibold tracking-tight text-ink outline-none transition placeholder:text-base placeholder:font-normal placeholder:text-ink-3 hover:border-line-strong focus-visible:border-brand focus-visible:ring-3 focus-visible:ring-brand/15" />
        <span className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 text-sm text-ink-3">{/crore|cr/i.test(text) ? "" : /\d$/.test(text.trim()) && Number(text.replace(/,/g, "")) < 1000 ? "lakh" : ""}</span>
      </div>
      <div className="mt-1.5 h-4 text-xs text-ink-3 tnum">
        {text && (parsed ? <>= {lakh(parsed)} · {rupees(parsed)}</> : "Write it like 42.5 lakh, 1.2 crore or 4250000")}
      </div>
    </div>
  );
}

export default function DealPage() {
  const [initialAsk] = useState(() => {
    const v = Number(new URLSearchParams(window.location.search).get("ask"));
    return Number.isFinite(v) && v > 0 ? v : null;
  });
  const [ask, setAsk] = useState<number | null>(initialAsk);
  const [car, setCar] = useUrlCar({ ask: ask ? Math.round(ask) : undefined });
  const { data: r, error } = useEstimate(toCar(car), "deal");
  const test = useJson<TestSet>("data:test").data;
  const rows = useMemo(() => (test ? testRows(test).filter((t) => t.make === car.make && t.model === car.model) : null), [test, car.make, car.model]);
  const deal = r && ask && r.hasRange ? Predictor.deal(ask, r) : null;
  const tone = deal ? TONE[deal.label] : null;

  const counts = useMemo(() => {
    const c: Record<DealLabel, number> = { "Great deal": 0, "Fair price": 0, Overpriced: 0 };
    rows?.forEach((t) => c[t.deal]++);
    return c;
  }, [rows]);
  const bargains = useMemo(() => (rows ?? []).filter((t) => t.deal === "Great deal").sort((a, b) => a.price / a.predicted - b.price / b.predicted).slice(0, 5), [rows]);

  return (
    <Container>
      <PageHeader eyebrow="Deal checker" title="Is this ad a good deal?">
        Enter the car and the asking price from the ad. The model compares it with the fair range for that exact car.
      </PageHeader>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,25rem)_minmax(0,1fr)] lg:gap-8">
        <div className="min-w-0 lg:sticky lg:top-24">
          <Card className="p-5 sm:p-6">
            <AskingInput initial={initialAsk} onChange={setAsk} />
            <div className="my-6 border-t border-line" />
            <CarForm car={car} onChange={setCar} />
          </Card>
        </div>

        <div className="grid min-w-0 grid-cols-1 gap-6">
          {error ? (
            <Card className="p-6"><p className="font-medium text-ink">This car can't be priced</p><p className="mt-1 text-ink-2">{error.message}</p></Card>
          ) : !r ? (
            <Card className="p-6"><LoadingModel /></Card>
          ) : (
            <Card className="overflow-hidden">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div key={deal?.label ?? "none"} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}
                  className={cx("px-6 pt-6 pb-5 sm:px-8 sm:pt-8", tone?.bg ?? "bg-surface")}>
                  {deal && tone ? (
                    <>
                      <div className={cx("flex items-center gap-2.5", tone.ink)}>
                        <tone.icon className="size-6" aria-hidden />
                        <h2 className="text-[1.9rem] font-semibold tracking-[-0.03em]">{deal.label}</h2>
                      </div>
                      <p className="mt-2 max-w-2xl leading-relaxed text-ink-2">
                        Asking <b className="text-ink">{lakh(ask!)}</b> is <b className="text-ink">{pct(Math.abs(deal.diff_pct), 1)} {deal.diff_pct >= 0 ? "above" : "below"}</b> our
                        estimate of {lakh(r.price)} for this {car.year} {car.model}
                        {deal.label === "Fair price" ? ", inside the range where similar cars are usually listed." : deal.label === "Overpriced" ? ", above the fair range." : ", below the fair range."}
                      </p>
                    </>
                  ) : (
                    <>
                      <h2 className="text-[1.9rem] font-semibold tracking-[-0.03em] text-ink">{lakh(r.price)}</h2>
                      <p className="mt-1 text-ink-2">is our estimate for this car. Enter the ad's asking price to get a verdict.</p>
                    </>
                  )}
                </motion.div>
              </AnimatePresence>
              <div className="px-6 pb-7 sm:px-8">
                <RangeBar low={r.low} price={r.price} high={r.high} asking={ask} askingTone={tone?.bar} />
                {deal && (
                  <div className="mt-7 grid gap-3 sm:grid-cols-3">
                    {[
                      { l: "Opening offer", v: r.low, n: "the low end of the fair range" },
                      { l: "Fair price", v: r.price, n: "the model's estimate" },
                      { l: "Walk away above", v: r.high, n: "the top of the fair range" },
                    ].map((x) => (
                      <div key={x.l} className="rounded-2xl border border-line p-4">
                        <div className="text-xs font-medium text-ink-3">{x.l}</div>
                        <div className="mt-1 text-xl font-semibold tracking-tight text-ink">{lakh(x.v)}</div>
                        <div className="mt-0.5 text-xs text-ink-3">{x.n}</div>
                      </div>
                    ))}
                  </div>
                )}
                {deal?.label === "Great deal" && (
                  <Note tone="warn" className="mt-5">Very cheap can also mean a hidden problem. Check the accident history, repainted panels, the papers and whether the mileage is genuine before you pay.</Note>
                )}
                {r.warnings.map((w) => <Note key={w} tone="warn" className="mt-3">{w}</Note>)}
              </div>
            </Card>
          )}

          <Card className="p-5 sm:p-7">
            <CardTitle title={`How sellers price the ${car.make} ${car.model}`}
              sub={`Every ${car.model} ad in the held-out test set (ads the model never trained on), rated the same way as yours. This is an honest check: the model saw none of these prices.`} />
            {!rows ? <Skeleton className="h-72" /> : rows.length < 5 ? (
              <p className="text-sm text-ink-3">Only {rows.length} test ads for this model: too few to show a pattern.</p>
            ) : (
              <>
                <div className="mb-5 grid grid-cols-3 gap-2 sm:gap-3">
                  {(Object.keys(counts) as DealLabel[]).map((k) => {
                    const T = TONE[k];
                    return (
                      <div key={k} className={cx("rounded-2xl p-3.5 sm:p-4", T.bg)}>
                        <div className={cx("flex items-center gap-1.5 text-xs font-medium sm:text-sm", T.ink)}><T.icon className="size-3.5 sm:size-4" />{k}</div>
                        <div className="mt-1 text-2xl font-semibold tracking-tight text-ink">{pct((100 * counts[k]) / rows.length, 0)}</div>
                        <div className="text-xs text-ink-3">{int(counts[k])} of {int(rows.length)} ads</div>
                      </div>
                    );
                  })}
                </div>
                <DealScatter rows={rows} highlight={ask ? { year: car.year, price: ask } : undefined} />
                {bargains.length > 0 && (
                  <div className="mt-7">
                    <div className="mb-2 flex items-center gap-1.5 text-[0.8rem] font-medium text-ink-2"><BadgeCheck className="size-4 text-good" /> Biggest bargains among them</div>
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[28rem] text-sm tnum">
                        <thead><tr className="border-b border-line text-left text-xs text-ink-3">
                          <th className="py-2 pr-3 font-medium">Year</th><th className="py-2 pr-3 font-medium">Mileage</th><th className="py-2 pr-3 font-medium">City</th>
                          <th className="py-2 pr-3 text-right font-medium">Asking</th><th className="py-2 pr-3 text-right font-medium">Estimate</th><th className="py-2 text-right font-medium">Below by</th>
                        </tr></thead>
                        <tbody>{bargains.map((b, i) => (
                          <tr key={i} className="border-b border-line/60 last:border-0">
                            <td className="py-2 pr-3 text-ink">{b.year}</td><td className="py-2 pr-3 text-ink-2">{km(b.mileage)}</td>
                            <td className="py-2 pr-3 text-ink-2">{cityName(b.city)}</td><td className="py-2 pr-3 text-right font-medium text-ink">{lakh(b.price)}</td>
                            <td className="py-2 pr-3 text-right text-ink-2">{lakh(b.predicted)}</td>
                            <td className="py-2 text-right font-medium text-good-ink">{pct(100 * (1 - b.price / b.predicted), 0)}</td>
                          </tr>
                        ))}</tbody>
                      </table>
                    </div>
                  </div>
                )}
              </>
            )}
          </Card>
          <p className="text-xs leading-relaxed text-ink-3">
            A verdict compares the asking price with the {Math.round(SITE.coverage * 100)}% fair range: below it is a great deal, above it is overpriced.
            Across all {int(SITE.rows.test)} test ads, about {Math.round(100 - SITE.headline.coverage)}% land outside their range, as designed.
          </p>
        </div>
      </div>
    </Container>
  );
}
