/** Turns one chat message into a reply. Pure and testable: no network, no storage. */
import { Msg, Query, DatasetMeta, TF_LABEL, Timeframe } from '../types';
import { parseQuery } from '../nlp/parser';
import { shortPattern } from '../nlp/describe';
import { findSymbols } from '../data/symbols';
import { canDerive } from '../core/aggregate';

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export interface Reply { context: Query; message: Msg }

const HELP = /^(hi|hello|hey|namaste|help|madad|kya kar sakte ho|what can you do|नमस्ते|मदद)[\s?!.]*$/i;
const RUN = /^(haan|han|ha|yes|ok|okay|run|run scan|scan|scan karo|chalao|chalu karo|हाँ|हां)[\s!.]*$/i;
const SHOW = /\b(chart|price|bhav|quote|ohlc|ohlcv|history|data)\b|चार्ट|भाव/i;
const MULTI_SCREENER = /\b(kis\s+stock|kaun\s*sa\s+stock|kaunse\s+stock|which\s+stock|screener|screen|aaj|today|gainer|loser|girawat|uchhal|break\s*out|break\s*down)\b|किस\s*स्टॉक|कौन\s*सा\s*स्टॉक|आज|ब्रेकआउट|गिरावट|उछाल/i;
const HAS_PATTERN_WORDS = /\b(candle|candles|red|green|lal|hari|doji|hammer|shooting|engulf\w*|pattern|scan|inside|outside|pinbar|marubozu|setup|kitni|kitne|count|ginti|bani|bana|kya hua)\b|कैंडल|लाल|हरी|पैटर्न|डोजी|हैमर|शूटिंग|कितनी|कितने|बनी|बना/i;
const MAX_HISTORY = /\b(max|maximum|all\s*time|life\s*time|lifetime|poor[aei]\s*life|pur[aei]\s*life|life|all\s*history|poor[aei]\s*history|pur[aei]\s*history)\b|पूरे\s*लाइफ|पूरी\s*लाइफ|लाइफ\s*टाइम|पूरी\s*हिस्ट्री/i;

/** Common brand / renamed-company aliases -> NSE/BSE ticker. */
const ALIASES: [RegExp, string, string][] = [
  [/\b(zomato|blinkit|hyperpure)\b/i, 'ETERNAL', 'Zomato/Blinkit ab ETERNAL (Eternal Ltd) naam se listed hai.\n[[✓ ETERNAL weekly chart|ETERNAL weekly chart]]'],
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

function detectYears(t: string): number | null | undefined {
  if (MAX_HISTORY.test(t)) return null;
  const m = /\b(?:last\s+|pichhle\s+|pichle\s+)?(\d{1,2})\s*(?:y|yr|yrs|year|years|saal|साल)\b/i.exec(t);
  if (m) return Math.max(1, Math.min(25, Number(m[1])));
  return undefined;
}

function onStock(q: Query, symbol: string, exchange: Query['exchange'], metas: DatasetMeta[], forceTf?: Timeframe | null): Query {
  const have = metas.filter(d => d.symbol === symbol);
  const ex = have.some(d => d.exchange === exchange) || !have.length ? exchange : have[0].exchange;
  const usable = have.filter(d => d.exchange === ex);
  const targetTf = forceTf ?? q.timeframe;
  const timeframe = usable.length && !usable.some(d => canDerive(d.base, targetTf)) ? usable[0].base : targetTf;
  return { ...q, symbol, exchange: ex, timeframe };
}

export function respond(input: string, context: Query, hasRun: boolean, metas: DatasetMeta[]): Reply {
  const t = input.trim(), known = [...new Set(metas.map(d => d.symbol))];
  const make = (q: Query, m: Omit<Msg, 'id'|'role'>): Reply => ({ context: q, message: { id: uid(), role: 'ai', ...m } });
  const has = !!context.pattern?.setup.length;
  const explicitTf = detectTf(t);
  const explicitYears = detectYears(t);
  const wantsPattern = HAS_PATTERN_WORDS.test(t);

  if (HELP.test(t)) return make(context, { kind: 'help' });
  if (MULTI_SCREENER.test(t)) return make(context, { kind: 'text', askAI: t });
  if (RUN.test(t)) return has && context.symbol
    ? make(context, { kind: 'result', query: context })
    : make(context, { kind: 'text', text: has ? 'Kis stock par scan karun? Stock ka naam likhiye.' : 'Pehle pattern batayiye, jaise "3 red candles ke baad green candle".' });

  // Unlisted famous brand check (e.g. Parle-G biscuits) with clickable options
  if (/\b(parle[\s-]*g|parle\s+products?)\b/i.test(t)) {
    return make(context, {
      kind: 'text',
      text: 'Parle-G (Parle Products Pvt. Ltd.) stock market me listed nahi hai. Dhyan rahe: BSE par jo Parle Industries (PARLEIND, 532911) hai, wo alag infra/recycling company hai.\n\nNeeche tap karke chart khol sakte ho:\n[[✓ PARLEIND (BSE)|PARLEIND BSE weekly chart]] [[✓ BRITANNIA (Biscuit)|BRITANNIA weekly chart]]',
    });
  }

  // Renamed brand alias check (e.g. Zomato/Blinkit -> ETERNAL)
  for (const [re, sym, note] of ALIASES) {
    if (re.test(t) && !wantsPattern) {
      const q = { ...onStock(context, sym, 'NSE', metas, explicitTf), years: explicitYears !== undefined ? explicitYears : context.years, pattern: undefined };
      return make(q, { kind: 'stock', query: q, text: note });
    }
  }

  const hits = findSymbols(t, known);
  const cleaned = t.toLowerCase()
    .replace(/\b(nse|bse|stock|stocks|share|shares|chart|price|ohlc|ohlcv|history|data|weekly|daily|monthly|yearly|last|pichhle|pichle|year|years|yr|yrs|saal|ka|ki|ke|dikhao|batao|chahiye|de|do|show|all|sab|sara|sare|saare|limited|ltd|group|\d+)\b/g, '')
    .replace(/\s+/g, ' ').trim();

  // Multiple shares matched (e.g. "Adani", "Birla", "Goenka") without pattern -> clickable buttons
  if (hits.length > 1 && cleaned === hits[0].match && !wantsPattern) {
    const btns = hits.map(h => `[[✓ ${h.symbol}|${h.symbol} weekly chart]]`).join(' ');
    return make(context, {
      kind: 'text',
      text: `${hits.length} shares mile — jis par tap karoge uska chart khul jayega:\n${btns}`,
    });
  }

  const sym = hits[0] ?? null;
  const bare = sym && cleaned === sym.match;
  const ticker = /^[A-Z][A-Z0-9&-]{1,19}$/.test(t) && !RUN.test(t);
  if ((bare || ticker) && !wantsPattern) {
    const q = {
      ...onStock(context, bare ? sym!.symbol : t.replace(/-EQ$/, ''), sym?.exchange ?? context.exchange, metas, explicitTf),
      years: explicitYears !== undefined ? explicitYears : context.years,
      pattern: SHOW.test(t) || explicitTf || explicitYears !== undefined ? undefined : context.pattern,
    };
    return make(q, { kind: 'stock', query: q });
  }

  // Direct stock + chart request (e.g. "INFY weekly chart last 5 years") — always opens fresh chart
  if (sym && !wantsPattern && (SHOW.test(t) || explicitTf || explicitYears !== undefined)) {
    const q = {
      ...onStock(context, sym.symbol, sym.exchange ?? context.exchange, metas, explicitTf),
      years: explicitYears !== undefined ? explicitYears : context.years,
      pattern: undefined,
    };
    return make(q, { kind: 'stock', query: q });
  }

  const p = parseQuery(t, context, known);
  let q = p.query;
  if (explicitTf) q = { ...q, timeframe: explicitTf };
  if (explicitYears !== undefined) q = { ...q, years: explicitYears };
  if (q.symbol !== context.symbol) q = onStock(q, q.symbol, q.exchange, metas, explicitTf);

  const notes = [...new Set(p.assumptions)], warnings = p.questions;
  const understood = p.changes.length > 0;

  if (!understood) {
    if (SHOW.test(t) && q.symbol && !wantsPattern) return make({ ...q, pattern: undefined }, { kind: 'stock', query: { ...q, pattern: undefined } });
    return make(context, { kind: 'text', warnings: warnings.length ? warnings : undefined, askAI: t });
  }
  if (!q.pattern?.setup.length || (SHOW.test(t) && !wantsPattern)) {
    if (q.symbol) return make({ ...q, pattern: undefined }, { kind: 'stock', query: { ...q, pattern: undefined }, warnings });
    return make(context, { kind: 'text', text: p.changes.join(' · ') + '. Ab stock ka naam ya pattern batayiye.', warnings });
  }

  if (!q.symbol) return make(q, { kind: 'rules', query: q, notes, warnings, text: 'Stock ka naam bhi batayiye.' });

  // Group match with pattern: run first stock immediately + show one-tap buttons for the rest
  let groupNote: string | undefined;
  if (hits.length > 1) {
    const others = hits.slice(1).map(h => `[[✓ ${h.symbol}|${h.symbol} ${TF_LABEL[q.timeframe]} ${shortPattern(q.pattern!)}]]`).join(' ');
    groupNote = `Group ke baaki stocks bhi ek tap mein scan karo:\n${others}`;
  }

  // Auto-run scan immediately instead of stopping at rule confirmation
  return make(q, { kind: 'result', query: q, notes, warnings, text: groupNote });
}

export const titleFor = (q: Query, text: string) => q.symbol ? `${q.symbol} ${q.pattern ? '· ' + shortPattern(q.pattern) : '· ' + TF_LABEL[q.timeframe]}` : text.slice(0, 40);
