import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { aggregate, series } from '../src/core/aggregate';
import { backtest } from '../src/core/backtest';
import { rsi, sma, ema } from '../src/core/indicators';
import { parseCSV, parseXLSX } from '../src/data/files';
import { detectColumns } from '../src/data/columns';
import { toGroups, mergeCandles, parseDate, toCSV } from '../src/data/validate';
import { toCandles, downloadBase, downloadRange } from '../src/data/angel';
import { respond } from '../src/ui/brain';
import { toXLSX } from '../src/data/xlsxWrite';
import { metaOf } from '../src/data/db';
import { parseQuery } from '../src/nlp/parser';
import { shortPattern } from '../src/nlp/describe';
import { validatePattern } from '../src/nlp/validatePattern';
import { findSymbol } from '../src/data/symbols';
import { Candle, Pattern, defaultQuery } from '../src/types';

const file = (f: string) => readFileSync('sample-data/' + f);
const load = (f = 'TEST_DATA_NOT_REAL_daily.csv') => { const t = parseCSV(file(f).toString()); return toGroups(t.rows, detectColumns(t.header), 'TEST')[0]; };
const k = (t: string, o: number, h: number, l: number, c: number, v = 100): Candle => ({ t, o, h, l, c, v });
const red = { count: 1, color: 'red' as const, conditions: [] }, green = { count: 1, color: 'green' as const, conditions: [] };
const S = { horizon: 2, sidewaysPct: 0.5, overlap: 'all' as const };
// Hand-made series: R R G, then a wick breakout that closes BELOW the high, then later R R G with a close breakout.
const hand = [
  k('2024-01-01',110,111,104,105), k('2024-01-02',105,106,99,100), k('2024-01-03',100,104,99,103),
  k('2024-01-04',103,106,102,103.5), k('2024-01-05',103.5,108,103,107), k('2024-01-08',107,111,106,110),
  k('2024-01-09',110,110.5,104,105), k('2024-01-10',105,105.5,99,100), k('2024-01-11',100,102,99.5,101),
  k('2024-01-12',101,104,100.5,103), k('2024-01-15',103,103.5,98,99), k('2024-01-16',99,100,95,96),
];
const rrg: Pattern = { trend: null, exactRun: false, setup: [{ ...red, count: 2 }, green], confirm: null };

test('CSV import: columns detected, rows valid', () => {
  const g = load();
  assert.equal(g.symbol, 'TEST'); assert.equal(g.candles.length, 45); assert.equal(g.report.badOhlc, 0);
});
test('XLSX import matches CSV (Excel serial dates)', async () => {
  const x = await parseXLSX(file('TEST_DATA_NOT_REAL_daily.xlsx'));
  const g = toGroups(x.rows, detectColumns(x.header), 'TEST')[0];
  assert.deepEqual(g.candles, load().candles);
});
test('weekly aggregation: holiday week and OHLCV rules', () => {
  const d = [k('2024-01-22',10,15,9,14,5), k('2024-01-23',14,20,13,18,6), k('2024-01-24',18,19,8,9,7), k('2024-01-25',9,12,9,11,8), k('2024-01-29',11,13,10,12,1)];
  assert.deepEqual(aggregate(d, '1d', '1w'), [k('2024-01-22',10,20,8,11,26), k('2024-01-29',11,13,10,12,1)]);
  const w = series(d, '1d', '1w', '2024-03-01 10:00');
  assert.equal(w[0].provisional, undefined); assert.equal(w[1].provisional, true);
});
test('monthly aggregation matches an independent calculation', () => {
  const d = load().candles, m = aggregate(d, '1d', '1M');
  for (const bar of m) {
    const rows = d.filter(c => c.t.slice(0, 7) === bar.t.slice(0, 7));
    assert.deepEqual([bar.o, bar.h, bar.l, bar.c, bar.v], [rows[0].o, Math.max(...rows.map(r => r.h)), Math.min(...rows.map(r => r.l)), rows.at(-1)!.c, rows.reduce((a, r) => a + r.v, 0)]);
  }
  assert.equal(m.length, 3);
});
test('intraday resampling is anchored at 09:15', () => {
  const d = ['09:15','09:16','09:17','09:18','15:29'].map((t, i) => k('2024-01-01 ' + t, 10 + i, 12 + i, 9 + i, 11 + i, 1));
  assert.deepEqual(aggregate(d, '1m', '3m').map(c => [c.t.slice(11), c.v]), [['09:15',3], ['09:18',1], ['15:27',1]]);
});
test('duplicates removed, conflicts and bad rows reported, symbols never mixed', () => {
  const t = parseCSV('Date,Symbol,Open,High,Low,Close,Volume\n02-01-2024,AAA,1,2,1,2,5\n01-01-2024,AAA,1,2,1,2,5\n01-01-2024,AAA,1,3,1,2,5\n01-01-2024,BBB,5,6,4,5,1\n03-01-2024,AAA,5,4,6,5,1\nxx,AAA,1,1,1,1,1\n04-01-2024,AAA,,2,1,2,1');
  const [a, b] = toGroups(t.rows, detectColumns(t.header), '');
  assert.equal(a.candles.length, 2); assert.equal(b.candles.length, 1);
  assert.deepEqual([a.report.duplicates, a.report.conflicts, a.report.badOhlc, a.report.badDate, a.report.missing, a.report.wasUnsorted], [1, 1, 1, 1, 1, true]);
  const m = mergeCandles(a.candles, a.candles); assert.deepEqual([m.candles.length, m.added, m.same], [2, 0, 2]);
});
test('NSE bhavcopy headers and date formats', () => {
  const t = parseCSV('TradDt,TckrSymb,SctySrs,OpnPric,HghPric,LwPric,ClsPric,TtlTradgVol\n2026-12-15,RELTEST,EQ,1,2,1,2,9\n2026-12-15,RELTEST,N1,900,901,899,900,1');
  const g = toGroups(t.rows, detectColumns(t.header), '')[0];
  assert.equal(g.candles.length, 1); assert.equal(g.report.otherSeries, 1);
  for (const s of ['15-Dec-2026', '15/12/2026', '2026/12/15', '20261215', 'Dec 15, 2026']) assert.equal(parseDate(s)?.date, '2026-12-15', s);
  assert.equal(parseDate('31-02-2026'), null);
});
test('scanner finds the known occurrences', () => {
  const r = backtest(hand, rrg, S);
  assert.deepEqual(r.occurrences.map(o => o.date), ['2024-01-03', '2024-01-11']);
});
test('wick breakout and close confirmation are different', () => {
  const b = Object.fromEntries(backtest(hand, rrg, S).breakouts.map(x => [x.kind, x.count]));
  assert.deepEqual(b, { highBreak: 2, closeAbove: 1, lowBreak: 0, closeBelow: 0 });
  const at = (type: 'breakHigh'|'closeAbove') => backtest(hand, { ...rrg, confirm: { count: 1, color: 'any', conditions: [{ type, ref: 1 }] } }, S).occurrences.map(o => o.date);
  assert.deepEqual(at('breakHigh'), ['2024-01-04', '2024-01-12']);
  assert.deepEqual(at('closeAbove'), ['2024-01-12']);
});
test('forward return, MFE, MAE, drawdown, median', () => {
  const r = backtest(hand, rrg, S), [a, b] = r.occurrences;
  const eq = (x: number, y: number) => assert.ok(Math.abs(x - y) < 1e-9, `${x} != ${y}`);
  eq(a.ret!, (107 / 103 - 1) * 100); eq(a.mfe!, (108 / 103 - 1) * 100); eq(a.mae!, (102 / 103 - 1) * 100); eq(a.maxDD!, (103 / 106 - 1) * 100);
  eq(b.ret!, (99 / 101 - 1) * 100); eq(b.mae!, (98 / 101 - 1) * 100); eq(b.maxDD!, (98 / 104 - 1) * 100);
  eq(r.stats[2].avg, (a.ret! + b.ret!) / 2); eq(r.stats[2].median, r.stats[2].avg);
  assert.equal(r.stats[2].successPct, 50); assert.equal(r.stats[10].n, 0); assert.equal(a.returns[20], null);
});
test('no look-ahead: results on truncated data are a prefix of full results', () => {
  const d = load().candles, p: Pattern = { trend: { dir: 'down', lookback: 3, minPct: 0 }, exactRun: false, setup: [green], confirm: null };
  const full = backtest(d, p, S).occurrences.map(o => o.date);
  assert.ok(full.length > 0);
  for (let n = 5; n <= d.length; n++) assert.deepEqual(backtest(d.slice(0, n), p, S).occurrences.map(o => o.date), full.filter(t => t <= d[n - 1].t));
});
test('incomplete candle excluded; overlap handling; history filter keeps context', () => {
  const d = hand.map(c => ({ ...c })); d[8].provisional = true;
  assert.equal(backtest(d.slice(0, 9), rrg, S).occurrences.length, 1);
  const one: Pattern = { trend: null, exactRun: false, setup: [red], confirm: null };
  assert.equal(backtest(hand, one, S).occurrences.length, 6);
  const skip = backtest(hand, one, { ...S, overlap: 'skip' });
  assert.equal(skip.occurrences.length + skip.skippedOverlap, 6); assert.ok(skip.skippedOverlap > 0);
  assert.deepEqual(backtest(hand, rrg, S, '2024-01-09').occurrences.map(o => o.date), ['2024-01-11']);
});
test('indicators', () => {
  assert.deepEqual(sma([1,2,3,4], 2).slice(1), [1.5,2.5,3.5]);
  assert.equal(ema([1,2,3,4,5], 3)[4], 4);
  assert.equal(rsi(Array.from({ length: 20 }, (_, i) => i), 14)[19], 100);
});
test('the five example questions become the intended rules', () => {
  const run = (q: string, prev = defaultQuery()) => parseQuery(q, prev).query;
  const q1 = run('Last 3 years ke weekly chart me downtrend ke baad pehli green candle bani aur next week green candle ne pehli green candle ka high break kiya. Ye kitni baar hua?');
  assert.deepEqual([q1.timeframe, q1.years, shortPattern(q1.pattern!)], ['1w', 3, 'downtrend → 1G* → confirm 1G*']);
  const q2 = run('Daily chart me 7 consecutive red candles ke baad 8th candle red bani aur 9th candle green bani. History me kitni baar hua aur uske baad kya result raha?');
  assert.equal(shortPattern(q2.pattern!), '7R + 1R + 1G');
  const q3 = run('10 consecutive red candles ke baad green candle bane to next candle us green candle ka high break kare to kya hota hai?');
  assert.equal(shortPattern(q3.pattern!), '10R + 1G → confirm 1 any*');
  const q4 = run('Agar next candle green candle ka low break kare to kya hota hai?', q3);
  assert.deepEqual([q4.pattern!.setup.length, q4.pattern!.confirm!.conditions[0].type], [2, 'breakLow']);
  const q5 = run('Last 5 years me weekly chart par long lower wick wali green candles ke baad next 3 candles ka performance dikhao.');
  assert.deepEqual([q5.settings.horizon, q5.years, q5.pattern!.setup[0].conditions[0].type], [3, 5, 'lowerWick']);
});
test('follow-up questions keep context', () => {
  let q = parseQuery('Reliance weekly chart me last 5 years ka pattern scan karo, 7 red candles ke baad green candle', defaultQuery()).query;
  q = parseQuery('Ab result 5 candles ke baad dikhao.', q).query;
  q = parseQuery('Failed patterns bhi dikhao.', q).query;
  q = parseQuery('7 red candles ki jagah 5 red candles kar do.', q).query;
  assert.deepEqual([q.symbol, q.timeframe, q.years, q.settings.horizon, q.showFailed, shortPattern(q.pattern!)], ['RELIANCE', '1w', 5, 5, true, '5R + 1G']);
});
test('Hindi, close confirmation, and unsupported words are flagged', () => {
  assert.equal(shortPattern(parseQuery('साप्ताहिक चार्ट में 3 लाल कैंडल के बाद हरी कैंडल बने', defaultQuery()).query.pattern!), '3R + 1G');
  const c = parseQuery('red candle ke baad next candle us red candle ke high ke upar close kare', defaultQuery()).query.pattern!;
  assert.equal(c.confirm!.conditions[0].type, 'closeAbove');
  assert.ok(parseQuery('green candle near support', defaultQuery()).questions.some(x => x.includes('support')));
  assert.ok(parseQuery('mausam kaisa hai', defaultQuery()).questions.length > 0);
  assert.equal(findSymbol('infosys bse')?.symbol, 'INFY');
});
test('rule JSON validation', () => {
  assert.deepEqual(validatePattern(rrg), rrg);
  assert.throws(() => validatePattern({ setup: [{ count: 1, color: 'blue', conditions: [] }] }));
});
test('CSV export escapes safely', () => assert.equal(toCSV([['=1+1', 'a,b', -2, null]]), `'=1+1,"a,b",-2,`));
test('Angel One candle mapping and incremental download range', () => {
  assert.deepEqual(toCandles([['2024-01-01T00:00:00+05:30',1,2,1,2,3]])[0], k('2024-01-01',1,2,1,2,3));
  assert.equal(toCandles([['2024-01-01T09:15:00+05:30',1,2,1,2,3]])[0].t, '2024-01-01 09:15');
  assert.deepEqual(['1w','4h','5m'].map(t => downloadBase(t as any)), ['1d','1h','5m']);
  assert.deepEqual(downloadRange(5, null, '2026-12-18'), ['2021-12-18', '2026-12-18']);
  assert.deepEqual(downloadRange(1, { first: '2020-01-01', last: '2026-12-10' }, '2026-12-18'), ['2026-12-09', '2026-12-18']);
  assert.deepEqual(downloadRange(10, { first: '2020-01-01', last: '2026-12-10' }, '2026-12-18'), ['2016-12-18', '2026-12-18']);
});
test('chat: new pattern is shown first, follow-ups run, unknown text is not guessed', () => {
  const metas = [metaOf({ id: 'NSE:RELIANCE:1d', symbol: 'RELIANCE', exchange: 'NSE', base: '1d', candles: hand, source: 'x', kind: 'imported', updatedAt: 'u' })];
  const a = respond('Reliance weekly chart me 3 red candles ke baad green candle', defaultQuery(), false, metas);
  assert.deepEqual([a.message.kind, a.context.symbol, a.context.timeframe], ['rules', 'RELIANCE', '1w']);
  assert.equal(respond('haan', a.context, false, metas).message.kind, 'result');
  const b = respond('Ab result 10 candles ke baad dikhao', a.context, true, metas);
  assert.deepEqual([b.message.kind, b.context.settings.horizon], ['result', 10]);
  const c = respond('3 red candles ki jagah 2 red candles kar do', b.context, true, metas);
  assert.deepEqual([c.message.kind, shortPattern(c.context.pattern!)], ['result', '2R + 1G']);
  assert.equal(respond('5 green candles ke baad red candle', c.context, true, metas).message.kind, 'rules');
  assert.equal(respond('RELIANCE', defaultQuery(), false, metas).message.kind, 'stock');
  assert.equal(respond('help', defaultQuery(), false, metas).message.kind, 'help');
  const u = respond('mausam kaisa hai', c.context, true, metas);
  assert.equal(u.message.kind, 'text'); assert.deepEqual(u.context, c.context);
});
test('Excel export reads back identically and keeps formulas as text', async () => {
  const rows = [['Date','Symbol','Open'], ['2024-01-01','=1+1', 1.5], ['2024-01-02','A&B <x>', null]];
  const t = await parseXLSX(new Uint8Array(await (await toXLSX(rows)).arrayBuffer()));
  assert.deepEqual([t.header, t.rows[0], t.rows[1].slice(0, 2)], [['Date','Symbol','Open'], ['2024-01-01','=1+1',1.5], ['2024-01-02','A&B <x>']]);
});
test('large minute-sized series scans without stack overflow and reports progress', () => {
  const big: Candle[] = Array.from({ length: 400000 }, (_, i) => { const o = 100 + (i % 7), c = i % 3 ? o - 1 : o + 1; return k(String(i).padStart(7, '0'), o, o + 2, o - 2, c); });
  let seen = 0;
  const r = backtest(big, { trend: null, exactRun: false, setup: [red], confirm: null }, S, undefined, () => seen++);
  assert.ok(r.occurrences.length > 150000 && seen > 10 && Number.isFinite(r.maxDDWorst));
});
