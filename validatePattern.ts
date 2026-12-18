import type { Pattern } from '../types';
const FIELDS = ['o','h','l','c','v','body','range','upper','lower'];
const int = (v: unknown, min: number) => Number.isInteger(v) && (v as number) >= min && (v as number) <= 1000;
const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
/** Strict check for pasted rule JSON so a typo can never silently change results. */
export function validatePattern(x: any): Pattern {
  const fail = (m: string): never => { throw new Error('Invalid rules: ' + m); };
  if (!x || !Array.isArray(x.setup) || !x.setup.length) fail('"setup" must be a non-empty list');
  const leg = (l: any) => {
    if (!l || !int(l.count, 1) || !['green','red','any'].includes(l.color) || !Array.isArray(l.conditions)) fail('each step needs count, color and conditions');
    for (const k of l.conditions) {
      const ge = ['>=','<='].includes(k?.op);
      const ok = ['breakHigh','breakLow','closeAbove','closeBelow'].includes(k?.type) ? int(k.ref, 1)
        : k?.type === 'bodyPct' || k?.type === 'change' ? ge && num(k.value)
        : k?.type === 'upperWick' || k?.type === 'lowerWick' ? ge && num(k.times)
        : k?.type === 'rsi' ? ge && num(k.value) && int(k.n, 2)
        : k?.type === 'volume' ? ['>','<'].includes(k.op) && ['prev','avg'].includes(k.vs) && int(k.n, 1) && num(k.times)
        : k?.type === 'ma' ? ['>','<'].includes(k.op) && ['sma','ema'].includes(k.kind) && int(k.n, 1)
        : k?.type === 'compare' ? ['>','>=','<','<='].includes(k.op) && FIELDS.includes(k.left) && [...FIELDS,'number'].includes(k.right) && int(k.leftAgo, 0) && int(k.rightAgo, 0) && num(k.mult)
        : false;
      if (!ok) fail('bad condition ' + JSON.stringify(k));
    }
    return l;
  };
  x.setup.forEach(leg);
  if (x.confirm) { leg(x.confirm); if (x.confirm.count !== 1) fail('confirmation is exactly 1 candle'); }
  const t = x.trend;
  if (t && !(['up','down'].includes(t.dir) && int(t.lookback, 2) && num(t.minPct))) fail('bad trend');
  return { trend: t ?? null, setup: x.setup, confirm: x.confirm ?? null, exactRun: !!x.exactRun };
}
