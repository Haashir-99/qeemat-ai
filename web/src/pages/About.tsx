import { ExternalLink } from "lucide-react";
import { Card, CardTitle, Container, FadeIn, PageHeader, Section } from "../components/ui";
import { SITE } from "../lib/data";
import { int } from "../lib/format";
import { Link } from "../lib/router";

const TEAM = [
  { name: "Arifa Hassan", id: "70145488" },
  { name: "Fakhra Hassan", id: "70145629" },
  { name: "Haashir Azhar", id: "70145442" },
];
const INSTRUCTORS = ["Asif Ahsan", "M. Ahsan Shakeel"];
const REFS = [
  "Ke et al. (2017), LightGBM: A Highly Efficient Gradient Boosting Decision Tree, NeurIPS.",
  "Romano, Patterson & Candès (2019), Conformalized Quantile Regression, NeurIPS.",
  "Lundberg & Lee (2017), A Unified Approach to Interpreting Model Predictions (SHAP), NeurIPS.",
  "Lundberg, Erion & Lee (2018), Consistent Individualized Feature Attribution for Tree Ensembles (TreeSHAP).",
];

export default function AboutPage() {
  const datasets = Object.entries(SITE.datasets).sort(([a], [b]) => Number(a) - Number(b));
  const mf = SITE.modelFiles;
  const mb = (mf.point.gzipBytes + mf.low.gzipBytes + mf.high.gzipBytes) / 1e6;
  const trees = mf.point.trees + mf.low.trees + mf.high.trees;
  return (
    <Container>
      <PageHeader eyebrow="About" title="Qeemat AI">
        Qeemat (<span lang="ur" className="font-urdu">قیمت</span>) means price. An AI semester project (Category A: Machine Learning) at The University of Lahore.
      </PageHeader>

      <div className="grid gap-6 lg:grid-cols-3">
        <FadeIn className="lg:col-span-2">
          <Card className="h-full p-6 sm:p-8">
            <CardTitle title="Team" />
            <ul className="grid gap-3 sm:grid-cols-3">
              {TEAM.map((m) => (
                <li key={m.id} className="rounded-2xl border border-line p-4">
                  <div className="flex size-10 items-center justify-center rounded-full bg-brand-soft text-sm font-semibold text-brand">{m.name.split(" ").map((w) => w[0]).join("")}</div>
                  <div className="mt-3 font-semibold text-ink">{m.name}</div>
                  <div className="text-sm text-ink-3 tnum">SAP ID {m.id}</div>
                </li>
              ))}
            </ul>
          </Card>
        </FadeIn>
        <FadeIn delay={0.05}>
          <Card className="h-full p-6 sm:p-8">
            <CardTitle title="Instructors" />
            <ul className="grid gap-2">{INSTRUCTORS.map((n) => <li key={n} className="text-ink-2">{n}</li>)}</ul>
            <div className="mt-6 text-sm text-ink-3">The University of Lahore<br />Artificial Intelligence, 7th semester</div>
          </Card>
        </FadeIn>
      </div>

      <Section title="Data" kicker="All public Kaggle datasets of ads scraped from pakwheels.com. Thanks to their authors.">
        <div className="grid gap-4 md:grid-cols-3">
          {datasets.map(([year, d]) => (
            <Card key={year} className="p-6">
              <div className="text-sm font-semibold text-brand tnum">{year}{Number(year) === SITE.mainYear ? " · trains the model" : " · market timeline"}</div>
              <a href={`https://www.kaggle.com/datasets/${d.kaggle}`} target="_blank" rel="noreferrer" className="mt-2 flex items-start gap-1.5 font-medium text-ink hover:text-brand">
                {d.title} <ExternalLink className="mt-1 size-3.5 shrink-0" />
              </a>
              <div className="mt-1 text-xs break-all text-ink-3">kaggle.com/datasets/{d.kaggle}</div>
            </Card>
          ))}
        </div>
      </Section>

      <Section title="Method" kicker="The full experiment is in the project notebook; the results are in the Model lab.">
        <Card className="p-6 sm:p-8">
          <ol className="grid gap-5 md:grid-cols-2">
            {[
              ["Cleaning", `Duplicates, missing prices, out-of-scope years, prices and engines, and models with fewer than ${SITE.minModelListings} ads are removed; every rule logs how many ads it removed. ${int(SITE.rows.clean)} ads remain.`],
              ["Features", `${SITE.features.length} facts a buyer can read off an ad: ${SITE.features.map((f) => SITE.friendly[f]?.toLowerCase() ?? f).join(", ")}.`],
              ["Split", `70% train, 15% validation (choose settings, calibrate the range), 15% test (used once), stratified by price.`],
              ["Models", "Two baselines, Ridge regression, a random forest and LightGBM, all predicting log(price). LightGBM was tuned on a small grid with early stopping."],
              ["Fair range", `Two quantile LightGBM models (10th and 90th percentile), widened by conformal calibration so ${Math.round(SITE.coverage * 100)}% of real prices fall inside.`],
              ["Explanation", "SHAP values from the model itself: in log-price they add up exactly, so each factor multiplies the price."],
            ].map(([t, d], i) => (
              <li key={t} className="flex gap-4">
                <span className="text-sm font-semibold text-brand tnum">0{i + 1}</span>
                <div><div className="font-semibold text-ink">{t}</div><p className="mt-1 leading-relaxed text-ink-2">{d}</p></div>
              </li>
            ))}
          </ol>
        </Card>
      </Section>

      <Section title="How this website works" kicker="No server, no waiting: the trained model itself is downloaded once and runs in your browser.">
        <div className="grid gap-6 lg:grid-cols-2">
          <Card className="p-6 sm:p-8">
            <div className="prose-q">
              <p>The three LightGBM models ({int(trees)} trees) are exported from Python into compact binary files ({mb.toFixed(1)} MB in total, cached after the first visit). A small TypeScript engine walks the trees exactly as LightGBM does, including categorical splits and missing values, and computes the SHAP explanation with the same TreeSHAP algorithm.</p>
              <p>It runs in a background thread, so typing and dragging stay smooth. Charts, market statistics and test-set results are pre-computed static files.</p>
            </div>
          </Card>
          <Card className="p-6 sm:p-8">
            <div className="prose-q">
              <p><strong>Checked against the original.</strong> An automated test prices thousands of cars, including edge cases (unknown cities and colours, missing or extreme mileage, unseen years, refused models), with both the Python <code>Predictor</code> and this website, and requires them to agree: same decisions and messages, identical tree scores and SHAP values, and prices equal to about one part in 10<sup>15</sup>.</p>
              <p>Every number on the site comes from the project's own files; a retrained model only needs one export command.</p>
            </div>
          </Card>
        </div>
      </Section>

      <Section title="References">
        <ul className="grid gap-2 text-ink-2">{REFS.map((r) => <li key={r}>{r}</li>)}</ul>
        <p className="mt-6 max-w-3xl text-sm leading-relaxed text-ink-3">
          AI assistance: as allowed by the project guidelines, an AI coding assistant (Claude) helped write and debug parts of the code.
          The group reviewed, ran and understood every part. See also <Link href="/responsible" className="link">Responsible AI</Link>.
        </p>
      </Section>
    </Container>
  );
}
