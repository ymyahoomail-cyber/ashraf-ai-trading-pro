import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Query, DatasetMeta, TF_LABEL, TIMEFRAMES, Timeframe, Exchange, Candle, Msg } from '../types';
import { HORIZONS, BREAK_LABEL, Result, Occurrence } from '../core/backtest';
import { dataWarnings } from '../core/aggregate';
import { nowIST } from '../core/time';
import { describePattern, shortPattern } from '../nlp/describe';
import { toCSV, mergeCandles } from '../data/validate';
import { db } from '../data/db';
import { Instrument, Tick, searchInstruments, fetchCandles, downloadBase, downloadRange, openStream, streamAI } from '../data/angel';
import { Chart, Overlays, volText } from './Chart';
import { RuleBuilder } from './RuleBuilder';
import { pick, loadSeries, inRange, scan } from './engine';
import { pct, share, cls, saveFile, csvBlob } from './util';
import { useApp } from './ctx';

export interface CardProps { msg: Msg; update: (patch: Partial<Msg>) => void; setContext: (q: Query) => void; reply: (m: Omit<Msg, 'id'|'role'>) => void }

function useSeries(meta: DatasetMeta|null, tf: Timeframe, years: number|null) {
  const [all, setAll] = useState<Candle[]|null>(null);
  useEffect(() => { let on = true; if (!meta) setAll([]); else loadSeries(meta, tf).then(c => on && setAll(c)); return () => { on = false; }; }, [meta?.id, meta?.updatedAt, tf]);
  return useMemo(() => all ? inRange(all, years) : null, [all, years]);
}
function ChartBlock({ candles, markers = [], focus = null, ltp, symbol }: { candles: Candle[]; markers?: { index: number; kind: Occurrence['outcome'] }[]; focus?: { index: number; n: number }|null; ltp?: number; symbol?: string }) {
  const { theme } = useApp();
  const [show, setShow] = useState<Overlays>({ sma: true, ema: false, bb: false, rsi: false, macd: false, st: true });
  return (
    <div className="chartsec">
      <div className="chips">{(Object.keys(show) as (keyof Overlays)[]).map(k => <button key={k} className={show[k] ? 'on' : ''} onClick={() => setShow({ ...show, [k]: !show[k] })}>{{ sma: 'SMA', ema: 'EMA', bb: 'Bollinger', rsi: 'RSI', macd: 'MACD', st: 'Supertrend' }[k]}</button>)}</div>
      <Chart candles={candles} markers={markers} show={show} focus={focus} ltp={ltp} theme={theme} symbol={symbol} />
    </div>
  );
}

/** Download / update from Angel One. */
function Download({ query, meta, setContext }: { query: Query; meta: DatasetMeta|null; setContext: (q: Query) => void }) {
  const { status, refreshData, refreshStatus, go } = useApp();
  const [found, setFound] = useState<Instrument[]|null>(null), [busy, setBusy] = useState(''), [note, setNote] = useState('');
  const abort = useRef<AbortController|null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  if (!status.server || !status.marketData) return <p className="muted">{meta ? 'To update market data, ' : 'No data on this device yet. Attach a CSV/XLSX with ＋, or '}<a onClick={() => go('angel')}>check data source</a>.</p>;
  async function run(ins?: Instrument) {
    setNote(''); abort.current = new AbortController();
    try {
      if (!ins) {
        setBusy('Searching…');
        const list = await searchInstruments(query.symbol, abort.current.signal);
        ins = list.find(i => i.symbol === query.symbol && i.exchange === query.exchange);
        if (!ins) { setFound(list); setNote(list.length ? '' : 'No matching NSE/BSE stock.'); return; }
      }
      setFound(null);
      const base = downloadBase(query.timeframe), id = `${ins.exchange}:${ins.symbol}:${base}`, old = await db.dataset(id);
      if (old && old.kind === 'imported' && !old.source.includes('API') && !confirm(`Merge downloaded market data into your imported ${ins.symbol} data? Candles with the same date will be replaced.`)) return;
      const [from, to] = downloadRange(query.years, old?.candles.length ? { first: old.candles[0].t, last: old.candles[old.candles.length - 1].t } : null);
      setBusy(`Downloading ${TF_LABEL[base]} ${from} → ${to}…`);
      const got = await fetchCandles(ins, base, from, to, abort.current.signal);
      if (!got.candles.length) { setNote('No candles returned for this range. Try another date range or import a CSV.'); return; }
      const merged = mergeCandles(old?.candles ?? [], got.candles);
      await db.putDataset({ id, symbol: ins.symbol, exchange: ins.exchange, base, token: ins.token, candles: merged.candles, source: old?.kind === 'imported' ? 'Downloaded market data + imported file' : 'Downloaded historical market data', kind: 'historical', updatedAt: new Date().toISOString() });
      await refreshData();
      setNote(`${merged.added} new candle(s).${got.truncated ? ' Request limit reached; older history not included.' : ''}`);
      if (ins.symbol !== query.symbol || ins.exchange !== query.exchange) setContext({ ...query, symbol: ins.symbol, exchange: ins.exchange });
    } catch (e) {
      if ((e as Error).name !== 'AbortError') { setNote((e as Error).message); refreshStatus(); }
    } finally { setBusy(''); }
  }
  return <div>
    <div className="row">
      {busy ? <><span className="muted"><span className="spinner" /> {busy}</span><button onClick={() => abort.current?.abort()}>Cancel</button></>
        : <button onClick={() => run()}>⭳ {meta ? 'Update market data' : 'Download market data'}</button>}
    </div>
    {found && <div className="found">{found.map(i => <button key={i.exchange + i.token} onClick={() => run(i)}><b>{i.symbol}</b> {i.exchange} – {i.name}</button>)}</div>}
    {note && <div className="note">{note}</div>}
  </div>;
}

function Live({ meta, query, onPrice }: { meta: DatasetMeta|null; query: Query; onPrice: (p: number|undefined) => void }) {
  const { status } = useApp();
  const [on, setOn] = useState(false), [tick, setTick] = useState<Tick|null>(null), [state, setState] = useState(''), [err, setErr] = useState('');
  useEffect(() => {
    if (!on) return;
    let close = () => {}, dead = false, ins: { exchange: Exchange; token: string }|null = null;
    const start = () => { close(); if (ins && !document.hidden) close = openStream(ins, t => { setTick(t); onPrice(t.ltp); }, setState); };
    (async () => {
      try {
        ins = meta?.token ? { exchange: meta.exchange, token: meta.token } : (await searchInstruments(query.symbol)).find(i => i.symbol === query.symbol && i.exchange === query.exchange) ?? null;
        if (dead) return;
        if (!ins) return setErr('Stock not found. Try the NSE/BSE symbol or import a CSV.');
        start();
      } catch (e) { setErr((e as Error).message); }
    })();
    const visibility = () => { if (document.hidden) { close(); close = () => {}; setState('paused'); } else start(); };
    document.addEventListener('visibilitychange', visibility);
    return () => { dead = true; close(); document.removeEventListener('visibilitychange', visibility); onPrice(undefined); setTick(null); };
  }, [on]);
  if (!status.connected) return null;
  const fresh = !!tick && state === 'connected' && Date.now() - tick.time < 60000;
  return <div className="live">
    <button onClick={() => { setErr(''); setOn(!on); }}>{on ? '■ Stop live' : '▶ Live price'}</button>
    {on && <span className={'badge ' + (fresh ? 'livebadge' : '')}>{fresh ? '● LIVE' : state === 'connected' ? (tick ? 'LAST TRADE (market quiet or closed)' : 'waiting for first tick…') : state || 'connecting…'}</span>}
    {on && tick && <div className="liveq"><span className="price">₹{tick.ltp.toFixed(2)}</span>
      {tick.prevClose ? <span className={cls(tick.ltp - tick.prevClose)}>{pct((tick.ltp / tick.prevClose - 1) * 100)}</span> : null}
      <div className="muted">Day O {tick.open} · H {tick.high} · L {tick.low} · Vol {volText(tick.volume ?? NaN)} · trade time {nowIST(new Date(tick.time))} IST · Angel One WebSocket</div></div>}
    {err && <div className="note bad">{err}</div>}
  </div>;
}

export function StockCard({ msg, setContext }: CardProps) {
  const { metas } = useApp();
  const [query, setQuery] = useState(msg.query!);
  const [price, setPrice] = useState<number>();
  const meta = pick(metas, query);
  const candles = useSeries(meta, query.timeframe, query.years);
  const last = candles?.[candles.length - 1], prev = candles?.[candles.length - 2];
  const change = (q: Query) => { setQuery(q); setContext(q); };
  return <div>
    <div className="stockhead"><h3>{query.symbol} <small>{query.exchange}</small></h3>
      <select aria-label="Timeframe" className="tf" value={query.timeframe} onChange={e => change({ ...query, timeframe: e.target.value as Timeframe })}>{TIMEFRAMES.map(t => <option key={t} value={t}>{TF_LABEL[t]}</option>)}</select></div>
    {candles === null ? <div className="skeleton tall" /> : last && meta ? <>
      <div className="quote"><span className="price">₹{last.c.toFixed(2)}</span>{prev && <span className={cls(last.c - prev.c)}>{pct((last.c / prev.c - 1) * 100)}</span>}<span className="badge">{meta.source.includes('API') ? 'CACHED · not live' : 'IMPORTED · not live'}</span></div>
      <dl className="grid">
        <div><dt>Open</dt><dd>{last.o}</dd></div><div><dt>High</dt><dd>{last.h}</dd></div><div><dt>Low</dt><dd>{last.l}</dd></div>
        <div><dt>Close</dt><dd>{last.c}</dd></div><div><dt>Volume</dt><dd>{volText(last.v)}</dd></div><div><dt>Prev close</dt><dd>{prev?.c ?? '–'}</dd></div>
      </dl>
      <p className="muted">Candle {last.t} IST{last.provisional ? ' (incomplete)' : ''} · {meta.source} · stored {nowIST(new Date(meta.updatedAt))} · {candles.length} candles from {candles[0].t}</p>
      {dataWarnings(candles, query.timeframe).map(w => <div className="note warn" key={w}>⚠ {w}</div>)}
      <ChartBlock candles={candles} ltp={price} symbol={query.symbol} />
    </> : <p className="muted">No {TF_LABEL[query.timeframe]} data for {query.symbol} on this device.</p>}
    <Live meta={meta} query={query} onPrice={setPrice} />
    <Download query={query} meta={meta} setContext={change} />
  </div>;
}

export function RulesCard({ msg, update, setContext, reply }: CardProps) {
  const { metas } = useApp();
  const query = msg.query!;
  const set = (q: Query) => { update({ query: q }); setContext(q); };
  const meta = query.symbol ? pick(metas, query) : null;
  return <div>
    <p>{msg.text ?? 'Maine ise in rules me samjha. Check karke scan chalayiye.'}</p>
    {query.pattern?.setup.length ? <ol className="rules">{describePattern(query.pattern).map(l => <li key={l}>{l}</li>)}</ol> : <p className="muted">No candle steps yet.</p>}
    <p className="muted">{query.symbol || 'No stock yet'} {query.symbol && query.exchange} · {TF_LABEL[query.timeframe]} · {query.years ? `last ${query.years} year(s)` : 'all stored history'} · result after {query.settings.horizon} candles</p>
    {msg.warnings?.map(w => <div className="note bad" key={w}>❓ {w}</div>)}
    {!!msg.notes?.length && <details><summary>Assumptions ({msg.notes.length})</summary><ul>{msg.notes.map(a => <li key={a}>{a}</li>)}</ul></details>}
    <details><summary>Edit rules</summary>
      <RuleBuilder pattern={query.pattern} onChange={pattern => set({ ...query, pattern })} />
      <div className="row">
        <label className="mini">Result after (candles)<input type="number" min={1} max={250} value={query.settings.horizon} onChange={e => set({ ...query, settings: { ...query.settings, horizon: Math.max(1, Math.min(250, Math.round(+e.target.value) || 1)) } })} /></label>
        <label className="mini">Sideways band ±%<input type="number" min={0} step={0.1} value={query.settings.sidewaysPct} onChange={e => set({ ...query, settings: { ...query.settings, sidewaysPct: Math.max(0, +e.target.value || 0) } })} /></label>
        <label className="mini">Overlapping signals<select value={query.settings.overlap} onChange={e => set({ ...query, settings: { ...query.settings, overlap: e.target.value as 'all'|'skip' } })}><option value="all">Count all</option><option value="skip">Skip overlaps</option></select></label>
      </div>
    </details>
    {meta ? <button className="primary wide run" disabled={!query.pattern?.setup.length} onClick={() => { update({ ran: true }); reply({ kind: 'result', query }); }}>{msg.ran ? 'Run again' : 'Run scan'}</button>
      : query.symbol ? <Download query={query} meta={null} setContext={set} /> : null}
  </div>;
}

/** Real AI Assistant: supports both multi-stock screening (/api/screen) and exact single-stock candle stats. */
function isScreenerQuery(q: string): boolean {
  return /\b(kis\s+stock|kaun\s*sa\s+stock|kaunse\s+stock|which\s+stock|stocks?|screener|screen|aaj|today|break\s*out|break\s*down|gainer|loser|girawat|uchhal|hammer|doji|shooting\s*star|marubozu|candle|pattern|high|low|nifty|sensex|top|bottom)\b|%|किस\s*स्टॉक|कौन\s*सा\s*स्टॉक|आज|ब्रेकआउट|गिरावट|उछाल/i.test(q);
}

function buildCandleStats(candles: Candle[], question: string) {
  let green = 0, red = 0, flat = 0, altCount = 0;
  let curG = 0, curR = 0, maxG = 0, maxGEnd = '', maxR = 0, maxREnd = '';
  const gStreaks: Record<number, number> = {}, rStreaks: Record<number, number> = {};
  let maxRAfterG = 0, maxRAfterGDate = '', maxGAfterR = 0, maxGAfterRDate = '';
  let hammers = 0, shooters = 0, dojis = 0, marubozus = 0;
  const hammerDates: string[] = [], shooterDates: string[] = [], dojiDates: string[] = [], maruDates: string[] = [];
  let prevDir: 'G'|'R'|'F' = 'F';
  let altRun = 0;

  const numMatch = question.match(/\b(\d+(?:\.\d+)?)\b/);
  const targetPrice = numMatch ? Number(numMatch[1]) : null;
  let nearCount = 0, nearUp = 0, nearDown = 0;
  const nearDates: string[] = [];

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const dir: 'G'|'R'|'F' = c.c > c.o ? 'G' : c.c < c.o ? 'R' : 'F';
    if (dir === 'G') { green++; curG++; if (curR > 0) { rStreaks[curR] = (rStreaks[curR] || 0) + 1; curR = 0; } if (curG > maxG) { maxG = curG; maxGEnd = c.t; } }
    else if (dir === 'R') { red++; curR++; if (curG > 0) { gStreaks[curG] = (gStreaks[curG] || 0) + 1; curG = 0; } if (curR > maxR) { maxR = curR; maxREnd = c.t; } }
    else { flat++; if (curG > 0) { gStreaks[curG] = (gStreaks[curG] || 0) + 1; curG = 0; } if (curR > 0) { rStreaks[curR] = (rStreaks[curR] || 0) + 1; curR = 0; } }

    if (dir === 'R' && prevDir === 'G') {
      let len = 0; while (i + len < candles.length && candles[i + len].c < candles[i + len].o) len++;
      if (len > maxRAfterG) { maxRAfterG = len; maxRAfterGDate = c.t; }
    }
    if (dir === 'G' && prevDir === 'R') {
      let len = 0; while (i + len < candles.length && candles[i + len].c > candles[i + len].o) len++;
      if (len > maxGAfterR) { maxGAfterR = len; maxGAfterRDate = c.t; }
    }
    if (dir !== 'F' && prevDir !== 'F' && dir !== prevDir) { altRun++; if (altRun >= 3) altCount++; } else if (dir !== 'F') altRun = 1;
    prevDir = dir;

    const range = c.h - c.l, body = Math.abs(c.c - c.o);
    const upper = c.h - Math.max(c.o, c.c), lower = Math.min(c.o, c.c) - c.l;
    if (range > 0) {
      if (body / range <= 0.1) { dojis++; if (dojiDates.length < 5) dojiDates.push(c.t); }
      if (body > 0 && lower >= 2 * body && upper <= 0.5 * body) { hammers++; if (hammerDates.length < 5) hammerDates.push(c.t); }
      if (body > 0 && upper >= 2 * body && lower <= 0.5 * body) { shooters++; if (shooterDates.length < 5) shooterDates.push(c.t); }
      if (body / range >= 0.85) { marubozus++; if (maruDates.length < 5) maruDates.push(c.t); }
    }
    if (targetPrice && targetPrice > 0 && c.c >= targetPrice * 0.9 && c.c <= targetPrice * 1.1) {
      nearCount++; if (nearDates.length < 5) nearDates.push(`${c.t} (₹${c.c})`);
      if (i + 5 < candles.length) { if (candles[i + 5].c > c.c) nearUp++; else if (candles[i + 5].c < c.c) nearDown++; }
    }
  }
  if (curG > 0) gStreaks[curG] = (gStreaks[curG] || 0) + 1;
  if (curR > 0) rStreaks[curR] = (rStreaks[curR] || 0) + 1;

  const first = candles[0], last = candles[candles.length - 1];
  return {
    totalCandles: candles.length,
    from: first?.t, to: last?.t, latestClose: last?.c,
    greenCandles: green, redCandles: red, flatCandles: flat,
    longestGreenStreak: { count: maxG, endedOn: maxGEnd },
    longestRedStreak: { count: maxR, endedOn: maxREnd },
    maxRedStreakAfterOneGreen: { count: maxRAfterG, startedOn: maxRAfterGDate },
    maxGreenStreakAfterOneRed: { count: maxGAfterR, startedOn: maxGAfterRDate },
    alternatingSequences4Plus: altCount,
    greenStreakDistribution: gStreaks,
    redStreakDistribution: rStreaks,
    patterns: {
      doji: { count: dojis, sampleDates: dojiDates },
      hammer: { count: hammers, sampleDates: hammerDates },
      shootingStar: { count: shooters, sampleDates: shooterDates },
      marubozu: { count: marubozus, sampleDates: maruDates },
    },
    ...(targetPrice ? { priceNearCheck: { targetPrice, band: '±10%', candleCount: nearCount, next5CandlesUp: nearUp, next5CandlesDown: nearDown, sample: nearDates } } : {}),
  };
}

export function AskAI({ text, query }: { text: string; query: Query; reply?: CardProps['reply'] }) {
  const { status, metas } = useApp();
  const [answer, setAnswer] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [mode, setMode] = useState<'screen'|'stock'|'none'>('none');
  const abort = useRef<AbortController|null>(null);
  const meta = query.symbol ? pick(metas, query) : null;

  async function ask(refresh = false) {
    setBusy(true); setErr(''); setAnswer('');
    abort.current?.abort();
    abort.current = new AbortController();
    try {
      const wantScreen = isScreenerQuery(text) || !meta;
      let system = 'You are Ashraf AI Trading Assistant. Answer in clear, concise Hinglish/English using ONLY the exact numbers in the JSON data provided. Never invent or guess numbers. No buy/sell advice.';
      let dataContext: any = null;

      if (wantScreen) {
        setMode('screen');
        const r = await fetch(`/api/screen${refresh ? '?refresh=1' : ''}`, { signal: abort.current.signal });
        if (!r.ok) throw new Error(`Screener failed (${r.status})`);
        const s = await r.json();
        dataContext = { screenerUpdatedAt: s.updatedAt, totalScanned: s.count, stocks: s.items };
        system += ' Each stock object has symbol, date, o, h, l, c, prevClose, changePct, fromDayHighPct (negative means dropped from day high), brokePrevHigh, brokePrevLow, breakout20d, breakdown20d, and patterns array (green, red, doji, hammer, shootingStar, marubozu). List every matching stock cleanly with its exact % or price.';
      } else if (meta) {
        setMode('stock');
        const all = await loadSeries(meta, query.timeframe);
        const scoped = inRange(all, query.years);
        if (scoped.length) {
          dataContext = { symbol: query.symbol, exchange: query.exchange, timeframe: query.timeframe, ...buildCandleStats(scoped, text) };
        }
      } else {
        setMode('none');
        dataContext = { note: 'No local stock candle data loaded yet.' };
      }

      const userPrompt = `User question: ${text}\n\nComputed market data:\n${JSON.stringify(dataContext)}`;
      await streamAI(system, userPrompt, setAnswer, abort.current.signal);
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setErr('AI error: ' + (e as Error).message);
    }
    setBusy(false);
  }

  useEffect(() => {
    if (status.ai) ask(false);
    return () => abort.current?.abort();
  }, [text, status.ai]);

  if (!status.ai) return null;
  return <div style={{ marginTop: 8 }}>
    {busy && !answer && <div className="muted"><span className="spinner" /> {mode === 'screen' ? 'Stocks scan kar raha hoon…' : 'Data check karke jawab bana raha hoon…'}</div>}
    {answer && <div className="note pre">{answer}<div className="muted" style={{ marginTop: 6 }}>{mode === 'screen' ? 'Based on daily multi-stock screener (/api/screen)' : mode === 'stock' ? `Based on ${query.symbol} (${query.timeframe}) stored data` : 'No local data loaded yet'}</div></div>}
    {err && <div className="note bad">{err}</div>}
    {!busy && <div className="row" style={{ marginTop: 6 }}>
      <button onClick={() => ask(false)}>↻ Ask again</button>
      <button onClick={() => ask(true)}>⟳ Refresh scan</button>
    </div>}
  </div>;
}

function Explain({ query, r }: { query: Query; r: Result }) {
  const { status } = useApp();
  const [text, setText] = useState(''), [busy, setBusy] = useState(false);
  const abort = useRef<AbortController|null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  if (!status.ai) return null;
  return <div>
    <button onClick={async () => {
      if (busy) return abort.current?.abort();
      setBusy(true); setText(''); abort.current = new AbortController();
      const facts = { stock: query.symbol, timeframe: query.timeframe, rules: describePattern(query.pattern!), from: r.from, to: r.to, occurrences: r.occurrences.length, horizons: r.stats, nextCandle: r.breakouts, mfeAvg: r.mfeAvg, maeAvg: r.maeAvg };
      try { await streamAI('You explain a backtest to an Indian retail user in simple Hinglish. Use ONLY the numbers in the JSON; never calculate or invent numbers. Mention sample size. No buy/sell advice. Under 150 words.', JSON.stringify(facts), setText, abort.current.signal); }
      catch (e) { if ((e as Error).name !== 'AbortError') setText('⚠ ' + (e as Error).message); }
      setBusy(false);
    }}>{busy ? '■ Stop' : '✨ Explain with AI'}</button>
    {text && <div className="note pre">{text}<div className="muted">AI-written text. Trust the tables, not the wording.</div></div>}
  </div>;
}

export function ResultCard({ msg, setContext }: CardProps) {
  const { metas } = useApp();
  const [query, setQuery] = useState(msg.query!);
  const meta = pick(metas, query);
  const candles = useSeries(meta, query.timeframe, query.years);
  const [r, setR] = useState<Result|null>(null), [progress, setProgress] = useState(0), [error, setError] = useState(''), [run, setRun] = useState(0);
  const [focus, setFocus] = useState<{ index: number; n: number }|null>(null), [detail, setDetail] = useState<Occurrence|null>(null);
  const [limit, setLimit] = useState(10), [saved, setSaved] = useState(false);
  const cancel = useRef(() => {}), box = useRef<HTMLDivElement>(null);
  const signature = JSON.stringify([query.symbol, query.exchange, query.timeframe, query.years, query.pattern, query.settings]);
  useEffect(() => {
    if (!meta || !query.pattern?.setup.length) return;
    let on = true; setR(null); setError(''); setProgress(0);
    const job = scan(meta, query, p => on && setProgress(p));
    cancel.current = job.cancel;
    job.promise.then(async res => {
      if (!on) return; setR(res);
      const old = await db.historyItem(signature);
      setSaved(!!old?.saved);
      await db.putHistory({ ...old, id: signature, symbol: query.symbol, exchange: query.exchange, timeframe: query.timeframe, description: shortPattern(query.pattern!), analysedAt: nowIST(), period: `${res.from} to ${res.to}`, occurrences: res.occurrences.length, query, datasetId: meta.id });
    }).catch(e => on && setError(e.message === 'cancelled' ? 'Scan cancelled.' : e.message));
    return () => { on = false; };
  }, [signature, meta?.id, meta?.updatedAt, run]);

  const shown = useMemo(() => r ? (query.showFailed ? r.occurrences.filter(o => o.outcome === 'bearish' || o.outcome === 'sideways') : r.occurrences) : [], [r, query.showFailed]);
  const at = useMemo(() => new Map((candles ?? []).map((c, i) => [c.t, i])), [candles]);
  const markers = useMemo(() => shown.map(o => ({ index: at.get(o.date) ?? -1, kind: o.outcome })), [shown, at]);
  if (!meta) return <div><p>No {TF_LABEL[query.timeframe]} data for {query.symbol} on this device.</p><Download query={query} meta={null} setContext={q => { setQuery(q); setContext(q); }} /></div>;
  if (error) return <div><div className="note bad">{error}</div><button onClick={() => setRun(run + 1)}>Run again</button></div>;
  if (!r || !candles) return <div className="scanning">
    <p><span className="spinner" /> Scanning {query.symbol} {TF_LABEL[query.timeframe]}… {Math.round(progress * 100)}%</p>
    <div className="bar"><i style={{ width: `${Math.max(4, progress * 100)}%` }} /></div>
    <button onClick={() => cancel.current()}>Cancel</button></div>;

  const h = query.settings.horizon, st = r.stats[h];
  const hs = [...new Set([...HORIZONS, h])].sort((a, b) => a - b);
  const rows = () => [
    ['Symbol','Exchange','Timeframe','Source','Data range','Rules'],
    [query.symbol, query.exchange, query.timeframe, meta.source, `${r.from} to ${r.to}`, describePattern(query.pattern!).join(' | ')],
    [],
    ['Pattern start','Signal candle','Entry (close)','Outcome at horizon','Horizon','MFE %','MAE %','Max drawdown %', ...hs.map(x => `Return ${x} candles %`), ...Object.values(BREAK_LABEL).map(l => 'Next: ' + l)],
    ...shown.map(o => [o.startDate, o.date, o.entry, o.outcome ?? 'pending', h, o.mfe, o.mae, o.maxDD, ...hs.map(x => o.returns[x]), ...(Object.keys(BREAK_LABEL) as (keyof typeof BREAK_LABEL)[]).map(k => o.next ? (o.next[k] ? 'yes' : 'no') : '')]),
  ];
  const name = `${query.symbol}_${query.timeframe}_occurrences`;
  return <div className="result" ref={box}>
    <p><b>{query.symbol}</b> {TF_LABEL[query.timeframe]}: pattern <b><span className="occ">{r.occurrences.length}</span> baar</b> mila ({r.from} to {r.to}).{st.n ? <> {h} candle baad {st.bullish} bullish, {st.bearish} bearish, {st.sideways} sideways.</> : ' Is horizon ke liye abhi koi result nahi.'}</p>
    <details><summary>Rules used</summary><ol className="rules">{describePattern(query.pattern!).map(l => <li key={l}>{l}</li>)}</ol></details>
    {msg.warnings?.map(w => <div className="note bad" key={w}>❓ {w}</div>)}
    <dl className="grid">
      <div><dt>Occurrences</dt><dd>{r.occurrences.length}</dd></div>
      <div><dt>Evaluated</dt><dd>{st.n}</dd></div>
      <div><dt>Success (bullish)</dt><dd>{share(st.successPct)}</dd></div>
      <div><dt>Average return</dt><dd className={cls(st.avg)}>{pct(st.avg)}</dd></div>
      <div><dt>Median return</dt><dd className={cls(st.median)}>{pct(st.median)}</dd></div>
      <div><dt>Frequency</dt><dd>{share(r.frequencyPct)}</dd></div>
      <div><dt>Avg / median MFE</dt><dd>{pct(r.mfeAvg)} / {pct(r.mfeMedian)}</dd></div>
      <div><dt>Avg / median MAE</dt><dd>{pct(r.maeAvg)} / {pct(r.maeMedian)}</dd></div>
      <div><dt>Worst drawdown</dt><dd>{pct(r.maxDDWorst)}</dd></div>
    </dl>
    {st.n > 0 && <div className="dist" aria-label="Outcome distribution"><i className="bgup" style={{ flex: st.bullish }} /><i className="bgside" style={{ flex: st.sideways }} /><i className="bgdown" style={{ flex: st.bearish }} /></div>}
    {st.n < 30 && <div className="note warn">Small sample ({st.n}). Under about 30 cases, percentages are unreliable.</div>}
    <ChartBlock candles={candles} markers={markers} focus={focus} symbol={query.symbol} />
    <h4>Forward returns</h4>
    <div className="scroll"><table><thead><tr><th>After</th><th>n</th><th>Bull</th><th>Bear</th><th>Side</th><th>Success</th><th>Avg</th><th>Median</th></tr></thead>
      <tbody>{hs.map(x => { const s = r.stats[x]; return <tr key={x} className={x === h ? 'sel' : ''}><td>{x}</td><td>{s.n}</td><td>{s.bullish}</td><td>{s.bearish}</td><td>{s.sideways}</td><td>{share(s.successPct)}</td><td className={cls(s.avg)}>{pct(s.avg)}</td><td className={cls(s.median)}>{pct(s.median)}</td></tr>; })}</tbody></table></div>
    <h4>Next candle: breakout vs close confirmation</h4>
    <div className="scroll"><table><thead><tr><th>Next candle did</th><th>Times</th><th>Share</th><th>n</th><th>Success</th><th>Avg</th><th>Median</th></tr></thead>
      <tbody>{r.breakouts.map(b => <tr key={b.kind}><td>{BREAK_LABEL[b.kind]}</td><td>{b.count}</td><td>{share(b.count / b.of * 100)}</td><td>{b.stats.n}</td><td>{share(b.stats.successPct)}</td><td className={cls(b.stats.avg)}>{pct(b.stats.avg)}</td><td className={cls(b.stats.median)}>{pct(b.stats.median)}</td></tr>)}</tbody></table></div>
    <p className="muted">All {r.breakouts[0]?.of ?? 0} setup matches{query.pattern!.confirm ? ' (confirmation rule not applied here)' : ''}; return from the next candle's close, {h} candles forward.</p>
    <h4>{query.showFailed ? 'Failed (not bullish) occurrences' : 'Occurrences'} ({shown.length})</h4>
    <label className="check"><input type="checkbox" checked={query.showFailed} onChange={e => { const q = { ...query, showFailed: e.target.checked }; setQuery(q); setContext(q); }} /> only failed</label>
    {detail && <div className="detail">
      <div className="condhead"><b>{detail.date}</b><button onClick={() => setDetail(null)}>✕</button></div>
      <p>Started {detail.startDate} · entry ₹{detail.entry} · MFE {pct(detail.mfe)} · MAE {pct(detail.mae)} · drawdown {pct(detail.maxDD)}</p>
      <p>{hs.map(x => <span className="pill" key={x}>{x}: <b className={cls(detail.returns[x])}>{pct(detail.returns[x])}</b></span>)}</p>
    </div>}
    <div className="scroll"><table><thead><tr><th>Signal date</th><th>Entry</th><th>Return</th><th>MFE</th><th>MAE</th></tr></thead>
      <tbody>{shown.slice(-limit).reverse().map(o => <tr key={o.date + o.startDate} onClick={() => { setDetail(o); setFocus({ index: at.get(o.date) ?? 0, n: Date.now() }); box.current?.querySelector('.chartsec')?.scrollIntoView({ block: 'nearest' }); }}>
        <td>{o.date}</td><td>{o.entry}</td><td className={cls(o.ret)}>{o.ret === null ? 'pending' : pct(o.ret)}</td><td>{pct(o.mfe)}</td><td>{pct(o.mae)}</td></tr>)}</tbody></table></div>
    {shown.length > limit && <button className="wide" onClick={() => setLimit(limit + 100)}>Show more</button>}
    <div className="row">
      <button className="export" onClick={() => saveFile(name + '.csv', csvBlob(toCSV(rows())))}>⭳ CSV</button>
      <button className="exportx" onClick={async () => saveFile(name + '.xlsx', await (await import('../data/xlsxWrite')).toXLSX(rows()))}>⭳ Excel</button>
      <button className="save" onClick={async () => { const item = await db.historyItem(signature); if (item) { await db.putHistory({ ...item, saved: !saved }); setSaved(!saved); } }}>{saved ? '★ Saved' : '☆ Save analysis'}</button>
    </div>
    <Explain query={query} r={r} />
    <details><summary>How this is calculated</summary><ul className="muted">
      <li>Plain code, no AI estimates. Each rule reads only the signal candle and earlier ones.</li>
      <li>Entry = signal candle close (confirmation candle if set). Return after N = close N candles later ÷ entry − 1.</li>
      <li>Bullish above +{query.settings.sidewaysPct}%, bearish below −{query.settings.sidewaysPct}%, else sideways. Success is not a trading win rate (no costs or stop-loss).</li>
      <li>{r.barsScanned} completed candles scanned; {r.excludedProvisional} incomplete excluded; {r.pending} signal(s) too recent; {r.skippedOverlap} overlapping skipped{query.pattern!.confirm ? `; setup seen ${r.setupCount} times` : ''}.</li>
      <li>Sequential non-overlapping trades: {r.tradeCount}, drawdown {pct(r.tradeDD)}. Source: {meta.source}.</li>
    </ul></details>
  </div>;
}
