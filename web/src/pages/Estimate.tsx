import { ArrowRight, Check, Link2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { CarForm } from "../components/CarForm";
import { PriceCard } from "../components/PriceCard";
import { Card, CardTitle, Container, Note, PageHeader, Skeleton } from "../components/ui";
import { DepreciationChart, yearlyDrop } from "../charts/Depreciation";
import { SimilarAds } from "../charts/SimilarAds";
import { Waterfall } from "../charts/Waterfall";
import { useAnalysis, useEstimate } from "../engine/client";
import { describeCar, toCar, toQuery } from "../lib/car";
import { SITE } from "../lib/data";
import { lakh, pct } from "../lib/format";
import { useTimeline, useUrlCar } from "../lib/hooks";
import { Link } from "../lib/router";

export default function EstimatePage() {
  const [car, setCar] = useUrlCar();
  const input = toCar(car);
  const quick = useEstimate(input);
  const full = useAnalysis(input);
  const r = quick.data;
  const a = full.data;
  const error = quick.error ?? full.error;
  const { change } = useTimeline();
  const later = change?.(SITE.dataYear, SITE.dataYear + 2);
  const [copied, setCopied] = useState(false);
  const results = useRef<HTMLDivElement>(null);
  const [pillVisible, setPillVisible] = useState(false);

  useEffect(() => {
    const el = results.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setPillVisible(!e.isIntersecting && e.boundingClientRect.top > 0), { threshold: 0 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch { /* clipboard blocked: nothing to do */ }
  };

  const drop = a ? yearlyDrop(a.depreciation) : null;

  return (
    <Container>
      <PageHeader eyebrow="Price estimator" title="What is this car worth?">
        Describe the car. The estimate, its fair range and the reasons behind it update as you type, computed by the
        model right here in your browser.
      </PageHeader>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,25rem)_minmax(0,1fr)] lg:gap-8">
        <div className="min-w-0 lg:sticky lg:top-24">
          <Card className="p-5 sm:p-6"><CarForm car={car} onChange={setCar} /></Card>
        </div>

        <div ref={results} className="grid min-w-0 grid-cols-1 gap-6">
          <PriceCard result={r} error={error} busy={quick.busy} />
          {r && !error && (
            <div className="-mt-2 flex flex-wrap gap-2">
              <Link href={`/deal?${toQuery(car)}`} className="inline-flex h-10 items-center gap-2 rounded-full bg-ink px-4 text-sm font-medium text-paper transition hover:scale-[1.02] active:scale-[0.98]">
                Check an asking price <ArrowRight className="size-4" />
              </Link>
              <button type="button" onClick={copy} className="inline-flex h-10 items-center gap-2 rounded-full border border-line bg-surface px-4 text-sm font-medium text-ink-2 transition hover:border-line-strong hover:text-ink">
                {copied ? <Check className="size-4 text-brand" /> : <Link2 className="size-4" />}{copied ? "Link copied" : "Copy link to this estimate"}
              </button>
            </div>
          )}

          {!error && (
            <>
              <Card className="p-5 sm:p-7">
                <CardTitle title="Why this price"
                  sub="Each bar is one fact about the car, starting from the typical ad in the data. The steps multiply, so together they land exactly on the estimate (SHAP values from the model itself)." />
                {a ? <Waterfall base={a.estimate.explanation.base_price} factors={a.estimate.explanation.factors} price={a.estimate.price} car={car} />
                  : <div className="grid gap-3">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-9" />)}</div>}
              </Card>

              <Card className="p-5 sm:p-7">
                <CardTitle title="Value by model year"
                  sub={`The same ${car.make} ${car.model} from other model years, each with the typical mileage for its age.${drop !== null && drop > 0 ? ` It loses about ${pct(drop, 1)} of its value per year of age.` : ""}`} />
                {a ? <DepreciationChart rows={a.depreciation} year={car.year} price={a.estimate.price} /> : <Skeleton className="h-64" />}
              </Card>

              <Card className="p-5 sm:p-7">
                <CardTitle title="Real ads for similar cars" sub={`PakWheels ads for a ${car.make} ${car.model} near ${car.year}, from the ${SITE.dataYear} data.`} />
                {r ? <SimilarAds car={car} price={r.price} low={r.low} high={r.high} /> : <Skeleton className="h-72" />}
              </Card>

              {later && (
                <Note>
                  These are {SITE.dataYear} asking prices. The market kept moving: in the {later.to} snapshot, the same models at the
                  same age were listed a median <b>{pct(later["median change (%)"], 0, true)}</b> higher ({later.scope}).{" "}
                  <Link href="/lab#drift" className="link">How prices moved</Link>
                </Note>
              )}
            </>
          )}
        </div>
      </div>

      <AnimatePresence>
        {pillVisible && r && !error && (
          <motion.button type="button" initial={{ y: 80, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 80, opacity: 0 }}
            transition={{ type: "spring", stiffness: 380, damping: 32 }}
            onClick={() => results.current?.scrollIntoView({ behavior: "smooth", block: "start" })}
            className="fixed inset-x-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-30 flex items-center justify-between rounded-2xl bg-brand-deep px-5 py-3.5 text-white shadow-[var(--shadow-pop)] lg:hidden">
            <span className="text-left">
              <span className="block text-xs text-white/60">{describeCar(car)}</span>
              <span className="text-lg font-semibold tracking-tight">{lakh(r.price)}</span>
            </span>
            <span className="flex items-center gap-1 text-sm text-white/80">See why <ArrowRight className="size-4" /></span>
          </motion.button>
        )}
      </AnimatePresence>
    </Container>
  );
}
