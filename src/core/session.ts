// Market structure from plain bars: the New York clock, trading days and sessions, yesterday's volume profile, the volume
// weighted average price, swing points and price gaps. Used by the Chart Fanatics guild (src/core/fanatics.ts).
// Pure. Every value a rule may read at bar i uses bars up to and including i only (tests/fanatics.test.ts checks it by
// cutting off the future). Bar keys are UTC start times ("YYYY-MM-DDTHH:MM", or "YYYY-MM-DD" for daily bars).
import type { Ctx } from "./strategies";

const DAY = 864e5, MIN = 6e4;
const sunday = (y: number, month: number, nth: number) => { const first = new Date(Date.UTC(y, month, 1)).getUTCDay(); return Date.UTC(y, month, 1 + ((7 - first) % 7) + 7 * (nth - 1)); };
const dst = new Map<number, [number, number]>();
/** New York's offset from UTC in ms (US rule since 2007: summer time from the 2nd Sunday of March to the 1st of November). */
export function nyOffset(ms: number): number {
  const y = new Date(ms).getUTCFullYear(); let r = dst.get(y);
  if (!r) dst.set(y, (r = [sunday(y, 2, 2) + 7 * 36e5, sunday(y, 10, 1) + 6 * 36e5]));
  return ms >= r[0] && ms < r[1] ? -4 * 36e5 : -5 * 36e5;
}
export interface TradingDay {
  /** Weekday in New York, 1 = Monday ... 5 = Friday, 0 and 6 = the weekend. The day starts at 18:00 New York the evening before. */ wd: number;
  /** First and last bar index. */ i0: number; i1: number;
  /** First and last bar of the 9:30-16:00 session, or -1. */ r0: number; r1: number;
}
export interface Cal { /** Minutes per bar. */ tf: number; /** Minute of the New York day at the bar's start. */ m: Int16Array; /** Index of its trading day. */ di: Int32Array; days: TradingDay[];
  /** For each trading day: the last earlier weekday with a full 9:30-16:00 session, or -1. */ prev: Int32Array }
export function cal(x: Ctx): Cal {
  return x.memo("cal", () => {
    const n = x.n, m = new Int16Array(n), di = new Int32Array(n), days: TradingDay[] = []; let tf = 1440, last = -1;
    if (n > 1 && x.d[0].length > 10) { const gaps = new Map<number, number>(); for (let i = 1; i < Math.min(n, 400); i++) { const g = (Date.parse(x.d[i] + ":00Z") - Date.parse(x.d[i - 1] + ":00Z")) / MIN; gaps.set(g, (gaps.get(g) ?? 0) + 1); } tf = [...gaps].sort((a, b) => b[1] - a[1])[0][0]; }
    for (let i = 0; i < n; i++) {
      const daily = x.d[i].length === 10; const t = Date.parse(daily ? x.d[i] + "T17:00:00Z" : x.d[i] + ":00Z"); const ny = t + nyOffset(t); const mm = Math.round((((ny % DAY) + DAY) % DAY) / MIN);
      const key = Math.floor((ny + 6 * 36e5) / DAY); m[i] = daily ? 0 : mm;
      if (key !== last) { days.push({ wd: new Date(key * DAY).getUTCDay(), i0: i, i1: i, r0: -1, r1: -1 }); last = key; }
      const D = days[days.length - 1]; D.i1 = i; di[i] = days.length - 1;
      if (!daily && mm >= 570 && mm < 960) { if (D.r0 < 0) D.r0 = i; D.r1 = i; }
    }
    const prev = new Int32Array(days.length).fill(-1); let p = -1;
    for (let k = 0; k < days.length; k++) { prev[k] = p; const D = days[k]; if (D.wd >= 1 && D.wd <= 5 && D.r0 >= 0 && (D.r1 - D.r0 + 1) * tf >= 180) p = k; }
    return { tf, m, di, days, prev };
  });
}
export interface Range { h: number; l: number; o: number; c: number }
/** High, low, open and close of bars a..b (inclusive), or null when empty. */
export function range(x: Ctx, a: number, b: number): Range | null {
  if (!(a >= 0 && b >= a)) return null; let h = -Infinity, l = Infinity; for (let i = a; i <= b; i++) { if (x.h[i] > h) h = x.h[i]; if (x.l[i] < l) l = x.l[i]; } return { h, l, o: x.o[a], c: x.c[b] };
}
/** The bars of trading day k that start between two New York times (minutes; the evening before counts as minute - 1440), up to bar i. */
export function between(x: Ctx, C: Cal, k: number, from: number, to: number, i: number): Range | null {
  const D = C.days[k]; if (!D) return null; let a = -1, b = -1;
  for (let j = D.i0; j <= Math.min(D.i1, i); j++) { const mm = C.m[j] >= 1080 ? C.m[j] - 1440 : C.m[j]; if (mm >= to) break; if (mm >= from) { if (a < 0) a = j; b = j; } }
  return a < 0 ? null : range(x, a, b);
}
export interface Value { poc: number; vah: number; val: number; /** Volume per price step, from the low up. */ bins: number[]; lo: number; step: number }
/** Volume profile of bars a..b: each bar's volume spread evenly over its range. The value area holds 70% of the volume around the busiest price. */
export function profile(x: Ctx, a: number, b: number, n = 40): Value | null {
  const r = range(x, a, b); if (!r || !(r.h > r.l)) return null; const step = (r.h - r.l) / n, bins = new Array<number>(n).fill(0); let tot = 0;
  for (let i = a; i <= b; i++) { const v = x.v[i] > 0 ? x.v[i] : 1; const p = Math.max(0, Math.min(n - 1, Math.floor((x.l[i] - r.l) / step))), q = Math.max(p, Math.min(n - 1, Math.floor((x.h[i] - r.l) / step))); for (let k = p; k <= q; k++) bins[k] += v / (q - p + 1); tot += v; }
  let k0 = 0; for (let k = 1; k < n; k++) if (bins[k] > bins[k0]) k0 = k; let lo = k0, hi = k0, sum = bins[k0];
  while (sum < 0.7 * tot && (lo > 0 || hi < n - 1)) { const up = hi < n - 1 ? bins[hi + 1] : -1, dn = lo > 0 ? bins[lo - 1] : -1; if (up >= dn) sum += bins[++hi]; else sum += bins[--lo]; }
  return { poc: r.l + (k0 + 0.5) * step, vah: r.l + (hi + 1) * step, val: r.l + lo * step, bins, lo: r.l, step };
}
/** Profile of the 9:30-16:00 session before trading day k. */
export function prevValue(x: Ctx, C: Cal, k: number): Value | null {
  const cache = x.memo("prevValue", () => new Map<number, Value | null>()); if (!cache.has(k)) { const p = C.prev[k]; cache.set(k, p < 0 ? null : profile(x, C.days[p].r0, C.days[p].r1)); } return cache.get(k)!;
}
/** The 9:30-16:00 session before trading day k. */
export function prevSession(x: Ctx, C: Cal, k: number): Range | null {
  const cache = x.memo("prevSession", () => new Map<number, Range | null>()); if (!cache.has(k)) { const p = C.prev[k]; cache.set(k, p < 0 ? null : range(x, C.days[p].r0, C.days[p].r1)); } return cache.get(k)!;
}
/** Volume weighted average price since `from` (New York minute) of each trading day; NaN before it. from = -360 means the start of the day (18:00). */
export function vwap(x: Ctx, from: number): number[] {
  return x.memo("vwap" + from, () => { const C = cal(x), out = new Array<number>(x.n).fill(NaN); let day = -1, pv = 0, vv = 0;
    for (let i = 0; i < x.n; i++) { if (C.di[i] !== day) { day = C.di[i]; pv = 0; vv = 0; } const mm = C.m[i] >= 1080 ? C.m[i] - 1440 : C.m[i]; if (mm < from) continue; const v = x.v[i] > 0 ? x.v[i] : 1; pv += v * (x.h[i] + x.l[i] + x.c[i]) / 3; vv += v; out[i] = pv / vv; } return out; });
}
export interface Swings { /** As of each bar: the last confirmed swing high and the one before, and their bar index (-1 = none). */ ph: number[]; phi: Int32Array; ph2: number[]; phi2: Int32Array; pl: number[]; pli: Int32Array; pl2: number[]; pli2: Int32Array }
/** Swing points: a high above the k bars before it and not below the k bars after it. It counts only k bars later, when it is known. */
export function swings(x: Ctx, k: number): Swings {
  return x.memo("swings" + k, () => {
    const n = x.n; const S: Swings = { ph: new Array(n).fill(NaN), phi: new Int32Array(n).fill(-1), ph2: new Array(n).fill(NaN), phi2: new Int32Array(n).fill(-1), pl: new Array(n).fill(NaN), pli: new Int32Array(n).fill(-1), pl2: new Array(n).fill(NaN), pli2: new Int32Array(n).fill(-1) };
    let h = NaN, hi = -1, h2 = NaN, hi2 = -1, l = NaN, li = -1, l2 = NaN, li2 = -1;
    for (let i = 0; i < n; i++) {
      const j = i - k; if (j >= k) { let top = true, bot = true; for (let q = 1; q <= k; q++) { if (x.h[j - q] >= x.h[j] || x.h[j + q] > x.h[j]) top = false; if (x.l[j - q] <= x.l[j] || x.l[j + q] < x.l[j]) bot = false; }
        if (top) { h2 = h; hi2 = hi; h = x.h[j]; hi = j; } if (bot) { l2 = l; li2 = li; l = x.l[j]; li = j; } }
      S.ph[i] = h; S.phi[i] = hi; S.ph2[i] = h2; S.phi2[i] = hi2; S.pl[i] = l; S.pli[i] = li; S.pl2[i] = l2; S.pli2[i] = li2;
    } return S;
  });
}
/** The price gap bar i completes (its low above the high two bars earlier, or the mirror): [bottom, top, direction], or null. */
export function gapAt(x: Ctx, i: number): [number, number, 1 | -1] | null {
  if (i < 2) return null; if (x.l[i] > x.h[i - 2] && x.c[i - 1] > x.o[i - 1]) return [x.h[i - 2], x.l[i], 1]; if (x.h[i] < x.l[i - 2] && x.c[i - 1] < x.o[i - 1]) return [x.h[i], x.l[i - 2], -1]; return null;
}
/** The highest high (or lowest low) of bars a..b. */
export const hi = (x: Ctx, a: number, b: number) => { let m = -Infinity; for (let i = Math.max(0, a); i <= b; i++) if (x.h[i] > m) m = x.h[i]; return m; };
export const lo = (x: Ctx, a: number, b: number) => { let m = Infinity; for (let i = Math.max(0, a); i <= b; i++) if (x.l[i] < m) m = x.l[i]; return m; };
/** A round step near 0.4% of the price (100 points on a Nasdaq of 25,000): 1, 2, 2.5 or 5 times a power of ten. */
export function roundStep(price: number): number { const t = price * 0.004, p = 10 ** Math.floor(Math.log10(t)); let best = p; for (const q of [1, 2, 2.5, 5, 10]) if (Math.abs(Math.log(q * p / t)) < Math.abs(Math.log(best / t))) best = q * p; return best; }
