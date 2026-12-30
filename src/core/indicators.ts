// Pure indicator functions. Each returns an array aligned with its input;
// positions before the warm-up period are NaN. Value at index i uses data up to and including i only.
export type Series = number[];
const nan = (n: number): Series => new Array(n).fill(NaN);

export function sma(x: Series, p: number): Series {
  const out = nan(x.length); let sum = 0;
  for (let i = 0; i < x.length; i++) { sum += x[i]; if (i >= p) sum -= x[i - p]; if (i >= p - 1) out[i] = sum / p; }
  return out;
}
export function ema(x: Series, p: number): Series {
  const out = nan(x.length); const k = 2 / (p + 1); let prev = NaN; let sum = 0;
  for (let i = 0; i < x.length; i++) {
    if (i < p - 1) { sum += x[i]; continue; }
    if (i === p - 1) { sum += x[i]; prev = sum / p; } else prev = x[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}
/** Wilder RSI. */
export function rsi(x: Series, p: number): Series {
  const out = nan(x.length); let g = 0, l = 0;
  for (let i = 1; i < x.length; i++) {
    const ch = x[i] - x[i - 1]; const up = Math.max(ch, 0), dn = Math.max(-ch, 0);
    if (i <= p) { g += up; l += dn; if (i === p) { g /= p; l /= p; out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l); } }
    else { g = (g * (p - 1) + up) / p; l = (l * (p - 1) + dn) / p; out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l); }
  }
  return out;
}
/** Wilder ATR. */
export function atr(h: Series, l: Series, c: Series, p: number): Series {
  const out = nan(c.length); let a = 0;
  for (let i = 1; i < c.length; i++) {
    const tr = Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1]));
    if (i <= p) { a += tr; if (i === p) { a /= p; out[i] = a; } } else { a = (a * (p - 1) + tr) / p; out[i] = a; }
  }
  return out;
}
export function highest(x: Series, p: number): Series {
  const out = nan(x.length);
  for (let i = p - 1; i < x.length; i++) { let m = -Infinity; for (let j = i - p + 1; j <= i; j++) if (x[j] > m) m = x[j]; out[i] = m; }
  return out;
}
export function lowest(x: Series, p: number): Series {
  const out = nan(x.length);
  for (let i = p - 1; i < x.length; i++) { let m = Infinity; for (let j = i - p + 1; j <= i; j++) if (x[j] < m) m = x[j]; out[i] = m; }
  return out;
}
export function stdev(x: Series, p: number): Series {
  const out = nan(x.length); const m = sma(x, p);
  for (let i = p - 1; i < x.length; i++) { let s = 0; for (let j = i - p + 1; j <= i; j++) s += (x[j] - m[i]) ** 2; out[i] = Math.sqrt(s / p); }
  return out;
}
/** Kaufman efficiency ratio: 1 = straight line, 0 = pure noise. */
export function efficiency(x: Series, p: number): Series {
  const out = nan(x.length);
  for (let i = p; i < x.length; i++) { let path = 0; for (let j = i - p + 1; j <= i; j++) path += Math.abs(x[j] - x[j - 1]); out[i] = path === 0 ? 0 : Math.abs(x[i] - x[i - p]) / path; }
  return out;
}

/** Supertrend (ATR p, multiplier m): +1 while price rides above the lower band, -1 below the upper band, 0 while warming up. */
export function supertrend(h: Series, l: Series, c: Series, p: number, m: number): Series {
  const a = atr(h, l, c, p); const n = c.length; const dir: Series = new Array(n).fill(0);
  let fu = NaN, fl = NaN, d = 0;
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(a[i])) continue;
    const mid = (h[i] + l[i]) / 2, ub = mid + m * a[i], lb = mid - m * a[i];
    const pu = fu, pl = fl;
    fu = !Number.isFinite(pu) || ub < pu || c[i - 1] > pu ? ub : pu;
    fl = !Number.isFinite(pl) || lb > pl || c[i - 1] < pl ? lb : pl;
    if (d === 0) d = c[i] >= mid ? 1 : -1;
    else if (d === -1 && c[i] > fu) d = 1;
    else if (d === 1 && c[i] < fl) d = -1;
    dir[i] = d;
  }
  return dir;
}
/** MACD line (fast EMA minus slow EMA) and its signal line (EMA of the MACD line). */
export function macd(c: Series, fast: number, slow: number, sig: number): { line: Series; signal: Series } {
  const f = ema(c, fast), s = ema(c, slow); const line = c.map((_, i) => f[i] - s[i]);
  const first = line.findIndex(Number.isFinite); const signal: Series = new Array(c.length).fill(NaN);
  if (first >= 0) { const e = ema(line.slice(first), sig); for (let i = 0; i < e.length; i++) signal[first + i] = e[i]; }
  return { line, signal };
}

/** Wilder ADX: trend strength from 0 to 100, whatever the direction (above about 25 = a strong trend). */
export function adx(h: Series, l: Series, c: Series, p: number): Series {
  const n = c.length, out = nan(n); let tr = 0, pdm = 0, ndm = 0, dxSum = 0, a = NaN, k = 0;
  for (let i = 1; i < n; i++) {
    const up = h[i] - h[i - 1], dn = l[i - 1] - l[i];
    const t = Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1]));
    const pd = up > dn && up > 0 ? up : 0, nd = dn > up && dn > 0 ? dn : 0;
    if (i <= p) { tr += t; pdm += pd; ndm += nd; if (i < p) continue; }
    else { tr = tr - tr / p + t; pdm = pdm - pdm / p + pd; ndm = ndm - ndm / p + nd; }
    const pdi = tr ? (100 * pdm) / tr : 0, ndi = tr ? (100 * ndm) / tr : 0; const dx = pdi + ndi ? (100 * Math.abs(pdi - ndi)) / (pdi + ndi) : 0;
    k++;
    if (k < p) { dxSum += dx; continue; }
    if (k === p) { dxSum += dx; a = dxSum / p; } else a = (a * (p - 1) + dx) / p;
    out[i] = a;
  }
  return out;
}

/** Hurst exponent at bar i from the last n log returns of the closes, by rescaled range (R/S) over equal chunks: about 0.5
 *  or a little more for a random walk, higher when moves keep going, lower when they turn back. NaN without enough data. */
export function hurst(c: Series, i: number, n = 200, sizes: number[] = [10, 20, 40, 50, 100, 200]): number {
  if (i < n) return NaN; const r = Array.from({ length: n }, (_, k) => Math.log(c[i - n + 1 + k] / c[i - n + k])); const xs: number[] = [], ys: number[] = [];
  for (const m of sizes) { if (m > n) continue; let sum = 0, k = 0;
    for (let a = 0; a + m <= n; a += m) { const w = r.slice(a, a + m); const mean = w.reduce((t, x) => t + x, 0) / m; let cum = 0, hi = -Infinity, lo = Infinity, v = 0;
      for (const x of w) { cum += x - mean; v += (x - mean) ** 2; hi = Math.max(hi, cum); lo = Math.min(lo, cum); }
      const sd = Math.sqrt(v / m); if (sd > 1e-15) { sum += (Math.max(hi, 0) - Math.min(lo, 0)) / sd; k++; } }
    if (k && sum > 0) { xs.push(Math.log(m)); ys.push(Math.log(sum / k)); } }
  if (xs.length < 2) return NaN; const mx = xs.reduce((t, x) => t + x, 0) / xs.length, my = ys.reduce((t, y) => t + y, 0) / ys.length;
  return xs.reduce((t, x, k) => t + (x - mx) * (ys[k] - my), 0) / xs.reduce((t, x) => t + (x - mx) ** 2, 0);
}
