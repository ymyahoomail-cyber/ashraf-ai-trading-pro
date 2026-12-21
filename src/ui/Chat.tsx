import React, { lazy, memo, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Chat as ChatT, Msg, Query } from '../types';
import { askAIScreener, respond, titleFor, uid } from './brain';
import { useApp } from './ctx';

const card = (name: 'StockCard'|'RulesCard'|'ResultCard'|'AskAI') =>
  lazy(() => import('./cards').then(m => ({ default: m[name] as React.ComponentType<any> })));
const StockCard = card('StockCard'), RulesCard = card('RulesCard'), ResultCard = card('ResultCard'), AskAI = card('AskAI');
const ImportPanel = lazy(() => import('./ImportPanel'));

const EXAMPLES = [
  'RELIANCE',
  'weekly chart me 3 red candles ke baad green candle',
  'Thursday ko konsa stock 2% up huwa tha',
  'साप्ताहिक चार्ट में 3 लाल कैंडल के बाद हरी कैंडल',
];
const QUICK_SHARES = ['RELIANCE', 'TCS', 'WIPRO', 'INFY', 'ADANIGREEN', 'HDFCBANK', 'MRF', 'SBIN'];
/** Files waiting for their import card; File objects cannot be stored in chat history. */
const attached = new Map<string, File[]>();

/** Splits [[Label|Command]] markers out of a text reply so they render as tappable chips. */
function parseButtons(text: string): { body: string; buttons: { label: string; cmd: string }[] } {
  const buttons: { label: string; cmd: string }[] = [];
  const body = text.replace(/\[\[([^|\]]+)\|([^\]]+)\]\]/g, (_, label, cmd) => {
    buttons.push({ label: label.trim(), cmd: cmd.trim() });
    return '';
  }).trim();
  return { body, buttons };
}

/** Cards are built only when they come near the screen, which keeps long chats fast. */
function WhenVisible({ children, eager }: { children: React.ReactNode; eager: boolean }) {
  const ref = useRef<HTMLDivElement>(null), [on, setOn] = useState(eager);
  useEffect(() => {
    if (on) return;
    const io = new IntersectionObserver(e => { if (e[0].isIntersecting) setOn(true); }, { rootMargin: '300px' });
    io.observe(ref.current!); return () => io.disconnect();
  }, [on]);
  return <div ref={ref}>{on ? <Suspense fallback={<div className="skeleton" />}>{children}</Suspense> : <div className="skeleton tall" />}</div>;
}

const Message = memo(function Message({ m, last, act }: { m: Msg; last: boolean; act: React.MutableRefObject<Actions> }) {
  if (m.role === 'user') return <div className="msg user"><div className="bubble">{m.text}</div></div>;
  const props = {
    msg: m,
    update: (p: Partial<Msg>) => act.current.update(m.id, p),
    setContext: (q: Query) => act.current.setContext(q),
    reply: (x: Omit<Msg, 'id'|'role'>) => act.current.reply(x),
  };
  const parsed = m.kind === 'text' && m.text ? parseButtons(m.text) : null;
  return (
    <div className="msg ai">
      <div className="avatar" aria-hidden="true">A</div>
      <div className={'bubble' + (m.kind === 'text' || m.kind === 'help' ? '' : ' card')}>
        {m.kind === 'help' && (
          <>
            <p>Main aapke stored market data par candle patterns scan karta hoon aur live AI screener bhi chalata hoon. Likh kar poochhiye:</p>
            <ul>
              <li>Stock ka naam: <i>TCS</i> ya <i>INFY BSE</i></li>
              <li><i>Reliance weekly chart me last 5 years, 3 red candles ke baad green candle</i></li>
              <li>Live AI Screener: <i>Thursday ko konsa stock 2% up huwa tha</i></li>
              <li><b>＋</b> se CSV / XLSX / bhavcopy ZIP attach karein</li>
            </ul>
          </>
        )}
        {m.kind === 'text' && (
          <>
            {parsed?.body && <p className="pre">{parsed.body}</p>}
            {!!parsed?.buttons.length && (
              <div className="chips" style={{ flexWrap: 'wrap', marginTop: 8 }}>
                {parsed.buttons.map(b => (
                  <button key={b.cmd} type="button" onClick={() => act.current.send(b.cmd)}>
                    {b.label}
                  </button>
                ))}
              </div>
            )}
            {m.warnings?.map(w => <div className="note warn" key={w}>❓ {w}</div>)}
            {m.askAI && !m.text && (
              <>
                <p className="muted">Example: "3 red candles ke baad green candle". Ya "help" likhiye.</p>
                <Suspense fallback={null}>
                  <AskAI text={m.askAI} query={act.current.context()} reply={props.reply} />
                </Suspense>
              </>
            )}
          </>
        )}
        {m.kind === 'import' && (
          attached.has(m.id) ? (
            <WhenVisible eager>
              <ImportPanel
                files={attached.get(m.id)!}
                onDone={(summary, first) => {
                  attached.delete(m.id);
                  act.current.update(m.id, { kind: 'text', text: summary });
                  if (first) {
                    const q = { ...act.current.context(), symbol: first.symbol, exchange: first.exchange, timeframe: first.base };
                    act.current.setContext(q);
                    act.current.reply({ kind: 'stock', query: q });
                  }
                }}
              />
            </WhenVisible>
          ) : (
            <p className="muted">This file import was not finished. Attach the file again with ＋.</p>
          )
        )}
        {(m.kind === 'stock' || m.kind === 'rules' || m.kind === 'result') && (
          <WhenVisible eager={last}>
            {m.kind === 'stock' ? <StockCard {...props} /> : m.kind === 'rules' ? <RulesCard {...props} /> : <ResultCard {...props} />}
          </WhenVisible>
        )}
        {(m.kind === 'stock' || m.kind === 'result') && m.warnings?.map(w => <div className="note warn" key={w}>❓ {w}</div>)}
      </div>
    </div>
  );
});

interface Actions {
  update: (id: string, p: Partial<Msg>) => void;
  setContext: (q: Query) => void;
  reply: (m: Omit<Msg, 'id'|'role'>) => void;
  context: () => Query;
  send: (t: string) => void;
}

export function Chat({ chat, onChange }: { chat: ChatT; onChange: (c: ChatT) => void }) {
  const { metas } = useApp();
  const [text, setText] = useState(''), [thinking, setThinking] = useState(false), [shown, setShown] = useState(30), [sent, setSent] = useState(0);
  const [listening, setListening] = useState(false);
  const list = useRef<HTMLDivElement>(null), input = useRef<HTMLTextAreaElement>(null), recRef = useRef<any>(null);
  const latest = useRef(chat); latest.current = chat;
  const save = (c: ChatT) => { latest.current = c; onChange(c); };
  const act = useRef<Actions>(null!);
  act.current = {
    update: (id, p) => save({ ...latest.current, messages: latest.current.messages.map(m => m.id === id ? { ...m, ...p } : m) }),
    setContext: q => { if (JSON.stringify(q) !== JSON.stringify(latest.current.context)) save({ ...latest.current, context: q }); },
    reply: m => {
      save({
        ...latest.current,
        updatedAt: Date.now(),
        context: m.query ?? latest.current.context,
        hasRun: latest.current.hasRun || m.kind === 'result',
        messages: [...latest.current.messages, { id: uid(), role: 'ai', ...m }],
      });
      setSent(n => n + 1);
    },
    context: () => latest.current.context,
    send: (t: string) => send(t),
  };

  useEffect(() => () => { try { recRef.current?.stop(); } catch { /* ignore */ } }, []);

  useLayoutEffect(() => {
    const el = list.current; if (!el) return;
    const users = el.querySelectorAll<HTMLElement>('.msg.user');
    const target = users[users.length - 1];
    if (target) el.scrollTop = target.offsetTop - 76; else el.scrollTop = 0;
  }, [chat.id, sent]);

  function push(user: string, make: () => { context: Query; message: Msg }) {
    const c = latest.current;
    const mine: Msg = { id: uid(), role: 'user', kind: 'text', text: user };
    save({ ...c, updatedAt: Date.now(), messages: [...c.messages, mine] });
    setSent(n => n + 1);
    setThinking(true);

    requestAnimationFrame(() => setTimeout(async () => {
      try {
        const r = make(), now = latest.current;
        const msgId = r.message.id;
        const isAIQuery = r.message.kind === 'text' && !!r.message.askAI;
        const initialMsg: Msg = isAIQuery ? { ...r.message, text: 'Scanning...' } : r.message;

        save({
          ...now,
          context: r.context,
          hasRun: now.hasRun || r.message.kind === 'result',
          title: now.title === 'New chat' ? titleFor(r.context, user) : now.title,
          messages: [...now.messages, initialMsg],
        });

        if (isAIQuery && r.message.askAI) {
          const finalReply = await askAIScreener(r.message.askAI, {
            onChunk: chunk => act.current.update(msgId, { text: chunk }),
          });
          act.current.update(msgId, { text: finalReply });
        }
      } catch (e) {
        save({
          ...latest.current,
          messages: [...latest.current.messages, { id: uid(), role: 'ai', kind: 'text', text: '⚠ ' + (e as Error).message }],
        });
      }
      setThinking(false);
      setSent(n => n + 1);
    }, 0));
  }

  function send(value = text) {
    const t = value.trim(); if (!t || thinking) return;
    setText(''); if (input.current) input.current.style.height = '';
    push(t, () => respond(t, latest.current.context, latest.current.hasRun, metas));
  }

  function toggleVoice() {
    if (listening) { try { recRef.current?.stop(); } catch { /* ignore */ } setListening(false); return; }
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) { alert('Is browser me voice input supported nahi hai.'); return; }
    const rec = new SR();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onstart = () => setListening(true);
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    rec.onresult = (e: any) => {
      const said = e.results?.[0]?.[0]?.transcript?.trim() ?? '';
      if (said) setText(prev => (prev ? prev + ' ' : '') + said);
    };
    recRef.current = rec;
    try { rec.start(); } catch { setListening(false); }
  }

  function attach(files: FileList|null) {
    if (!files?.length) return;
    const all = [...files];
    push(`📎 ${all.length > 3 ? all.length + ' files' : all.map(f => f.name).join(', ')}`, () => {
      const id = uid();
      attached.set(id, all);
      return { context: latest.current.context, message: { id, role: 'ai', kind: 'import' } };
    });
  }

  const hidden = Math.max(0, chat.messages.length - shown);
  const c = chat.context;

  return (
    <div className="chat">
      <div className="messages" ref={list}>
        {!chat.messages.length && (
          <div className="welcome">
            <div className="logo" aria-hidden="true">A</div>
            <h2>What would you like to analyse today?</h2>
            <div className="examples">{EXAMPLES.map(x => <button key={x} onClick={() => send(x)}>{x}</button>)}</div>
          </div>
        )}
        {hidden > 0 && <button className="older" onClick={() => setShown(shown + 30)}>Load {Math.min(30, hidden)} earlier messages</button>}
        {chat.messages.slice(hidden).map((m, i, a) => <Message key={m.id} m={m} last={i >= a.length - 2} act={act} />)}
        {thinking && <div className="msg ai"><div className="avatar">A</div><div className="dots" aria-label="Thinking"><i /><i /><i /></div></div>}
        {!!chat.messages.length && <div className="tail" />}
      </div>
      <div className="composer">
        <div className="chips" aria-label="Quick shares">
          {QUICK_SHARES.map(s => (
            <button key={s} className={c.symbol === s ? 'on' : ''} onClick={() => send(s)} disabled={thinking}>{s}</button>
          ))}
        </div>
        {(c.symbol || c.pattern) && (
          <div className="context">
            {c.symbol && <span>{c.symbol} · {c.exchange}</span>}
            <span>{c.timeframe}</span>
            {c.years && <span>{c.years}y</span>}
            {c.pattern && <span>pattern set</span>}
          </div>
        )}
        <div className="inputbar">
          <label className="icon attach" aria-label="Attach CSV or Excel">
            ＋<input id="attach" type="file" multiple accept=".csv,.txt,.xlsx,.zip" onChange={e => { attach(e.target.files); e.target.value = ''; }} />
          </label>
          <textarea
            id="q"
            ref={input}
            rows={1}
            value={text}
            placeholder={listening ? 'Sun raha hoon…' : 'Ask Ashraf Trading'}
            aria-label="Message"
            onChange={e => { setText(e.target.value); e.target.style.height = 'auto'; e.target.style.height = Math.min(e.target.scrollHeight, 130) + 'px'; }}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}
          />
          <button type="button" className={'icon mic' + (listening ? ' live' : '')} aria-label={listening ? 'Stop voice input' : 'Voice input'} onClick={toggleVoice}>
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 10v1a7 7 0 0 0 14 0v-1M12 18v3M8 21h8" />
            </svg>
          </button>
          {text.trim() ? (
            <button id="send" className="icon send ready" aria-label="Send" onClick={() => send()}>
              <svg viewBox="0 0 24 24" width="20" height="20">
                <path d="M12 19V5M5 12l7-7 7 7" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          ) : (
            <button type="button" className={'icon voice-wave' + (listening ? ' live' : '')} aria-label={listening ? 'Stop voice mode' : 'Start voice mode'} onClick={toggleVoice}>
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 10a2.5 2.5 0 0 1 0 4" /><path d="M13 7a6 6 0 0 1 0 10" /><path d="M5 9v6" />
              </svg>
            </button>
          )}
        </div>
        <div className="disclaimer">Educational analysis only — not investment advice.</div>
      </div>
    </div>
  );
}

export default Chat;
