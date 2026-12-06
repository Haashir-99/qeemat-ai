import { ArrowRight } from "lucide-react";
import { Container } from "../components/ui";
import { Link } from "../lib/router";

export default function NotFoundPage() {
  return (
    <Container className="py-24 text-center sm:py-32">
      <div className="text-sm font-semibold text-brand tnum">404</div>
      <h1 className="mt-3 text-4xl font-semibold tracking-[-0.03em] text-ink">This page has no price tag.</h1>
      <p className="mx-auto mt-4 max-w-md text-ink-2">The page you were looking for doesn't exist. The estimator does, though.</p>
      <div className="mt-8 flex justify-center gap-3">
        <Link href="/estimate" className="inline-flex h-11 items-center gap-2 rounded-full bg-ink px-5 font-medium text-paper">Price a car <ArrowRight className="size-4" /></Link>
        <Link href="/" className="inline-flex h-11 items-center rounded-full border border-line-strong px-5 font-medium text-ink">Home</Link>
      </div>
    </Container>
  );
}
