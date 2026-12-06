import { ArrowRight, ArrowUpRight, BadgeCheck, Cpu, Scale, Sparkles } from "lucide-react";
import { motion } from "motion/react";
import { useMemo, useState } from "react";
import { YearStrip } from "../components/CarForm";
import { ModelPicker } from "../components/ModelPicker";
import { LoadingModel } from "../components/PriceCard";
import { RangeBar } from "../components/RangeBar";
import { AnimatedNumber, Container, FadeIn, Segmented, cx } from "../components/ui";
import { fiveYearOld, SnapshotMini } from "../charts/Snapshots";
import { useAnalysis, useEstimate } from "../engine/client";
import { carFor, toCar, toQuery, type CarState } from "../lib/car";
import { MAKES, MODELS, SITE, modelEntry, typicalKm } from "../lib/data";
import { int, lakhParts, pct } from "../lib/format";
import { useDebounced, useLimitedSnapshots, useTimeline } from "../lib/hooks";
import { Link } from "../lib/router";

const ease = [0.22, 1, 0.36, 1] as const;

function QuickEstimate() {
  const [car, setCar] = useState<CarState>(() => carFor(MODELS.find((m) => m.model === "City") ?? MODELS[0]));
  const m = modelEntry(car.make, car.model);
  const input = toCar(car);
  const { data: r } = useEstimate(input, "home");
  const slow = useDebounced(input, 120);
  const { data: a } = useAnalysis(slow, "home");
  const parts = r ? lakhParts(r.price) : null;
  const top = a?.estimate.explanation.factors.slice(0, 3) ?? [];

  return (
    <div className="card relative overflow-hidden p-5 sm:p-6">
      <div className="mb-4 flex items-center justify-between">
        <div className="flex items-center gap-2 text-sm font-medium text-ink"><Sparkles className="size-4 text-gold" /> Try it</div>
        <div className="text-xs text-ink-3">updates as you change it</div>
      </div>
      <div className="grid gap-4">
        <ModelPicker value={m} size="md" onChange={(e) => setCar(carFor(e, car))} />
        {m && <YearStrip makeModel={m.key} value={car.year} onChange={(year) => setCar({ ...car, year, mileage: typicalKm(m, year) })} />}
        {m && m.transmission.length > 1 && (
          <Segmented label="Gearbox" value={car.transmission} onChange={(transmission) => setCar({ ...car, transmission })} className="w-full"
            options={m.transmission.map((t) => ({ value: t, label: t }))} />
        )}
      </div>
      <div className="grain relative mt-5 overflow-hidden rounded-2xl bg-brand-deep p-5 text-white">
        {r && parts ? (
          <>
            <div className="text-xs text-white/55">Estimated asking price · {int(car.mileage ?? 0)} km · {car.city}</div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <AnimatedNumber value={r.price} format={(v) => (parts.unit === "crore" ? (v / 1e7).toFixed(2) : (v / 1e5).toFixed(1))}
                className="text-[2.6rem] leading-none font-semibold tracking-[-0.04em]" />
              <span className="text-lg text-white/75">{parts.unit}</span>
            </div>
            <RangeBar dark low={r.low} price={r.price} high={r.high} />
            {top.length > 0 && (
              <div className="mt-4 flex flex-wrap gap-1.5">
                {top.map((f) => (
                  <span key={f.feature} className="rounded-full bg-white/10 px-2.5 py-1 text-xs text-white/80">
                    {f.factor} <b className={f.log_effect >= 0 ? "text-[#8fe0bd]" : "text-[#f5b38f]"}>{pct(f.effect_pct, 0, true)}</b>
                  </span>
                ))}
              </div>
            )}
          </>
        ) : (
          <LoadingModel dark />
        )}
      </div>
      <Link href={`/estimate?${toQuery(car)}`} className="group mt-4 flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-medium text-brand hover:bg-brand-tint">
        Mileage, engine, city and the full explanation <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
      </Link>
    </div>
  );
}

const TOOLS = [
  { href: "/estimate", icon: Cpu, title: "Price estimator", text: "A fair price, an honest range, and a factor-by-factor explanation of where the number comes from." },
  { href: "/deal", icon: Scale, title: "Deal checker", text: "Found an ad? Enter the asking price to see whether it is a great deal, fair, or overpriced, and what to offer." },
  { href: "/market", icon: BadgeCheck, title: "Market & budget", text: "What each model sells for by year and city, and which cars fit your budget." },
];

export default function Home() {
  const { reports, change } = useTimeline();
  const h = SITE.headline;
  const nModels = MODELS.length;
  const t21 = change?.(2021, SITE.dataYear);
  const t25 = change?.(SITE.dataYear, SITE.dataYear + 2);
  const five = useMemo(() => {
    const t = reports?.tables.timeline_five_year_old;
    return t ? fiveYearOld(t.rows, t.columns) : null;
  }, [reports]);
  const log = (reports?.metrics.cleaning_log ?? []) as [string, number][];
  // snapshots whose comparison in the report is restricted to a narrower scope (e.g. 1300cc, three cities)
  const limitedSnapshots = useLimitedSnapshots();

  const steps = [
    { n: "01", title: "Data", text: `${int(h.rawListings)} PakWheels ads from ${SITE.dataYear}` },
    { n: "02", title: "Cleaning", text: `${log.length ? log.length - 1 : 8} logged rules leave ${int(SITE.rows.clean)} ads` },
    { n: "03", title: "Features", text: `${SITE.features.length} facts a buyer reads off an ad` },
    { n: "04", title: "Models", text: "baselines → Ridge → random forest → LightGBM" },
    { n: "05", title: "Fair range", text: "quantile models + conformal calibration" },
    { n: "06", title: "Explanation", text: "SHAP values: why this price" },
  ];

  return (
    <>
      <Container>
        <section className="grid items-center gap-10 pt-10 pb-14 sm:pt-16 lg:grid-cols-[1.08fr_1fr] lg:gap-14 lg:pt-20 lg:pb-20">
          <div>
            <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease }}
              className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink-2">
              <span className="size-1.5 rounded-full bg-s1" /> Trained on {int(SITE.rows.clean)} PakWheels ads · {SITE.dataYear} market
            </motion.div>
            <motion.h1 initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, delay: 0.05, ease }}
              className="mt-6 text-[2.75rem] leading-[1.02] font-semibold tracking-[-0.045em] text-ink sm:text-6xl lg:text-[4.35rem]">
              What is this used car <span className="text-brand">really</span> worth?
            </motion.h1>
            <motion.p initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, delay: 0.12, ease }}
              className="mt-6 max-w-xl text-lg leading-relaxed text-ink-2">
              Qeemat <span className="font-urdu text-[1.05em] text-ink-3" lang="ur">قیمت</span> gives a fair price in lakh, an honest
              range instead of false precision, and the reasons behind every number. The model runs in your browser, so it answers instantly.
            </motion.p>
            <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, delay: 0.2, ease }}
              className="mt-8 flex flex-wrap gap-3">
              <Link href="/estimate" className="inline-flex h-12 items-center gap-2 rounded-full bg-ink px-6 font-medium text-paper transition hover:scale-[1.03] active:scale-[0.98]">
                Price a car <ArrowRight className="size-4" />
              </Link>
              <Link href="/deal" className="inline-flex h-12 items-center gap-2 rounded-full border border-line-strong bg-surface px-6 font-medium text-ink transition hover:border-ink">
                Check a deal
              </Link>
            </motion.div>
            <motion.ul initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.8, delay: 0.35 }}
              className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm text-ink-3">
              <li>{nModels} models · {MAKES.length} makes</li>
              <li>No sign-up, nothing sent anywhere</li>
              <li>Every estimate explained</li>
            </motion.ul>
          </div>
          <motion.div initial={{ opacity: 0, y: 24, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.9, delay: 0.15, ease }}>
            <QuickEstimate />
          </motion.div>
        </section>

        <section className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4" aria-label="Key numbers">
          {[
            { v: int(SITE.rows.clean), l: "real ads used", n: `cleaned from ${int(h.rawListings)} raw listings` },
            { v: `${h.medianApe.toFixed(1)}%`, l: "typical error", n: `median, on ${int(SITE.rows.test)} unseen ads (rule of thumb: ${h.baselineMedianApe.toFixed(1)}%)` },
            { v: `${h.within20.toFixed(0)}%`, l: "within 20% of the real price", n: "on the same unseen test ads" },
            { v: `${h.coverage.toFixed(1)}%`, l: "inside the fair range", n: `we promise ${Math.round(SITE.coverage * 100)}%; calibrated on held-out ads` },
          ].map((s, i) => (
            <FadeIn key={s.l} delay={0.05 * i} className="card p-5">
              <div className="text-[1.9rem] leading-none font-semibold tracking-[-0.035em] text-ink sm:text-[2.2rem]">{s.v}</div>
              <div className="mt-2 text-sm font-medium text-ink-2">{s.l}</div>
              <div className="mt-1 text-xs leading-snug text-ink-3">{s.n}</div>
            </FadeIn>
          ))}
        </section>

        <section className="py-20">
          <FadeIn><h2 className="max-w-2xl text-3xl font-semibold tracking-[-0.03em] text-ink sm:text-4xl">Three tools, one model.</h2></FadeIn>
          <div className="mt-8 grid gap-4 md:grid-cols-3">
            {TOOLS.map((t, i) => (
              <FadeIn key={t.href} delay={0.06 * i}>
                <Link href={t.href} className="card group flex h-full flex-col p-6 transition-all duration-300 hover:-translate-y-1 hover:shadow-[var(--shadow-pop)]">
                  <span className="flex size-11 items-center justify-center rounded-2xl bg-brand-soft text-brand transition-transform duration-500 group-hover:rotate-[-6deg]"><t.icon className="size-5" /></span>
                  <h3 className="mt-5 text-lg font-semibold tracking-[-0.015em] text-ink">{t.title}</h3>
                  <p className="mt-2 flex-1 leading-relaxed text-ink-2">{t.text}</p>
                  <span className="mt-5 inline-flex items-center gap-1 text-sm font-medium text-brand">Open <ArrowUpRight className="size-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" /></span>
                </Link>
              </FadeIn>
            ))}
          </div>
        </section>
      </Container>

      {t21 && five && (
        <section className="border-y border-line bg-surface py-20">
          <Container>
            <div className="grid gap-10 lg:grid-cols-[0.9fr_1.1fr] lg:items-center">
              <FadeIn>
                <div className="eyebrow mb-3">Market timeline</div>
                <h2 className="text-3xl font-semibold tracking-[-0.03em] text-ink sm:text-4xl">
                  Prices don't stand still: <span className="text-brand">{pct(t21["median change (%)"], 0, true)}</span> in two years.
                </h2>
                <p className="mt-5 leading-relaxed text-ink-2">
                  The same models at the same age were listed a median {pct(t21["median change (%)"], 0)} higher in {t21.to} than in {t21.from}
                  {t25 ? <>, and another {pct(t25["median change (%)"], 0)} by {t25.to} ({t25.scope})</> : null}. A price model goes out of date
                  quickly, which is why this one is trained on the {SITE.dataYear} market, and why we measured how fast it ages.
                </p>
                <Link href="/lab#drift" className="mt-6 inline-flex items-center gap-1.5 font-medium text-brand hover:underline">
                  See how a 2021 model fails on {SITE.dataYear} prices <ArrowRight className="size-4" />
                </Link>
              </FadeIn>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {[...five.by.entries()].filter(([, p]) => p.length >= 2).slice(0, 4).map(([model, pts], i) => (
                  <FadeIn key={model} delay={0.05 * i}><SnapshotMini title={model} points={pts} snapshots={five.snapshots} delay={0.1 * i} limited={limitedSnapshots} /></FadeIn>
                ))}
                {limitedSnapshots.length > 0 && t25 && (
                  <p className="text-xs text-ink-3 sm:col-span-2">Median asking price of a 5-year-old car (4–6 years). Hollow dots: the {limitedSnapshots.join(", ")} snapshot only covers {t25.scope}, so it is shown but not compared.</p>
                )}
              </div>
            </div>
          </Container>
        </section>
      )}

      <Container>
        <section className="py-20">
          <FadeIn>
            <div className="eyebrow mb-3">How it works</div>
            <h2 className="max-w-2xl text-3xl font-semibold tracking-[-0.03em] text-ink sm:text-4xl">From raw ads to an explained price.</h2>
          </FadeIn>
          <ol className="mt-10 grid gap-px overflow-hidden rounded-[var(--radius-card)] border border-line bg-line sm:grid-cols-2 lg:grid-cols-3">
            {steps.map((s, i) => (
              <FadeIn key={s.n} delay={0.04 * i} className="h-full">
                <li className="h-full bg-paper p-6">
                  <div className="text-sm font-semibold text-brand tnum">{s.n}</div>
                  <div className="mt-3 text-lg font-semibold tracking-[-0.015em] text-ink">{s.title}</div>
                  <div className="mt-1.5 leading-relaxed text-ink-2">{s.text}</div>
                </li>
              </FadeIn>
            ))}
          </ol>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/lab" className={cx("inline-flex h-11 items-center gap-2 rounded-full border border-line-strong bg-surface px-5 text-sm font-medium text-ink hover:border-ink")}>
              Results and experiments <ArrowRight className="size-4" />
            </Link>
            <Link href="/responsible" className="inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-medium text-ink-2 hover:text-ink">
              What it can't do
            </Link>
          </div>
        </section>
      </Container>
    </>
  );
}
