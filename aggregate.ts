import type { Candle, Timeframe } from '../types';
import { dayMs, toUTC, isoDate, nowIST } from './time';

export const MINUTES: Partial<Record<Timeframe, number>> = { '1m':1,'3m':3,'5m':5,'15m':15,'30m':30,'1h':60,'4h':240 };
export const isIntraday = (tf: Timeframe) => tf in MINUTES;
export const canDerive = (base: Timeframe, tf: Timeframe) => {
  if (base === tf) return true;
  if (tf === '1w' || tf === '1M') return base === '1d' || isIntraday(base);
  if (tf === '1d') return isIntraday(base);
  const b = MINUTES[base], t = MINUTES[tf];
  return !!b && !!t && t > b && t % b === 0;
};
const SESSION_OPEN = 9 * 60 + 15, SESSION_CLOSE = 15 * 60 + 30;
const hhmm = (m: number) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');

/** Last Monday-Friday date of the calendar period containing `date`. */
export function periodEnd(date: string, tf: '1w'|'1M'): string {
  const ms = toUTC(date), d = new Date(ms);
  if (tf === '1w') return isoDate(ms + (4 - ((d.getUTCDay() + 6) % 7)) * dayMs);
  let end = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0);
  while ([0, 6].includes(new Date(end).getUTCDay())) end -= dayMs;
  return isoDate(end);
}
function bucketKey(t: string, tf: Timeframe): string {
  const date = t.slice(0, 10);
  if (tf === '1d') return date;
  if (tf === '1M') return date.slice(0, 7);
  if (tf === '1w') { const ms = toUTC(date); return isoDate(ms - ((new Date(ms).getUTCDay() + 6) % 7) * dayMs); }
  const n = MINUTES[tf]!, mins = +t.slice(11, 13) * 60 + +t.slice(14, 16);
  return date + ' ' + hhmm(Math.max(0, SESSION_OPEN + Math.floor((mins - SESSION_OPEN) / n) * n));
}
/** Aggregate only real rows; no candle is ever created for a period without data. */
export function aggregate(src: Candle[], base: Timeframe, tf: Timeframe): Candle[] {
  if (base === tf) return src.map(c => ({ ...c }));
  if (!canDerive(base, tf)) return [];
  const out: Candle[] = [];
  let key = '';
  for (const c of src) {
    const k = bucketKey(c.t, tf);
    if (k !== key) {
      key = k;
      // Weekly/monthly candles are labelled with their first actual trading day.
      out.push({ ...c, t: tf === '1w' || tf === '1M' ? c.t.slice(0, 10) : k });
    } else {
      const a = out[out.length - 1];
      a.h = Math.max(a.h, c.h); a.l = Math.min(a.l, c.l); a.c = c.c; a.v += c.v;
      if (c.provisional) a.provisional = true;
    }
  }
  return out;
}
/** Flags the newest candle if its period is not finished (by the clock or by the data). */
export function markProvisional(c: Candle[], tf: Timeframe, lastBaseDate: string, now = nowIST()): Candle[] {
  if (!c.length) return c;
  const out = c.slice(), last = { ...out[out.length - 1] }, today = now.slice(0, 10), mins = +now.slice(11, 13) * 60 + +now.slice(14, 16);
  let open = false;
  if (isIntraday(tf)) {
    const start = +last.t.slice(11, 13) * 60 + +last.t.slice(14, 16);
    open = last.t.slice(0, 10) === today && mins < Math.min(start + MINUTES[tf]!, SESSION_CLOSE);
  } else if (tf === '1d') open = last.t === today && mins < SESSION_CLOSE;
  else {
    const end = periodEnd(last.t, tf as '1w'|'1M');
    open = lastBaseDate.slice(0, 10) < end || (end === today && mins < SESSION_CLOSE);
  }
  if (open) last.provisional = true;
  out[out.length - 1] = last;
  return out;
}
export function series(src: Candle[], base: Timeframe, tf: Timeframe, now = nowIST()): Candle[] {
  if (!src.length) return [];
  return markProvisional(aggregate(src, base, tf), tf, src[src.length - 1].t, now);
}
/** Data-quality notes: long gaps and price jumps that usually mean a split/bonus. */
export function dataWarnings(c: Candle[], tf: Timeframe): string[] {
  const limit = tf === '1M' ? 45 : tf === '1w' ? 16 : 6;
  const gaps: string[] = [], jumps: string[] = [];
  for (let i = 1; i < c.length; i++) {
    if ((toUTC(c[i].t) - toUTC(c[i-1].t)) / dayMs > limit) gaps.push(`${c[i-1].t} → ${c[i].t}`);
    const r = c[i].o / c[i-1].c;
    if (r < 0.65 || r > 1.5) jumps.push(c[i].t);
  }
  const out: string[] = [];
  if (gaps.length) out.push(`${gaps.length} data gap(s), e.g. ${gaps.slice(0, 3).join(', ')}. Missing candles are NOT filled; patterns treat the neighbouring candles as consecutive.`);
  if (jumps.length) out.push(`Large price jump on ${jumps.slice(0, 5).join(', ')} — possible split/bonus in unadjusted data. Results around these dates can be wrong.`);
  return out;
}
