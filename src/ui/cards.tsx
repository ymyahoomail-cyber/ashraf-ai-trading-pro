import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Query, DatasetMeta, TF_LABEL, TIMEFRAMES, Timeframe, Exchange, Candle, Msg } from '../types';
import { HORIZONS, BREAK_LABEL, Result, Occurrence } from '../core/backtest';
import { dataWarnings } from '../core/aggregate';
import { nowIST } from '../core/time';
import { describePattern, shortPattern } from '../nlp/describe';
import { validatePattern } from '../nlp/validatePattern';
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

/** Optional AI proposes rules; they are validated and shown for the user to confirm. */
export function AskAI({ text, query, reply }: { text: string; query: Query; reply: CardProps['reply'] }) {
  const { status } = useApp();
  const [busy, setBusy] = useState(false), [err, setErr] = useState('');
  if (!status.ai) return null;
  const system = 'Convert the stock candle question (Hindi, Hinglish or English) into JSON only: {"trend":null|{"dir":"up"|"down","lookback":n,"minPct":n},"setup":[{"count":n,"color":"green"|"red"|"any","conditions":[]}],"confirm":null|{"count":1,"color":"any","conditions":[]},"exactRun":false}. Condition types: {"type":"breakHigh"|"breakLow"|"closeAbove"|"closeBelow","ref":1}, {"type":"bodyPct","op":">="|"<=","value":n}, {"type":"upperWick"|"lowerWick","op":">="|"<=","times":n}, {"type":"change","op":">="|"<=","value":n}, {"type":"volume","op":">"|"<","vs":"prev"|"avg","n":20,"times":n}, {"type":"rsi","op":">="|"<=","value":n,"n":14}, {"type":"ma","kind":"sma"|"ema","n":n,"op":">"|"<"}, {"type":"compare","left":"o|h|l|c|v|body|range|upper|lower","leftAgo":n,"op":">","right":"o|h|l|c|v|body|range|upper|lower|number","rightAgo":n,"mult":n}. If it cannot be expressed exactly, answer {"error":"reason"}.';
  return <div>
    <button disabled={busy} onClick={async () => {
      setBusy(true); setErr('');
      try {
        const out = await streamAI(system, text, () => {}, new AbortController().signal);
        const j = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1));
        if (j.error) throw new Error(j.error);
        reply({ kind: 'rules', query: { ...query, pattern: validatePattern(j) }, text: 'AI ne ye rules suggest kiye hain — scan se pehle dhyan se check karein.' });
      } catch (e) { setErr('AI could not make valid rules: ' + (e as Error).message); }
      setBusy(false);
    }}>{busy ? <><span className="spinner" /> Asking AI…</> : '✨ Ask AI to interpret'}</button>
    {err && <div className="note bad">{err}</div>}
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
      catch (e) { if ((e as Error).name !== 'AbortError')
