/** Runs scans off the main thread. It reads candles straight from IndexedDB, so large arrays are not copied around. */
import type { Query } from '../types';
import { db } from '../data/db';
import { series } from '../core/aggregate';
import { backtest } from '../core/backtest';
import { yearsBefore } from '../core/time';

self.onmessage = async (e: MessageEvent<{ id: number; datasetId: string; query: Query }>) => {
  const { id, datasetId, query: q } = e.data;
  try {
    const d = await db.dataset(datasetId);
    if (!d) throw new Error('The stored data for this analysis was deleted.');
    const all = series(d.candles, d.base, q.timeframe);
    const from = q.years && all.length ? yearsBefore(all[all.length - 1].t.slice(0, 10), q.years) : undefined;
    let last = 0;
    const result = backtest(all, q.pattern!, q.settings, from, p => { if (p - last > 0.04) { last = p; postMessage({ id, progress: p }); } });
    postMessage({ id, result });
  } catch (err) { postMessage({ id, error: (err as Error).message }); }
};
