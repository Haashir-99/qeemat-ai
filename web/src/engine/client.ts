// Main-thread side of the engine: one worker, request coalescing, and React hooks.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { SITE } from "../lib/data";
import type { Car, Estimate, PriceRange } from "./predictor";

export type Stage = "idle" | "loading" | "point" | "ready" | "error";
export interface EngineStatus { stage: Stage; loaded: number; total: number; message?: string }
export type EstimateResult = Estimate & { hasRange: boolean };
export interface Analysis { estimate: EstimateResult; depreciation: (PriceRange & { year: number })[] }
export class EngineError extends Error {
  input: boolean;
  constructor(message: string, input: boolean) {
    super(message);
    this.input = input;
  }
}
export const STALE = Symbol("stale");

type Pending = { resolve: (v: unknown) => void; reject: (e: unknown) => void };
type Job = { op: string; args: unknown; resolve: (v: unknown) => void; reject: (e: unknown) => void };

class EngineClient {
  private worker: Worker | null = null;
  private seq = 0;
  private pending = new Map<number, Pending>();
  private channels = new Map<string, { busy: boolean; next: Job | null }>();
  private listeners = new Set<() => void>();
  status: EngineStatus = { stage: "idle", loaded: 0, total: 0 };

  start() {
    if (this.worker) return;
    this.worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    this.worker.onmessage = (e) => this.onMessage(e.data);
    this.worker.onerror = (e) => this.setStatus({ stage: "error", message: e.message || "The engine failed to start" });
    const f = SITE.files, m = SITE.modelFiles;
    this.worker.postMessage({
      type: "init",
      meta: SITE,
      files: { point: f["model:point"], low: f["model:low"], high: f["model:high"] },
      sizes: { point: m.point.gzipBytes, low: m.low.gzipBytes, high: m.high.gzipBytes },
    });
  }

  private onMessage(msg: any) {
    if (msg.type === "progress") this.setStatus({ loaded: msg.loaded });
    else if (msg.type === "stage") this.setStatus({ stage: msg.stage, total: msg.total ?? this.status.total, message: msg.message });
    else if (msg.type === "result") {
      const p = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      if (!p) return;
      if (msg.ok) p.resolve(msg.result);
      else p.reject(new EngineError(msg.error.message, msg.error.input));
    }
  }

  private setStatus(s: Partial<EngineStatus>) {
    this.status = { ...this.status, ...s };
    this.listeners.forEach((l) => l());
  }

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  request<T>(op: string, args: unknown): Promise<T> {
    this.start();
    const id = ++this.seq;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      this.worker!.postMessage({ type: "run", id, op, args });
    });
  }

  /** Latest-wins: while a request on `channel` runs, newer ones replace each other; superseded ones get STALE. */
  latest<T>(channel: string, op: string, args: unknown): Promise<T | typeof STALE> {
    let ch = this.channels.get(channel);
    if (!ch) this.channels.set(channel, (ch = { busy: false, next: null }));
    return new Promise((resolve, reject) => {
      const job: Job = { op, args, resolve: resolve as (v: unknown) => void, reject };
      if (ch!.busy) {
        ch!.next?.resolve(STALE);
        ch!.next = job;
      } else this.runJob(ch!, job);
    });
  }

  private runJob(ch: { busy: boolean; next: Job | null }, job: Job) {
    ch.busy = true;
    this.request(job.op, job.args).then(
      (r) => {
        if (ch.next) job.resolve(STALE);
        else job.resolve(r);
      },
      (e) => (ch.next ? job.resolve(STALE) : job.reject(e)),
    ).finally(() => {
      ch.busy = false;
      const n = ch.next;
      ch.next = null;
      if (n) this.runJob(ch, n);
    });
  }
}

export const engine = new EngineClient();

export function useEngineStatus(): EngineStatus {
  return useSyncExternalStore(engine.subscribe, () => engine.status, () => engine.status);
}

interface AsyncState<T> { data?: T; error?: EngineError; busy: boolean }

/** Run an engine op whenever `args` change (deep), keeping the previous result on screen until the new one lands. */
export function useEngine<T>(channel: string, op: string, args: unknown | null): AsyncState<T> {
  const status = useEngineStatus();
  const key = useMemo(() => (args === null ? null : JSON.stringify(args)), [args]);
  const [state, setState] = useState<AsyncState<T>>({ busy: false });
  const hasRange = status.stage === "ready";
  const alive = useRef(true);
  useEffect(() => () => void (alive.current = false), []);
  useEffect(() => {
    alive.current = true;
    if (key === null) return;
    setState((s) => ({ ...s, busy: true }));
    engine.latest<T>(channel, op, JSON.parse(key)).then(
      (r) => {
        if (r === STALE || !alive.current) return;
        setState({ data: r, busy: false });
      },
      (e: EngineError) => alive.current && setState({ error: e, busy: false }),
    );
    // re-run once the range models arrive
  }, [channel, op, key, hasRange]);
  return state;
}

export function useEstimate(car: Car | null, channel = "estimate") {
  return useEngine<EstimateResult>(`${channel}:quick`, "estimate", car && { car, explain: false });
}

export function useAnalysis(car: Car | null, channel = "estimate") {
  return useEngine<Analysis>(`${channel}:full`, "analyze", car && { car });
}

export function usePredictMany(cars: Car[] | null, channel: string) {
  return useEngine<{ rows: PriceRange[]; hasRange: boolean }>(channel, "predictMany", cars && { cars });
}
