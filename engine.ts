import type { Candle, DatasetMeta, Query, Timeframe } from '../types';
import type { Result } from '../core/backtest';
import { db } from '../data/db';
import { canDerive, series } from '../core/aggregate';
import { yearsBefore } from '../core/time';

/** Stored data that can produce the wanted timeframe: exact first, then the longest finer one. */
export function pick(metas: DatasetMeta[], q: Query): DatasetMeta|null {
  const c = metas.filter(d => d.symbol === q.symbol && d.exchange === q.exchange && canDerive(d.base, q.timeframe) && d.count);
  const exact = c.find(d => d.base === q.timeframe);
  const derived = c.filter(d => d !== exact).sort((a, b) => a.first < b.first ? -1 : 1)[0];
  if (exact && derived && ['1w', '1M'].includes(q.timeframe)) return derived.base === '1d' ? derived : exact;
  return exact ?? derived ?? null;
}
const cache = new Map<string, Promise<Candle[]>>();
export function loadSeries(d: DatasetMeta, tf: Timeframe): Promise<Candle[]> {
  const key = `${d.id}|${d.updatedAt}|${tf}`;
  let p = cache.get(key);
  if (p) { cache.delete(key); cache.set(key, p); return p; }
  p = db.dataset(d.id).then(full => full ? series(full.candles, full.base, tf) : []);
  cache.set(key, p);
  if (cache.size > 6) cache.delete(cache.keys().next().value!); // keep memory bounded
  return p;
}
export function inRange(c: Candle[], years: number|null): Candle[] {
  if (!years || !c.length) return c;
  const from = yearsBefore(c[c.length - 1].t.slice(0, 10), years);
  const i = c.findIndex(x => x.t.slice(0, 10) >= from);
  return i <= 0 ? c : c.slice(i);
}

interface Job { id: number; key: string; datasetId: string; query: Query; listeners: Set<(p: number) => void>; resolve: (r: Result) => void; reject: (e: Error) => void; promise: Promise<Result> }
const done = new Map<string, Result>(), jobs = new Map<string, Job>();
let worker: Worker|null = null, current: Job|null = null, queue: Job[] = [], seq = 0;
export const scanKey = (d: DatasetMeta, q: Query) => JSON.stringify([d.id, d.updatedAt, q.timeframe, q.years, q.pattern, q.settings]);
function next() {
  if (current || !(current = queue.shift() ?? null)) return;
  if (!worker) {
    worker = new Worker(new URL(__WORKER__, document.baseURI), { type: 'module' });
    worker.onmessage = e => {
      const job = current; if (!job || e.data.id !== job.id) return;
      if (e.data.progress !== undefined) return job.listeners.forEach(f => f(e.data.progress));
      current = null; jobs.delete(job.key);
      if (e.data.error) job.reject(new Error(e.data.error));
      else { done.set(job.key, e.data.result); if (done.size > 8) done.delete(done.keys().next().value!); job.resolve(e.data.result); }
      next();
    };
    worker.onerror = () => { const job = current; worker?.terminate(); worker = null; current = null; if (job) { jobs.delete(job.key); job.reject(new Error('The scan stopped unexpectedly (possibly out of memory).')); } next(); };
  }
  worker.postMessage({ id: current.id, datasetId: current.datasetId, query: current.query });
}
export function scan(d: DatasetMeta, query: Query, onProgress: (p: number) => void): { promise: Promise<Result>; cancel: () => void } {
  const key = scanKey(d, query), hit = done.get(key);
  if (hit) return { promise: Promise.resolve(hit), cancel: () => {} };
  let job = jobs.get(key);
  if (!job) {
    const j = { id: ++seq, key, datasetId: d.id, query, listeners: new Set() } as unknown as Job;
    j.promise = new Promise<Result>((a, b) => { j.resolve = a; j.reject = b; });
    jobs.set(key, job = j); queue.push(j);
  }
  job.listeners.add(onProgress);
  const j = job;
  next();
  return { promise: j.promise, cancel: () => {
    j.listeners.delete(onProgress);
    jobs.delete(j.key); queue = queue.filter(x => x !== j);
    if (current === j) { worker?.terminate(); worker = null; current = null; }
    j.reject(new Error('cancelled'));
    next();
  } };
}
