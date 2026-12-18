import React, { useEffect, useState } from 'react';
import { Chat, TF_LABEL, Timeframe, DatasetMeta, AppSettings } from '../types';
import { db, HistoryItem } from '../data/db';
import { api } from '../data/angel';
import { toCSV } from '../data/validate';
import { exportBackup, importBackup } from '../data/backup';
import ImportPanel from './ImportPanel';
import { saveFile, csvBlob } from './util';
import { useApp } from './ctx';

export function ChatHistory({ chats, current, open, rename, remove }: { chats: Chat[]; current: string; open: (id: string) => void; rename: (id: string, title: string) => void; remove: (id: string) => void }) {
  const [editing, setEditing] = useState(''), [name, setName] = useState(''), [q, setQ] = useState('');
  const list = chats.filter(c => c.messages.length && c.title.toLowerCase().includes(q.toLowerCase()));
  return <section><h2>Chat History</h2>
    <input className="full" placeholder="Search chats" value={q} onChange={e => setQ(e.target.value)} />
    {!list.length && <p className="muted">No chats yet.</p>}
    {list.map(c => <div className="item chatitem" key={c.id}>
      {editing === c.id
        ? <form className="row" onSubmit={e => { e.preventDefault(); if (name.trim()) rename(c.id, name.trim()); setEditing(''); }}><input autoFocus className="grow" value={name} onChange={e => setName(e.target.value)} /><button className="primary">Save</button><button type="button" onClick={() => setEditing('')}>Cancel</button></form>
        : <><button className="link" onClick={() => open(c.id)}><b>{c.title}</b>{c.id === current ? ' (open)' : ''}<br /><small className="muted">{new Date(c.updatedAt).toLocaleString('en-IN')} · {c.messages.length} messages</small></button>
          <div className="row"><button onClick={() => { setEditing(c.id); setName(c.title); }}>Rename</button><button onClick={() => { if (confirm(`Delete chat "${c.title}"?`)) remove(c.id); }}>Delete</button></div></>}
    </div>)}
  </section>;
}

export function Saved({ reopen }: { reopen: (h: HistoryItem) => void }) {
  const [items, setItems] = useState<HistoryItem[]|null>(null), [all, setAll] = useState(false);
  const load = () => db.history().then(h => setItems(h.sort((a, b) => b.analysedAt.localeCompare(a.analysedAt))));
  useEffect(() => { load(); }, []);
  if (!items) return <div className="skeleton tall" />;
  const list = items.filter(h => all || h.saved);
  return <section><h2>Saved Analyses</h2>
    <div className="chips"><button className={!all ? 'on' : ''} onClick={() => setAll(false)}>★ Saved</button><button className={all ? 'on' : ''} onClick={() => setAll(true)}>All analysis history ({items.length})</button></div>
    {!list.length && <p className="muted">{all ? 'Every scan you run appears here.' : 'Press ☆ Save under any result to keep it here.'}</p>}
    {list.map(h => <div className="item" key={h.id}>
      <div><b>{h.title ?? h.symbol}</b> {h.exchange} · {TF_LABEL[h.timeframe as Timeframe]}<br />{h.description}<br /><small className="muted">{h.analysedAt} · {h.period} · {h.occurrences} occurrences</small></div>
      <div className="row"><button onClick={() => reopen(h)}>Reopen</button><button onClick={async () => { await db.putHistory({ ...h, saved: !h.saved }); load(); }}>{h.saved ? 'Unsave' : '☆ Save'}</button><button onClick={async () => { await db.deleteHistory(h.id); load(); }}>Delete</button></div>
    </div>)}
    <p className="muted">Reopening recalculates on the data stored now.</p>
  </section>;
}

const RESULT: Record<string, string> = { connected: 'Angel One connected.', failed: 'Login did not complete. Try again.', 'wrong-account': 'That Angel One account does not match ANGEL_CLIENT_CODE on your server.', 'not-started': 'Login must be started from this page (and finished within 10 minutes).' };
export function Angel({ result }: { result: string }) {
  const { status, refreshStatus } = useApp();
  const [password, setPassword] = useState(''), [msg, setMsg] = useState(RESULT[result] ?? ''), [checking, setChecking] = useState(true);
  useEffect(() => { refreshStatus().finally(() => setChecking(false)); }, []);
  const post = async (path: string, body?: object) => { setMsg(''); try { const r = await api<any>(path, { method: 'POST', body: JSON.stringify(body ?? {}) }); await refreshStatus(); return r; } catch (e) { setMsg((e as Error).message); } };
  const state = !status.server ? ['off', 'No backend server'] : !status.unlocked ? ['off', 'Locked'] : status.connected ? ['on', 'Connected'] : status.expired ? ['warn', 'Session expired'] : ['off', 'Not connected'];
  return <>
    <section><h2>Angel One Connection</h2>
      <p className="status"><i className={'dot ' + state[0]} /> <b id="connstate">{checking && !status.server ? 'Checking…' : state[1]}</b></p>
      {msg && <div className="note">{msg}</div>}
      {!status.server && !checking && <div className="note warn">This copy of the app has no backend (for example GitHub Pages). Angel One cannot work here because secrets cannot be stored safely. Set up your own server (guide: <b>SETUP-GUIDE.md</b>) and open the app from its address. To move your data there, use Settings → Export backup.</div>}
      {status.server && !status.unlocked && <form onSubmit={async e => { e.preventDefault(); await post('api/unlock', { password }); setPassword(''); }}>
        <label className="mini full-w">App password (APP_PASSWORD on your server)<input id="apppass" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /></label>
        <button className="primary">Unlock</button>
        <p className="muted">This is your own server's password, not your Angel One PIN. The app never asks for your Angel One password, PIN or OTP.</p></form>}
      {status.server && status.unlocked && <>
        {!status.configured && <div className="note warn">Add ANGEL_API_KEY and ANGEL_CLIENT_CODE to the server's .env file and restart it.</div>}
        {status.connected && <p>Client <b>{status.client}</b><br />Session expires: <b>{new Date(status.expiresAt!).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST</b> (Angel One ends sessions daily at midnight)</p>}
        <div className="row">
          {status.configured && <a className="btn primary" href="api/angel/login">{status.connected ? 'Re-authenticate' : 'Connect Angel One'}</a>}
          {status.connected && <button onClick={async () => { const r = await post('api/angel/disconnect'); if (r) setMsg(r.remote ? 'Disconnected.' : 'Removed from this server. Angel One could not be told; the session ends at midnight.'); }}>Disconnect</button>}
          <button onClick={() => post('api/logout')}>Lock app</button>
        </div>
        <p className="muted">"Connect" opens Angel One's own login page. You type your client code, PIN and TOTP there, never here. AI model: {status.ai ? 'configured' : 'not configured'}.</p>
      </>}
    </section>
    <section><h2>What you need</h2><ul className="muted">
      <li>An Angel One account with TOTP enabled.</li>
      <li>A SmartAPI app at smartapi.angelone.in (gives the API key). Redirect URL: <code>{location.origin}/api/angel/callback</code></li>
      <li>A server with a <b>static public IP</b>, entered in that SmartAPI app. Angel One requires it.</li>
      <li>SmartAPI's data access is offered by Angel One; check their current terms. This app never buys or activates anything.</li>
    </ul></section>
  </>;
}

export function MarketData({ openStock }: { openStock: (d: DatasetMeta) => void }) {
  const { metas, refreshData, status, go } = useApp();
  const [limit, setLimit] = useState(50), [q, setQ] = useState('');
  const list = metas.filter(d => d.symbol.includes(q.toUpperCase())).sort((a, b) => a.symbol.localeCompare(b.symbol));
  return <>
    <section><h2>Market Data</h2>
      <p className="muted">{status.connected ? 'Angel One connected: type a stock name in chat, then press Download.' : <>For downloads and live price <a onClick={() => go('angel')}>connect Angel One</a>. Files work without any account.</>}</p>
      <h3>Import CSV / XLSX / bhavcopy ZIP</h3>
      <ImportPanel files={null} />
      <p className="muted">Columns: Date, Open, High, Low, Close (Volume, Symbol optional). Select many daily files together. Duplicates are removed.</p>
    </section>
    <section><h2>Stored data ({metas.length})</h2>
      {metas.length > 8 && <input className="full" placeholder="Filter symbol" value={q} onChange={e => setQ(e.target.value)} />}
      {!metas.length && <p className="muted">No data yet. The app ships with no prices on purpose.</p>}
      {list.slice(0, limit).map(d => <div className="item" key={d.id}>
        <div><b>{d.symbol}</b> {d.exchange} · {TF_LABEL[d.base]} · {d.count} candles<br /><small className="muted">{d.first} to {d.last} · {d.source}</small></div>
        <div className="row"><button className="openstock" onClick={() => openStock(d)}>Open</button>
          <button onClick={async () => { const f = await db.dataset(d.id); if (f) saveFile(`${d.symbol}_${d.exchange}_${d.base}.csv`, csvBlob(toCSV([['Date','Symbol','Open','High','Low','Close','Volume'], ...f.candles.map(c => [c.t, d.symbol, c.o, c.h, c.l, c.c, c.v])]))); }}>CSV</button>
          <button onClick={async () => { const f = await db.dataset(d.id); if (f) saveFile(`${d.symbol}_${d.exchange}_${d.base}.xlsx`, await (await import('../data/xlsxWrite')).toXLSX([['Date','Symbol','Open','High','Low','Close','Volume'], ...f.candles.map(c => [c.t, d.symbol, c.o, c.h, c.l, c.c, c.v])])); }}>Excel</button>
          <button onClick={() => { if (confirm(`Delete ${d.symbol} ${TF_LABEL[d.base]} data?`)) db.deleteDataset(d.id).then(refreshData); }}>Delete</button></div>
      </div>)}
      {list.length > limit && <button className="wide" onClick={() => setLimit(limit + 100)}>Show more</button>}
      {metas.length > 0 && <button className="wide" onClick={async () => { if (!confirm('Delete ALL stored price data?')) return; for (const d of metas) await db.deleteDataset(d.id); await refreshData(); }}>Delete all price data</button>}
    </section>
  </>;
}

export function Settings() {
  const { settings, setSettings, refreshData } = useApp();
  const [msg, setMsg] = useState('');
  const set = (p: Partial<AppSettings>) => setSettings({ ...settings, ...p });
  return <>
    <section><h2>Appearance</h2>
      <label className="mini">Theme<select id="theme" value={settings.theme} onChange={e => set({ theme: e.target.value as AppSettings['theme'] })}><option value="dark">Dark</option><option value="light">Light</option><option value="system">Same as phone</option></select></label>
      <label className="check"><input type="checkbox" checked={settings.animations} onChange={e => set({ animations: e.target.checked })} /> Animations (also off when the phone asks for reduced motion)</label>
    </section>
    <section><h2>Defaults for new chats</h2><div className="row">
      <label className="mini">Result after (candles)<input type="number" min={1} max={250} value={settings.horizon} onChange={e => set({ horizon: Math.max(1, Math.min(250, Math.round(+e.target.value) || 1)) })} /></label>
      <label className="mini">Sideways band ±%<input type="number" min={0} step={0.1} value={settings.sidewaysPct} onChange={e => set({ sidewaysPct: Math.max(0, +e.target.value || 0) })} /></label>
      <label className="mini">Overlapping signals<select value={settings.overlap} onChange={e => set({ overlap: e.target.value as 'all'|'skip' })}><option value="all">Count all</option><option value="skip">Skip</option></select></label>
    </div></section>
    <section><h2>Backup</h2>
      <p className="muted">Price data, chats, saved analyses and settings. No passwords or tokens are included.</p>
      <div className="row">
        <button id="backup" onClick={async () => saveFile('ashraf-backup.json', new Blob([await exportBackup()], { type: 'application/json' }))}>⭳ Export backup</button>
        <label className="btn">Restore backup<input id="restore" type="file" accept=".json" hidden onChange={async e => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; try { setMsg(await importBackup(await f.text())); await refreshData(); setTimeout(() => location.reload(), 1200); } catch (x) { setMsg((x as Error).message); } }} /></label>
      </div>
      {msg && <div className="note">{msg}</div>}
    </section>
  </>;
}
