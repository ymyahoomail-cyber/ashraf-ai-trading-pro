import type { Exchange } from '../types';
/** Names only (no prices) for recognising stocks in questions. Any other symbol can be typed or imported. */
export const SYMBOLS: [string, string[]][] = [
  ['RELIANCE',['reliance','रिलायंस']], ['TCS',['tcs','tata consultancy','टीसीएस']], ['INFY',['infy','infosys','इंफोसिस']], ['WIPRO',['wipro','विप्रो']],
  ['SBIN',['sbin','sbi','state bank','एसबीआई']], ['HDFCBANK',['hdfcbank','hdfc bank','hdfc']], ['ICICIBANK',['icicibank','icici bank','icici']],
  ['AXISBANK',['axisbank','axis bank']], ['KOTAKBANK',['kotakbank','kotak']], ['ITC',['itc']], ['LT',['larsen','l&t']], ['BHARTIARTL',['bhartiartl','airtel']],
  ['HINDUNILVR',['hindunilvr','hul','hindustan unilever']], ['BAJFINANCE',['bajfinance','bajaj finance']], ['MARUTI',['maruti']],
  ['TATASTEEL',['tatasteel','tata steel']], ['SUNPHARMA',['sunpharma','sun pharma']], ['ASIANPAINT',['asianpaint','asian paints']],
  ['ADANIENT',['adanient','adani enterprises']], ['HCLTECH',['hcltech','hcl tech','hcl']], ['ONGC',['ongc']], ['NTPC',['ntpc']], ['POWERGRID',['powergrid','power grid']],
  ['TITAN',['titan']], ['ULTRACEMCO',['ultracemco','ultratech']], ['TATAPOWER',['tatapower','tata power']], ['COALINDIA',['coalindia','coal india']], ['IRCTC',['irctc']], ['YESBANK',['yesbank','yes bank']],
];
export function findSymbol(text: string, extra: string[] = []): { symbol: string; exchange: Exchange|null; match: string }|null {
  const low = ' ' + text.toLowerCase() + ' ';
  const exchange: Exchange|null = /\bbse\b/.test(low) ? 'BSE' : /\bnse\b/.test(low) ? 'NSE' : null;
  let best: { symbol: string; match: string }|null = null;
  const names: [string, string[]][] = [...SYMBOLS, ...extra.map(s => [s, [s.toLowerCase()]] as [string, string[]])];
  for (const [symbol, aliases] of names) for (const a of aliases) {
    const esc = a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`(?<![a-z0-9])${esc}(?![a-z0-9])`).test(low) && (!best || a.length > best.match.length)) best = { symbol, match: a };
  }
  return best ? { ...best, exchange } : null;
}
