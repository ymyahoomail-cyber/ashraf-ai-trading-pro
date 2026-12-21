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

export function uid(prefix = 'id'): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;
}

export function titlefor(text: string): string {
  const cleaned = String(text || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'New chat';
  return cleaned.length > 42 ? `${cleaned.slice(0, 42).trim()}...` : cleaned;
}

export const titleFor = titlefor;

const SCREEN_KEYWORDS = [
  'stock', 'stocks', 'kitne', 'kaun', 'konsa', 'kaunsa', 'naam', 'list',
  'high', 'low', 'top', 'gainer', 'loser', 'breakout', 'breakdown',
  'hammer', 'doji', 'shooting', 'star', 'marubozu', 'green', 'red',
  'pattern', 'candle', 'screen', 'screener', 'scan', 'aaj', 'daily',
  'close', 'gir', 'gira', 'fall', 'drop', 'drawdown', 'friday', 'monday',
  'tuesday', 'wednesday', 'thursday', '%'
];

export function isScreenerQuery(text: string): boolean {
  const q = text.toLowerCase();
  return SCREEN_KEYWORDS.some(k => q.includes(k));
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
  } else if (wantsPrevHigh) {
    rows = rows.filter(x => x.brokePrevHigh);
    label = 'Broke previous high';
  } else if (wantsDayHigh) {
    const nearHigh = rows.filter(x => x.fromDayHighPct >= -0.5);
    rows = (nearHigh.length ? nearHigh : rows.filter(x => x.brokePrevHigh || x.changePct > 0))
      .sort((a, b) => b.fromDayHighPct - a.fromDayHighPct || b.changePct - a.changePct);
    label = nearHigh.length ? 'Near / at day high (within 0.5%)' : 'Positive / broke prev high';
  } else if (q.includes('loser') || q.includes('gir') || q.includes('down') || q.includes('red')) {
    rows = rows.filter(x => x.changePct < 0).sort((a, b) => a.changePct - a.changePct);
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

export async function respond(query: string, opts: RespondOptions = {}): Promise<string> {
  const cleanQuery = String(query || '').trim();
  let finalUserPrompt = opts.user || cleanQuery;
  let fallbackSummary = '';

  if (isScreenerQuery(cleanQuery)) {
    try {
      const brain = await runBrainQuery(cleanQuery, { refresh: opts.refresh });
      fallbackSummary = brain.summary;
      finalUserPrompt = brain.promptForAI;
      opts.onChunk?.(fallbackSummary);
    } catch (err) {
      fallbackSummary = `Screener error: ${err instanceof Error ? err.message : String(err)}`;
    }
  }

  const systemPrompt =
    opts.system ||
    'You are Ashraf AI Trading Pro assistant. Reply in simple Hindi/English hybrid plain text without markdown symbols. Always state count and exact stock names when screener data is given.';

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

    if (!res.ok) {
      return fallbackSummary || `AI request failed (${res.status}).`;
    }

    if (!res.body) {
      const txt = await res.text();
      return txt || fallbackSummary;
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
            opts.onChunk?.(fullText);
          }
        } catch {
          fullText += payload;
          opts.onChunk?.(fullText);
        }
      }
    }

    return fullText.trim() || fallbackSummary;
  } catch (err) {
    if (fallbackSummary) return fallbackSummary;
    return `Error: ${err instanceof Error ? err.message : String(err)}`;
  }
}
