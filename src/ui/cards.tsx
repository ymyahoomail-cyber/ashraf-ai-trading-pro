/** Real AI Assistant: computes exact stats from stored candle data, then streams an answer from Gemini. */
function buildCandleStats(candles: Candle[], question: string) {
  let green = 0, red = 0, flat = 0, altCount = 0;
  let curG = 0, curR = 0, maxG = 0, maxGEnd = '', maxR = 0, maxREnd = '';
  const gStreaks: Record<number, number> = {}, rStreaks: Record<number, number> = {};
  let maxRAfterG = 0, maxRAfterGDate = '', maxGAfterR = 0, maxGAfterRDate = '';
  let hammers = 0, shooters = 0, dojis = 0;
  const hammerDates: string[] = [], shooterDates: string[] = [], dojiDates: string[] = [];
  let prevDir: 'G'|'R'|'F' = 'F';
  let altRun = 0;

  const numMatch = question.match(/\b(\d+(?:\.\d+)?)\b/);
  const targetPrice = numMatch ? Number(numMatch[1]) : null;
  let nearCount = 0, nearUp = 0, nearDown = 0;
  const nearDates: string[] = [];

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const dir: 'G'|'R'|'F' = c.c > c.o ? 'G' : c.c < c.o ? 'R' : 'F';
    if (dir === 'G') { green++; curG++; if (curR > 0) { rStreaks[curR] = (rStreaks[curR] || 0) + 1; if (curR > maxGAfterR) { /* handled below */ } curR = 0; } if (curG > maxG) { maxG = curG; maxGEnd = c.t; } }
    else if (dir === 'R') { red++; curR++; if (curG > 0) { gStreaks[curG] = (gStreaks[curG] || 0) + 1; curG = 0; } if (curR > maxR) { maxR = curR; maxREnd = c.t; } }
    else { flat++; if (curG > 0) { gStreaks[curG] = (gStreaks[curG] || 0) + 1; curG = 0; } if (curR > 0) { rStreaks[curR] = (rStreaks[curR] || 0) + 1; curR = 0; } }

    if (dir === 'R' && prevDir === 'G') {
      let len = 0; while (i + len < candles.length && candles[i + len].c < candles[i + len].o) len++;
      if (len > maxRAfterG) { maxRAfterG = len; maxRAfterGDate = c.t; }
    }
    if (dir === 'G' && prevDir === 'R') {
      let len = 0; while (i + len < candles.length && candles[i + len].c > candles[i + len].o) len++;
      if (len > maxGAfterR) { maxGAfterR = len; maxGAfterRDate = c.t; }
    }
    if (dir !== 'F' && prevDir !== 'F' && dir !== prevDir) { altRun++; if (altRun >= 3) altCount++; } else if (dir !== 'F') altRun = 1;
    prevDir = dir;

    const range = c.h - c.l, body = Math.abs(c.c - c.o);
    const upper = c.h - Math.max(c.o, c.c), lower = Math.min(c.o, c.c) - c.l;
    if (range > 0) {
      if (body / range <= 0.1) { dojis++; if (dojiDates.length < 5) dojiDates.push(c.t); }
      if (body > 0 && lower >= 2 * body && upper <= 0.5 * body) { hammers++; if (hammerDates.length < 5) hammerDates.push(c.t); }
      if (body > 0 && upper >= 2 * body && lower <= 0.5 * body) { shooters++; if (shooterDates.length < 5) shooterDates.push(c.t); }
    }
    if (targetPrice && targetPrice > 0 && c.c >= targetPrice * 0.9 && c.c <= targetPrice * 1.1) {
      nearCount++; if (nearDates.length < 5) nearDates.push(`${c.t} (₹${c.c})`);
      if (i + 5 < candles.length) { if (candles[i + 5].c > c.c) nearUp++; else if (candles[i + 5].c < c.c) nearDown++; }
    }
  }
  if (curG > 0) gStreaks[curG] = (gStreaks[curG] || 0) + 1;
  if (curR > 0) rStreaks[curR] = (rStreaks[curR] || 0) + 1;

  const first = candles[0], last = candles[candles.length - 1];
  return {
    totalCandles: candles.length,
    from: first?.t, to: last?.t, latestClose: last?.c,
    greenCandles: green, redCandles: red, flatCandles: flat,
    longestGreenStreak: { count: maxG, endedOn: maxGEnd },
    longestRedStreak: { count: maxR, endedOn: maxREnd },
    maxRedStreakAfterOneGreen: { count: maxRAfterG, startedOn: maxRAfterGDate },
    maxGreenStreakAfterOneRed: { count: maxGAfterR, startedOn: maxGAfterRDate },
    alternatingSequences4Plus: altCount,
    greenStreakDistribution: gStreaks,
    redStreakDistribution: rStreaks,
    patterns: {
      doji: { count: dojis, sampleDates: dojiDates },
      hammer: { count: hammers, sampleDates: hammerDates },
      shootingStar: { count: shooters, sampleDates: shooterDates },
    },
    ...(targetPrice ? { priceNearCheck: { targetPrice, band: '±10%', candleCount: nearCount, next5CandlesUp: nearUp, next5CandlesDown: nearDown, sample: nearDates } } : {}),
  };
}

export function AskAI({ text, query, reply }: { text: string; query: Query; reply: CardProps['reply'] }) {
  const { status, metas } = useApp();
  const [answer, setAnswer] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const abort = useRef<AbortController|null>(null);
  const meta = query.symbol ? pick(metas, query) : null;

  async function ask() {
    setBusy(true); setErr(''); setAnswer('');
    abort.current?.abort();
    abort.current = new AbortController();
    try {
      let dataContext: any = { note: 'No candle data downloaded on this device yet for ' + (query.symbol || 'any stock') };
      if (meta) {
        const all = await loadSeries(meta, query.timeframe);
        const scoped = inRange(all, query.years);
        if (scoped.length) {
          dataContext = { symbol: query.symbol, exchange: query.exchange, timeframe: query.timeframe, ...buildCandleStats(scoped, text) };
        }
      }
      const system = 'You are Ashraf AI Trading Assistant. Answer the user\'s question directly in clear, concise Hinglish/English using ONLY the exact numbers in the JSON data provided. Never invent or guess numbers. If no candle data is present, tell them briefly to search/download the stock first. No buy/sell advice.';
      const userPrompt = `User question: ${text}\n\nComputed market data:\n${JSON.stringify(dataContext)}`;
      await streamAI(system, userPrompt, setAnswer, abort.current.signal);
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setErr('AI error: ' + (e as Error).message);
    }
    setBusy(false);
  }

  useEffect(() => {
    if (status.ai) ask();
    return () => abort.current?.abort();
  }, [text]);

  if (!status.ai) return null;
  return <div style={{ marginTop: 8 }}>
    {busy && !answer && <div className="muted"><span className="spinner" /> Data check karke jawab bana raha hoon…</div>}
    {answer && <div className="note pre">{answer}<div className="muted" style={{ marginTop: 6 }}>{meta ? `Based on ${query.symbol} (${query.timeframe}) stored data` : 'No local data loaded yet'}</div></div>}
    {err && <div className="note bad">{err}</div>}
    {!busy && <div className="row" style={{ marginTop: 6 }}>
      <button onClick={ask}>↻ Ask again</button>
    </div>}
  </div>;
}
