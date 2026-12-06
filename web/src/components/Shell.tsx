import { AnimatePresence, motion } from "motion/react";
import { Menu, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { useEngineStatus } from "../engine/client";
import { SITE } from "../lib/data";
import { Link, useRouter } from "../lib/router";
import { Container, cx } from "./ui";

export const NAV = [
  { href: "/estimate", label: "Estimate" },
  { href: "/deal", label: "Deal check" },
  { href: "/market", label: "Market" },
  { href: "/lab", label: "Model lab" },
  { href: "/responsible", label: "Responsible AI" },
  { href: "/about", label: "About" },
];

export function Logo({ className }: { className?: string }) {
  return (
    <Link href="/" className={cx("group flex items-center gap-2.5", className)} aria-label="Qeemat AI home">
      <svg viewBox="0 0 64 64" className="size-8 transition-transform duration-500 group-hover:rotate-[-8deg]" aria-hidden>
        <rect width="64" height="64" rx="16" fill="var(--color-brand)" />
        <path d="M32 14a18 18 0 1 0 10.6 32.6l5.7 5.7 4.2-4.2-5.7-5.7A18 18 0 0 0 32 14Zm0 6a12 12 0 1 1 0 24 12 12 0 0 1 0-24Z" fill="var(--color-paper)" />
        <circle cx="32" cy="32" r="4" fill="var(--color-gold)" />
      </svg>
      <span className="flex items-baseline gap-1.5">
        <span className="text-[1.05rem] font-semibold tracking-[-0.02em] text-ink">Qeemat</span>
        <span className="text-[0.7rem] font-semibold tracking-wider text-brand">AI</span>
      </span>
    </Link>
  );
}

function EngineBadge() {
  const s = useEngineStatus();
  const pct = s.total ? Math.min(100, (100 * s.loaded) / s.total) : 0;
  const label =
    s.stage === "ready" ? "Model ready in your browser"
      : s.stage === "error" ? "Model failed to load"
        : s.stage === "idle" ? "Model loads on first use"
          : `Loading model ${Math.round(pct)}%`;
  return (
    <div className="hidden items-center gap-2 rounded-full border border-line bg-surface/70 py-1 pr-3 pl-2 text-xs text-ink-3 xl:flex" title={label} role="status">
      <span className="relative flex size-4 items-center justify-center">
        {s.stage === "ready" ? (
          <span className="size-2 rounded-full bg-s1" />
        ) : s.stage === "error" ? (
          <span className="size-2 rounded-full bg-bad" />
        ) : (
          <svg viewBox="0 0 20 20" className="size-4 -rotate-90">
            <circle cx="10" cy="10" r="7" fill="none" stroke="var(--color-line)" strokeWidth="2.5" />
            <circle cx="10" cy="10" r="7" fill="none" stroke="var(--color-s1)" strokeWidth="2.5" strokeLinecap="round"
              strokeDasharray={`${(pct / 100) * 44} 44`} className="transition-[stroke-dasharray] duration-300" />
          </svg>
        )}
      </span>
      {label}
    </div>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const { path } = useRouter();
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);

  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2">Skip to content</a>
      <header className={cx(
        "sticky top-0 z-40 border-b transition-[background-color,border-color,box-shadow] duration-300",
        scrolled || open ? "border-line bg-paper/85 backdrop-blur-xl backdrop-saturate-150" : "border-transparent bg-paper",
      )}>
        <Container className="flex h-16 items-center justify-between gap-4">
          <Logo />
          <nav className="hidden items-center gap-1 lg:flex" aria-label="Main">
            {NAV.map((n) => {
              const on = path === n.href;
              return (
                <Link key={n.href} href={n.href} aria-current={on ? "page" : undefined}
                  className={cx("relative rounded-full px-3.5 py-2 text-sm font-medium transition-colors", on ? "text-ink" : "text-ink-3 hover:text-ink")}>
                  {on && <motion.span layoutId="nav-pill" className="absolute inset-0 -z-10 rounded-full bg-sunk" transition={{ type: "spring", stiffness: 420, damping: 36 }} />}
                  {n.label}
                </Link>
              );
            })}
          </nav>
          <div className="flex items-center gap-3">
            <EngineBadge />
            <Link href="/estimate" className="hidden h-10 items-center rounded-full bg-ink px-4 text-sm font-medium text-paper transition-transform hover:scale-[1.03] active:scale-[0.98] sm:flex lg:hidden xl:flex">
              Price a car
            </Link>
            <button type="button" className="flex size-10 items-center justify-center rounded-full text-ink hover:bg-sunk lg:hidden"
              aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} onClick={() => setOpen(!open)}>
              {open ? <X className="size-5" /> : <Menu className="size-5" />}
            </button>
          </div>
        </Container>
        <AnimatePresence>
          {open && (
            <motion.nav initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }} className="overflow-hidden lg:hidden" aria-label="Main">
              <Container className="grid gap-1 pb-5">
                {NAV.map((n, i) => (
                  <motion.div key={n.href} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.03 * i }}>
                    <Link href={n.href} className={cx("block rounded-xl px-3 py-3 text-[1.05rem] font-medium", path === n.href ? "bg-sunk text-ink" : "text-ink-2")}>
                      {n.label}
                    </Link>
                  </motion.div>
                ))}
              </Container>
            </motion.nav>
          )}
        </AnimatePresence>
      </header>
      <main id="main" className="flex-1">{children}</main>
      <Footer />
    </div>
  );
}

function Footer() {
  const main = SITE.datasets[String(SITE.mainYear)];
  return (
    <footer className="mt-20 border-t border-line bg-sunk/50">
      <Container className="grid gap-10 py-12 text-sm sm:grid-cols-[1.4fr_1fr_1fr]">
        <div>
          <Logo />
          <p className="mt-4 max-w-sm leading-relaxed text-ink-3">
            An AI semester project at The University of Lahore. Prices are {SITE.dataYear} PakWheels asking prices,
            estimated by a LightGBM model that runs entirely in your browser.
          </p>
        </div>
        <div>
          <div className="eyebrow mb-3">Explore</div>
          <ul className="grid gap-2">
            {NAV.map((n) => <li key={n.href}><Link href={n.href} className="text-ink-2 hover:text-ink">{n.label}</Link></li>)}
          </ul>
        </div>
        <div>
          <div className="eyebrow mb-3">Data</div>
          <p className="leading-relaxed text-ink-2">
            {main ? <a className="link" href={`https://www.kaggle.com/datasets/${main.kaggle}`} target="_blank" rel="noreferrer">{main.title}</a> : "PakWheels listings"}
            {" "}on Kaggle, scraped from pakwheels.com.
          </p>
          <p className="mt-3 text-ink-3">Team: Arifa Hassan, Fakhra Hassan, Haashir Azhar.</p>
        </div>
      </Container>
    </footer>
  );
}
