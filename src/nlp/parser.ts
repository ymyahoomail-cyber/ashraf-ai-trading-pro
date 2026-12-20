import type { Color, Condition, Leg, Pattern, Query, Timeframe } from '../types';
import { findSymbol } from '../data/symbols';

export interface Parsed { query: Query; assumptions: string[]; questions: string[]; changes: string[] }

const HINDI: [RegExp, string][] = [
  [/डाउन\s?ट्रेंड|गिरावट/g,' downtrend '], [/अप\s?ट्रेंड|तेजी|तेज़ी/g,' uptrend '], [/लगातार/g,' consecutive '],
  [/हरी|हरा|हरे|ग्रीन/g,' green '], [/लाल|रेड/g,' red '], [/कैंडल्स|कैंडलों|कैंडल|मोमबत्ती|मोमबत्तियां|मोमबत्तियों/g,' candle '],
  [/हैमर/g,' hammer '], [/शूटिंग\s?स्टार/g,' shooting star '], [/डोजी/g,' doji '],
  [/आस\s?पास|के\s?पास|लगभग|करीब/g,' near '], [/रुपये|रुपए|पॉइंट्स|पॉइंट|₹/g,' '],
  [/साप्ताहिक|वीकली/g,' weekly '], [/मासिक|मंथली/g,' monthly '], [/दैनिक|डेली/g,' daily '], [/सालों|साल|वर्षों|वर्ष/g,' years '],
  [/अगली|अगला|अगले|नेक्स्ट/g,' next '], [/पहली|पहला|पहले/g,' first '], [/हाई|उच्च/g,' high '], [/लो(?![ग])|निम्न/g,' low '],
  [/ब्रेक|तोड़े|तोड़ा|तोड़ती|तोड़/g,' break '], [/के ऊपर/g,' ke upar '], [/के नीचे/g,' ke niche '], [/बंद|क्लोज/g,' close '], [/के बाद/g,' ke baad '],
  [/वॉल्यूम/g,' volume '], [/बढ़े|बढ़ा|बढ़ी|बढ़ता/g,' badhe '], [/घटे|घटा|घटी|घटता/g,' ghate '], [/की जगह/g,' ki jagah '], [/असफल|फेल/g,' failed '],
  [/लंबी|लम्बी|लंबा/g,' long '], [/निचली|नीचे वाली/g,' lower '], [/ऊपरी|ऊपर वाली/g,' upper '], [/विक|बत्ती/g,' wick '],
];
const WORDS: Record<string,string> = { one:'1', two:'2', three:'3', four:'4', five:'5', six:'6', seven:'7', eight:'8', nine:'9', ten:'10', ek:'1', teen:'3', char:'4', chaar:'4', paanch:'5', panch:'5', saat:'7', aath:'8', nau:'9', das:'10', 'एक':'1', 'दो':'2', 'तीन':'3', 'चार':'4', 'पांच':'5', 'पाँच':'5', 'सात':'7', 'आठ':'8', 'नौ':'9', 'दस':'10' };

export function normalize(q: string): string {
  let s = q.toLowerCase().replace(/[०-९]/g, d => String('०१२३४५६७८९'.indexOf(d)));
  for (const [r, v] of HINDI) s = s.replace(r, v);
  s = s.split(/(\s+)/).map(w => WORDS[w] ?? w).join('');
  return s.replace(/['’]s\b/g, ' ka').replace(/\b(hari|haari)\b/g, 'green').replace(/\blaal\b/g, 'red')
    .replace(/\b(bullish) candles?\b/g, 'green candle').replace(/\b(bearish) candles?\b/g, 'red candle')
    .replace(/\b(aas\s?paas|aas\s?pas|ke\s?paas|ke\s?pas|around|approx|approximately|lagbhag|kareeb)\b/g, 'near')
    .replace(/\bcandlestick|\bkendal\b|\bcandel\b/g, 'candle').replace(/\blagataa?r\b|\bcontinuous(ly)?\b|\bstraight\b|\bin a row\b/g, 'consecutive')
    .replace(/[,;?।!]/g, ' . ').replace(/\s+/g, ' ').trim();
}

type Break = 'breakHigh'|'breakLow'|'closeAbove'|'closeBelow';
const CANDLE_REF = '(?:(?:pehli|pahli|first|pichli|pichhli|previous|prior|us|uss|usi|that|the|this|same) )?(?:(?:green|red) )?(?:candle )?';
/** Replace "<ref> ka high break" phrases with a single marker so the referenced candle is not counted as a new one. */
function markBreaks(s: string): string {
  const closeWord = '(?:close|closing|closes|closed)';
  const rules: [RegExp, Break][] = [
    [new RegExp(`${CANDLE_REF}(?:ka|ke|ki) high (?:ke )?(?:upar|above) ${closeWord}(?: (?:kare|karti|hua|hui|ho|de|confirmation))*`, 'g'), 'closeAbove'],
    [new RegExp(`${CANDLE_REF}(?:ka|ke|ki) low (?:ke )?(?:niche|neeche|below) ${closeWord}(?: (?:kare|karti|hua|hui|ho|de|confirmation))*`, 'g'), 'closeBelow'],
    [new RegExp(`${closeWord} (?:above|over) (?:the )?(?:(?:previous|first|that) )?(?:(?:green|red) )?(?:candle )?(?:ka )?high(?: of (?:the )?(?:(?:previous|first|that) )?(?:(?:green|red) )?candle)?`, 'g'), 'closeAbove'],
    [new RegExp(`${closeWord} below (?:the )?(?:(?:previous|first|that) )?(?:(?:green|red) )?(?:candle )?(?:ka )?low(?: of (?:the )?(?:(?:previous|first|that) )?(?:(?:green|red) )?candle)?`, 'g'), 'closeBelow'],
    [new RegExp(`${CANDLE_REF}(?:ka |ke |ki )?high (?:ko )?(?:break\\w*|tod\\w*|cross\\w*)`, 'g'), 'breakHigh'],
    [new RegExp(`${CANDLE_REF}(?:ka |ke |ki )?low (?:ko )?(?:break\\w*|tod\\w*|cross\\w*)`, 'g'), 'breakLow'],
    [/(?:break\w*|cross\w*) (?:the )?(?:(?:previous|first|that) )?(?:(?:green|red) )?(?:candle )?(?:ka )?high(?: of (?:the )?(?:(?:previous|first|that) )?(?:(?:green|red) )?candle)?/g, 'breakHigh'],
    [/(?:break\w*|cross\w*) (?:the )?(?:(?:previous|first|that) )?(?:(?:green|red) )?(?:candle )?(?:ka )?low(?: of (?:the )?(?:(?:previous|first|that) )?(?:(?:green|red) )?candle)?/g, 'breakLow'],
  ];
  for (const [r, k] of rules) s = s.replace(r, ` §${k} `);
  return s.replace(/\s+/g, ' ');
}

/** Descriptive words that add conditions to a candle. */
function candleConditions(phrase: string, assumptions: string[]): Condition[] {
  const out: Condition[] = [];
  const add = (c: Condition, note: string) => { out.push(c); assumptions.push(note); };
  const times = (side: string) => { const m = phrase.match(new RegExp(`${side} wick[^.]*?(\\d+(?:\\.\\d+)?) ?(?:x|times|guna)`)); return m ? +m[1] : null; };
  for (const [side, type] of [['lower','lowerWick'],['upper','upperWick']] as const) {
    if (new RegExp(`(long|big|lambi|lamba|badi|bada) ${side} (wick|shadow)|${side} (wick|shadow) (long|badi|lambi|bada)|${side} (wick|shadow)[^.]*?\\d ?(x|times|guna)`).test(phrase))
      add({ type, op: '>=', times: times(side) ?? 2 }, `"long ${side} wick" = ${side} wick at least ${times(side) ?? 2} × body`);
    else if (new RegExp(`(no|without|small|choti|chhoti) ${side} (wick|shadow)`).test(phrase))
      add({ type, op: '<=', times: 0.2 }, `"small/no ${side} wick" = ${side} wick at most 0.2 × body`);
  }
  const pct = phrase.match(/body[^.]*?(\d+(?:\.\d+)?) ?%/);
  if (pct) add({ type: 'bodyPct', op: /kam|less|below|under/.test(phrase) ? '<=' : '>=', value: +pct[1] }, `body ${pct[1]}% is measured against the high-low range`);
  else if (/(big|strong|large|badi|bada|lambi) (body|green|red|candle)/.test(phrase)) add({ type: 'bodyPct', op: '>=', value: 60 }, '"big/strong candle" = body at least 60% of range');
  else if (/(small|choti|chhoti) (body|green|red|candle)/.test(phrase)) add({ type: 'bodyPct', op: '<=', value: 30 }, '"small candle" = body at most 30% of range');
  if (/\bdoji\b/.test(phrase)) add({ type: 'bodyPct', op: '<=', value: 10 }, '"doji" = body at most 10% of range');
  if (/\bhammer\b/.test(phrase)) { add({ type: 'lowerWick', op: '>=', times: 2 }, '"hammer" = lower wick ≥ 2 × body, upper wick ≤ 0.5 × body'); out.push({ type: 'upperWick', op: '<=', times: 0.5 }); }
  if (/shooting star/.test(phrase)) { add({ type: 'upperWick', op: '>=', times: 2 }, '"shooting star" = upper wick ≥ 2 × body, lower wick ≤ 0.5 × body'); out.push({ type: 'lowerWick', op: '<=', times: 0.5 }); }
  if (/\bvolume\b/.test(phrase)) {
    const up = /(volume[^.]*?(badh|zyada|jyada|increas|high|above|more|up))|((high|more|increasing|zyada) volume)/.test(phrase);
    const down = /(volume[^.]*?(ghat|kam|decreas|low|below|less|down))|((low|less|decreasing|kam) volume)/.test(phrase);
    const avg = phrase.match(/(\d+)[ -]?(?:candle|day|din|period)?s? (?:average|avg)/);
    const mult = phrase.match(/(\d+(?:\.\d+)?) ?(?:x|times|guna)/);
    if (up || down) add({ type: 'volume', op: up ? '>' : '<', vs: avg || /average|avg/.test(phrase) ? 'avg' : 'prev', n: avg ? +avg[1] : 20, times: mult ? +mult[1] : 1 },
      `volume ${up ? 'increase' : 'decrease'} compared with ${avg || /average|avg/.test(phrase) ? `the average of previous ${avg ? avg[1] : 20} candles` : 'the previous candle'}`);
  }
  const chg = phrase.match(/(\d+(?:\.\d+)?) ?% ?(?:se )?(?:zyada |jyada |more |upar )?(?:ka |ki )?(gir\w*|fall\w*|down|drop\w*|badh\w*|rise\w*|up|gain\w*|move)/);
  if (chg && !/body/.test(phrase)) {
    const fall = /gir|fall|down|drop/.test(chg[2]);
    add({ type: 'change', op: fall ? '<=' : '>=', value: fall ? -+chg[1] : +chg[1] }, `"${chg[1]}% move" = close vs previous close`);
  }
  const r = phrase.match(/rsi[^.\d]*?(below|under|niche|neeche|kam|<|above|over|upar|zyada|>)? ?(\d+)(?: se)? ?(below|under|niche|neeche|kam|above|over|upar|zyada)?/);
  if (r) { const w = r[1] || r[3] || ''; const lo = /below|under|niche|kam|</.test(w); if (!w) assumptions.push('RSI direction not stated — assumed "above"'); out.push({ type: 'rsi', op: lo ? '<=' : '>=', value: +r[2], n: 14 }); }
  const ma = phrase.match(/(\d+) ?[- ]?(sma|ema|dma)[^.]*?(above|upar|over|below|niche|neeche|under)|(above|upar|over|below|niche|neeche|under) (?:the )?(\d+) ?[- ]?(sma|ema|dma)/);
  if (ma) { const n = +(ma[1] || ma[5]), k = (ma[2] || ma[6]) === 'ema' ? 'ema' : 'sma', w = ma[3] || ma[4]; out.push({ type: 'ma', kind: k, n, op: /below|niche|neeche|under/.test(w) ? '<' : '>' }); }
  return out;
}

const UNSUPPORTED: [RegExp, string][] = [
  [/harami/,'harami'], [/(morning|evening) star/,'morning/evening star'], [/marubozu/,'marubozu'], [/support/,'support'], [/resist/,'resistance'],
  [/vwap/,'VWAP'], [/fib/,'Fibonacci'], [/trend ?line/,'trendline'], [/nifty|sensex|sector/,'index/sector filter'], [/stop ?loss|\btarget\b/,'stop-loss/target'],
  [/\b(nahi|nahin|not|without|bina)\b(?! (upper |lower )?(wick|shadow))/,'a "not" condition'], [/\b(or|ya)\b/,'an "or" condition'], [/\d+ ?(day|week|din)s? high|52/,'N-day / 52-week high'],
];

interface Mention { at: number; end: number; count: number; color: Color; ordinal: number|null }
const NOT_A_CANDLE = /^ ?(ke baad|baad|after|later|tak|performance|return|result)/;
function mentions(s: string): Mention[] {
  const re = /(?:(\d+)(st|nd|rd|th|vi|vin|wi|vee|ve|वीं|वी)? )?(?:consecutive )?(?:(?:next|agli|agla) (?:(?:week|day|month|din|hafte) )?)?(?:consecutive )?(?:(green|red) ?(?:\w+ ){0,1}?candles?|candles? (?:\w+ ){0,1}?(green|red)|(green|red)(?= (?:bani|bane|hui|ho|aaye|aaya|close))|(doji|hammer|shooting star)|candles?)/g;
  const out: Mention[] = [];
  for (let m; (m = re.exec(s));) {
    const color = (m[3] || m[4] || m[5] || 'any') as Color;
    const after = s.slice(re.lastIndex);
    const before = s.slice(Math.max(0, m.index - 25), m.index);
    // "next 3 candles ka performance" and "5 candles ke baad" are horizons, not pattern candles.
    if (color === 'any' && !m[6] && (NOT_A_CANDLE.test(after) || (!m[2] && !/consecutive/.test(m[0])))) continue;
    if (/(next|agli|agle|after) ?$/.test(before) && m[1] && !m[2] && color === 'any') continue;
    out.push({ at: m.index, end: re.lastIndex, count: m[1] && !m[2] ? +m[1] : 1, color, ordinal: m[2] ? +m[1] : null });
  }
  return out;
}

export function parsePattern(norm: string): { pattern: Pattern|null; confirmOnly: Leg|null; assumptions: string[]; questions: string[] } {
  const assumptions: string[] = [], questions: string[] = [];
  const s = markBreaks(norm);
  const breakAt = s.indexOf('§');
  const breaks = [...s.matchAll(/§(\w+)/g)].map(m => m[1] as Break);
  let ms = mentions(s);
  const legs: Leg[] = [];
  let confirm: Leg|null = null;
  let confirmMention: Mention|null = null;
  if (breakAt >= 0) {
    // A candle named in the same clause, just before the break marker, is the breakout candle itself.
    const clauseStart = Math.max(...['.', ' ke baad', ' aur ', ' and ', ' then ', ' bane to', ' bani to', ' agar ', ' if '].map(d => { const i = s.lastIndexOf(d, breakAt); return i < 0 ? 0 : i; }));
    const inClause = ms.filter(m => m.at >= clauseStart && m.at < breakAt);
    const nextWord = /\b(next|agli|agla|agle|following)\b/.test(s.slice(clauseStart, breakAt));
    let color: Color = 'any';
    if (inClause.length && (nextWord || ms.length > 1)) { confirmMention = inClause[inClause.length - 1]; color = confirmMention.color; ms = ms.filter(m => m !== confirmMention); }
    const conditions: Condition[] = breaks.map(type => ({ type, ref: 1 }));
    let end = s.slice(breakAt).search(/\.| ke baad | to kya /);
    end = end < 0 ? s.length : breakAt + end;
    const from = confirmMention ? confirmMention.at : breakAt;
    conditions.push(...candleConditions(s.slice(from, end), assumptions));
    confirm = { count: 1, color, conditions };
    ms = ms.filter(m => m.at < breakAt);
  }
  let prevEnd = 0;
  for (let i = 0; i < ms.length; i++) {
    const m = ms[i];
    const nextAt = ms[i+1]?.at ?? (breakAt >= 0 ? breakAt : s.length);
    let lead = s.slice(prevEnd, m.end);
    const cut = Math.max(lead.lastIndexOf(' ke baad '), lead.lastIndexOf(' after '));
    if (cut >= 0) lead = lead.slice(cut + 8);
    let tail = s.slice(m.end, nextAt);
    const stop = tail.search(/ke baad|\bafter\b|\.| aur | and | then | next | agli |§/);
    if (stop >= 0) tail = tail.slice(0, stop);
    const conditions = candleConditions(`${lead} ${tail}`, assumptions);
    prevEnd = m.end;
    if (m.ordinal) {
      const have = legs.reduce((a, l) => a + l.count, 0);
      if (m.ordinal <= have) { questions.push(`Candle number ${m.ordinal} is already covered by the earlier ${have} candles. Which candle do you mean?`); continue; }
      if (m.ordinal > have + 1) { legs.push({ count: m.ordinal - have - 1, color: 'any', conditions: [] }); assumptions.push(`candles ${have+1}–${m.ordinal-1} can be any colour`); }
    }
    legs.push({ count: m.count, color: m.color, conditions });
  }
  if (!legs.length && !confirm) return { pattern: null, confirmOnly: null, assumptions, questions };
  let trend: Pattern['trend'] = null;
  const t = norm.match(/\b(down|up) ?trend/);
  if (t) {
    const lb = norm.match(new RegExp(`(\\d+) (?:candles? )?(?:ka|ki|of) ${t[1]} ?trend`));
    const pc = norm.match(new RegExp(`(\\d+(?:\\.\\d+)?) ?% (?:ka |ki )?${t[1]} ?trend`));
    trend = { dir: t[1] as 'up'|'down', lookback: lb ? +lb[1] : 5, minPct: pc ? +pc[1] : 0 };
    assumptions.push(`"${t[1]}trend" = price ${t[1] === 'down' ? 'fell' : 'rose'} over the ${trend.lookback} candles before the pattern (editable)`);
  }
  const exactRun = /\b(exactly|sirf|only)\b/.test(norm);
  if (legs.length && (/\b(pehli|pahli|first) (green|red)\b/.test(norm) || /\b(pehli|pahli|first)\b.*\b(green|red)\b/.test(norm) && t)) {
    const l = legs[0];
    if (l.color !== 'any' && l.count === 1) { l.conditions.push({ type: 'compare', left: 'c', leftAgo: 1, op: l.color === 'green' ? '<=' : '>=', right: 'o', rightAgo: 1, mult: 1 }); assumptions.push(`"first ${l.color} candle" = the candle before it was not ${l.color}`); }
  }
  if (/\b(accha|achha|good|bada move|sahi|strong trend)\b/.test(norm)) questions.push('Words like "accha/good move" are not measurable. Please give a number, e.g. "3% se zyada".');
  if (legs.length) {
    const last = legs[legs.length - 1];
    const engulf = norm.match(/engulf/);
    if (engulf && last.color !== 'any') {
      const g = last.color === 'green';
      last.conditions.push({ type: 'compare', left: 'c', leftAgo: 0, op: g ? '>' : '<', right: 'o', rightAgo: 1, mult: 1 }, { type: 'compare', left: 'o', leftAgo: 0, op: g ? '<' : '>', right: 'c', rightAgo: 1, mult: 1 },
        { type: 'compare', left: 'c', leftAgo: 1, op: g ? '<' : '>', right: 'o', rightAgo: 1, mult: 1 });
      assumptions.push('"engulfing" = previous candle is the opposite colour and this body covers its whole body');
    } else if (engulf) questions.push('Say which engulfing: "green engulfing" or "red engulfing".');
    const gap = norm.match(/gap ?(up|down)/);
    if (gap) { last.conditions.push({ type: 'compare', left: 'o', leftAgo: 0, op: gap[1] === 'up' ? '>' : '<', right: gap[1] === 'up' ? 'h' : 'l', rightAgo: 1, mult: 1 }); assumptions.push(`"gap ${gap[1]}" = last setup candle opens ${gap[1] === 'up' ? 'above the previous high' : 'below the previous low'}`); }
  }
  for (const [r, word] of UNSUPPORTED) if (r.test(norm)) questions.push(`"${word}" is NOT included in the rules below. Add it in the Rule Builder (custom comparison) or remove it from the question.`);
  if (confirm && !legs.length) return { pattern: null, confirmOnly: confirm, assumptions, questions };
  return { pattern: { trend, setup: legs, confirm, exactRun }, confirmOnly: null, assumptions, questions };
}

const TF_WORDS: [RegExp, Timeframe][] = [
  [/\b1 ?(min|minute)\b/,'1m'], [/\b3 ?(min|minute)\b/,'3m'], [/\b5 ?(min|minute)\b/,'5m'], [/\b15 ?(min|minute)\b/,'15m'], [/\b30 ?(min|minute)\b/,'30m'],
  [/\b4 ?(hours?|h|ghante)\b/,'4h'], [/\b(1 ?(hour|h|ghanta)|hourly)\b/,'1h'],
  [/\bweekly\b|\bweek(ly)? (chart|timeframe|candle)|\bnext week\b/,'1w'], [/\bmonthly\b|\bmonth(ly)? (chart|timeframe|candle)/,'1M'], [/\bdaily\b|\bday chart\b/,'1d'],
];

export function parseQuery(text: string, prev: Query, knownSymbols: string[] = []): Parsed {
  let s = normalize(text);
  const fresh = /\b(naya analysis|new analysis|reset)\b/.test(s);
  const q: Query = JSON.parse(JSON.stringify(prev));
  if (fresh) { q.pattern = null; q.showFailed = false; }
  const changes: string[] = [], assumptions: string[] = [], questions: string[] = [];

  const sym = findSymbol(s, knownSymbols);
  if (sym) { if (sym.symbol !== q.symbol) changes.push(`Stock: ${sym.symbol}`); q.symbol = sym.symbol; s = s.replace(sym.match, ' '); }
  if (sym?.exchange) q.exchange = sym.exchange;
  else if (/\bbse\b/.test(s)) q.exchange = 'BSE'; else if (/\bnse\b/.test(s)) q.exchange = 'NSE';
  for (const [r, tf] of TF_WORDS) if (r.test(s)) { q.timeframe = tf; changes.push(`Timeframe: ${tf}`); s = s.replace(/\b\d+ ?(min|minute|hours?|ghante)\b/, ' '); break; }
  const y = s.match(/(\d+) ?(?:years?|yrs?|saal|sal)\b/);
  if (y) { q.years = +y[1]; changes.push(`Range: last ${q.years} year(s)`); s = s.replace(y[0], ' '); }
  else if (/\b(max|maximum|all|poori|puri) (available )?(history|data)\b/.test(s)) { q.years = null; changes.push('Range: maximum available'); }

  // Price proximity: "near 50" / "50 near" / "50 ke aaspaas" / "100 ke paas"
  const priceNear = s.match(/\bnear (\d+(?:\.\d+)?)\b/) || s.match(/\b(\d+(?:\.\d+)?) near\b/);
  if (priceNear) {
    const target = Number(priceNear[1]);
    if (Number.isFinite(target) && target > 0) {
      assumptions.push(`Price level noted: near ₹${target} (use AI Assistant or check chart candles around ₹${Math.round(target * 0.9)}–₹${Math.round(target * 1.1)})`);
      changes.push(`Price level: ~₹${target}`);
    }
    s = s.replace(priceNear[0], ' ');
  }

  // "7 red candles ki jagah 5" / "5 instead of 7"
  const swapA = s.match(/(\d+) (?:(green|red) )?(?:consecutive )?(?:candles? )?(?:ki jagah|ke bajaye|ke badle) (\d+)/);
  const swapB = s.match(/(\d+) (?:(green|red) )?(?:candles? )?instead of (\d+)/) ;
  if (swapA || swapB) {
    const [from, to, color] = swapA ? [+swapA[1], +swapA[3], swapA[2]] : [+swapB![3], +swapB![1], swapB![2]];
    const leg = q.pattern?.setup.find(l => l.count === from && (!color || l.color === color));
    if (leg && to > 0) { leg.count = to; changes.push(`Changed ${from} → ${to} candles`); }
    else questions.push(q.pattern ? `The current pattern has no group of exactly ${from} ${color ?? ''} candles.` : 'There is no previous pattern to change yet.');
    return { query: q, assumptions, questions, changes };
  }
  // Horizon: "5 candles ke baad", "next 3 candles", "after 10 candles"
  const horizon = s.match(/(?:result|performance|return)[^.\d]*?(\d+) (?:candles?|days?|weeks?) (?:ke )?(?:baad|later|after)/)
    || s.match(/(?:next|agli|agle) (\d+) (?:candles?|days?|weeks?|din|hafte)(?! (?:green|red))/)
    || s.match(/after (\d+) (?:candles?|days?|weeks?)(?! (?:of )?(?:green|red|consecutive))/)
    || s.match(/^(?:ab )?(?:result )?(\d+) candles? (?:ke )?baad/);
  if (horizon && +horizon[1] >= 1 && +horizon[1] <= 250) { q.settings.horizon = +horizon[1]; changes.push(`Result horizon: ${horizon[1]} candles`); s = s.replace(horizon[0], ' '); }
  if (/\bfail(ed)?\b|\bfail hue\b|\bnakaam\b/.test(s)) { q.showFailed = true; changes.push('Showing failed (not bullish) occurrences'); s = s.replace(/failed( patterns?)?/, ' '); }
  else if (/\b(all|sab|saare) (patterns?|occurrences?|results?)\b/.test(s)) q.showFailed = false;

  const p = parsePattern(s);
  assumptions.push(...p.assumptions); questions.push(...p.questions);
  if (p.pattern) { q.pattern = p.pattern; q.showFailed = /fail/.test(normalize(text)); changes.push('New pattern rules'); }
  else if (p.confirmOnly) {
    if (q.pattern) { q.pattern.confirm = p.confirmOnly; changes.push('Changed the next-candle (breakout) condition, kept the earlier setup'); }
    else questions.push('Break of which candle? Describe the setup first, e.g. "3 red candles ke baad green candle".');
  } else {
    const extra = candleConditions(s, assumptions);
    if (extra.length && q.pattern) { q.pattern.setup[q.pattern.setup.length - 1].conditions.push(...extra); changes.push('Added condition to the last setup candle'); }
    else if (!changes.length) questions.push('I could not turn this into measurable rules. Say which candles (count and green/red) and what must happen next, or use the Rule Builder.');
  }
  return { query: q, assumptions, questions, changes };
}
