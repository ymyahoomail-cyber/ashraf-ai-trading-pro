import type { Condition, Leg, Pattern } from '../types';
const back = (n: number) => n === 1 ? 'previous candle' : `the candle ${n} back`;
export function describeCondition(k: Condition): string {
  switch (k.type) {
    case 'breakHigh': return `High > High of ${back(k.ref)} (wick breakout)`;
    case 'breakLow': return `Low < Low of ${back(k.ref)} (wick breakdown)`;
    case 'closeAbove': return `Close > High of ${back(k.ref)} (close confirmation)`;
    case 'closeBelow': return `Close < Low of ${back(k.ref)} (close confirmation)`;
    case 'bodyPct': return `Body ${k.op} ${k.value}% of candle range`;
    case 'upperWick': return `Upper wick ${k.op} ${k.times} × body`;
    case 'lowerWick': return `Lower wick ${k.op} ${k.times} × body`;
    case 'change': return `Close-to-close change ${k.op} ${k.value}%`;
    case 'volume': return `Volume ${k.op} ${k.times} × ${k.vs === 'prev' ? 'previous volume' : `average of previous ${k.n}`}`;
    case 'rsi': return `RSI(${k.n}) ${k.op} ${k.value}`;
    case 'ma': return `Close ${k.op} ${k.kind.toUpperCase()}(${k.n})`;
    case 'compare': return `${k.left}[${k.leftAgo} back] ${k.op} ${k.right === 'number' ? k.mult : `${k.mult} × ${k.right}[${k.rightAgo} back]`}`;
  }
}
const legText = (l: Leg) => `${l.count} × ${l.color === 'any' ? 'any colour' : l.color === 'green' ? 'green (close > open)' : 'red (close < open)'}${l.conditions.length ? ' where ' + l.conditions.map(describeCondition).join(' AND ') : ''}`;
export function describePattern(p: Pattern): string[] {
  const out: string[] = [];
  if (p.trend) out.push(`Before the pattern: ${p.trend.dir}trend = close moved ${p.trend.dir === 'down' ? 'down' : 'up'} more than ${p.trend.minPct}% over ${p.trend.lookback} candles AND last close is ${p.trend.dir === 'down' ? 'below' : 'above'} their average`);
  p.setup.forEach((l, i) => out.push(`${i ? 'then ' : ''}${legText(l)}`));
  if (p.exactRun) out.push('Exact run: the candle before the pattern is not the same colour');
  if (p.confirm) out.push(`then the very next candle: ${legText(p.confirm)}`);
  return out;
}
export function shortPattern(p: Pattern): string {
  const t = (l: Leg) => `${l.count}${l.color === 'any' ? ' any' : l.color === 'green' ? 'G' : 'R'}${l.conditions.length ? '*' : ''}`;
  return (p.trend ? p.trend.dir + 'trend → ' : '') + p.setup.map(t).join(' + ') + (p.confirm ? ' → confirm ' + t(p.confirm) : '');
}
