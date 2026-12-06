import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { lazy, Suspense, useEffect } from "react";
import { Shell } from "./components/Shell";
import { Container, Skeleton } from "./components/ui";
import { engine } from "./engine/client";
import { RouterProvider, useRouter } from "./lib/router";
import Home from "./pages/Home";

const pages: Record<string, React.LazyExoticComponent<() => React.ReactNode>> = {
  "/estimate": lazy(() => import("./pages/Estimate")),
  "/deal": lazy(() => import("./pages/Deal")),
  "/market": lazy(() => import("./pages/Market")),
  "/lab": lazy(() => import("./pages/Lab")),
  "/responsible": lazy(() => import("./pages/Responsible")),
  "/about": lazy(() => import("./pages/About")),
};
const NotFound = lazy(() => import("./pages/NotFound"));

const TITLES: Record<string, string> = {
  "/": "Qeemat AI · Used-car prices for Pakistan",
  "/estimate": "Price estimator · Qeemat AI",
  "/deal": "Deal checker · Qeemat AI",
  "/market": "Market insights · Qeemat AI",
  "/lab": "Model lab · Qeemat AI",
  "/responsible": "Responsible AI · Qeemat AI",
  "/about": "About · Qeemat AI",
};

function Routes() {
  const { path } = useRouter();
  const Page = path === "/" ? Home : pages[path] ?? NotFound;
  useEffect(() => {
    document.title = TITLES[path] ?? "Page not found · Qeemat AI";
  }, [path]);
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div key={path} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }}
        transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}>
        <Suspense fallback={<Container className="py-16"><Skeleton className="mb-4 h-12 w-2/3" /><Skeleton className="h-80" /></Container>}>
          <Page />
        </Suspense>
      </motion.div>
    </AnimatePresence>
  );
}

export function App() {
  useEffect(() => {
    // Warm the model up in the background once the page has painted (cached after the first visit).
    const start = () => engine.start();
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
    if (w.requestIdleCallback) w.requestIdleCallback(start, { timeout: 2500 });
    else setTimeout(start, 1200);
  }, []);
  return (
    <MotionConfig reducedMotion="user">
      <RouterProvider>
        <Shell>
          <Routes />
        </Shell>
      </RouterProvider>
    </MotionConfig>
  );
}
