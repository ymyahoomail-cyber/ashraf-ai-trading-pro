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

export function Chat({
  refreshSignal = 0,
  newChatSignal = 0,
}: {
  refreshSignal?: number;
  newChatSignal?: number;
}) {
  const [sessions, setSessions] = useState<ChatSession[]>(() => loadSessions());
  const [activeId, setActiveId] = useState<string>(() => sessions[0]?.id || uid('chat'));
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const activeSession = sessions.find(s => s.id === activeId) || sessions[0];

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
    }
  }, [newChatSignal]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeSession?.messages?.length, loading]);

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
    <div className="chat-wrap">
      <div className="chat-messages">
        {(activeSession?.messages || []).map(m => {
          const k = safeKind(m);
          return (
            <div key={m.id} className={`msg msg-${m.role} msg-kind-${k}`}>
              <div className="msg-text" style={{ whiteSpace: 'pre-wrap' }}>
                {m.text || (loading && m.role === 'assistant' ? 'Scanning...' : '')}
              </div>
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>

      <form className="chat-form" onSubmit={handleSubmit}>
        <input
          type="text"
          value={input}
          onChange={e => setInput(e.target.value)}
          placeholder="Ask Ashraf Trading..."
          disabled={loading}
        />
        {loading ? (
          <button type="button" onClick={() => abortRef.current?.abort()}>
            Stop
          </button>
        ) : (
          <button type="submit">Send</button>
        )}
      </form>
    </div>
  );
}

export default Chat;
