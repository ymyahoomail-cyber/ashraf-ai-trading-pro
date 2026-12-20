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
  brokePrevHigh: boolean;
  brokePrevLow: boolean;
  breakout20d: boolean;
  breakdown20d: boolean;
  patterns: string[];
};

export type ScreenPayload = {
  cached?: boolean;
  updatedAt?: string;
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

const SCREEN_KEYWORDS = [
  'stock', 'stocks', 'kitne', 'kaun', 'konsa', 'kaunsa', 'naam', 'list',
  'high', 'low', 'top', 'gainer', 'loser', 'breakout', 'breakdown',
  'hammer', 'doji', 'shooting', 'star', 'marubozu', 'green', 'red',
  'pattern', 'candle', 'screen', 'screener', 'scan', 'aaj', 'daily', 'close'
];

export function isScreenerQuery(text: string): boolean {
  const q = text.toLowerCase();
  return SCREEN_KEYWORDS.some(k => q.includes(k));
}

export function filterScreenItems(items: ScreenItem[], query: string): { label: string; rows: ScreenItem[] } {
  const q = query.toLowerCase();
  const wantsHammer = q.includes('hammer');
  const wantsDoji = q.includes('doji');
  const wantsStar = q.includes('shooting') || q.includes('star');
  const wantsMarubozu = q.includes('marubozu');
  const wantsBreakout = q.includes('breakout') || q.includes('20d') || q.includes('20 day');
  const wantsBreakdown = q.includes('breakdown');
  const wantsPrevHigh = q.includes('prev high') || q.includes('previous high') || q.includes('kal ka high');
  const wantsDayHigh = q.includes('high') || q.includes('apne high') || q.includes('day high') || q.includes('top');

  const patterns: string[] = [];
  if (wantsHammer) patterns.push('hammer');
  if (wantsDoji) patterns.push('doji');
  if (wantsStar) patterns.push('shootingStar');
  if (wantsMarubozu) patterns.push('marubozu');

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
  }

  return { label, rows };
}

export async function fetchScreenData(refresh = false): Promise<ScreenPayload> {
  const res = await fetch(`/api/screen${refresh ? '?refresh=1' : ''}`, {
    headers: { 'x-ashraf': '1' },
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error(`Screener request failed (${res.status})`);
  }
  return res.json();
}

export function formatPlainSummary(label: string, rows: ScreenItem[], updatedAt: string, totalCount: number): string {
  if (!rows.length) {
    return `${label}: 0 stocks matched out of ${totalCount} (Updated: ${updatedAt}).`;
  }
  const top = rows.slice(0, 25).map(r =>
    `${r.symbol} (${r.c}, chg ${r.changePct}%, fromHigh ${r.fromDayHighPct}%)`
  );
  return `${label}: ${rows.length} stocks matched out of ${totalCount} (Session: ${rows[0].date}, Updated: ${updatedAt}). Stocks: ${top.join(', ')}.`;
}

export async function runBrainQuery(userQuery: string, options?: { refresh?: boolean }): Promise<BrainResult> {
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
  const { label, rows } = filterScreenItems(items, cleanQuery);
  const updatedAt = data.updatedAt || 'latest';
  const summary = formatPlainSummary(label, rows, updatedAt, items.length);

  const compactRows = rows.slice(0, 30).map(r => ({
    sym: r.symbol,
    c: r.c,
    chg: r.changePct,
    fromHigh: r.fromDayHighPct,
    prevHi: r.brokePrevHigh,
    bo20: r.breakout20d,
    pat: r.patterns,
  }));

  const promptForAI = [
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
    summary,
    promptForAI,
  };
}
