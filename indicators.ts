export type Series = number[]; // NaN = not enough data
export function sma(x: Series, n: number): Series {
  const out = new Array(x.length).fill(NaN); let s = 0;
  for (let i = 0; i < x.length; i++) { s += x[i]; if (i >= n) s -= x[i - n]; if (i >= n - 1) out[i] = s / n; }
  return out;
}
export function ema(x: Series, n: number): Series {
  const out = new Array(x.length).fill(NaN), k = 2 / (n + 1);
  let start = x.findIndex(v => !Number.isNaN(v));
  if (start < 0 || x.length - start < n) return out;
  let e = 0; for (let i = start; i < start + n; i++) e += x[i] / n;
  out[start + n - 1] = e;
  for (let i = start + n; i < x.length; i++) { e += k * (x[i] - e); out[i] = e; }
  return out;
}
export function rsi(x: Series, n = 14): Series {
  const out = new Array(x.length).fill(NaN); let g = 0, l = 0;
  for (let i = 1; i < x.length; i++) {
    const d = x[i] - x[i-1], up = Math.max(d, 0), dn = Math.max(-d, 0);
    if (i <= n) { g += up / n; l += dn / n; } else { g = (g * (n - 1) + up) / n; l = (l * (n - 1) + dn) / n; }
    if (i >= n) out[i] = l === 0 ? (g === 0 ? 50 : 100) : 100 - 100 / (1 + g / l);
  }
  return out;
}
export function macd(x: Series) {
  const f = ema(x, 12), s = ema(x, 26), line = x.map((_, i) => f[i] - s[i]), signal = ema(line, 9);
  return { line, signal, hist: line.map((v, i) => v - signal[i]) };
}
export function bollinger(x: Series, n = 20, k = 2) {
  const mid = sma(x, n);
  const sd = mid.map((m, i) => { if (Number.isNaN(m)) return NaN; let s = 0; for (let j = i - n + 1; j <= i; j++) s += (x[j] - m) ** 2; return Math.sqrt(s / n); });
  return { mid, upper: mid.map((m, i) => m + k * sd[i]), lower: mid.map((m, i) => m - k * sd[i]) };
}
