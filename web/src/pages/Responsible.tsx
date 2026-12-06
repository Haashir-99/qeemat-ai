import { CalendarClock, EyeOff, Gauge, Handshake, Layers, MapPinned, ShieldAlert, Tag } from "lucide-react";
import { useMemo } from "react";
import { BarList } from "../charts/Bars";
import { rowsOf } from "../components/DataTable";
import { Card, CardTitle, Container, FadeIn, PageHeader, Section, Skeleton } from "../components/ui";
import { MODELS, SITE, useJson, type Reports } from "../lib/data";
import { int, pct } from "../lib/format";
import { useTimeline } from "../lib/hooks";
import { Link } from "../lib/router";

export default function ResponsiblePage() {
  const { data: r } = useJson<Reports>("data:reports");
  const { change, timeline } = useTimeline();
  const t23 = change?.(2021, SITE.dataYear);
  const t25 = change?.(SITE.dataYear, SITE.dataYear + 2);
  const bias25 = timeline?.["median_bias_2023_model_on_2025 (%)"] as number | undefined;
  const seg = (k: string) => (r?.tables[k] ? rowsOf(r.tables[k]) : []);
  const price = seg("segment_price"), age = seg("segment_age"), asm = seg("segment_assembly");
  const range = (rows: Record<string, unknown>[]) => {
    const v = rows.map((x) => Number(x["Median APE (%)"]));
    return v.length ? [Math.min(...v), Math.max(...v)] : null;
  };
  const pr = range(price), ar = range(age);
  const oldest = age[age.length - 1], imported = asm.find((a) => a.assembly === "Imported"), local = asm.find((a) => a.assembly === "Local");
  const rare = useMemo(() => MODELS.filter((m) => m.listings < 100).length, []);

  const points = [
    {
      icon: CalendarClock, title: `${SITE.dataYear} prices, not today's`,
      body: <>The ads were collected in {SITE.dataYear}, so every rupee amount is a {SITE.dataYear} snapshot. Prices keep moving:
        {t23 ? <> the same models at the same age rose a median {pct(t23["median change (%)"], 0)} from {t23.from} to {t23.to}</> : null}
        {t25 ? <> and another {pct(t25["median change (%)"], 0)} by {t25.to} ({t25.scope})</> : null}.
        {bias25 !== undefined ? <> Tested on {SITE.dataYear + 2} ads, this model prices cars a median {pct(Math.abs(bias25), 0)} too low.</> : null} What carries over is the shape: how age, mileage and model move a price.</>,
    },
    { icon: Tag, title: "Asking price, not selling price", body: <>The data holds what sellers asked, not what buyers finally paid after bargaining. Real deals usually close a little lower.</> },
    {
      icon: Gauge, title: "Not equally good for every car",
      body: <>The typical error is {pr ? `${pct(pr[0], 1)} to ${pct(pr[1], 1)}` : "different"} across price bands{ar ? ` and ${pct(ar[0], 1)} to ${pct(ar[1], 1)} across ages` : ""}.
        {oldest ? <> Cars of {String(oldest["age band"])} are hardest ({pct(Number(oldest["Median APE (%)"]), 1)}): condition matters more than the ad can show.</> : null}
        {imported && local ? <> Imported cars ({pct(Number(imported["Median APE (%)"]), 1)}) are harder than local ones ({pct(Number(local["Median APE (%)"]), 1)}).</> : null}</>,
    },
    { icon: Layers, title: `Only ${MODELS.length} models`, body: <>A model needs at least {SITE.minModelListings} ads to be learned; rarer cars are refused rather than guessed. {rare} covered models still have fewer than 100 ads, so their estimates rest on less evidence, and the site says so with a warning when a year was never seen.</> },
    { icon: ShieldAlert, title: "It cannot see the car", body: <>Accident history, repaint, engine condition and documents never reach the model. Two cars with the same facts get the same estimate. That is exactly why the site shows a range, and why a "great deal" comes with a reminder to inspect the car.</> },
    { icon: Handshake, title: "Misuse", body: <>A dealer could quote a low estimate to pressure a seller. The site always shows the range next to the number, explains every estimate, and states the error openly, so either side can check the other.</> },
    { icon: MapPinned, title: "Fairness across places", body: <>Cities with few ads are grouped as Other, and their errors are a little higher. The Model lab breaks error and range coverage down by city so this stays visible.</> },
    { icon: EyeOff, title: "Privacy", body: <>No names, phone numbers or ad texts are used or shown, and nothing you type leaves your browser: the model runs locally and the site has no server that could store it.</> },
  ];

  return (
    <Container>
      <PageHeader eyebrow="Responsible AI" title="What this model can and can't do.">
        A price estimate is useful only if you know how far to trust it. These are the limits we measured, not just the ones we can imagine.
      </PageHeader>
      <div className="grid gap-4 md:grid-cols-2">
        {points.map((p, i) => (
          <FadeIn key={p.title} delay={0.03 * i}>
            <Card className="h-full p-6">
              <div className="flex items-start gap-4">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand"><p.icon className="size-5" /></span>
                <div>
                  <h2 className="text-[1.05rem] font-semibold tracking-[-0.01em] text-ink">{p.title}</h2>
                  <p className="mt-1.5 leading-relaxed text-ink-2">{p.body}</p>
                </div>
              </div>
            </Card>
          </FadeIn>
        ))}
      </div>
      <Section title="Where the errors are" kicker={`Measured on ${int(SITE.rows.test)} test ads the model never saw.`}>
        {!r ? <Skeleton className="h-64" /> : (
          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="p-5 sm:p-7">
              <CardTitle title="By age of the car" sub="Median % error" />
              <BarList labelWidth="7rem" items={age.map((a) => ({ key: String(a["age band"]), label: String(a["age band"]), sub: `${int(Number(a.listings))} test ads`, value: Number(a["Median APE (%)"]), display: pct(Number(a["Median APE (%)"]), 1) }))} />
            </Card>
            <Card className="p-5 sm:p-7">
              <CardTitle title="By price band" sub="Median % error" />
              <BarList labelWidth="7rem" items={price.map((a) => ({ key: String(a["price band"]), label: String(a["price band"]), sub: `${int(Number(a.listings))} test ads`, value: Number(a["Median APE (%)"]), display: pct(Number(a["Median APE (%)"]), 1) }))} />
            </Card>
          </div>
        )}
        <p className="mt-6 text-sm text-ink-3">More breakdowns (city, make, gearbox) and the range coverage per group are in the <Link href="/lab#errors" className="link">Model lab</Link>.</p>
      </Section>
    </Container>
  );
}
