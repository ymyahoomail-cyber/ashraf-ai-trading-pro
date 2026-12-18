import React, { useEffect, useState } from 'react';
import { Exchange, Timeframe, TIMEFRAMES, TF_LABEL, Candle, DatasetMeta } from '../types';
import { findSymbol } from '../data/symbols';
import { db } from '../data/db';
import { readTables, Table } from '../data/files';
import { detectColumns, Mapping, REQUIRED, ColKey } from '../data/columns';
import { toGroups, guessTimeframe, mergeCandles, detectOrder, Report, DateOrder } from '../data/validate';
import { useApp } from './ctx';

interface Pending { table: Table; mapping: Mapping; symbol: string; order: DateOrder; ambiguous: boolean; base: Timeframe|'' }
const ready = (p: Pending) => REQUIRED.every(k => p.mapping[k] !== undefined) && (p.mapping.symbol !== undefined || !!p.symbol);

/** CSV / XLSX / bhavcopy ZIP import with validation. Used in chat (attach button) and on the Market Data page. */
export default function ImportPanel({ files, onDone }: { files: File[]|null; onDone?: (summary: string, first: DatasetMeta|null) => void }) {
  const { refreshData } = useApp();
  const [exchange, setExchange] = useState<Exchange>('NSE');
  const [pending, setPending] = useState<Pending[]>([]);
  const [report, setReport] = useState<string[]>([]);
  const [working, setWorking] = useState(false), [error, setError] = useState('');
  useEffect(() => { if (files?.length) choose(files); }, [files]);

  async function choose(list: File[]) {
    setError(''); setReport([]); setWorking(true);
    const out: Pending[] = [];
    for (const f of list) {
      try {
        for (const table of await readTables(f.name, await f.arrayBuffer())) {
          const mapping = detectColumns(table.header);
          const symbol = findSymbol(f.name.replace(/[_.-]+/g, ' '))?.symbol ?? '';
          const d = detectOrder(table.rows.map(r => mapping.date === undefined ? '' : r[mapping.date]));
          if (d.conflict) { setError(`${f.name}: dates mix DD/MM and MM/DD formats. Fix the file.`); continue; }
          out.push({ table, mapping, symbol, order: d.order, ambiguous: d.ambiguous, base: '' });
        }
      } catch (e) { setError(`${f.name}: ${(e as Error).message}`); }
    }
    setPending(out); setWorking(false);
    if (out.length && out.every(p => ready(p) && p.mapping.symbol !== undefined && !p.ambiguous)) await importAll(out);
  }

  async function importAll(list: Pending[]) {
    setWorking(true); setError('');
    try {
      const bySymbol = new Map<string, { candles: Candle[]; base: Timeframe; reports: Report[]; files: string[] }>();
      const lines: string[] = [];
      for (const p of list) for (const g of toGroups(p.table.rows, p.mapping, p.symbol, p.order)) {
        if (g.report.errors.length) { lines.push(`${g.symbol} (${p.table.name}): ${g.report.errors.join(' ')} Not imported.`); continue; }
        const k = `${g.symbol}|${p.base}`;
        const e = bySymbol.get(k) ?? { candles: [], base: p.base as Timeframe, reports: [], files: [] };
        e.candles = e.candles.concat(g.candles); e.reports.push(g.report); e.files.push(p.table.name);
        bySymbol.set(k, e);
      }
      let count = 0, firstId = '';
      for (const [k, e] of bySymbol) {
        const symbol = k.split('|')[0];
        const unique = mergeCandles([], e.candles).candles;
        if (!unique.length) { lines.push(`${symbol}: no valid rows. ${e.reports.flatMap(r => r.examples).slice(0, 3).join('; ')}`); continue; }
        let base = e.base || guessTimeframe(unique);
        if (!e.base && unique.length < 3 && unique[0].t.length === 10) base = '1d';
        const id = `${exchange}:${symbol}:${base}`, old = await db.dataset(id);
        const m = mergeCandles(old?.candles ?? [], unique);
        const fromBroker = old?.source.includes('API');
        await db.putDataset({ id, symbol, exchange, base, candles: m.candles, token: old?.token, source: fromBroker ? `${old!.source.replace(' + imported file', '')} + imported file` : `Imported: ${[...new Set(e.files)].slice(0, 2).join(', ')}${new Set(e.files).size > 2 ? '…' : ''}`, kind: 'imported', updatedAt: new Date().toISOString() });
        count++; firstId ||= id;
        if (lines.length < 40) {
          const sum = (f: (r: Report) => number) => e.reports.reduce((a, r) => a + f(r), 0);
          const examples = e.reports.flatMap(r => r.examples);
          lines.push(`${symbol} ${exchange} ${TF_LABEL[base]}: ${m.added} added, ${m.updated} updated, ${m.same + sum(r => r.duplicates)} duplicates ignored` +
            ([['bad dates', sum(r => r.badDate)], ['missing values', sum(r => r.missing)], ['wrong OHLC', sum(r => r.badOhlc)], ['other series', sum(r => r.otherSeries)], ['without volume', sum(r => r.missingVolume)]] as [string, number][]).filter(x => x[1]).map(x => `, ${x[1]} ${x[0]}`).join('') +
            (e.reports.some(r => r.wasUnsorted) ? ', re-sorted by date' : '') + (sum(r => r.conflicts) ? `, ${sum(r => r.conflicts)} conflicting duplicates (later kept)` : '') +
            (examples.length ? ` — ${examples.slice(0, 2).join('; ')}` : ''));
        }
      }
      const summary = [`Imported ${count} stock(s).`, ...lines, ...(count > lines.length ? ['…'] : [])];
      setReport(summary); setPending([]); await refreshData();
      onDone?.(summary.join('\n'), (await db.metas()).find(m => m.id === firstId) ?? null);
    } catch (e) { setError('Import failed: ' + (e as Error).message); }
    setWorking(false);
  }
  const update = (i: number, p: Partial<Pending>) => setPending(pending.map((x, j) => j === i ? { ...x, ...p } : x));

  return (
    <div>
      <div className="row">
        <label className="mini">Exchange of these files<select value={exchange} onChange={e => setExchange(e.target.value as Exchange)}><option>NSE</option><option>BSE</option></select></label>
        {!files && <input id="file" type="file" multiple accept=".csv,.txt,.xlsx,.zip" onChange={e => { choose([...(e.target.files ?? [])]); e.target.value = ''; }} />}
      </div>
      {working && <div className="note"><span className="spinner" /> Reading…</div>}
      {error && <div className="note bad" role="alert">{error}</div>}
      {pending.slice(0, 5).map((p, i) => <div className="leg" key={p.table.name + i}>
        <b>{p.table.name}</b> <small className="muted">{p.table.rows.length} rows</small>
        <div className="row">{(['date','open','high','low','close','volume','symbol','time'] as ColKey[]).map(k => <label className="mini" key={k}>{k}{REQUIRED.includes(k) ? ' *' : ''}
          <select value={p.mapping[k] ?? ''} onChange={e => { const mapping = { ...p.mapping }; if (e.target.value === '') delete mapping[k]; else mapping[k] = +e.target.value;
            const d = k === 'date' && mapping.date !== undefined ? detectOrder(p.table.rows.map(r => r[mapping.date!])) : null;
            update(i, d ? { mapping, order: d.order, ambiguous: d.ambiguous } : { mapping }); }}>
            <option value="">—</option>{p.table.header.map((h, j) => <option key={j} value={j}>{h || `column ${j + 1}`}</option>)}</select></label>)}</div>
        <div className="row">
          {p.mapping.symbol === undefined && <label className="mini">Stock symbol *<input className="sym" value={p.symbol} onChange={e => update(i, { symbol: e.target.value.toUpperCase() })} /></label>}
          <label className="mini">Candle size<select value={p.base} onChange={e => update(i, { base: e.target.value as Timeframe })}><option value="">Auto detect</option>{TIMEFRAMES.map(t => <option key={t} value={t}>{TF_LABEL[t]}</option>)}</select></label>
          <label className="mini">Numeric date order<select value={p.order} onChange={e => update(i, { order: e.target.value as DateOrder, ambiguous: false })}><option value="dmy">DD/MM/YYYY</option><option value="mdy">MM/DD/YYYY</option></select></label>
        </div>
        {p.ambiguous && <div className="note warn">Dates could be DD/MM or MM/DD — please check the date order.</div>}
        <p className="muted">First row: {p.table.rows[0]?.map(String).join(' | ').slice(0, 160)}</p>
      </div>)}
      {pending.length > 0 && <button className="primary wide" id="import" disabled={working || !pending.every(ready)} onClick={() => importAll(pending)}>Import {pending.length} file(s)</button>}
      {report.length > 0 && <div className="note" id="report">{report.map((l, i) => <div key={i}>{l}</div>)}</div>}
    </div>
  );
}
