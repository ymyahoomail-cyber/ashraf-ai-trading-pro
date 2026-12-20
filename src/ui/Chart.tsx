import React, { useState } from 'react';
import type { Candle } from '../types';

export interface Marker { index: number; kind: 'bullish'|'bearish'|'sideways'|null }
export interface Overlays { sma: boolean; ema: boolean; bb: boolean; rsi: boolean; macd: boolean; st?: boolean }

export const volText = (v: number) =>
  Number.isNaN(v) ? 'n/a' : v >= 1e7 ? (v / 1e7).toFixed(2) + ' Cr' : v >= 1e5 ? (v / 1e5).toFixed(2) + ' L' : String(v);

export function Chart({ show, theme, symbol }: {
  candles: Candle[];
  markers: Marker[];
  show: Overlays;
  focus: { index: number; n: number } | null;
  ltp?: number;
  theme: string;
  symbol?: string;
}) {
  const [full, setFull] = useState(false);
  const [stOn, setStOn] = useState(true);

  const showSt = show.st ?? stOn;
  const tvTheme = theme === 'light' ? 'light' : 'dark';
  const clean = symbol ? symbol.replace(/\.NS$/i, '').replace(/^NSE:/i, '').toUpperCase() : 'RELIANCE';
  const tvSymbol = clean.includes(':') ? clean : `BSE:${clean}`;

  const params = new URLSearchParams({
    symbol: tvSymbol,
    interval: 'D',
    timezone: 'Asia/Kolkata',
    theme: tvTheme,
    style: '1',
    locale: 'en',
    withdateranges: '1',
    hide_side_toolbar: '0',
    allow_symbol_change: '1',
    saveimage: '1',
    hidesidetoolbar: '0',
  });
  if (showSt) params.set('studies', 'STD;Supertrend');

  const src = `https://www.tradingview.com/widgetembed/?${params.toString()}`;

  return (
    <div className={full ? 'chartbox full' : 'chartbox'}>
      <iframe
        key={src}
        src={src}
        title={`TradingView ${tvSymbol}`}
        style={{ width: '100%', height: full ? '86vh' : 460, border: 'none', borderRadius: 10, background: tvTheme === 'dark' ? '#131722' : '#fff' }}
        allowFullScreen
      />
      <div className="chartbtns">
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, padding: '2px 8px', border: '1px solid var(--line)', borderRadius: 6, cursor: 'pointer' }}>
          <input type="checkbox" checked={showSt} onChange={() => setStOn(!stOn)} />
          ST (10,3)
        </label>
        <button onClick={() => { setFull(!full); full ? document.exitFullscreen?.().catch(() => {}) : document.documentElement.requestFullscreen?.().catch(() => {}); }}>
          {full ? '✕ Exit' : '⛶ Full'}
        </button>
      </div>
    </div>
  );
}
