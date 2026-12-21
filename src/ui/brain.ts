/** Turns one chat message into a reply (A: Local Charts/Patterns + B: Live AI Screener). */
import { Msg, Query, DatasetMeta, TF_LABEL, Timeframe } from '../types';
import { parseQuery } from '../nlp/parser';
import { shortPattern } from '../nlp/describe';
import { findSymbols } from '../data/symbols';
import { canDerive } from '../core/aggregate';

export const uid = (prefix = '') =>
  (prefix ? `${prefix}_` : '') + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export interface Reply { context: Query; message: Msg }

const HELP = /^(hi|hello|hey|namaste|help|madad|kya kar sakte ho|what can you do|नमस्ते|मदद)[\s?!.]*$/i;
const RUN = /^(haan|han|ha|yes|ok|okay|run|run scan|scan|scan karo|chalao|chalu karo|हाँ|हां)[\s!.]*$/i;
const SHOW = /\b(chart|price|bhav|quote|ohlc|ohlcv|history|data)\b|चार्ट|भाव/i;
const HAS_PATTERN_WORDS = /\b(candle|candles|red|green|lal|hari|doji|hammer|engulf\w*|pattern|scan|inside|outside|pinbar|marubozu|setup|kitni baar|kya hua)\b|कैंडल|लाल|हरी|पैटर्न/i;
const PATTERN_ATTEMPT_RE = /\b(bullish|bearish|reversal|shooting\s*star|morning\s*star|evening\s*star|gap\s*(?:up|down)|higher\s*high|lower\s*low|rule|strategy)\b/i;

/** Conversational Hindi/Hinglish phrases asking to open/find a stock. */
const OPEN_STOCK_RE = /\b(chart|price|bhav|quote|ohlc|ohlcv|history|data|open|khol|kholo|nikal|nikalo|dikha|dikhao|dekhna|dekho|search|find|dhund|dhundo|bata|batao|bataiye|lagao|laga\s*do|naam\s+ka\s+stock|naam\s+ka\s+share|stock\s+hai|share\s+hai|ke\s+bare|ke\s+baare|about|info|detail|details)\b|चार्ट|भाव|खोलो|निकालो|दिखाओ|बताओ/i;

/** Screener-condition words (kept separate so bare "stock"/"naam" doesn't dump 30 stocks). */
const SCREENER_FILTER_RE = /\b(kitne|kaun|konsa|kaunsa|top|gainers?|losers?|breakout|breakdown|screener|screen|aaj|kal|today|yesterday|prev\s+high|previous\s+high|day\s+high|near\s+high|20d|20\s*day|3m|drawdown|gir|gira|gire|fall|drop|down|badha|upar|monday|tuesday|wednesday|thursday|friday|list|compare|vs|versus|all\s+stocks|sab\s+stocks|sabhi\s+stocks|saare\s+stocks)\b|%|कितने|कौन|कौनसा|आज|कल/i;

/** Indicator / fundamental / advisory questions that should go to AI chat instead of only opening a chart. */
const CHAT_QUESTION_RE = /\b(rsi|ema|sma|macd|vwap|supertrend|news|fundamental|dividend|result|earnings|bonus|split|pe\s+ratio|p\/e|market\s*cap|target|support|resistance|stop\s*loss|buy|sell|hold|kharid|bech|kaisa\s+hai|kyu|kyun|why|compare|versus|vs|sector\s+ke\s+stocks|profit|loss|revenue|debt|ipo)\b/i;

const ALL_STOCKS_RE = /\b(all|sab|sabhi|saare|list)\b/i;

/** Cached known tickers so AI text replies can automatically get tappable stock chips. */
const lastKnownSymbols = new Set<string>();
const lastScreenSymbols = new Set<string>();

const FALLBACK_CORE_SYMBOLS = [
  'RELIANCE', 'TCS', 'INFY', 'WIPRO', 'SBIN', 'HDFCBANK', 'ICICIBANK',
  'AXISBANK', 'KOTAKBANK', 'INDUSINDBK', 'PNB', 'BANKBARODA', 'YESBANK',
  'ITC', 'LT', 'BHARTIARTL', 'HINDUNILVR', 'HCLTECH', 'TECHM', 'ONGC',
  'NTPC', 'POWERGRID', 'COALINDIA', 'IRCTC', 'IRFC', 'RVNL', 'TITAN',
  'ASIANPAINT', 'SUNPHARMA', 'CIPLA', 'AFFLE', 'ETERNAL', 'ADANIGREEN',
  'ADANIENT', 'ADANIPORTS', 'TATAMOTORS', 'TATASTEEL', 'TATAPOWER',
  'BAJFINANCE', 'MARUTI', 'DMART', 'JIOFIN',
];

const TICKER_STOPWORDS = new Set([
  'AI', 'IT', 'NSE', 'BSE', 'ST', 'CTC', 'SL', 'TP', 'EMA', 'SMA', 'RSI',
  'ATR', 'MACD', 'VWAP', 'PE', 'PB', 'EPS', 'IPO', 'ETF', 'API', 'CSV',
  'PDF', 'URL', 'ID', 'OK', 'NO', 'YES', 'ALL', 'AND', 'OR', 'FOR', 'NOT',
  'IN', 'ON', 'AT', 'TO', 'OF', 'AS', 'IS', 'BY', 'IF', 'UP', 'DO', 'GO',
  'SO', 'AM', 'AN', 'BE', 'HE', 'ME', 'MY', 'US', 'WE', 'EQ', 'BO', 'HI',
  'LO', 'DT', 'DD', 'TF', 'OHLC', 'OHLCV', 'LTD', 'PVT', 'RED', 'TOP',
  'LOW', 'BUY', 'SELL', 'HOLD', 'NEW', 'NOW', 'DAY', 'ONE', 'TWO', 'OUT',
  'HIGH', 'NEXT', 'OPEN', 'DATA', 'LIST', 'NOTE', 'INFO', 'DATE', 'TIME',
  'NAME', 'RATE', 'RISK', 'NEWS', 'YEAR', 'WEEK', 'BEST', 'REAL', 'LIVE',
]);

function extractMentionedStockChips(text: string): string {
  if (!text || /\[\[📈/.test(text)) return '';
  const pool = new Set<string>(FALLBACK_CORE_SYMBOLS);
  lastKnownSymbols.forEach(s => pool.add(s.toUpperCase()));
  lastScreenSymbols.forEach(s => pool.add(s.toUpperCase()));

  const re = /(?:^|[^A-Za-z0-9&-])([A-Z][A-Z0-9&-]{1,19})(?=$|[^A-Za-z0-9&-])/g;
  const found: string[] = [];
  const seen = new Set<string>();
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const sym = m[1];
    if (seen.has(sym) || TICKER_STOPWORDS.has(sym) || !pool.has(sym)) continue;
    seen.add(sym);
    found.push(sym);
  }
  if (!found.length || found.length > 10) return '';
  return '\n' + found.slice(0, 8).map(sym => `[[📈 ${sym}|${sym}]]`).join(' ');
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Common brand / renamed-company aliases -> NSE/BSE ticker. */
const ALIASES: [RegExp, string, string][] = [
  [/\b(zomato|blinkit|hyperpure)\b/i, 'ETERNAL', 'Zomato/Blinkit ab **ETERNAL** (Eternal Ltd) naam se listed hai.'],
];

/** Fast helper to detect timeframe & years directly from free text. */
function detectTf(t: string): Timeframe | null {
  if (/\b(monthly|1mo|month)\b|मासिक/i.test(t)) return '1M';
  if (/\b(weekly|1w|week|hafte)\b|साप्ताहिक|वीकली/i.test(t)) return '1w';
  if (/\b(daily|1d|day|roz)\b|दैनिक|डेली/i.test(t)) return '1d';
  if (/\b(4h|4\s*hour)\b/i.test(t)) return '4h';
  if (/\b(1h|60m|hourly|hour)\b/i.test(t)) return '1h';
  if (/\b(15m|15\s*min)\b/i.test(t)) return '15m';
  if (/\b(5m|5\s*min)\b/i.test(t)) return '5m';
  return null;
}

function detectYears(t: string): number | null {
  const m = /\b(?:last\s+|pichhle\s+|pichle\s+)?(\d{1,2})\s*(?:y|yr|yrs|year|years|saal|साल)\b/i.exec(t);
  if (m) return Math.max(1, Math.min(25, Number(m[1])));
  return null;
}

function onStock(q: Query, symbol: string, exchange: Query['exchange'], metas: DatasetMeta[], forceTf?: Timeframe | null): Query {
  const have = metas.filter(d => d.symbol === symbol);
  const ex = have.some(d => d.exchange === exchange) || !have.length ? exchange : have[0].exchange;
  const usable = have.filter(d => d.exchange === ex);
  const targetTf = forceTf ?? q.timeframe;
  const timeframe = usable.length && !usable.some(d => canDerive(d.base, targetTf)) ? usable[0].base : targetTf;
  return { ...q, symbol, exchange: ex, timeframe };
}

/* =========================
 * B: Live AI Screener Logic
 * ========================= */
export type ScreenItem = {
  symbol: string;
  date: string;
  o: number;
  h: number;
  l: number;
  c: number;
  prevClose: number;
  changePct: number;
  fromDayHighPct: number;
  nearDayHigh?: boolean;
  high3m?: number;
  drawdown3mPct?: number;
  brokePrevHigh: boolean;
  brokePrevLow: boolean;
  breakout20d: boolean;
  breakdown20d: boolean;
  patterns: string[];
};

export type ScreenPayload = {
  cached?: boolean;
  updatedAt?: string;
  window?: string;
  count: number;
  items: ScreenItem[];
};

export type BrainResult = {
  mode: 'screen' | 'chat';
  query: string;
  matched: ScreenItem[];
  totalCount: number;
  updatedAt: string;
  summary: string;
  promptForAI: string;
};

export type RespondOptions = {
  system?: string;
  user?: string;
  signal?: AbortSignal;
  refresh?: boolean;
  onChunk?: (text: string) => void;
};

const SCREEN_KEYWORDS = [
  'stock', 'stocks', 'kitne', 'kaun', 'konsa', 'kaunsa', 'naam', 'list',
  'high', 'low', 'top', 'gainer', 'loser', 'breakout', 'breakdown',
  'hammer', 'doji', 'shooting', 'star', 'marubozu', 'green', 'red',
  'pattern', 'candle', 'screen', 'screener', 'scan', 'aaj', 'daily',
  'close', 'gir', 'gira', 'fall', 'drop', 'drawdown', 'friday', 'monday',
  'tuesday', 'wednesday', 'thursday', '%'
];

const STRICT_SCREEN_KEYWORDS = [
  'stocks', 'kitne', 'kaun', 'konsa', 'kaunsa', 'list', 'sector',
  'high', 'low', 'top', 'gainer', 'loser', 'breakout', 'breakdown',
  'hammer', 'doji', 'shooting', 'star', 'marubozu', 'green', 'red',
  'pattern', 'candle', 'screen', 'screener', 'scan', 'aaj', 'badha',
  'gir', 'gira', 'fall', 'drop', 'drawdown', 'friday', 'monday',
  'tuesday', 'wednesday', 'thursday', '%'
];

const SECTOR_RULES: [RegExp, string[]][] = [
  [/\b(it\s+sector|it\s+stocks?|software|tech\s+stocks?)\b/i, ['TCS', 'INFY', 'WIPRO', 'HCLTECH', 'TECHM']],
  [/\b(bank\s+sector|banks?|banking)\b/i, ['SBIN', 'HDFCBANK', 'ICICIBANK', 'AXISBANK', 'KOTAKBANK', 'INDUSINDBK', 'PNB', 'BANKBARODA', 'YESBANK']],
  [/\b(pharma|healthcare|medicine)\b/i, ['SUNPHARMA', 'CIPLA']],
  [/\b(energy|oil|gas|power|coal)\b/i, ['RELIANCE', 'ONGC', 'NTPC', 'POWERGRID', 'COALINDIA']],
  [/\b(rail|railway|railways)\b/i, ['IRCTC', 'IRFC', 'RVNL']],
  [/\b(fmcg|consumer)\b/i, ['ITC', 'HINDUNILVR']],
];

const MARKET_WIDE_RE = /\b(konsa|kaunsa|kaun\s*sa|kitne|top\s+gainer|top\s+loser|gainers?|losers?|breakout|breakdown|screener|monday|tuesday|wednesday|thursday|friday)\b|%/i;

export function isScreenerQuery(text: string): boolean {
  const q = text.toLowerCase();
  if (SCREENER_FILTER_RE.test(q) || MARKET_WIDE_RE.test(q)) return true;
  if (STRICT_SCREEN_KEYWORDS.some(k => q.includes(k))) return true;
  return false;
}

export function filterScreenItems(
  items: ScreenItem[],
  query: string
): { label: string; rows: ScreenItem[] } {
  const q = query.toLowerCase();
  const wantsHammer = q.includes('hammer');
  const wantsDoji = q.includes('doji');
  const wantsStar = q.includes('shooting') || q.includes('star');
  const wantsMarubozu = q.includes('marubozu');
  const wantsBreakout = q.includes('breakout') || q.includes('20d') || q.includes('20 day');
  const wantsBreakdown = q.includes('breakdown');
  const wantsPrevHigh = q.includes('prev high') || q.includes('previous high') || q.includes('kal ka high');
  const wantsDayHigh = q.includes('high') || q.includes('apne high') || q.includes('day high') || q.includes('top');

  const pctMatch = /(\d+(?:\.\d+)?)\s*%/.exec(q);
  const pctVal = pctMatch ? Number(pctMatch[1]) : null;

  const patterns: string[] = [];
  if (wantsHammer) patterns.push('hammer');
  if (wantsDoji) patterns.push('doji');
  if (wantsStar) patterns.push('shootingStar');
  if (wantsMarubozu) patterns.push('marubozu');

  // If the user named a single specific stock present in the screener cache, return just that stock.
  const isMultiScreenAsk = /\b(kitne|kaun|konsa|kaunsa|top|gainers?|losers?|list|all\s+stocks|sab\s+stocks|sabhi|saare)\b|sector/i.test(q);
  if (!isMultiScreenAsk && !patterns.length) {
    const directMatches = items.filter(x => new RegExp(`\\b${escapeRe(x.symbol)}\\b`, 'i').test(query));
    if (directMatches.length === 1) {
      return { label: `Stock match (${directMatches[0].symbol})`, rows: directMatches };
    }
  }

  let rows = items.slice();
  let label = 'All screened stocks';

  if (patterns.length) {
    rows = rows.filter(x => patterns.some(p => x.patterns?.includes(p)));
    label = `Pattern match (${patterns.join(', ')})`;
  } else if (wantsBreakout) {
    rows = rows.filter(x => x.breakout20d);
    label = '20-day breakout';
  } else if (wantsBreakdown) {
    rows = rows.filter(x => x.breakdown20d);
    label = '20-day breakdown';
  } else if (pctVal !== null && (q.includes('gir') || q.includes('fall') || q.includes('drop') || q.includes('down'))) {
    const threshold = -Math.abs(pctVal);
    if (q.includes('high')) {
      rows = rows
        .filter(x => (typeof x.drawdown3mPct === 'number' ? x.drawdown3mPct : x.fromDayHighPct) <= threshold)
        .sort((a, b) => (a.drawdown3mPct ?? a.fromDayHighPct) - (b.drawdown3mPct ?? b.fromDayHighPct));
      label = `Down >= ${pctVal}% from 3m high`;
    } else {
      rows = rows
        .filter(x => x.changePct <= threshold)
        .sort((a, b) => a.changePct - b.changePct);
      label = `Daily drop >= ${pctVal}%`;
    }
  } else if (pctVal !== null && (q.includes('up') || q.includes('gain') || q.includes('badha') || q.includes('upar') || q.includes('green'))) {
    rows = rows
      .filter(x => x.changePct >= Math.abs(pctVal))
      .sort((a, b) => b.changePct - a.changePct);
    label = `Up >= ${pctVal}%`;
  } else if (wantsPrevHigh) {
    rows = rows.filter(x => x.brokePrevHigh);
    label = 'Broke previous high';
  } else if (wantsDayHigh) {
    const nearHigh = rows.filter(x => x.fromDayHighPct >= -0.5);
    rows = (nearHigh.length ? nearHigh : rows.filter(x => x.brokePrevHigh || x.changePct > 0))
      .sort((a, b) => b.fromDayHighPct - a.fromDayHighPct || b.changePct - a.changePct);
    label = nearHigh.length ? 'Near / at day high (within 0.5%)' : 'Positive / broke prev high';
  } else if (q.includes('loser') || q.includes('gir') || q.includes('down') || q.includes('red')) {
    rows = rows.filter(x => x.changePct < 0).sort((a, b) => a.changePct - b.changePct);
    label = 'Top losers';
  } else if (q.includes('gainer') || q.includes('up') || q.includes('green')) {
    rows = rows.filter(x => x.changePct > 0).sort((a, b) => b.changePct - a.changePct);
    label = 'Top gainers';
  } else {
    const sectorHit = SECTOR_RULES.find(([re]) => re.test(query));
    if (sectorHit) {
      const allowed = new Set(sectorHit[1]);
      rows = rows.filter(x => allowed.has(x.symbol.toUpperCase()));
      label = `Sector filter (${sectorHit[1].join(', ')})`;
    }
  }

  return { label, rows };
}

export async function fetchScreenData(refresh = false): Promise<ScreenPayload> {
  const res = await fetch(`/api/screen${refresh ? '?refresh=1' : ''}`, {
    headers: { 'x-ashraf': '1' },
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`Screener request failed (${res.status})`);
  return res.json();
}

export function formatPlainSummary(
  label: string,
  rows: ScreenItem[],
  updatedAt: string,
  totalCount: number
): string {
  if (!rows.length) {
    return `${label}: 0 stocks matched out of ${totalCount} (Updated: ${updatedAt}).`;
  }
  const top = rows.slice(0, 25).map(r => {
    const dd = typeof r.drawdown3mPct === 'number' ? `, 3mDD ${r.drawdown3mPct}%` : '';
    return `${r.symbol} (${r.c}, chg ${r.changePct}%, fromHigh ${r.fromDayHighPct}%${dd})`;
  });
  return `${label}: ${rows.length} stocks matched out of ${totalCount} (Session: ${rows[0].date}, Updated: ${updatedAt}). Stocks: ${top.join(', ')}.`;
}

export async function runBrainQuery(
  userQuery: string,
  options?: { refresh?: boolean }
): Promise<BrainResult> {
  const cleanQuery = userQuery.trim();
  const shouldScreen = isScreenerQuery(cleanQuery);

  if (!shouldScreen) {
    return {
      mode: 'chat',
      query: cleanQuery,
      matched: [],
      totalCount: 0,
      updatedAt: '',
      summary: cleanQuery,
      promptForAI: cleanQuery,
    };
  }

  const data = await fetchScreenData(Boolean(options?.refresh));
  const items = Array.isArray(data.items) ? data.items : [];
  items.forEach(r => { if (r?.symbol) lastScreenSymbols.add(r.symbol.toUpperCase()); });
  const { label, rows } = filterScreenItems(items, cleanQuery);
  const updatedAt = data.updatedAt || 'latest';
  const summary = formatPlainSummary(label, rows, updatedAt, items.length);

  const compactRows = rows.slice(0, 30).map(r => ({
    sym: r.symbol,
    dt: r.date,
    c: r.c,
    chg: r.changePct,
    fromHigh: r.fromDayHighPct,
    dd3m: r.drawdown3mPct,
    prevHi: r.brokePrevHigh,
    bo20: r.breakout20d,
    pat: r.patterns,
  }));

  const isUnfiltered = label === 'All screened stocks' && !ALL_STOCKS_RE.test(cleanQuery);

  const promptForAI = isUnfiltered
    ? [
        `User question: ${cleanQuery}`,
        `Note: Live screener cache currently has ${items.length} stocks (${items.map(r => r.symbol).join(', ')}). Do NOT dump all ${items.length} stocks or write "Matched stocks count: ${items.length}" if the user asked about a specific stock not listed here.`,
        `Data: ${JSON.stringify(compactRows)}`,
        'Reply in simple Hindi/English hybrid plain text (no ** or `). Answer directly and concisely.',
      ].join('\n')
    : [
        `User question: ${cleanQuery}`,
        `Filter: ${label} | Date: ${items[0]?.date || 'latest'} | Matched: ${rows.length}/${items.length}`,
        `Data: ${JSON.stringify(compactRows)}`,
        'Reply in simple Hindi/English hybrid plain text (no ** or `). Always list exact stock names and count first.',
      ].join('\n');

  return {
    mode: 'screen',
    query: cleanQuery,
    matched: rows,
    totalCount: items.length,
    updatedAt,
    summary: isUnfiltered
      ? `Screener mein abhi ${items.length} stocks cached hain.`
      : summary,
    promptForAI,
  };
}

export async function askAIScreener(query: string, opts: RespondOptions = {}): Promise<string> {
  const cleanQuery = String(query || '').trim();
  let finalUserPrompt = opts.user || cleanQuery;
  let fallbackSummary = '';
  let matchedChips = '';

  if (isScreenerQuery(cleanQuery)) {
    try {
      const brain = await runBrainQuery(cleanQuery, { refresh: opts.refresh });
      fallbackSummary = brain.summary;
      finalUserPrompt = brain.promptForAI;
      const showChips =
        brain.matched.length > 0 &&
        (brain.matched.length < brain.totalCount || ALL_STOCKS_RE.test(cleanQuery));
      if (showChips) {
        matchedChips = '\n' + brain.matched.slice(0, 8).map(r => `[[📈 ${r.symbol}|${r.symbol}]]`).join(' ');
      }
      opts.onChunk?.(fallbackSummary + matchedChips);
    } catch (err) {
      fallbackSummary = `Screener error: ${err instanceof Error ? err.message : String(err)}`;
    }
  }

  const systemPrompt =
    opts.system ||
    'You are Ashraf AI Trading Pro assistant. Reply in simple Hindi/English hybrid plain text without markdown symbols. Always state count and exact stock names when filtered screener data is given; never dump all stocks when a specific stock is missing from the screener cache.';

  try {
    const res = await fetch('/api/ai', {
      method: 'POST',
      signal: opts.signal,
      headers: {
        'Content-Type': 'application/json',
        'x-ashraf': '1',
      },
      body: JSON.stringify({
        system: systemPrompt,
        user: finalUserPrompt,
      }),
    });

    if (!res.ok) return (fallbackSummary || `AI request failed (${res.status}).`) + matchedChips;
    if (!res.body) {
      const raw = (await res.text()) || fallbackSummary;
      const finalChips = matchedChips || extractMentionedStockChips(raw);
      const out = raw + finalChips;
      if (finalChips && !matchedChips) opts.onChunk?.(out);
      return out;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let fullText = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const payload = trimmed.slice(5).trim();
        if (payload === '[DONE]') continue;
        try {
          const parsed = JSON.parse(payload);
          const delta = parsed?.choices?.[0]?.delta?.content ?? parsed?.text ?? '';
          if (delta) {
            fullText += delta;
            opts.onChunk?.(fullText + matchedChips);
          }
        } catch {
          fullText += payload;
          opts.onChunk?.(fullText + matchedChips);
        }
      }
    }

    const baseText = fullText.trim() || fallbackSummary;
    const finalChips = matchedChips || extractMentionedStockChips(baseText);
    const finalOutput = baseText + finalChips;
    if (finalChips && !matchedChips) opts.onChunk?.(finalOutput);
    return finalOutput;
  } catch (err) {
    if (fallbackSummary) return fallbackSummary + matchedChips;
    return `Error: ${err instanceof Error ? err.message : String(err)}`;
  }
}

/* =========================
 * A: Original Local Charts & Pattern Brain
 * ========================= */
export function respond(input: string, context: Query, hasRun: boolean, metas: DatasetMeta[]): Reply {
  const t = input.trim(), known = [...new Set(metas.map(d => d.symbol))];
  known.forEach(s => { if (s) lastKnownSymbols.add(s.toUpperCase()); });
  const make = (q: Query, m: Omit<Msg, 'id'|'role'>): Reply => ({ context: q, message: { id: uid(), role: 'ai', ...m } });
  const has = !!context.pattern?.setup.length;
  const explicitTf = detectTf(t);
  const explicitYears = detectYears(t);
  const wantsPattern = HAS_PATTERN_WORDS.test(t);
  const looksLikePatternAttempt = wantsPattern || PATTERN_ATTEMPT_RE.test(t);
  const isScreenerFilter = SCREENER_FILTER_RE.test(t);
  const isChatQuestion = CHAT_QUESTION_RE.test(t);
  const wordCount = t.split(/\s+/).filter(Boolean).length;

  if (HELP.test(t)) return make(context, { kind: 'help' });
  if (RUN.test(t)) return has && context.symbol
    ? make(context, { kind: 'result', query: context })
    : make(context, { kind: 'text', text: has ? 'Kis stock par scan karun? Stock ka naam likhiye.' : 'Pehle pattern batayiye, jaise "3 red candles ke baad green candle".' });

  // Unlisted famous brand check (e.g. Parle-G biscuits)
  if (/\b(parle[\s-]*g|parle\s+products?)\b/i.test(t)) {
    return make(context, {
      kind: 'text',
      text: 'Parle-G (Parle Products Pvt. Ltd.) stock market me listed nahi hai. Dhyan rahe: BSE par jo **Parle Industries (`PARLEIND`, 532911)** dikhta hai, wo alag infra/recycling company hai — biscuit wali company nahi.',
    });
  }

  // Renamed brand alias check (e.g. Zomato/Blinkit -> ETERNAL)
  for (const [re, sym, note] of ALIASES) {
    if (re.test(t) && !wantsPattern) {
      const q = { ...onStock(context, sym, 'NSE', metas, explicitTf), years: explicitYears ?? context.years, pattern: undefined };
      return make(q, { kind: 'stock', query: q, text: note });
    }
  }

  const hits = findSymbols(t, known);
  const seenSyms = new Set<string>();
  const uniqueHits = hits.filter(h => {
    if (seenSyms.has(h.symbol)) return false;
    seenSyms.add(h.symbol);
    return true;
  });

  // Market-wide screener query (e.g. "Thursday ko konsa stock 2% up huwa tha") -> route to AI Screener
  if (MARKET_WIDE_RE.test(t) && uniqueHits.length === 0) {
    return make(context, { kind: 'text', text: '', askAI: t });
  }

  const cleaned = t.toLowerCase()
    .replace(/\b(nse|bse|stock|stocks|share|shares|chart|price|ohlc|ohlcv|history|data|weekly|daily|monthly|yearly|last|pichhle|pichle|year|years|yr|yrs|saal|ka|ki|ke|dikhao|batao|chahiye|de|do|show|all|sab|sara|sare|saare|limited|ltd|\d+)\b/g, '')
    .replace(/\s+/g, ' ').trim();

  // Multiple shares matched (e.g. "Adani" or "Tata ka share nikal do")
  if (
    uniqueHits.length > 1 &&
    !wantsPattern &&
    !isScreenerFilter &&
    !isChatQuestion &&
    (cleaned === hits[0].match || OPEN_STOCK_RE.test(t))
  ) {
    const list = uniqueHits.map(h => h.symbol).join(', ');
    return make(context, {
      kind: 'text',
      text: `${uniqueHits.length} shares mile:\n${list}\n\nInme se kisi ek ka naam/symbol likho (jaise "${uniqueHits[0].symbol} weekly chart").`,
    });
  }

  const sym = uniqueHits[0] ?? null;
  const bare = Boolean(sym && cleaned === sym.match);
  const ticker = /^[A-Z][A-Z0-9&-]{1,19}$/.test(t) && !RUN.test(t) && !(isScreenerFilter && !sym);
  const conversationalStock = Boolean(
    sym &&
    uniqueHits.length === 1 &&
    !wantsPattern &&
    !isScreenerFilter &&
    !isChatQuestion &&
    (bare || SHOW.test(t) || explicitTf || explicitYears || OPEN_STOCK_RE.test(t) || wordCount <= 10)
  );

  if ((bare || ticker || conversationalStock) && !wantsPattern) {
    const clearPattern =
      SHOW.test(t) ||
      Boolean(explicitTf) ||
      Boolean(explicitYears) ||
      (!bare && !ticker && OPEN_STOCK_RE.test(t));
    const q = {
      ...onStock(context, sym ? sym.symbol : t.replace(/-EQ$/, ''), sym?.exchange ?? context.exchange, metas, explicitTf),
      years: explicitYears ?? context.years,
      pattern: clearPattern ? undefined : context.pattern,
    };
    return make(q, { kind: 'stock', query: q });
  }

  // Direct stock + chart request (e.g. "INFY weekly chart last 5 years") — always opens fresh chart
  if (sym && !wantsPattern && (SHOW.test(t) || explicitTf || explicitYears)) {
    const q = {
      ...onStock(context, sym.symbol, sym.exchange ?? context.exchange, metas, explicitTf),
      years: explicitYears ?? context.years,
      pattern: undefined,
    };
    return make(q, { kind: 'stock', query: q });
  }

  const p = parseQuery(t, context, known);
  let q = p.query;
  if (explicitTf) q = { ...q, timeframe: explicitTf };
  if (explicitYears) q = { ...q, years: explicitYears };
  if (q.symbol !== context.symbol) q = onStock(q, q.symbol, q.exchange, metas, explicitTf);

  const notes = [...new Set(p.assumptions)];
  const warnings = looksLikePatternAttempt
    ? p.questions
    : p.questions.filter(w => !/measurable rules|Rule Builder/i.test(w));
  const changed = JSON.stringify(q.pattern) !== JSON.stringify(context.pattern);
  const understood = p.changes.length > 0;

  // Fallback: if parser found a stock symbol (or user repeated the active symbol) in a normal sentence, open it directly.
  const mentionedCtxSym = Boolean(
    context.symbol &&
    new RegExp(`\\b${escapeRe(context.symbol)}\\b`, 'i').test(t)
  );
  if (
    !wantsPattern &&
    !isScreenerFilter &&
    !isChatQuestion &&
    ((q.symbol && q.symbol !== context.symbol) || mentionedCtxSym) &&
    (SHOW.test(t) || OPEN_STOCK_RE.test(t) || wordCount <= 10)
  ) {
    const sq = { ...q, pattern: undefined };
    return make(sq, { kind: 'stock', query: sq, warnings: warnings.length ? warnings : undefined });
  }

  if (!understood) {
    if (SHOW.test(t) && q.symbol && !wantsPattern) return make({ ...q, pattern: undefined }, { kind: 'stock', query: { ...q, pattern: undefined } });
    return make(context, { kind: 'text', warnings: warnings.length ? warnings : undefined, askAI: t });
  }
  if (!q.pattern?.setup.length || (SHOW.test(t) && !wantsPattern)) {
    if (q.symbol) return make({ ...q, pattern: undefined }, { kind: 'stock', query: { ...q, pattern: undefined }, warnings: warnings.length ? warnings : undefined });
    return make(context, { kind: 'text', text: p.changes.join(' · ') + '. Ab stock ka naam ya pattern batayiye.', warnings: warnings.length ? warnings : undefined });
  }

  // A brand-new pattern is shown for confirmation first. Follow-ups on an already-run analysis run straight away.
  const modified = p.changes.some(c => c.startsWith('Changed'));
  if (!hasRun || (changed && !modified) || !q.symbol) return make(q, { kind: 'rules', query: q, notes, warnings, text: q.symbol ? undefined : 'Stock ka naam bhi batayiye.' });
  return make(q, { kind: 'result', query: q, notes, warnings });
}

export const titleFor = (q: Query, text: string) => q.symbol ? `${q.symbol} ${q.pattern ? '· ' + shortPattern(q.pattern) : '· ' + TF_LABEL[q.timeframe]}` : text.slice(0, 40);
