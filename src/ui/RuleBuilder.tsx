import React, { useState } from 'react';
import type { Condition, Field, Leg, Pattern } from '../types';
import { describeCondition } from '../nlp/describe';
import { validatePattern } from '../nlp/validatePattern';

const FIELDS: [Field,string][] = [['o','Open'],['h','High'],['l','Low'],['c','Close'],['v','Volume'],['body','Body'],['range','Range'],['upper','Upper wick'],['lower','Lower wick']];
const TEMPLATES: [string, () => Condition][] = [
  ['High breaks previous high', () => ({ type:'breakHigh', ref:1 })], ['Low breaks previous low', () => ({ type:'breakLow', ref:1 })],
  ['Close above previous high', () => ({ type:'closeAbove', ref:1 })], ['Close below previous low', () => ({ type:'closeBelow', ref:1 })],
  ['Body % of range', () => ({ type:'bodyPct', op:'>=', value:60 })], ['Upper wick × body', () => ({ type:'upperWick', op:'>=', times:2 })],
  ['Lower wick × body', () => ({ type:'lowerWick', op:'>=', times:2 })], ['% change', () => ({ type:'change', op:'>=', value:2 })],
  ['Volume', () => ({ type:'volume', op:'>', vs:'avg', n:20, times:1.5 })], ['RSI', () => ({ type:'rsi', op:'<=', value:30, n:14 })],
  ['Close vs moving average', () => ({ type:'ma', kind:'ema', n:20, op:'>' })],
  ['Custom comparison', () => ({ type:'compare', left:'c', leftAgo:0, op:'>', right:'h', rightAgo:2, mult:1 })],
];
const Num = ({ v, on, label }: { v: number; on: (n: number) => void; label: string }) =>
  <label className="mini">{label}<input type="number" inputMode="decimal" defaultValue={v} onChange={e => { const n = parseFloat(e.target.value); if (Number.isFinite(n)) on(n); }} /></label>;
const Sel = ({ v, on, opts }: { v: string; on: (s: any) => void; opts: (string|[string,string])[] }) =>
  <select value={v} onChange={e => on(e.target.value)}>{opts.map(o => { const [val, text] = Array.isArray(o) ? o : [o, o]; return <option key={val} value={val}>{text}</option>; })}</select>;

function CondEditor({ k, set, remove }: { k: Condition; set: (c: Condition) => void; remove: () => void }) {
  const p = (patch: object) => set({ ...k, ...patch } as Condition);
  return (
    <div className="cond">
      <div className="condhead"><span>{describeCondition(k)}</span><button onClick={remove} aria-label="Remove condition">✕</button></div>
      <div className="row">
        {'ref' in k && <Num label="candles back" v={k.ref} on={n => p({ ref: Math.max(1, Math.round(n)) })} />}
        {(k.type === 'bodyPct' || k.type === 'change' || k.type === 'rsi') && <><Sel v={k.op} on={op => p({ op })} opts={['>=','<=']} /><Num label="value" v={k.value} on={value => p({ value })} /></>}
        {(k.type === 'upperWick' || k.type === 'lowerWick') && <><Sel v={k.op} on={op => p({ op })} opts={['>=','<=']} /><Num label="× body" v={k.times} on={times => p({ times })} /></>}
        {k.type === 'volume' && <><Sel v={k.op} on={op => p({ op })} opts={['>','<']} /><Num label="×" v={k.times} on={times => p({ times })} /><Sel v={k.vs} on={vs => p({ vs })} opts={[['prev','previous'],['avg','average']]} />{k.vs === 'avg' && <Num label="of N" v={k.n} on={n => p({ n: Math.max(1, Math.round(n)) })} />}</>}
        {k.type === 'ma' && <><Sel v={k.op} on={op => p({ op })} opts={['>','<']} /><Sel v={k.kind} on={kind => p({ kind })} opts={['sma','ema']} /><Num label="period" v={k.n} on={n => p({ n: Math.max(1, Math.round(n)) })} /></>}
        {k.type === 'compare' && <>
          <Sel v={k.left} on={left => p({ left })} opts={FIELDS} /><Num label="bars back" v={k.leftAgo} on={n => p({ leftAgo: Math.max(0, Math.round(n)) })} />
          <Sel v={k.op} on={op => p({ op })} opts={['>','>=','<','<=']} /><Num label="multiply" v={k.mult} on={mult => p({ mult })} />
          <Sel v={k.right} on={right => p({ right })} opts={[...FIELDS, ['number','(number only)']]} />
          {k.right !== 'number' && <Num label="bars back" v={k.rightAgo} on={n => p({ rightAgo: Math.max(0, Math.round(n)) })} />}</>}
      </div>
    </div>
  );
}
function LegEditor({ leg, title, set, remove }: { leg: Leg; title: string; set: (l: Leg) => void; remove: () => void }) {
  return (
    <div className="leg">
      <div className="condhead"><b>{title}</b><button onClick={remove}>Remove</button></div>
      <div className="row">
        <Num label="how many" v={leg.count} on={n => set({ ...leg, count: Math.max(1, Math.min(200, Math.round(n))) })} />
        <Sel v={leg.color} on={color => set({ ...leg, color })} opts={[['green','Green'],['red','Red'],['any','Any colour']]} />
        <select value="" onChange={e => { const t = TEMPLATES[+e.target.value]; if (t) set({ ...leg, conditions: [...leg.conditions, t[1]()] }); }}>
          <option value="">＋ Add condition</option>{TEMPLATES.map(([n], i) => <option key={n} value={i}>{n}</option>)}
        </select>
      </div>
      {leg.conditions.map((k, i) => <CondEditor key={i + k.type + leg.conditions.length} k={k}
        set={c => set({ ...leg, conditions: leg.conditions.map((x, j) => j === i ? c : x) })}
        remove={() => set({ ...leg, conditions: leg.conditions.filter((_, j) => j !== i) })} />)}
    </div>
  );
}
export function RuleBuilder({ pattern, onChange }: { pattern: Pattern|null; onChange: (p: Pattern|null) => void }) {
  const [json, setJson] = useState<string|null>(null), [err, setErr] = useState('');
  const [rev, setRev] = useState(0);
  const p: Pattern = pattern ?? { trend: null, setup: [], confirm: null, exactRun: false };
  const set = (x: Partial<Pattern>) => onChange({ ...p, ...x });
  const newLeg = (): Leg => ({ count: 1, color: 'green', conditions: [] });
  return (
    <div>
      <div className="row">
        <Sel v={p.trend?.dir ?? ''} on={d => set({ trend: d ? { dir: d, lookback: p.trend?.lookback ?? 5, minPct: p.trend?.minPct ?? 0 } : null })} opts={[['','No trend filter'],['down','After downtrend'],['up','After uptrend']]} />
        {p.trend && <><Num label="look-back" v={p.trend.lookback} on={n => set({ trend: { ...p.trend!, lookback: Math.max(2, Math.round(n)) } })} /><Num label="min %" v={p.trend.minPct} on={n => set({ trend: { ...p.trend!, minPct: Math.abs(n) } })} /></>}
        <label className="check"><input type="checkbox" checked={p.exactRun} onChange={e => set({ exactRun: e.target.checked })} /> exact run</label>
      </div>
      {p.setup.map((l, i) => <LegEditor key={`${rev}-${i}-${p.setup.length}`} leg={l} title={`Step ${i + 1}`} set={x => set({ setup: p.setup.map((y, j) => j === i ? x : y) })} remove={() => { setRev(rev + 1); set({ setup: p.setup.filter((_, j) => j !== i) }); }} />)}
      {p.confirm && <LegEditor key={`c${rev}`} leg={p.confirm} title="Next candle (confirmation)" set={confirm => set({ confirm: { ...confirm, count: 1 } })} remove={() => set({ confirm: null })} />}
      <div className="row">
        <button onClick={() => set({ setup: [...p.setup, newLeg()] })}>＋ Candle step</button>
        {!p.confirm && <button onClick={() => set({ confirm: { count: 1, color: 'any', conditions: [{ type: 'breakHigh', ref: 1 }] } })}>＋ Confirmation candle</button>}
        <button onClick={() => { setJson(json === null ? JSON.stringify(p, null, 2) : null); setErr(''); }}>Rules as JSON</button>
      </div>
      {json !== null && <div>
        <textarea rows={10} value={json} onChange={e => setJson(e.target.value)} spellCheck={false} />
        <button onClick={() => { try { const x = validatePattern(JSON.parse(json)); setRev(rev + 1); onChange(x); setErr('Applied.'); } catch (e) { setErr((e as Error).message); } }}>Apply JSON</button> <small>{err}</small>
      </div>}
    </div>
  );
}
