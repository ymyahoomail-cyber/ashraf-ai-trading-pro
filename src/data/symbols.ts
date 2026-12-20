import type { Exchange } from '../types';

/** Names only (no prices) for recognising stocks in questions. Any other symbol can be typed or imported. */
export const SYMBOLS: [string, string[]][] = [
  // Nifty & Popular
  ['RELIANCE', ['reliance', 'ril', 'रिलायंस']],
  ['TCS', ['tcs', 'tata consultancy', 'टीसीएस']],
  ['INFY', ['infy', 'infosys', 'इंफोसिस']],
  ['WIPRO', ['wipro', 'विप्रो']],
  ['SBIN', ['sbin', 'sbi', 'state bank', 'एसबीआई']],
  ['HDFCBANK', ['hdfcbank', 'hdfc bank', 'hdfc']],
  ['ICICIBANK', ['icicibank', 'icici bank', 'icici']],
  ['AXISBANK', ['axisbank', 'axis bank', 'axis']],
  ['KOTAKBANK', ['kotakbank', 'kotak bank', 'kotak']],
  ['INDUSINDBK', ['indusindbk', 'indusind bank', 'indusind']],
  ['PNB', ['pnb', 'punjab national bank']],
  ['BANKBARODA', ['bankbaroda', 'bank of baroda', 'bob']],
  ['YESBANK', ['yesbank', 'yes bank']],
  ['ITC', ['itc']],
  ['LT', ['larsen', 'larsen toubro', 'l&t', 'lt']],
  ['BHARTIARTL', ['bhartiartl', 'bharti airtel', 'airtel']],
  ['HINDUNILVR', ['hindunilvr', 'hul', 'hindustan unilever']],
  ['HCLTECH', ['hcltech', 'hcl tech', 'hcl']],
  ['TECHM', ['techm', 'tech mahindra']],
  ['ONGC', ['ongc']],
  ['NTPC', ['ntpc']],
  ['POWERGRID', ['powergrid', 'power grid']],
  ['COALINDIA', ['coalindia', 'coal india']],
  ['IRCTC', ['irctc']],
  ['IRFC', ['irfc']],
  ['RVNL', ['rvnl', 'rail vikas']],
  ['ZOMATO', ['zomato']],
  ['TITAN', ['titan']],
  ['ASIANPAINT', ['asianpaint', 'asian paints', 'asian paint']],
  ['SUNPHARMA', ['sunpharma', 'sun pharma']],
  ['CIPLA', ['cipla']],
  ['DRREDDY', ['drreddy', 'dr reddy', 'reddy']],
  ['SRF', ['srf', 'srf limited', 'एसआरएफ']],

  // Aditya Birla Group
  ['GRASIM', ['grasim', 'grasim industries', 'birla', 'aditya birla', 'birla group', 'बिरला', 'आदित्य बिरला']],
  ['ULTRACEMCO', ['ultracemco', 'ultratech', 'ultratech cement', 'birla', 'aditya birla', 'birla group', 'बिरला', 'आदित्य बिरला']],
  ['HINDALCO', ['hindalco', 'birla', 'aditya birla', 'birla group', 'बिरला', 'आदित्य बिरला']],
  ['ABCAPITAL', ['abcapital', 'aditya birla capital', 'birla', 'aditya birla', 'birla group', 'बिरला', 'आदित्य बिरला']],
  ['ABFRL', ['abfrl', 'aditya birla fashion', 'birla', 'aditya birla', 'birla group', 'बिरला', 'आदित्य बिरला']],
  ['IDEA', ['idea', 'vodafone idea', 'vi', 'birla', 'aditya birla', 'birla group', 'बिरला', 'आदित्य बिरला']],
  ['ABSLAMC', ['abslmac', 'absl amc', 'aditya birla sun life', 'birla', 'aditya birla', 'birla group', 'बिरला', 'आदित्य बिरला']],

  // Goenka Group (RPG & RP-Sanjiv Goenka)
  ['CESC', ['cesc', 'goenka', 'goenka group', 'rpg', 'rpsg', 'गोयनका']],
  ['PCBL', ['pcbl', 'goenka', 'goenka group', 'rpg', 'rpsg', 'गोयनका']],
  ['SAREGAMA', ['saregama', 'goenka', 'goenka group', 'rpg', 'rpsg', 'गोयनका']],
  ['FSL', ['fsl', 'firstsource', 'goenka', 'goenka group', 'rpg', 'rpsg', 'गोयनका']],
  ['KEC', ['kec', 'kec international', 'goenka', 'goenka group', 'rpg', 'गोयनका']],
  ['CEATLTD', ['ceat', 'ceatltd', 'goenka', 'goenka group', 'rpg', 'गोयनका']],
  ['ZENSARTECH', ['zensar', 'zensartech', 'goenka', 'goenka group', 'rpg', 'गोयनका']],

  // Adani Group
  ['ADANIENT', ['adanient', 'adani enterprises', 'adani enterprise', 'adani']],
  ['ADANIGREEN', ['adanigreen', 'adani green', 'adani green energy', 'adani']],
  ['ADANIENSOL', ['adaniensol', 'adani energy', 'adani energy solutions', 'adani transmission', 'adani']],
  ['ADANIPORTS', ['adaniports', 'adani port', 'adani ports', 'adani']],
  ['ADANIPOWER', ['adanipower', 'adani power', 'adani']],
  ['ATGL', ['atgl', 'adani total gas', 'adani gas', 'adani']],
  ['AWL', ['awl', 'adani wilmar', 'adani']],
  ['AMBUJACEM', ['ambujacem', 'ambuja', 'ambuja cement']],
  ['ACC', ['acc', 'acc cement']],

  // Auto
  ['EICHERMOT', ['eichermot', 'eicher', 'eicher motor', 'eicher motors', 'eicher motors limited', 'royal enfield']],
  ['TATAMOTORS', ['tatamotors', 'tata motors', 'tata motor']],
  ['M&M', ['m&m', 'mahindra', 'mahindra and mahindra']],
  ['MARUTI', ['maruti', 'maruti suzuki']],
  ['BAJAJ-AUTO', ['bajaj-auto', 'bajaj auto']],
  ['HEROMOTOCO', ['heromotoco', 'hero motocorp', 'hero moto']],
  ['TVSMOTOR', ['tvsmotor', 'tvs motor', 'tvs']],

  // Tata Group
  ['TATASTEEL', ['tatasteel', 'tata steel']],
  ['TATAPOWER', ['tatapower', 'tata power']],
  ['TATACONSUM', ['tataconsum', 'tata consumer']],
  ['TATACOMM', ['tatacomm', 'tata comm']],
  ['TRENT', ['trent', 'tata trent']],

  // Bajaj & Finance
  ['BAJFINANCE', ['bajfinance', 'bajaj finance']],
  ['BAJAJFINSV', ['bajajfinsv', 'bajaj finserv']],
  ['JIOFIN', ['jiofin', 'jio financial', 'jio']],

  // Metals & Others
  ['JSWSTEEL', ['jswsteel', 'jsw steel']],
  ['VEDL', ['vedl', 'vedanta']],
  ['DMART', ['dmart', 'avenue supermarts']],
  ['HAL', ['hal', 'hindustan aeronautics']],
  ['BEL', ['bel', 'bharat electronics']],
];

function cleanText(text: string): string {
  return ' ' + text.toLowerCase().replace(/\b(nse|bse|stock|stocks|share|shares|chart|price|ka|ki|ke|dikhao|show|all|sab|sara|sare|saare|limited|ltd|group)\b/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
}

export function findSymbols(text: string, extra: string[] = []): { symbol: string; exchange: Exchange | null; match: string }[] {
  const low = cleanText(text);
  const raw = ' ' + text.toLowerCase() + ' ';
  const exchange: Exchange | null = /\bbse\b/.test(raw) ? 'BSE' : /\bnse\b/.test(raw) ? 'NSE' : null;
  const names: [string, string[]][] = [...SYMBOLS, ...extra.map(s => [s, [s.toLowerCase()]] as [string, string[]])];
  const seen = new Set<string>();
  const hits: { symbol: string; exchange: Exchange | null; match: string }[] = [];

  for (const [symbol, aliases] of names) {
    let bestMatch = '';
    for (const a of aliases) {
      const esc = a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (new RegExp(`(?<![a-z0-9])${esc}(?![a-z0-9])`).test(low) && a.length > bestMatch.length) {
        bestMatch = a;
      }
    }
    if (bestMatch && !seen.has(symbol)) {
      seen.add(symbol);
      hits.push({ symbol, exchange, match: bestMatch });
    }
  }
  return hits.sort((a, b) => b.match.length - a.match.length);
}

export function findSymbol(text: string, extra: string[] = []): { symbol: string; exchange: Exchange | null; match: string } | null {
  const hits = findSymbols(text, extra);
  return hits.length ? hits[0] : null;
}
