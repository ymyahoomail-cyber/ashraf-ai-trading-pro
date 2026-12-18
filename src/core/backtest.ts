import type { Candle, Condition, Field, Leg, Pattern, Settings } from '../types';
import { rsi, sma, ema } from './indicators';

export const HORIZONS = [1, 2, 3, 5, 10, 20];
export type Outcome = 'bullish'|'bearish'|'sideways';
export type BreakKind = 'highBreak'|'lowBreak'|'closeAbove'|'closeBelow';
export const BREAK_LABEL: Record<BreakKind,string> = { highBreak: 'High breakout (wick)', closeAbove: 'Close above high (confirmed)', lowBreak: 'Low breakdown (wick)', closeBelow: 'Close below low (confirmed)' };
export interface Stats { n: number; bullish: number; bearish: number; sideways: number; successPct: number; avg: number; median: number }
export interface Occurrence {
  start: number; index: number; startDate: string; date: string; entry: number;
  returns: Record<number, number|null>;
  ret: number|null; outcome: Outcome|null; mfe: number|null; mae: number|null; maxDD: number|null;
  next: Record<BreakKind, boolean>|null;
}
export interface Result {
  occurrences: Occurrence[]; stats: Record<number, Stats>; setupCount: number; frequencyPct: number; barsScanned: number;
  from: string; to: string; excludedProvisional: number; skippedOverlap: number; pending: number;
  breakouts: { kind: BreakKind; count: number; of: number; stats: Stats }[];
  mfeAvg: number; mfeMedian: number; maeAvg: number; maeMedian: number; maxDDWorst: number; maxDDAvg: number;
  tradeDD: number|null; tradeCount: number;
}
export function median(a: number[]): number {
  if (!a.length) return NaN;
  const s = a.slice().sort((x, y) => x - y), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m-1] + s[m]) / 2;
}
const mean = (a: number[]) => a.length ? a.reduce((s, v) => s + v, 0) / a.length : NaN;

function field(c: Candle, f: Field): number {
  switch (f) {
    case 'body': return Math.abs(c.c - c.o);
    case 'range': return c.h - c.l;
    case 'upper': return c.h - Math.max(c.o, c.c);
    case 'lower': return Math.min(c.o, c.c) - c.l;
    default: return c[f];
  }
}
const cmp = (a: number, op: string, b: number) =>
  Number.isNaN(a) || Number.isNaN(b) ? false : op === '>' ? a > b : op === '<' ? a < b : op === '>=' ? a >= b - 1e-9 : a <= b + 1e-9;

/** Every condition reads only candle i and earlier candles (no look-ahead). */
export function makeMatcher(c: Candle[]) {
  const close = c.map(x => x.c), vol = c.map(x => x.v);
  const cache = new Map<string, number[]>();
  const memo = (k: string, f: () => number[]) => cache.get(k) ?? (cache.set(k, f()), cache.get(k)!);
  function cond(i: number, k: Condition): boolean {
    const x = c[i];
    switch (k.type) {
      case 'breakHigh': return i >= k.ref && x.h > c[i-k.ref].h;
      case 'breakLow': return i >= k.ref && x.l < c[i-k.ref].l;
      case 'closeAbove': return i >= k.ref && x.c > c[i-k.ref].h;
      case 'closeBelow': return i >= k.ref && x.c < c[i-k.ref].l;
      case 'bodyPct': return x.h > x.l && cmp(field(x, 'body') / (x.h - x.l) * 100, k.op, k.value);
      case 'upperWick': case 'lowerWick': {
        const w = field(x, k.type === 'upperWick' ? 'upper' : 'lower'), body = field(x, 'body');
        return x.h > x.l && (k.op === '>=' ? w > 0 && w >= k.times * body - 1e-9 : w <= k.times * body + 1e-9);
      }
      case 'change': return i > 0 && cmp((x.c / c[i-1].c - 1) * 100, k.op, k.value);
      case 'volume': {
        if (i < (k.vs === 'prev' ? 1 : k.n)) return false;
        const base = k.vs === 'prev' ? c[i-1].v : memo('v' + k.n, () => sma(vol, k.n))[i-1];
        return cmp(x.v, k.op, base * k.times);
      }
      case 'rsi': return cmp(memo('r' + k.n, () => rsi(close, k.n))[i], k.op, k.value);
      case 'ma': return cmp(x.c, k.op, memo(k.kind + k.n, () => (k.kind === 'sma' ? sma : ema)(close, k.n))[i]);
      case 'compare': {
        if (i < k.leftAgo || (k.right !== 'number' && i < k.rightAgo)) return false;
        const r = k.right === 'number' ? k.mult : field(c[i-k.rightAgo], k.right) * k.mult;
        return cmp(field(c[i-k.leftAgo], k.left), k.op, r);
      }
    }
  }
  return (i: number, leg: Leg): boolean => {
    const x = c[i];
    if (leg.color === 'green' && !(x.c > x.o)) return false;
    if (leg.color === 'red' && !(x.c < x.o)) return false;
    return leg.conditions.every(k => cond(i, k));
  };
}
export const expand = (legs: Leg[]): Leg[] => legs.flatMap(l => Array.from({ length: l.count }, () => l));

function stats(rets: number[], side: number): Stats {
  const bullish = rets.filter(r => r > side).length, bearish = rets.filter(r => r < -side).length;
  return { n: rets.length, bullish, bearish, sideways: rets.length - bullish - bearish,
    successPct: rets.length ? bullish / rets.length * 100 : NaN, avg: mean(rets), median: median(rets) };
}

export function backtest(all: Candle[], p: Pattern, s: Settings, fromDate?: string, onProgress?: (fraction: number) => void): Result {
  // Incomplete candles are removed before anything is evaluated.
  const c = all.filter(x => !x.provisional);
  const seq = expand(p.setup);
  if (!seq.length) throw new Error('Pattern needs at least one candle.');
  if (seq.length > 500) throw new Error('Pattern is too long (max 500 candles).');
  const match = makeMatcher(c);
  const first = fromDate ? c.findIndex(x => x.t.slice(0, 10) >= fromDate) : 0;
  const from = first < 0 ? c.length : first; // earlier candles are used only as look-back context
  const H = s.horizon;
  const occ: Occurrence[] = [];
  let setupCount = 0, skipped = 0, blockedUntil = -1;
  for (let start = from; start + seq.length <= c.length; start++) {
    if (onProgress && start % 4096 === 0) onProgress((start - from) / Math.max(1, c.length - from));
    const end = start + seq.length - 1;
    if (!seq.every((leg, j) => match(start + j, leg))) continue;
    if (p.exactRun && start > 0 && seq[0].color !== 'any' && match(start - 1, { count: 1, color: seq[0].color, conditions: [] })) continue;
    if (p.trend) {
      const b = start - 1, a = b - p.trend.lookback;
      if (a < 0) continue;
      const move = (c[b].c / c[a].c - 1) * 100;
      let avg = 0; for (let i = a + 1; i <= b; i++) avg += c[i].c / p.trend.lookback;
      if (p.trend.dir === 'down' ? !(move < -p.trend.minPct && c[b].c < avg) : !(move > p.trend.minPct && c[b].c > avg)) continue;
    }
    setupCount++;
    const sig = p.confirm ? end + 1 : end;
    let next: Occurrence['next'] = null;
    if (end + 1 < c.length) {
      const ref = c[end], n = c[end + 1];
      next = { highBreak: n.h > ref.h, lowBreak: n.l < ref.l, closeAbove: n.c > ref.h, closeBelow: n.c < ref.l };
    }
    if (p.confirm && (sig >= c.length || !match(sig, p.confirm))) continue;
    if (s.overlap === 'skip' && start <= blockedUntil) { skipped++; continue; }
    blockedUntil = sig + H;
    const entry = c[sig].c;
    const returns: Record<number, number|null> = {};
    for (const h of new Set([...HORIZONS, H])) returns[h] = sig + h < c.length ? (c[sig + h].c / entry - 1) * 100 : null;
    let mfe: number|null = null, mae: number|null = null, dd: number|null = null;
    if (sig + H < c.length) {
      let hi = 0, lo = 0, peak = entry, worst = 0;
      for (let i = sig + 1; i <= sig + H; i++) {
        hi = Math.max(hi, (c[i].h / entry - 1) * 100); lo = Math.min(lo, (c[i].l / entry - 1) * 100);
        worst = Math.min(worst, (c[i].l / peak - 1) * 100); // peak from earlier candles only
        peak = Math.max(peak, c[i].h);
      }
      mfe = hi; mae = lo; dd = worst;
    }
    const ret = returns[H];
    occ.push({ start, index: sig, startDate: c[start].t, date: c[sig].t, entry, returns, ret,
      outcome: ret === null ? null : ret > s.sidewaysPct ? 'bullish' : ret < -s.sidewaysPct ? 'bearish' : 'sideways',
      mfe, mae, maxDD: dd, next });
  }
  const table: Record<number, Stats> = {};
  for (const h of new Set([...HORIZONS, H])) table[h] = stats(occ.map(o => o.returns[h]).filter((v): v is number => v !== null), s.sidewaysPct);

  // Next-candle comparison over every setup match (independent of the confirm rule).
  let setupOnly: { end: number }[];
  if (p.confirm) {
    const r = backtest(c, { ...p, confirm: null }, { ...s, overlap: 'all' }, fromDate);
    setupOnly = r.occurrences.map(o => ({ end: o.index }));
  } else setupOnly = occ.map(o => ({ end: o.index }));
  const breakouts = (Object.keys(BREAK_LABEL) as BreakKind[]).map(kind => {
    let count = 0, of = 0; const rets: number[] = [];
    for (const { end } of setupOnly) {
      if (end + 1 >= c.length) continue;
      of++;
      const ref = c[end], n = c[end + 1];
      const hit = kind === 'highBreak' ? n.h > ref.h : kind === 'lowBreak' ? n.l < ref.l : kind === 'closeAbove' ? n.c > ref.h : n.c < ref.l;
      if (!hit) continue;
      count++;
      // Return measured from the breakout candle's close, so nothing is known before it happened.
      if (end + 1 + H < c.length) rets.push((c[end + 1 + H].c / n.c - 1) * 100);
    }
    return { kind, count, of, stats: stats(rets, s.sidewaysPct) };
  });
  const nums = (f: (o: Occurrence) => number|null) => occ.map(f).filter((v): v is number => v !== null);
  const mfes = nums(o => o.mfe), maes = nums(o => o.mae), dds = nums(o => o.maxDD);
  // Drawdown of taking the signals one after another (non-overlapping trades only).
  let eq = 1, top = 1, tdd = 0, free = -1, trades = 0;
  for (const o of occ) if (o.ret !== null && o.index >= free) { trades++; eq *= 1 + o.ret / 100; top = Math.max(top, eq); tdd = Math.min(tdd, (eq / top - 1) * 100); free = o.index + H; }
  const scanned = c.length - from;
  return {
    occurrences: occ, stats: table, setupCount, barsScanned: scanned,
    frequencyPct: scanned ? occ.length / scanned * 100 : 0,
    from: c[from]?.t ?? '-', to: c[c.length - 1]?.t ?? '-', excludedProvisional: all.length - c.length,
    skippedOverlap: skipped, pending: occ.filter(o => o.ret === null).length, breakouts,
    mfeAvg: mean(mfes), mfeMedian: median(mfes), maeAvg: mean(maes), maeMedian: median(maes),
    maxDDWorst: dds.length ? dds.reduce((a, b) => Math.min(a, b)) : NaN, maxDDAvg: mean(dds), tradeDD: trades ? tdd : null, tradeCount: trades,
  };
}
