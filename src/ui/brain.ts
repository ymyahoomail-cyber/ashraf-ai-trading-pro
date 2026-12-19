/** Turns one chat message into a reply. Pure and testable: no network, no storage. */
import { Msg, Query, DatasetMeta, TF_LABEL } from '../types';
import { parseQuery } from '../nlp/parser';
import { shortPattern } from '../nlp/describe';
import { findSymbols } from '../data/symbols';
import { canDerive } from '../core/aggregate';

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export interface Reply { context: Query; message: Msg }
const HELP = /^(hi|hello|hey|namaste|help|madad|kya kar sakte ho|what can you do|नमस्ते|मदद)[\s?!.]*$/i;
const RUN = /^(haan|han|ha|yes|ok|okay|run|run scan|scan|scan karo|chalao|chalu karo|हाँ|हां)[\s!.]*$/i;
const SHOW = /\b(chart|price|bhav|quote|ohlc)\b|चार्ट|भाव/i;

function onStock(q: Query, symbol: string, exchange: Query['exchange'], metas: DatasetMeta[]): Query {
  const have = metas.filter(d => d.symbol === symbol);
  const ex = have.some(d => d.exchange === exchange) || !have.length ? exchange : have[0].exchange;
  const usable = have.filter(d => d.exchange === ex);
  const timeframe = usable.length && !usable.some(d => canDerive(d.base, q.timeframe)) ? usable[0].base : q.timeframe;
  return { ...q, symbol, exchange: ex, timeframe };
}

export function respond(input: string, context: Query, hasRun: boolean, metas: DatasetMeta[]): Reply {
  const t = input.trim(), known = [...new Set(metas.map(d => d.symbol))];
  const make = (q: Query, m: Omit<Msg, 'id'|'role'>): Reply => ({ context: q, message: { id: uid(), role: 'ai', ...m } });
  const has = !!context.pattern?.setup.length;
  if (HELP.test(t)) return make(context, { kind: 'help' });
  if (RUN.test(t)) return has && context.symbol ? make(context, { kind: 'result', query: context }) : make(context, { kind: 'text', text: has ? 'Kis stock par scan karun? Stock ka naam likhiye.' : 'Pehle pattern batayiye, jaise "3 red candles ke baad green candle".' });

  const hits = findSymbols(t, known);
  const cleaned = t.toLowerCase().replace(/\b(nse|bse|stock|stocks|share|shares|chart|price|ka|ki|ke|dikhao|show|all|sab|sara|sare|saare|limited|ltd)\b/g, '').replace(/\s+/g, ' ').trim();

  // Multiple shares matched (e.g. "Adani")
  if (hits.length > 1 && cleaned === hits[0].match) {
    const list = hits.map(h => h.symbol).join(', ');
    return make(context, {
      kind: 'text',
      text: `${hits.length} shares mile:\n${list}\n\nInme se kisi ek ka naam/symbol likho (jaise ${hits[0].symbol}).`
    });
  }

  const sym = hits[0] ?? null;
  const bare = sym && cleaned === sym.match;
  const ticker = /^[A-Z][A-Z0-9&-]{1,19}$/.test(t) && !RUN.test(t);
  if (bare || ticker) {
    const q = onStock(context, bare ? sym!.symbol : t.replace(/-EQ$/, ''), sym?.exchange ?? context.exchange, metas);
    return make(q, { kind: 'stock', query: q });
  }

  const p = parseQuery(t, context, known);
  let q = p.query;
  if (q.symbol !== context.symbol) q = { ...onStock(q, q.symbol, q.exchange, metas), timeframe: /weekly|monthly|daily|min|hour|चार्ट/i.test(t) ? q.timeframe : onStock(q, q.symbol, q.exchange, metas).timeframe };
  const notes = [...new Set(p.assumptions)], warnings = p.questions;
  const changed = JSON.stringify(q.pattern) !== JSON.stringify(context.pattern);
  const understood = p.changes.length > 0;

  if (!understood) {
    if (SHOW.test(t) && q.symbol) return make(q, { kind: 'stock', query: q });
    return make(context, { kind: 'text', warnings: warnings.length ? warnings : ['Ise measurable rules me nahi badal paya.'], askAI: t });
  }
  if (!q.pattern?.setup.length) {
    if (q.symbol) return make(q, { kind: 'stock', query: q, warnings });
    return make(q, { kind: 'text', text: p.changes.join(' · ') + '. Ab stock ka naam ya pattern batayiye.', warnings });
  }
  // A brand-new pattern is shown for confirmation first. Follow-ups on an already-run analysis run straight away.
  const modified = p.changes.some(c => c.startsWith('Changed'));
  if (!hasRun || (changed && !modified) || !q.symbol) return make(q, { kind: 'rules', query: q, notes, warnings, text: q.symbol ? undefined : 'Stock ka naam bhi batayiye.' });
  if (SHOW.test(t) && !changed && /chart/i.test(t) && !/candle/i.test(t)) return make(q, { kind: 'stock', query: q });
  return make(q, { kind: 'result', query: q, notes, warnings });
}
export const titleFor = (q: Query, text: string) => q.symbol ? `${q.symbol} ${q.pattern ? '· ' + shortPattern(q.pattern) : '· ' + TF_LABEL[q.timeframe]}` : text.slice(0, 40);
