import React, { useEffect, useRef, useState } from 'react';
import { respond, titleFor, uid, type RespondOptions } from './brain';

type ChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  kind?: string;
};

type ChatSession = {
  id: string;
  title: string;
  messages: ChatMessage[];
};

const STORAGE_KEY = 'ashraf_trading_chats_v1';

const KNOWN_STOCKS: Record<string, string> = {
  cipla: 'CIPLA',
  reliance: 'RELIANCE',
  tcs: 'TCS',
  infy: 'INFY',
  infosys: 'INFY',
  hdfc: 'HDFCBANK',
  hdfcbank: 'HDFCBANK',
  icici: 'ICICIBANK',
  icicibank: 'ICICIBANK',
  sbi: 'SBIN',
  sbin: 'SBIN',
  itc: 'ITC',
  wipro: 'WIPRO',
  tatamotors: 'TATAMOTORS',
  'tata motors': 'TATAMOTORS',
  tatasteel: 'TATASTEEL',
  'tata steel': 'TATASTEEL',
  sunpharma: 'SUNPHARMA',
  'sun pharma': 'SUNPHARMA',
  drreddy: 'DRREDDY',
  bhartiartl: 'BHARTIARTL',
  airtel: 'BHARTIARTL',
  kotakbank: 'KOTAKBANK',
  axisbank: 'AXISBANK',
  lt: 'LT',
  bajajfinance: 'BAJFINANCE',
  bajfinance: 'BAJFINANCE',
  maruti: 'MARUTI',
  mahindra: 'M&M',
  hindunilvr: 'HINDUNILVR',
  hul: 'HINDUNILVR',
  asianpaint: 'ASIANPAINT',
  titan: 'TITAN',
  adani: 'ADANIENT',
  adanient: 'ADANIENT',
  adaniports: 'ADANIPORTS',
  ntpc: 'NTPC',
  powergrid: 'POWERGRID',
  ongc: 'ONGC',
  coalindia: 'COALINDIA',
  hcltech: 'HCLTECH',
  techm: 'TECHM',
  zomato: 'ZOMATO',
  paytm: 'PAYTM',
  irctc: 'IRCTC',
  hal: 'HAL',
  bel: 'BEL',
  nifty: 'NIFTY',
  banknifty: 'BANKNIFTY',
};

const IGNORE_WORDS = new Set([
  'AI', 'PRO', 'NSE', 'BSE', 'STOCK', 'DATA', 'UP', 'DOWN', 'BUY', 'SELL',
  'RSI', 'EMA', 'SMA', 'VWAP', 'MACD', 'ATR', 'HIGH', 'LOW', 'OPEN', 'CLOSE',
  'HELLO', 'MAIN', 'AAPNE', 'COUNT', 'NAME', 'EXACT', 'ERROR', 'STOP', 'SEND',
]);

function extractSymbols(text: string): string[] {
  const found = new Set<string>();
  const lower = text.toLowerCase();

  for (const [key, sym] of Object.entries(KNOWN_STOCKS)) {
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`\\b${escaped}\\b`, 'i').test(lower)) {
      found.add(sym);
    }
  }

  const upperMatches = text.match(/\b[A-Z]{2,12}\b/g) || [];
  for (const word of upperMatches) {
    if (!IGNORE_WORDS.has(word) && word.length >= 2) {
      found.add(word);
    }
  }

  return Array.from(found).slice(0, 8);
}

function safeKind(value: unknown): string {
  if (!value || typeof value !== 'object') return 'text';
  const rec = value as { kind?: unknown };
  return typeof rec.kind === 'string' && rec.kind ? rec.kind : 'text';
}

function loadSessions(): ChatSession[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [{ id: uid('chat'), title: 'New chat', messages: [] }];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return [{ id: uid('chat'), title: 'New chat', messages: [] }];
    }
    return parsed.map((s: any) => ({
      id: typeof s?.id === 'string' ? s.id : uid('chat'),
      title: typeof s?.title === 'string' ? s.title : 'New chat',
      messages: Array.isArray(s?.messages)
        ? s.messages.map((m: any) => ({
            id: typeof m?.id === 'string' ? m.id : uid('msg'),
            role: m?.role === 'user' ? 'user' : 'assistant',
            text: typeof m?.text === 'string' ? m.text : String(m?.text ?? ''),
            kind: safeKind(m),
          }))
        : [],
    }));
  } catch {
    return [{ id: uid('chat'), title: 'New chat', messages: [] }];
  }
}

function TradingViewChart({
  symbol,
  onClose,
}: {
  symbol: string;
  onClose: () => void;
}) {
  const cleanSym = symbol.includes(':') ? symbol : `NSE:${symbol}`;
  const src = `https://s.tradingview.com/widgetembed/?symbol=${encodeURIComponent(
    cleanSym
  )}&interval=D&hidesidetoolbar=0&symboledit=1&saveimage=1&toolbarbg=131722&theme=dark&style=1&timezone=Asia%2FKolkata&withdateranges=1&locale=en`;

  return (
    <div
      style={{
        marginBottom: 12,
        borderRadius: 14,
        overflow: 'hidden',
        border: '1px solid #3c4043',
        background: '#131722',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '8px 12px',
          background: '#1e1f20',
          borderBottom: '1px solid #3c4043',
        }}
      >
        <strong style={{ fontSize: 14, color: '#fff' }}>📈 {cleanSym} (TradingView)</strong>
        <button
          type="button"
          onClick={onClose}
          style={{
            background: '#3c4043',
            color: '#fff',
            border: 'none',
            borderRadius: 8,
            padding: '4px 10px',
            fontSize: 12,
            cursor: 'pointer',
          }}
        >
          Close ✕
        </button>
      </div>
      <iframe
        title={`TradingView ${cleanSym}`}
        src={src}
        style={{ width: '100%', height: 360, border: 'none', display: 'block' }}
      />
    </div>
  );
}

export function Chat({
  refreshSignal = 0,
  newChatSignal = 0,
}: {
  refreshSignal?: number;
  newChatSignal?: number;
  chat?: any;
  onChange?: any;
}) {
  const [sessions, setSessions] = useState<ChatSession[]>(() => loadSessions());
  const [activeId, setActiveId] = useState<string>(() => sessions[0]?.id || uid('chat'));
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [chartSymbol, setChartSymbol] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const activeSession = sessions.find(s => s.id === activeId) || sessions[0];
  const messages = activeSession?.messages || [];

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions));
    } catch {
      // ignore storage quota errors
    }
  }, [sessions]);

  useEffect(() => {
    if (newChatSignal > 0) {
      const fresh: ChatSession = { id: uid('chat'), title: 'New chat', messages: [] };
      setSessions(prev => [fresh, ...prev]);
      setActiveId(fresh.id);
      setChartSymbol(null);
    }
  }, [newChatSignal]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, loading]);

  async function sendQuery(rawText: string, forceRefresh = false) {
    const text = String(rawText || '').trim();
    if (!text || loading) return;

    const targetId = activeSession?.id || uid('chat');
    const userMsg: ChatMessage = { id: uid('u'), role: 'user', text, kind: 'text' };
    const botMsgId = uid('a');
    const botMsg: ChatMessage = { id: botMsgId, role: 'assistant', text: '', kind: 'text' };

    setSessions(prev =>
      prev.map(s =>
        s.id === targetId
          ? {
              ...s,
              title: s.messages.length === 0 ? titleFor(text) : s.title,
              messages: [...s.messages, userMsg, botMsg],
            }
          : s
      )
    );
    setInput('');
    setLoading(true);

    const controller = new AbortController();
    abortRef.current = controller;

    const opts: RespondOptions = {
      refresh: forceRefresh || refreshSignal > 0,
      signal: controller.signal,
      onChunk: (chunkText: string) => {
        setSessions(prev =>
          prev.map(s => {
            if (s.id !== targetId) return s;
            return {
              ...s,
              messages: s.messages.map(m =>
                m.id === botMsgId ? { ...m, text: String(chunkText ?? ''), kind: 'text' } : m
              ),
            };
          })
        );
      },
    };

    try {
      const reply = await respond(text, opts);
      const finalText = typeof reply === 'string' ? reply : String(reply ?? '');
      setSessions(prev =>
        prev.map(s => {
          if (s.id !== targetId) return s;
          return {
            ...s,
            messages: s.messages.map(m =>
              m.id === botMsgId ? { ...m, text: finalText, kind: 'text' } : m
            ),
          };
        })
      );
    } catch (err: any) {
      const msg = err?.name === 'AbortError' ? 'Cancelled.' : `Error: ${err?.message || String(err)}`;
      setSessions(prev =>
        prev.map(s => {
          if (s.id !== targetId) return s;
          return {
            ...s,
            messages: s.messages.map(m =>
              m.id === botMsgId ? { ...m, text: msg, kind: 'error' } : m
            ),
          };
        })
      );
    } finally {
      setLoading(false);
      abortRef.current = null;
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    void sendQuery(input, false);
  }

  return (
    <div
      className="chat-wrap"
      style={{
        display: 'flex',
        flexDirection: 'column',
        flex: 1,
        minHeight: 'calc(100dvh - 64px)',
        width: '100%',
        maxWidth: 820,
        margin: '0 auto',
        padding: '12px 14px 16px',
        boxSizing: 'border-box',
        color: '#e3e3e3',
      }}
    >
      {chartSymbol && (
        <TradingViewChart symbol={chartSymbol} onClose={() => setChartSymbol(null)} />
      )}

      <div
        className="chat-messages"
        style={{
          flex: 1,
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
          paddingBottom: 16,
        }}
      >
        {messages.length === 0 && (
          <div style={{ margin: 'auto', textAlign: 'center', opacity: 0.85, padding: '24px 8px' }}>
            <h2 style={{ margin: '0 0 8px', fontSize: 22, color: '#fff' }}>Ashraf AI Trading</h2>
            <p style={{ margin: 0, fontSize: 14, color: '#9aa0a6' }}>
              Koi bhi stock ya screener query likho, jaise: "Thursday ko konsa stock 2% up huwa tha"
            </p>
          </div>
        )}

        {messages.map(m => {
          const k = safeKind(m);
          const isUser = m.role === 'user';
          const symbols = !isUser && m.text ? extractSymbols(m.text) : [];

          return (
            <div
              key={m.id}
              className={`msg msg-${m.role} msg-kind-${k}`}
              style={{
                alignSelf: isUser ? 'flex-end' : 'flex-start',
                maxWidth: '88%',
                padding: '10px 14px',
                borderRadius: 16,
                background: isUser ? '#2b5278' : '#1e1f20',
                color: '#f1f3f4',
                fontSize: 15,
                lineHeight: 1.5,
              }}
            >
              <div className="msg-text" style={{ whiteSpace: 'pre-wrap' }}>
                {m.text || (loading && !isUser ? 'Scanning...' : '')}
              </div>

              {symbols.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
                  {symbols.map(sym => (
                    <button
                      key={sym}
                      type="button"
                      onClick={() => setChartSymbol(sym)}
                      style={{
                        background: '#2a2d34',
                        color: '#8ab4f8',
                        border: '1px solid #3c4043',
                        borderRadius: 999,
                        padding: '5px 11px',
                        fontSize: 12,
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      📈 {sym} Chart
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>

      <form
        className="chat-form"
        onSubmit={handleSubmit}
        style={{
          display: 'flex',
          gap: 8,
          alignItems: 'center',
          background: '#1e1f20',
          border: '1px solid #3c4043',
          borderRadius: 24,
          padding: '8px 10px 8px 16px',
        }}
      >
        <input
          type="text"
          value={input}
          onChange={e => setInput(e.target.value)}
          placeholder="Ask Ashraf Trading..."
          disabled={loading}
          style={{
            flex: 1,
            background: 'transparent',
            border: 'none',
            outline: 'none',
            color: '#fff',
            fontSize: 15,
          }}
        />
        {loading ? (
          <button
            type="button"
            onClick={() => abortRef.current?.abort()}
            style={{
              background: '#b3261e',
              color: '#fff',
              border: 'none',
              borderRadius: 18,
              padding: '8px 14px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Stop
          </button>
        ) : (
          <button
            type="submit"
            style={{
              background: '#8ab4f8',
              color: '#131314',
              border: 'none',
              borderRadius: 18,
              padding: '8px 16px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Send
          </button>
        )}
      </form>
    </div>
  );
}

export default Chat;
