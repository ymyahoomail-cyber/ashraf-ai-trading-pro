import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Candle } from '../types';
import { sma, ema, rsi, macd, bollinger } from '../core/indicators';

export interface Marker { index: number; kind: 'bullish'|'bearish'|'sideways'|null }
export interface Overlays { sma: boolean; ema: boolean; bb: boolean; rsi: boolean; macd: boolean; st?: boolean }
const readColors = () => { const c = getComputedStyle(document.documentElement), v = (n: string) => c.getPropertyValue(n).trim();
  return { up: v('--up'), down: v('--down'), grid: v('--line'), text: v('--muted'), sma: '#d99a1e', ema: '#2f8cf0', bb: '#8f6cf0', side: v('--muted'), ink: v('--text') }; };
const fmt = (v: number) => v >= 1000 ? v.toFixed(1) : v.toFixed(2);
export const volText = (v: number) => Number.isNaN(v) ? 'n/a' : v >= 1e7 ? (v/1e7).toFixed(2) + ' Cr' : v >= 1e5 ? (v/1e5).toFixed(2) + ' L' : String(v);

function calcSupertrend(candles: Candle[], period = 10, mult = 3) {
  const n = candles.length;
  const line = new Array<number>(n).fill(NaN);
  const dir = new Array<number>(n).fill(0);
  if (n < period + 1) return { line, dir };
  const tr = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) {
    const h = candles[i].h, l = candles[i].l;
    if (i === 0) tr[i] = h - l;
    else { const pc = candles[i - 1].c; tr[i] = Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc)); }
  }
  const atr = new Array<number>(n).fill(NaN);
  let sum = 0;
  for (let i = 0; i < period; i++) sum += tr[i];
  atr[period - 1] = sum / period;
  for (let i = period; i < n; i++) atr[i] = (atr[i - 1] * (period - 1) + tr[i]) / period;
  let upper = 0, lower = 0, trend = 1;
  for (let i = period - 1; i < n; i++) {
    const hl2 = (candles[i].h + candles[i].l) / 2;
    const bu = hl2 + mult * atr[i], bl = hl2 - mult * atr[i];
    if (i === period - 1) {
      upper = bu; lower = bl; trend = candles[i].c >= hl2 ? 1 : -1;
    } else {
      const pc = candles[i - 1].c;
      upper = (bu < upper || pc > upper) ? bu : upper;
      lower = (bl > lower || pc < lower) ? bl : lower;
      if (trend === 1 && candles[i].c < lower) trend = -1;
      else if (trend === -1 && candles[i].c > upper) trend = 1;
    }
    dir[i] = trend;
    line[i] = trend === 1 ? lower : upper;
  }
  return { line, dir };
}

function TradingViewWidget({ symbol, theme }: { symbol?: string; theme: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const tvTheme = theme === 'light' ? 'light' : 'dark';
  const tvSymbol = symbol
    ? (symbol.includes(':') ? symbol : `NSE:${symbol.replace(/\.NS$/i, '').toUpperCase()}`)
    : 'NSE:NIFTY';

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    el.innerHTML = '';
    const widgetDiv = document.createElement('div');
    widgetDiv.className = 'tradingview-widget-container__widget';
    widgetDiv.style.height = '100%';
    widgetDiv.style.width = '100%';
    el.appendChild(widgetDiv);

    const script = document.createElement('script');
    script.src = 'https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js';
    script.type = 'text/javascript';
    script.async = true;
    script.innerHTML = JSON.stringify({
      autosize: true,
      symbol: tvSymbol,
      interval: 'D',
      timezone: 'Asia/Kolkata',
      theme: tvTheme,
      style: '1',
      locale: 'en',
      allow_symbol_change: true,
      withdateranges: true,
      hide_side_toolbar: false,
      save_image: true,
      calendar: false,
      studies: ['STD;Supertrend'],
      support_host: 'https://www.tradingview.com'
    });
    el.appendChild(script);
    return () => { el.innerHTML = ''; };
  }, [tvSymbol, tvTheme]);

  return (
    <div
      ref={containerRef}
      className="tradingview-widget-container"
      style={{ width: '100%', height: '100%', minHeight: 420 }}
    />
  );
}

export function Chart({ candles, markers, show, focus, ltp, theme, symbol }: { candles: Candle[]; markers: Marker[]; show: Overlays; focus: { index: number; n: number }|null; ltp?: number; theme: string; symbol?: string }) {
  const wrap = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null);
  const [view, setView] = useState({ count: 80, end: candles.length });
  const [cross, setCross] = useState<{ i: number; y: number }|null>(null);
  const [size, setSize] = useState({ w: 360, h: 320 });
  const [full, setFull] = useState(false);
  const [stOn, setStOn] = useState(true);
  const [mode, setMode] = useState<'app' | 'tv'>('app');
  const ind = useMemo(() => {
    const close = candles.map(c => c.c);
    return { sma: sma(close, 20), ema: ema(close, 50), bb: bollinger(close), rsi: rsi(close), macd: macd(close), st: calcSupertrend(candles, 10, 3) };
  }, [candles]);
  useEffect(() => { setView(v => ({ count: Math.min(v.count, Math.max(20, candles.length)), end: candles.length })); setCross(null); }, [candles]);
  useEffect(() => { if (focus) { setView(v => ({ count: v.count, end: Math.min(candles.length, Math.max(v.count, focus.index + Math.floor(v.count / 2))) })); setCross({ i: focus.index, y: -1 }); } }, [focus]);
  useEffect(() => {
    if (mode !== 'app' || !wrap.current) return;
    const ro = new ResizeObserver(() => { if (wrap.current) { const r = wrap.current.getBoundingClientRect(); setSize({ w: r.width, h: r.height }); } });
    ro.observe(wrap.current); return () => ro.disconnect();
  }, [mode]);
  const clamp = (count: number, end: number) => {
    count = Math.max(15, Math.min(count, Math.max(15, candles.length), 1000));
    return { count, end: Math.max(Math.min(count, candles.length), Math.min(end, candles.length)) };
  };
  const axisW = 52, plotW = size.w - axisW;
  // view can be stale for one render after the data changes, so clamp to the loaded candles.
  const end = Math.min(candles.length, Math.round(view.end)), start = Math.max(0, Math.min(end - 1, Math.round(view.end - view.count)));
  const step = plotW / view.count;
  const showSt = show.st ?? stOn;

  useEffect(() => {
    if (mode !== 'app' || !canvas.current) return;
    const frame = requestAnimationFrame(() => {
    const COL = readColors();
    const cv = canvas.current!, dpr = window.devicePixelRatio || 1, { w, h } = size;
    cv.width = w * dpr; cv.height = h * dpr; cv.style.width = w + 'px'; cv.style.height = h + 'px';
    const g = cv.getContext('2d')!; g.scale(dpr, dpr); g.clearRect(0, 0, w, h); g.font = '10px system-ui';
    if (!candles.length) return;
    const extra = (show.rsi ? 1 : 0) + (show.macd ? 1 : 0), axisH = 16;
    const paneH = extra ? Math.min(70, h * 0.18) : 0, volH = h * 0.14;
    const priceH = h - axisH - volH - paneH * extra;
    const vis = candles.slice(start, end), X = (i: number) => (i - start + 0.5) * step;
    let lo = Math.min(...vis.map(c => c.l)), hi = Math.max(...vis.map(c => c.h));
    if (show.bb) for (let i = start; i < end; i++) { if (ind.bb.lower[i] < lo) lo = ind.bb.lower[i]; if (ind.bb.upper[i] > hi) hi = ind.bb.upper[i]; }
    if (showSt) for (let i = start; i < end; i++) { const v = ind.st.line[i]; if (!Number.isNaN(v)) { if (v < lo) lo = v; if (v > hi) hi = v; } }
    const pad = (hi - lo || hi * 0.01) * 0.08; lo -= pad; hi += pad;
    const Y = (p: number) => (hi - p) / (hi - lo) * priceH;
    g.strokeStyle = COL.grid; g.fillStyle = COL.text; g.lineWidth = 1;
    for (let i = 0; i <= 4; i++) { const p = lo + (hi - lo) * i / 4, y = Y(p); g.beginPath(); g.moveTo(0, y); g.lineTo(plotW, y); g.stroke(); g.fillText(fmt(p), plotW + 4, Math.max(9, Math.min(priceH - 2, y + 3))); }
    const bw = Math.max(1, step * 0.7);
    const vmax = Math.max(1, ...vis.map(c => c.v || 0));
    vis.forEach((c, k) => {
      const i = start + k, x = X(i), col = c.c >= c.o ? COL.up : COL.down;
      g.globalAlpha = c.provisional ? 0.4 : 1; g.strokeStyle = g.fillStyle = col;
      g.beginPath(); g.moveTo(x, Y(c.h)); g.lineTo(x, Y(c.l)); g.stroke();
      g.fillRect(x - bw / 2, Y(Math.max(c.o, c.c)), bw, Math.max(1, Math.abs(Y(c.o) - Y(c.c))));
      g.globalAlpha = 0.45; const vh = (c.v || 0) / vmax * (volH - 6); g.fillRect(x - bw / 2, priceH + volH - vh, bw, vh); g.globalAlpha = 1;
    });
    const line = (s: number[], color: string, y: (v: number) => number) => {
      g.strokeStyle = color; g.beginPath(); let pen = false;
      for (let i = start; i < end; i++) { if (Number.isNaN(s[i])) { pen = false; continue; } pen ? g.lineTo(X(i), y(s[i])) : g.moveTo(X(i), y(s[i])); pen = true; }
      g.stroke();
    };
    g.save(); g.beginPath(); g.rect(0, 0, plotW, priceH); g.clip();
    if (show.sma) line(ind.sma, COL.sma, Y);
    if (show.ema) line(ind.ema, COL.ema, Y);
    if (show.bb) { line(ind.bb.upper, COL.bb, Y); line(ind.bb.mid, COL.bb, Y); line(ind.bb.lower, COL.bb, Y); }
    if (showSt) {
      g.lineWidth = 1.6;
      for (let i = Math.max(start, 1); i < end; i++) {
        const v0 = ind.st.line[i - 1], v1 = ind.st.line[i], d1 = ind.st.dir[i], d0 = ind.st.dir[i - 1];
        if (Number.isNaN(v0) || Number.isNaN(v1)) continue;
        g.strokeStyle = d1 === 1 ? COL.up : COL.down;
        if (d1 === d0) { g.beginPath(); g.moveTo(X(i - 1), Y(v0)); g.lineTo(X(i), Y(v1)); g.stroke(); }
      }
      g.lineWidth = 1;
    }
    for (const m of markers) if (m.index >= start && m.index < end) {
      const x = X(m.index), y = Math.min(priceH - 8, Y(candles[m.index].l) + 4);
      g.fillStyle = m.kind === 'bullish' ? COL.up : m.kind === 'bearish' ? COL.down : COL.side;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x - 5, y + 8); g.lineTo(x + 5, y + 8); g.fill();
    }
    if (ltp !== undefined) { // live last price drawn as a line; candles themselves are never altered
      const y = Math.max(8, Math.min(priceH - 8, Y(ltp)));
      g.strokeStyle = COL.ema; g.setLineDash([2, 3]); g.beginPath(); g.moveTo(0, y); g.lineTo(plotW, y); g.stroke(); g.setLineDash([]);
    }
    g.restore();
    if (ltp !== undefined) { const y = Math.max(8, Math.min(priceH - 8, Y(ltp))); g.fillStyle = COL.ema; g.fillRect(plotW, y - 8, axisW, 15); g.fillStyle = '#fff'; g.fillText(fmt(ltp), plotW + 4, y + 3); }
    g.fillStyle = COL.text; let lx = 4;
    for (const [on, label, color] of [[show.sma,'SMA 20',COL.sma],[show.ema,'EMA 50',COL.ema],[show.bb,'BB 20,2',COL.bb],[showSt,'ST 10,3',ind.st.dir[end - 1] === 1 ? COL.up : COL.down]] as const) if (on) { g.fillStyle = color; g.fillText(label, lx, 10); lx += g.measureText(label).width + 10; }
    let top = priceH + volH;
    g.fillStyle = COL.text; g.fillText('Vol ' + volText(vmax), plotW + 2, priceH + 12);
    if (show.rsi) {
      const y = (v: number) => top + paneH - v / 100 * (paneH - 4) - 2;
      g.strokeStyle = COL.grid; for (const v of [30, 70]) { g.beginPath(); g.moveTo(0, y(v)); g.lineTo(plotW, y(v)); g.stroke(); g.fillStyle = COL.text; g.fillText(String(v), plotW + 4, y(v) + 3); }
      line(ind.rsi, COL.bb, y); g.fillStyle = COL.text; g.fillText('RSI 14', 4, top + 10); top += paneH;
    }
    if (show.macd) {
      const m = ind.macd; let a = 1e-9; for (let i = start; i < end; i++) a = Math.max(a, Math.abs(m.line[i]) || 0, Math.abs(m.signal[i]) || 0, Math.abs(m.hist[i]) || 0);
      const mid = top + paneH / 2, y = (v: number) => mid - v / a * (paneH / 2 - 3);
      for (let i = start; i < end; i++) if (!Number.isNaN(m.hist[i])) { g.fillStyle = m.hist[i] >= 0 ? COL.up : COL.down; g.globalAlpha = .5; g.fillRect(X(i) - bw / 2, Math.min(mid, y(m.hist[i])), bw, Math.abs(y(m.hist[i]) - mid)); g.globalAlpha = 1; }
      line(m.line, COL.ema, y); line(m.signal, COL.sma, y); g.fillStyle = COL.text; g.fillText('MACD 12,26,9', 4, top + 10);
    }
    g.fillStyle = COL.text;
    const every = Math.ceil(90 / step);
    for (let i = start; i < end; i += every) g.fillText(candles[i].t.length > 10 ? candles[i].t.slice(5) : candles[i].t.slice(2), Math.max(0, Math.min(plotW - 62, X(i) - 25)), h - 4);
    if (cross && cross.i >= start && cross.i < end) {
      g.strokeStyle = COL.text; g.setLineDash([4, 3]);
      g.beginPath(); g.moveTo(X(cross.i), 0); g.lineTo(X(cross.i), h - axisH);
      if (cross.y >= 0) { g.moveTo(0, cross.y); g.lineTo(plotW, cross.y); }
      g.stroke(); g.setLineDash([]);
      if (cross.y >= 0 && cross.y < priceH) { g.fillStyle = COL.ink; g.fillRect(plotW, cross.y - 8, axisW, 15); g.fillStyle = document.documentElement.dataset.theme === 'light' ? '#fff' : '#000'; g.fillText(fmt(hi - cross.y / priceH * (hi - lo)), plotW + 4, cross.y + 3); }
    }
    });
    return () => cancelAnimationFrame(frame);
  }, [mode, candles, markers, show, showSt, view, cross, size, ind, ltp, theme]);

  // Touch: drag = scroll, pinch = zoom, tap or long-press = crosshair.
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const g = useRef({ x: 0, y: 0, end: 0, count: 0, dist: 0, moved: false, crossMode: false, timer: 0 });
  const pos = (e: React.PointerEvent) => { const r = canvas.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const crossAt = (p: { x: number; y: number }) => setCross({ i: Math.max(start, Math.min(end - 1, start + Math.floor(p.x / step))), y: p.y });
  const down = (e: React.PointerEvent) => {
    canvas.current!.setPointerCapture(e.pointerId);
    const p = pos(e); pts.current.set(e.pointerId, p);
    clearTimeout(g.current.timer);
    const two = [...pts.current.values()];
    Object.assign(g.current, { x: p.x, y: p.y, end: view.end, count: view.count, moved: two.length > 1, crossMode: false, dist: two.length > 1 ? Math.abs(two[0].x - two[1].x) : 0 });
    if (two.length === 1) g.current.timer = window.setTimeout(() => { if (!g.current.moved) { g.current.crossMode = true; crossAt(p); } }, 350);
  };
  const move = (e: React.PointerEvent) => {
    const p = pos(e);
    if (!pts.current.has(e.pointerId)) { if (e.pointerType === 'mouse') crossAt(p); return; }
    pts.current.set(e.pointerId, p);
    const all = [...pts.current.values()], s = g.current;
    if (all.length > 1) { const d = Math.abs(all[0].x - all[1].x); if (d > 10 && s.dist > 10) setView(clamp(s.count * s.dist / d, s.end)); return; }
    if (s.crossMode) return crossAt(p);
    if (Math.abs(p.x - s.x) > 6) s.moved = true;
    if (s.moved) setView(clamp(s.count, s.end - (p.x - s.x) / step));
  };
  const up = (e: React.PointerEvent) => {
    clearTimeout(g.current.timer);
    if (pts.current.size === 1 && !g.current.moved && !g.current.crossMode) crossAt(pos(e));
    pts.current.delete(e.pointerId);
    if (pts.current.size) g.current.moved = true;
  };
  const sel = candles[cross && cross.i < candles.length ? cross.i : candles.length - 1];
  const prev = candles[(cross && cross.i < candles.length ? cross.i : candles.length - 1) - 1];
  return (
    <div className={full ? 'chartbox full' : 'chartbox'}>
      {mode === 'app' ? (
        <>
          <div className="ohlc">
            {sel && <><b>{sel.t}{sel.provisional ? ' (incomplete)' : ''}</b><span>O {fmt(sel.o)}</span><span>H {fmt(sel.h)}</span><span>L {fmt(sel.l)}</span><span>C {fmt(sel.c)}</span><span>V {volText(sel.v)}</span>
              {prev && <span className={sel.c >= prev.c ? 'up' : 'down'}>{((sel.c / prev.c - 1) * 100).toFixed(2)}%</span>}</>}
          </div>
          <div className="canvaswrap" ref={wrap}>
            <canvas ref={canvas} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
              onWheel={e => setView(clamp(view.count * (e.deltaY > 0 ? 1.15 : 0.87), view.end))} />
          </div>
        </>
      ) : (
        <div className="canvaswrap" style={{ minHeight: full ? '82vh' : 420 }}>
          <TradingViewWidget symbol={symbol} theme={theme} />
        </div>
      )}
      <div className="chartbtns">
        <button className={mode === 'app' ? 'on' : ''} onClick={() => setMode('app')}>App Chart</button>
        <button className={mode === 'tv' ? 'on' : ''} onClick={() => setMode('tv')}>TradingView</button>
        {mode === 'app' && (
          <>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, padding: '2px 6px', border: '1px solid var(--line)', borderRadius: 6, cursor: 'pointer' }}>
              <input type="checkbox" checked={showSt} onChange={() => setStOn(!stOn)} />
              ST (10,3)
            </label>
            <button onClick={() => setView(clamp(view.count * 0.7, view.end))}>＋ Zoom</button>
            <button onClick={() => setView(clamp(view.count * 1.4, view.end))}>－ Zoom</button>
            <button onClick={() => setView(clamp(view.count, view.end - view.count * 0.8))}>◀</button>
            <button onClick={() => setView(clamp(view.count, view.end + view.count * 0.8))}>▶</button>
          </>
        )}
        <button onClick={() => { setFull(!full); full ? document.exitFullscreen?.().catch(() => {}) : document.documentElement.requestFullscreen?.().catch(() => {}); }}>{full ? '✕ Exit' : '⛶ Full'}</button>
      </div>
    </div>
  );
}
