import { useEffect, useMemo, useRef, useState } from "react";
import { fromQuery, toQuery, type CarState } from "./car";
import { useQuery } from "./router";
import { useJson, type Reports } from "./data";

/** The car in the page's URL: read once on arrival, then written back (without new history entries) as it changes. */
export function useUrlCar(extra: Record<string, string | number | undefined> = {}) {
  const q = useQuery();
  const [car, setCar] = useState<CarState>(() => fromQuery(q));
  const extraKey = JSON.stringify(extra);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const url = `${window.location.pathname}?${toQuery(car, JSON.parse(extraKey))}`;
      window.history.replaceState(window.history.state, "", url);
    }, 200);
    return () => window.clearTimeout(timer.current);
  }, [car, extraKey]);
  return [car, setCar, q] as const;
}

export function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = window.setTimeout(() => setV(value), ms);
    return () => window.clearTimeout(t);
  }, [value, ms]);
  return v;
}

export interface PriceChange {
  from: number; to: number; comparison: string; scope: string; "groups compared": number;
  "median change (%)": number; "weighted mean change (%)": number;
}
export interface Ageing { model: string; "tested on": string; [metric: string]: string | number }
export interface Timeline {
  snapshot_sizes: Record<string, number>;
  price_change: PriceChange[];
  model_ageing: Ageing[];
  [k: string]: unknown;
}

/** Snapshots that the timeline only compares within a narrower scope than "all cars". */
export function useLimitedSnapshots(): number[] {
  const { timeline } = useTimeline();
  return useMemo(() => {
    if (!timeline) return [];
    const full = new Set<number>(), all = new Set<number>();
    for (const r of timeline.price_change) {
      all.add(r.from); all.add(r.to);
      if (r.scope === "all cars") { full.add(r.from); full.add(r.to); }
    }
    return [...all].filter((s) => !full.has(s)).sort();
  }, [timeline]);
}

/** The market-timeline study (2021 / 2023 / 2025 snapshots), if the report has one. */
export function useTimeline() {
  const { data } = useJson<Reports>("data:reports");
  return useMemo(() => {
    const t = data?.metrics?.timeline as Timeline | undefined;
    if (!t) return { reports: data, timeline: undefined };
    const change = (from: number, to: number, sameAge = true) =>
      t.price_change.find((r) => r.from === from && r.to === to && r.comparison.includes(sameAge ? "same age" : "model year"));
    return { reports: data, timeline: t, change };
  }, [data]);
}
