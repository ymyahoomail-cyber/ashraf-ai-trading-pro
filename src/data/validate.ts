import type { Candle } from '../types';
import type { Mapping } from './columns';

export type DateOrder = 'dmy'|'mdy';
const MONTHS = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
const pad = (n: number) => String(n).padStart(2, '0');
function build(y: number, m: number, d: number, hh?: number, mm?: number): { date: string; time: string|null }|null {
  if (y < 100) y += y < 70 ? 2000 : 1900;
  const t = new Date(Date.UTC(y, m - 1, d));
  if (y < 1900 || y > 2200 || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
  if (hh !== undefined && (hh > 23 || mm! > 59)) return null;
  const time = hh === undefined || (hh === 0 && mm === 0) ? null : `${pad(hh)}:${pad(mm!)}`;
  return { date: `${y}-${pad(m)}-${pad(d)}`, time };
}
export function parseDate(raw: unknown, order: DateOrder = 'dmy'): { date: string; time: string|null }|null {
  if (raw instanceof Date) return build(raw.getUTCFullYear(), raw.getUTCMonth() + 1, raw.getUTCDate(), raw.getUTCHours(), raw.getUTCMinutes());
  if (typeof raw === 'number') { // Excel serial date
    if (raw < 20000 || raw > 80000) return null;
    return parseDate(new Date(Math.round((raw - 25569) * 1440) * 60000), order);
  }
  let s = String(raw ?? '').trim();
  if (!s) return null;
  // Timestamps with an explicit zone are converted to IST.
  if (/^\d{4}-\d\d-\d\dT.*(Z|[+-]\d\d:?\d\d)$/.test(s)) { const ms = Date.parse(s); return Number.isNaN(ms) ? null : parseDate(new Date(ms + 330 * 60000), order); }
  let time: [number, number]|null = null;
  const tm = s.match(/[ T](\d{1,2}):(\d\d)(?::\d\d(?:\.\d+)?)?\s*([ap]m)?$/i);
  if (tm) { let h = +tm[1]; if (tm[3]) h = h % 12 + (/pm/i.test(tm[3]) ? 12 : 0); time = [h, +tm[2]]; s = s.slice(0, tm.index).trim(); }
  let m: RegExpMatchArray|null;
  const go = (y: number, mo: number, d: number) => build(y, mo, d, time?.[0], time?.[1]);
  if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/))) return go(+m[1], +m[2], +m[3]);
  if ((m = s.match(/^(\d{4})(\d\d)(\d\d)$/))) return go(+m[1], +m[2], +m[3]);
  if ((m = s.match(/^(\d{1,2})[-/ ]([A-Za-z]{3,9})[-/ ,]+(\d{2,4})$/))) return go(+m[3], MONTHS.indexOf(m[2].slice(0,3).toLowerCase()) + 1, +m[1]);
  if ((m = s.match(/^([A-Za-z]{3,9}) (\d{1,2}),? (\d{4})$/))) return go(+m[3], MONTHS.indexOf(m[1].slice(0,3).toLowerCase()) + 1, +m[2]);
  if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/))) { const [a, b] = [+m[1], +m[2]]; return order === 'dmy' ? go(+m[3], b, a) : go(+m[3], a, b); }
  return null;
}
/** Decide DD/MM vs MM/DD from the whole column; reports when it cannot be decided. */
export function detectOrder(values: unknown[]): { order: DateOrder; ambiguous: boolean; conflict: boolean } {
  let dmy = false, mdy = false, numeric = false;
  for (const v of values) {
    const m = typeof v === 'string' && v.trim().match(/^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}/);
    if (!m) continue;
    numeric = true;
    if (+m[1] > 12) dmy = true;
    if (+m[2] > 12) mdy = true;
  }
  return { order: mdy && !dmy ? 'mdy' : 'dmy', ambiguous: numeric && !dmy && !mdy, conflict: dmy && mdy };
}
export function toNumber(v: unknown): number {
  if (typeof v === 'number') return v;
  const s = String(v ?? '').replace(/[,₹\s]/g, '');
  return s === '' || s === '-' ? NaN : Number(s);
}
export interface Report { rows: number; kept: number; badDate: number; missing: number; badOhlc: number; duplicates: number; conflicts: number; otherSeries: number; wasUnsorted: boolean; missingVolume: number; examples: string[]; errors: string[] }
export interface Group { symbol: string; candles: Candle[]; report: Report }
const emptyReport = (): Report => ({ rows: 0, kept: 0, badDate: 0, missing: 0, badOhlc: 0, duplicates: 0, conflicts: 0, otherSeries: 0, wasUnsorted: false, missingVolume: 0, examples: [], errors: [] });
export const ohlcOk = (c: Candle) => c.o > 0 && c.h > 0 && c.l > 0 && c.c > 0 && c.h >= Math.max(c.o, c.c, c.l) && c.l <= Math.min(c.o, c.c) && !(c.v < 0);

/** rows exclude the header. Rows are grouped strictly by symbol, so stocks are never mixed. */
export function toGroups(rows: unknown[][], map: Mapping, fallbackSymbol: string, order?: DateOrder): Group[] {
  const get = (r: unknown[], k: keyof Mapping) => map[k] === undefined ? undefined : r[map[k]!];
  const ord = order ?? detectOrder(rows.map(r => get(r, 'date'))).order;
  const groups = new Map<string, { byT: Map<string, Candle>; report: Report; last: string }>();
  rows.forEach((r, i) => {
    const symbol = (map.symbol === undefined ? fallbackSymbol : String(get(r, 'symbol') ?? '')).trim().toUpperCase().replace(/\.(NS|BO|NSE|BSE)$/, '').replace(/-(EQ|BE)$/, '') || fallbackSymbol.toUpperCase();
    if (!symbol) return;
    let g = groups.get(symbol);
    if (!g) groups.set(symbol, g = { byT: new Map(), report: emptyReport(), last: '' });
    const rep = g.report; rep.rows++;
    const note = (why: string) => { if (rep.examples.length < 5) rep.examples.push(`Row ${i + 2}: ${why}`); };
    // Bhavcopy files list the same symbol in several series; keep the normal equity ones.
    const ser = String(get(r, 'series') ?? '').trim().toUpperCase();
    if (ser && /^(N\d|Y\d|Z\d|GS|TB|GB|W\d|BL|IL)$/.test(ser)) { rep.otherSeries++; return; }
    let d = parseDate(get(r, 'date'), ord);
    if (!d) { rep.badDate++; note(`bad date "${get(r, 'date') ?? ''}"`); return; }
    let time = d.time;
    const rawTime = get(r, 'time');
    if (rawTime !== undefined && rawTime !== '') {
      const m = typeof rawTime === 'number' ? null : String(rawTime).match(/^(\d{1,2}):(\d\d)/);
      if (m) time = `${pad(+m[1])}:${m[2]}`;
      else if (typeof rawTime === 'number' && rawTime < 1) { const mins = Math.round(rawTime * 1440); time = `${pad(Math.floor(mins / 60))}:${pad(mins % 60)}`; }
    }
    const c: Candle = { t: time ? `${d.date} ${time}` : d.date, o: toNumber(get(r, 'open')), h: toNumber(get(r, 'high')), l: toNumber(get(r, 'low')), c: toNumber(get(r, 'close')), v: toNumber(get(r, 'volume')) };
    if ([c.o, c.h, c.l, c.c].some(x => !Number.isFinite(x))) { rep.missing++; note('missing open/high/low/close'); return; }
    if (!ohlcOk(c)) { rep.badOhlc++; note(`impossible OHLC on ${c.t} (O ${c.o} H ${c.h} L ${c.l} C ${c.c})`); return; }
    if (c.t < g.last) rep.wasUnsorted = true;
    g.last = c.t;
    const old = g.byT.get(c.t);
    if (old) { rep.duplicates++; if (old.o !== c.o || old.h !== c.h || old.l !== c.l || old.c !== c.c) { rep.conflicts++; note(`conflicting duplicate for ${c.t}; later row kept`); } }
    g.byT.set(c.t, c);
  });
  return [...groups].map(([symbol, g]) => {
    const candles = [...g.byT.values()].sort((a, b) => a.t < b.t ? -1 : 1);
    g.report.kept = candles.length;
    g.report.missingVolume = candles.filter(c => Number.isNaN(c.v)).length;
    if (candles.some(c => c.t.length > 10) && candles.some(c => c.t.length === 10)) g.report.errors.push('File mixes rows with and without a time of day.');
    return { symbol, candles, report: g.report };
  });
}
export function guessTimeframe(c: Candle[]): import('../types').Timeframe {
  if (!c.length || c[0].t.length === 10) {
    // A handful of scattered dates (e.g. a few daily bhavcopy files) must not be mistaken for weekly data.
    if (c.length < 10) return '1d';
    const gaps = c.slice(1).map((x, i) => (Date.parse(x.t) - Date.parse(c[i].t)) / 86400000).sort((a, b) => a - b);
    const med = gaps[gaps.length >> 1] ?? 1;
    return med >= 25 ? '1M' : med >= 6 ? '1w' : '1d';
  }
  let min = 1e9;
  for (let i = 1; i < c.length; i++) if (c[i].t.slice(0,10) === c[i-1].t.slice(0,10)) {
    const m = (+c[i].t.slice(11,13) * 60 + +c[i].t.slice(14)) - (+c[i-1].t.slice(11,13) * 60 + +c[i-1].t.slice(14));
    if (m > 0) min = Math.min(min, m);
  }
  return ([[1,'1m'],[3,'3m'],[5,'5m'],[15,'15m'],[30,'30m'],[60,'1h'],[240,'4h']] as const).find(([m]) => min <= m)?.[1] ?? '1h';
}
export function mergeCandles(old: Candle[], add: Candle[]) {
  const m = new Map(old.map(c => [c.t, c]));
  let added = 0, updated = 0, same = 0;
  for (const c of add) {
    const p = m.get(c.t);
    if (!p) added++; else if (p.o !== c.o || p.h !== c.h || p.l !== c.l || p.c !== c.c || !Object.is(p.v, c.v)) updated++; else same++;
    m.set(c.t, c);
  }
  return { candles: [...m.values()].sort((a, b) => a.t < b.t ? -1 : 1), added, updated, same };
}
export function toCSV(rows: (string|number|null|undefined)[][]): string {
  return rows.map(r => r.map(v => {
    if (v === null || v === undefined || (typeof v === 'number' && Number.isNaN(v))) return '';
    let s = String(v);
    if (typeof v === 'string' && /^[=+\-@]/.test(s) && !/^-?\d/.test(s)) s = "'" + s; // block spreadsheet formulas
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(',')).join('\r\n');
}
