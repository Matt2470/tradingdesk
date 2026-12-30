// The Chart Fanatics guild: one trading rule per video of the channel (owner, 2026-12-30: "one player that represents each
// video"). The words and the tags are in config/fanatics.json; the rules are here, written from what each guest explains.
// They are OUR reading of public videos: the guests have nothing to do with these players. Numbers come from the video or
// are textbook values; none was tuned to past prices. What a chart cannot show (order flow, options, the VIX of the
// minute) is replaced by the nearest thing a bar can show, and the player's card says so.
// A rule walks once through the bars and marks signals: direction, stop and target, using bars up to and including the
// signal bar only. Entries fill at the next bar's open, exactly like every other strategy (src/bot/bot.ts, backtest.ts).
import { I, type Ctx, type Strategy } from "./strategies";
import { between, cal, gapAt, hi, lo, prevSession, prevValue, profile, range, roundStep, swings, vwap, type Cal, type Range, type Value } from "./session";

export type FanTf = "15m" | "30m" | "1h" | "4h" | "1d";
export interface Sig { dir: Int8Array; stop: Float64Array; tgt: Float64Array; /** Which of the player's setups fired (1, 2, 3). */ kind: Uint8Array }
export interface Kit { x: Ctx; C: Cal; a: number[]; n: number;
  /** Mark a signal at bar i. A stop nearer than half an average bar is moved out to half a bar (costs would eat it). Nothing is
   *  marked when the stop is on the wrong side or the target pays less than minR times the risk. */
  put(i: number, dir: 1 | -1, stop: number, tgt?: number, kind?: number, minR?: number): boolean;
  /** Same, with the target at r times the risk. */ putR(i: number, dir: 1 | -1, stop: number, r: number, kind?: number): boolean; S: Sig }
export interface Rule { n: number; tf: FanTf; group: keyof typeof GROUPS; warmup: number; sides: ("long" | "short")[]; family: "trend" | "mean-reversion"; scan(k: Kit): void;
  /** Close at the next open? `e` is the entry bar, `held` bars ago (1 = the entry bar itself). */ out?(k: Kit, i: number, e: number, dir: 1 | -1): boolean }

/** The markets each kind of player watches (all on Lighter). */
export const GROUPS = {
  /** The New York day: index, gold, oil, the cheapest coins and the big stocks. */
  day: ["US100", "US500", "XAU", "WTI", "BTC", "ETH", "SOL", "HYPE", "ZEC", "NVDA", "TSLA", "MU", "GOOGL", "META"],
  /** London, Asia and New York: what trades in every session. */
  sessions: ["US100", "US500", "XAU", "WTI", "EURUSD", "BTC", "ETH", "SOL", "HYPE", "ZEC", "XRP"],
  opening: ["US100", "US500", "NVDA", "TSLA", "META", "AMD", "PLTR", "MU", "GOOGL", "AMZN", "MSFT", "MSTR", "IREN"],
  stocksDay: ["NVDA", "TSLA", "AMD", "MU", "META", "GOOGL", "AMZN", "MSFT", "PLTR", "MSTR", "IREN", "INTC", "MRVL", "AVGO"],
  hourly: ["US100", "US500", "XAU", "WTI", "BTC", "ETH", "SOL", "XRP", "HYPE", "ZEC", "NVDA", "TSLA", "MU"],
  runners: ["SOL", "XRP", "HYPE", "ZEC", "AAVE", "NEAR", "ENA", "SUI", "DOGE", "AVAX", "LINK", "UNI", "XMR", "VVV", "PUMP", "WLD", "IREN", "NBIS", "MSTR", "MU", "PLTR", "AMD"],
  swing: ["NVDA", "TSLA", "AMD", "MU", "META", "GOOGL", "AMZN", "MSFT", "PLTR", "MSTR", "IREN", "NBIS", "INTC", "MRVL", "AVGO", "ASML", "ARM", "TSM", "QCOM", "WDC", "CRWV", "MRNA"],
  big: ["BTC", "ETH", "SOL", "NEAR", "ADA", "QNT", "XAU", "NVDA", "TSLA", "MU", "META", "GOOGL", "AMZN", "MSFT", "PLTR", "AMD", "AVGO", "TSM"],
  /** SPY's daily bars with the VIX's close in the volume column. */
  vix: ["SPY+VIX"],
} as const;

const body = (x: Ctx, i: number) => Math.abs(x.c[i] - x.o[i]);
const rng = (x: Ctx, i: number) => x.h[i] - x.l[i];
const weekday = (C: Cal, i: number) => { const w = C.days[C.di[i]].wd; return w >= 1 && w <= 5; };
/** New York minute of the bar's start; the evening before (from 18:00) is negative. */
const at = (C: Cal, i: number) => (C.m[i] >= 1080 ? C.m[i] - 1440 : C.m[i]);
/** Has the bar's close reached this New York minute, or a later trading day than the entry's? */
const past = (k: Kit, i: number, e: number, minute: number) => k.C.di[i] !== k.C.di[e] || at(k.C, i) + k.C.tf >= minute;
/** Walk day by day: `fresh` makes the day's notebook, `bar` sees every bar in order. */
function daily<T>(k: Kit, fresh: (day: number) => T, bar: (i: number, s: T, day: number) => void): void { let day = -1; let s!: T; for (let i = 2; i < k.n; i++) { if (k.C.di[i] !== day) { day = k.C.di[i]; s = fresh(day); } bar(i, s, day); } }
/** Average length of the last six waves between swing points. */
const waves = (x: Ctx) => x.memo("waves", () => { const S = swings(x, 2), out = new Array<number>(x.n).fill(NaN); let lastP = NaN, lastT = 0, hs = -1, ls = -1; const w: number[] = [];
  for (let i = 0; i < x.n; i++) { if (S.phi[i] !== hs) { hs = S.phi[i]; if (lastT === -1) w.push(S.ph[i] - lastP); lastP = S.ph[i]; lastT = 1; } if (S.pli[i] !== ls) { ls = S.pli[i]; if (lastT === 1) w.push(lastP - S.pl[i]); lastP = S.pl[i]; lastT = -1; } while (w.length > 6) w.shift(); if (w.length >= 4) out[i] = w.reduce((t, q) => t + Math.abs(q), 0) / w.length; } return out; });
const line = (p1: number, i1: number, p2: number, i2: number, i: number) => p1 + ((p2 - p1) * (i - i1)) / (i2 - i1);
const both = ["long", "short"] as ("long" | "short")[], longs = ["long"] as ("long" | "short")[], shorts = ["short"] as ("long" | "short")[];
/** The last completed weekday trading day (24 hours) before day k. */
const dayBefore = (k: Kit, day: number): Range | null => { for (let j = day - 1; j >= Math.max(0, day - 5); j--) { const D = k.C.days[j]; if (D.wd >= 1 && D.wd <= 5) return range(k.x, D.i0, D.i1); } return null; };
/** After an old low or high was taken: wait for a price gap the other way, then for the return into it. Shared by the gap players. */
interface Hunt { dir: 1 | -1; ext: number; gap?: [number, number]; at: number }
const wentInto = (x: Ctx, i: number, h: Hunt) => !!h.gap && i > h.at && (h.dir > 0 ? x.l[i] <= h.gap[1] && x.c[i] > h.gap[0] && x.c[i] >= x.o[i] : x.h[i] >= h.gap[0] && x.c[i] < h.gap[1] && x.c[i] <= x.o[i]);

export const RULES: Rule[] = [
  { n: 59, tf: "15m", group: "day", warmup: 60, sides: both, family: "trend", // Matteo Conti: 30-minute opening range breakout
    scan: k => daily(k, () => ({ R: null as Range | null, done: false }), (i, s, d) => { const m = at(k.C, i); if (s.done || !weekday(k.C, i) || m < 600 || m > 840) return; s.R ??= between(k.x, k.C, d, 570, 600, i); if (!s.R) return; const c = k.x.c[i];
      if (c > s.R.h) s.done = k.putR(i, 1, s.R.l, 1) || true; else if (c < s.R.l) s.done = k.putR(i, -1, s.R.h, 1) || true; }),
    out: (k, i, e) => past(k, i, e, 900) },
  { n: 58, tf: "1h", group: "hourly", warmup: 40, sides: both, family: "mean-reversion", // Cluti: one candle takes the old low and closes back inside
    scan: k => { const { x, a } = k; for (let i = 14; i < k.n; i++) { const L = lo(x, i - 12, i - 1), H = hi(x, i - 12, i - 1);
      if (x.l[i] < L && x.c[i] > L) { const st = x.l[i] - 0.1 * a[i]; k.put(i, 1, st, Math.min(H, x.c[i] + 2.6 * Math.max(x.c[i] - st, 0.5 * a[i])), 1, 0.75); }
      else if (x.h[i] > H && x.c[i] < H) { const st = x.h[i] + 0.1 * a[i]; k.put(i, -1, st, Math.max(L, x.c[i] - 2.6 * Math.max(st - x.c[i], 0.5 * a[i])), 1, 0.75); } } } },
  { n: 57, tf: "1h", group: "hourly", warmup: 60, sides: longs, family: "trend", // Andrea Unger: the day after a quiet day, buy a move of three quarters of yesterday's range
    scan: k => daily(k, d => ({ y: dayBefore(k, d), done: false }), (i, s, d) => { if (s.done || !s.y || !weekday(k.C, i) || at(k.C, i) > 840) return; const y = s.y; if (Math.abs(y.c - y.o) >= 0.5 * (y.h - y.l)) return; const trig = k.x.o[k.C.days[d].i0] + 0.75 * (y.h - y.l);
      if (k.x.c[i] > trig) { s.done = true; k.put(i, 1, k.x.c[i] * 0.98); } }),
    out: (k, i, e) => past(k, i, e, 1020) },
  { n: 56, tf: "15m", group: "sessions", warmup: 80, sides: both, family: "trend", // Rajan Dhall: a pullback of several candles that stalls, target the average wave
    scan: k => { const { x, a, C } = k, f = I.ema(x, 20), s = I.ema(x, 50), W = waves(x); for (let i = 60; i < k.n; i++) { const m = at(C, i); if (!weekday(C, i) || m < 570 || m > 705) continue; let top = i - 12, bot = i - 12; for (let j = i - 12; j <= i; j++) { if (x.h[j] > x.h[top]) top = j; if (x.l[j] < x.l[bot]) bot = j; }
      if (f[i] > s[i] && x.c[i] > s[i] && i - top >= 3 && i - top <= 8 && x.c[i] > x.o[i] && x.c[i] > x.c[i - 1]) { const p = lo(x, top, i); k.put(i, 1, p - 0.1 * a[i], p + W[i], 1, 1); }
      else if (f[i] < s[i] && x.c[i] < s[i] && i - bot >= 3 && i - bot <= 8 && x.c[i] < x.o[i] && x.c[i] < x.c[i - 1]) { const p = hi(x, bot, i); k.put(i, -1, p + 0.1 * a[i], p - W[i], 1, 1); } } },
    out: (k, i, e, d) => past(k, i, e, 945) || (i - e >= 1 && d * (k.x.c[i] - k.x.o[e]) < 0) },
  { n: 55, tf: "15m", group: "day", warmup: 120, sides: both, family: "trend", // Jesse Rogers: acceptance back into yesterday's value area, or its edge held from outside; no target, trail the swings
    scan: k => daily(k, d => ({ V: prevValue(k.x, k.C, d), up: false, dn: false, above: 0, below: 0 }), (i, s) => { const { x, a, C } = k, m = at(C, i), V = s.V; if (!V || !weekday(C, i) || m < 570 || m > 870) return; const c = x.c[i];
      if (m >= 600) { if (!s.dn && s.above >= 2 && c < V.vah && x.c[i - 1] < V.vah) s.dn = k.put(i, -1, Math.max(x.h[i], x.h[i - 1], V.vah) + 0.25 * a[i]) || true; else if (!s.up && s.below >= 2 && c > V.val && x.c[i - 1] > V.val) s.up = k.put(i, 1, Math.min(x.l[i], x.l[i - 1], V.val) - 0.25 * a[i]) || true;
        else if (!s.up && s.above >= 2 && x.l[i] <= V.vah + 0.1 * a[i] && c > V.vah && c > x.o[i]) s.up = k.put(i, 1, V.vah - 0.5 * a[i]) || true; else if (!s.dn && s.below >= 2 && x.h[i] >= V.val - 0.1 * a[i] && c < V.val && c < x.o[i]) s.dn = k.put(i, -1, V.val + 0.5 * a[i]) || true; }
      if (c > V.vah) s.above++; if (c < V.val) s.below++; }),
    out: (k, i, e, d) => { const S = swings(k.x, 2); return past(k, i, e, 945) || (d > 0 ? S.pli[i] > e && k.x.c[i] < S.pl[i] : S.phi[i] > e && k.x.c[i] > S.ph[i]); } },
  { n: 54, tf: "15m", group: "day", warmup: 120, sides: both, family: "mean-reversion", // Imre Gams: a failed auction outside yesterday's value area goes back to the busiest price
    scan: k => daily(k, d => ({ V: prevValue(k.x, k.C, d), lo: Infinity, hi: -Infinity, under: false, over: false, dl: false, ds: false }), (i, s) => { const { x, a, C } = k, m = at(C, i), V = s.V; if (!V || !weekday(C, i) || m < 570 || m > 870) return; const c = x.c[i]; s.lo = Math.min(s.lo, x.l[i]); s.hi = Math.max(s.hi, x.h[i]);
      if (s.under && !s.dl && c > V.val) { s.dl = true; const st = s.lo - 0.1 * a[i]; if (!k.put(i, 1, st, V.poc, 1, 1)) k.put(i, 1, st, V.vah, 1, 1); } if (s.over && !s.ds && c < V.vah) { s.ds = true; const st = s.hi + 0.1 * a[i]; if (!k.put(i, -1, st, V.poc, 1, 1)) k.put(i, -1, st, V.val, 1, 1); }
      if (c < V.val) s.under = true; if (c > V.vah) s.over = true; }),
    out: (k, i, e) => past(k, i, e, 945) },
  { n: 53, tf: "15m", group: "sessions", warmup: 80, sides: both, family: "trend", // Scott Pulcini: a volume event marks a zone; follow when price leaves it by 115% of an average bar
    scan: k => { const { x, a } = k, V = I.volAvg(x, 50); let z: { h: number; l: number; at: number } | null = null; for (let i = 60; i < k.n; i++) { if (z && i - z.at <= 24) { const w = 1.15 * a[z.at]; if (x.c[i] > z.h + w) { k.put(i, 1, z.l - w); z = null; } else if (x.c[i] < z.l - w) { k.put(i, -1, z.h + w); z = null; } } if (x.v[i] > 4 * V[i - 1]) z = { h: x.h[i], l: x.l[i], at: i }; } },
    out: (k, i, e, d) => i - e >= 32 || (i > e && k.x.v[i] > 4 * I.volAvg(k.x, 50)[i - 1] && d * (k.x.c[i] - k.x.o[i]) < 0) },
  { n: 52, tf: "1d", group: "swing", warmup: 70, sides: longs, family: "trend", // J Law: loud breakout, quiet pullback onto several supports
    scan: k => { const { x, a } = k, V = I.volAvg(x, 50), e10 = I.ema(x, 10), e20 = I.ema(x, 20); let j = -1, L = 0; for (let i = 52; i < k.n; i++) { if (j >= 0 && i - j >= 2 && i - j <= 10 && x.l[i] <= e10[i] * 1.005 && x.v[i] < V[i] && x.c[i] > L * 0.99 && x.c[i] > e20[i] && x.c[i] > x.o[i]) { k.putR(i, 1, Math.min(L, e20[i], x.l[i]) - 0.25 * a[i], 3.5); j = -1; }
      const H = hi(x, i - 50, i - 1); if (x.c[i] > H && x.v[i] > 1.5 * V[i - 1]) { j = i; L = H; } } },
    out: (k, i) => k.x.c[i] < I.sma(k.x, 20)[i] },
  { n: 51, tf: "1d", group: "swing", warmup: 110, sides: longs, family: "trend", // Connor Bates: volatile leaders, base breakout or first touch of the rising 50-day average
    scan: k => { const { x, a } = k, V = I.volAvg(x, 50), s50 = I.sma(x, 50); let used = -1; for (let i = 105; i < k.n; i++) { if (a[i] / x.c[i] < 0.04) continue; const H = hi(x, i - 40, i - 1);
      if (x.c[i] > H && x.v[i] > 1.5 * V[i - 1] && x.c[i] > s50[i]) { k.put(i, 1, x.l[i], undefined, 1); continue; }
      let top = -1; for (let j = i - 40; j < i; j++) if (x.h[j] >= hi(x, j - 60, j - 1)) top = j; if (top > used && x.l[i] <= s50[i] * 1.01 && x.c[i] > s50[i] && x.c[i] > x.o[i] && s50[i] > s50[i - 10]) { used = i; k.put(i, 1, x.l[i] - 0.1 * a[i], undefined, 2); } } },
    out: (k, i, e) => { const s = I.sma(k.x, 10); if (k.x.c[i] >= s[i]) return false; for (let j = e; j < i; j++) if (k.x.c[j] > s[j]) return true; return k.x.c[i] < I.sma(k.x, 50)[i] * 0.98; } },
  { n: 50, tf: "15m", group: "sessions", warmup: 60, sides: both, family: "mean-reversion", // JJ Simon: the session's opening price is fair; trade back to it in the first 90 minutes
    scan: k => { const { x, a, C } = k; let start = -1, fair = NaN, cnt = 0; for (let i = 20; i < k.n; i++) { const m = at(C, i); if (m === 570 || m === 180 || m === -300) { start = i; fair = x.o[i]; cnt = 0; } if (start < 0 || i - start < 1 || (i - start) * C.tf >= 90 || cnt >= 3 || !weekday(C, i)) continue; const dist = x.c[i] - fair;
      if (body(x, i) <= body(x, i - 1)) continue; if (dist > a[i] && x.c[i] < x.l[i - 1] && x.c[i - 1] > x.o[i - 1]) { if (k.put(i, -1, x.c[i] + 0.5 * dist, fair)) cnt++; } else if (-dist > a[i] && x.c[i] > x.h[i - 1] && x.c[i - 1] < x.o[i - 1]) { if (k.put(i, 1, x.c[i] + 0.5 * dist, fair)) cnt++; } } },
    out: (_k, i, e) => i - e >= 8 },
  { n: 49, tf: "15m", group: "sessions", warmup: 100, sides: both, family: "mean-reversion", // Candace Lau: Asia's range is swept at the London or New York open, then the return into the new gap
    scan: k => daily(k, () => ({ A: null as Range | null, h: null as Hunt | null, done: 0 }), (i, s, d) => { const { x, a, C } = k, m = at(C, i); if (m < 120 || !weekday(C, i)) return; s.A ??= between(x, C, d, -240, 0, i); const A = s.A; if (!A || s.done >= 2 || !((m >= 120 && m < 300) || (m >= 510 && m < 690))) return;
      if (s.h && wentInto(x, i, s.h)) { const h = s.h; s.h = null; s.done++; const st = h.ext - h.dir * 0.1 * a[i]; const r = Math.max(h.dir * (x.c[i] - st), 0.5 * a[i]); const far = h.dir > 0 ? Math.max(A.h, x.c[i] + 2 * r) : Math.min(A.l, x.c[i] - 2 * r); k.put(i, h.dir, st, far, 1, 1.9); return; }
      if (x.l[i] < A.l && (!s.h || s.h.dir < 0)) s.h = { dir: 1, ext: x.l[i], at: i }; else if (x.h[i] > A.h && (!s.h || s.h.dir > 0)) s.h = { dir: -1, ext: x.h[i], at: i };
      if (s.h) { s.h.ext = s.h.dir > 0 ? Math.min(s.h.ext, x.l[i]) : Math.max(s.h.ext, x.h[i]); const g = gapAt(x, i); if (g && g[2] === s.h.dir) { s.h.gap = [g[0], g[1]]; s.h.at = i; } } }),
    out: (k, i, e) => past(k, i, e, 945) },
  { n: 48, tf: "15m", group: "day", warmup: 100, sides: both, family: "trend", // Matteo Conti: the day's average price as the line between buyers and sellers, plus the overnight hold
    scan: k => { const { x, a, C } = k, W = vwap(x, 570); for (let i = 30; i < k.n; i++) { const m = at(C, i); if (!weekday(C, i)) continue; if (m === 930) { k.put(i, 1, x.c[i] * 0.98, undefined, 2); continue; } if (m < 585 || m >= 900 || !(W[i] > 0)) continue; const first = m === 585;
      if (x.c[i] > W[i] && (first || x.c[i - 1] <= W[i - 1])) k.put(i, 1, W[i] - 1.5 * a[i]); else if (x.c[i] < W[i] && (first || x.c[i - 1] >= W[i - 1])) k.put(i, -1, W[i] + 1.5 * a[i]); } },
    out: (k, i, e, d) => { const m = at(k.C, i); if (k.S.kind[e - 1] === 2) return k.C.di[i] !== k.C.di[e] && weekday(k.C, i) && m + k.C.tf >= 570 && m < 960; const W = vwap(k.x, 570)[i]; return past(k, i, e, 930) || d * (k.x.c[i] - W) < 0; } },
  { n: 47, tf: "15m", group: "sessions", warmup: 60, sides: both, family: "trend", // Gianluca Bruni: always with the latest real breakout, enter on the way back to half of its leg, 1:2
    scan: k => { const { x, a, C } = k, S = swings(x, 3); let side = 0, top = 0, bot = 0, used = true, bh = -1, bl = -1; for (let i = 20; i < k.n; i++) { const solid = body(x, i) >= 0.5 * rng(x, i);
      if (side > 0) top = Math.max(top, x.h[i]); if (side < 0) bot = Math.min(bot, x.l[i]);
      if (solid && S.phi[i] >= 0 && S.phi[i] !== bh && x.c[i] > S.ph[i]) { bh = S.phi[i]; side = 1; used = false; bot = lo(x, S.phi[i], i); top = x.h[i]; continue; } if (solid && S.pli[i] >= 0 && S.pli[i] !== bl && x.c[i] < S.pl[i]) { bl = S.pli[i]; side = -1; used = false; top = hi(x, S.pli[i], i); bot = x.l[i]; continue; }
      const m = at(C, i); if (used || !weekday(C, i) || m < 120 || m > 930) continue; const mid = (top + bot) / 2;
      if (side > 0) { if (x.c[i] < bot) used = true; else if (x.l[i] <= mid && x.c[i] > x.o[i]) { used = true; k.putR(i, 1, bot - 0.1 * a[i], 2); } } else if (side < 0) { if (x.c[i] > top) used = true; else if (x.h[i] >= mid && x.c[i] < x.o[i]) { used = true; k.putR(i, -1, top + 0.1 * a[i], 2); } } } } },
  { n: 46, tf: "15m", group: "day", warmup: 60, sides: both, family: "mean-reversion", // Fredy Sarmiento: first touch of a round option strike, tight stop, far target
    scan: k => { const { x, C } = k; for (let i = 20; i < k.n; i++) { const m = at(C, i); if (!weekday(C, i) || m < 570 || m > 900) continue; const q = roundStep(x.c[i]); const dn = Math.floor(x.c[i - 1] / q) * q, up = Math.ceil(x.c[i - 1] / q) * q;
      if (x.l[i] <= dn && x.c[i] > dn && lo(x, i - 8, i - 1) > dn) k.put(i, 1, dn - 0.25 * q, dn + 0.75 * q, 1, 1); else if (x.h[i] >= up && x.c[i] < up && hi(x, i - 8, i - 1) < up) k.put(i, -1, up + 0.25 * q, up - 0.75 * q, 1, 1); } },
    out: (k, i, e) => past(k, i, e, 945) },
  { n: 45, tf: "1d", group: "swing", warmup: 205, sides: both, family: "trend", // Clement Ang: the cross back to the 10-day average in a trend
    scan: k => { const { x, a } = k, e10 = I.ema(x, 10), e20 = I.ema(x, 20), s50 = I.sma(x, 50), s200 = I.sma(x, 200); for (let i = 201; i < k.n; i++) {
      if (e10[i] > e20[i] && x.c[i] > s200[i] && e20[i] > e20[i - 5] && x.l[i] <= e10[i] && x.c[i] > e10[i] && x.c[i] > x.o[i] && lo(x, i - 3, i - 1) > e10[i - 1] * 0.995) k.put(i, 1, x.l[i] - 0.1 * a[i]); else if (e10[i] < e20[i] && x.c[i] < s50[i] && e20[i] < e20[i - 5] && x.h[i] >= e10[i] && x.c[i] < e10[i] && x.c[i] < x.o[i] && hi(x, i - 3, i - 1) < e10[i - 1] * 1.005) k.put(i, -1, x.h[i] + 0.1 * a[i]); } },
    out: (k, i, _e, d) => { const { x, a } = k, s = I.sma(x, 50)[i]; return d * (x.c[i] - I.ema(x, 20)[i]) < 0 || d * (x.c[i] - s) > 10 * a[i]; } },
  { n: 44, tf: "1d", group: "big", warmup: 205, sides: longs, family: "trend", // Pavel Kycek: the only three setups: trend, mean reversion, momentum
    scan: k => { const { x, a } = k, s5 = I.sma(x, 5), s200 = I.sma(x, 200); for (let i = 201; i < k.n; i++) { const st = x.c[i] - 2.5 * a[i]; if (x.c[i] > hi(x, i - 100, i - 1)) k.put(i, 1, st, undefined, 1); else if (s5[i] - x.c[i] > a[i] && x.c[i] > s200[i]) k.put(i, 1, st, undefined, 2); else if (x.c[i] - x.o[i] > a[i] && x.c[i] > x.h[i] - 0.25 * rng(x, i) && x.c[i] > s200[i]) k.put(i, 1, st, undefined, 3); } },
    out: (k, i, e) => { const q = k.S.kind[e - 1], c = k.x.c[i]; return q === 1 ? c < I.sma(k.x, 10)[i] : q === 2 ? c > I.sma(k.x, 5)[i] || i - e >= 3 : i - e >= 4; } },
  { n: 43, tf: "15m", group: "opening", warmup: 210, sides: both, family: "trend", // Gala Trades: hourly trend, hourly level, first hour only
    scan: k => { const { x, a } = k, f = I.ema(x, 80), s = I.ema(x, 200), S = swings(x, 8); daily(k, () => ({ t: 0 }), (i, st) => { const m = at(k.C, i); if (i < 205 || st.t >= 2 || !weekday(k.C, i) || m < 570 || m > 630) return; const up = f[i] > s[i]; for (const L of [S.ph[i], S.pl[i], S.ph2[i], S.pl2[i]]) { if (!(L > 0)) continue;
      if (up && x.l[i] <= L + 0.15 * a[i] && x.c[i] > L && x.c[i] > x.o[i]) { if (k.putR(i, 1, L - 0.6 * a[i], 2)) { st.t++; return; } } else if (!up && x.h[i] >= L - 0.15 * a[i] && x.c[i] < L && x.c[i] < x.o[i]) { if (k.putR(i, -1, L + 0.6 * a[i], 2)) { st.t++; return; } } } }); },
    out: (k, i, e) => past(k, i, e, 720) },
  { n: 42, tf: "15m", group: "sessions", warmup: 60, sides: both, family: "mean-reversion", // Marco Trades, Da Vinci: a high respected twice is the magnet; buy when a low is swept
    scan: k => { const { x, a } = k, S = swings(x, 3); let uh = -1, ul = -1; for (let i = 20; i < k.n; i++) {
      if (S.phi2[i] >= 0 && S.phi2[i] !== uh && S.phi[i] - S.phi2[i] >= 4 && Math.abs(S.ph[i] - S.ph2[i]) <= 0.35 * a[i] && S.pli[i] > S.phi2[i] && x.l[i] < S.pl[i]) { const T = Math.max(S.ph[i], S.ph2[i]); if (hi(x, S.phi2[i], i) <= T + 0.2 * a[i] && k.put(i, 1, x.l[i] - 0.75 * a[i], T, 1, 2)) { uh = S.phi2[i]; continue; } }
      if (S.pli2[i] >= 0 && S.pli2[i] !== ul && S.pli[i] - S.pli2[i] >= 4 && Math.abs(S.pl[i] - S.pl2[i]) <= 0.35 * a[i] && S.phi[i] > S.pli2[i] && x.h[i] > S.ph[i]) { const T = Math.min(S.pl[i], S.pl2[i]); if (lo(x, S.pli2[i], i) >= T - 0.2 * a[i] && k.put(i, -1, x.h[i] + 0.75 * a[i], T, 1, 2)) ul = S.pli2[i]; } } } },
  { n: 41, tf: "15m", group: "sessions", warmup: 200, sides: both, family: "mean-reversion", // Dhesi Trades: yesterday's extreme swept, an old gap turned over, then the return into a fresh gap
    scan: k => { const { x, a, C } = k; let Y: Range | null = null, day = -1, h: (Hunt & { ok: boolean }) | null = null, opp: [number, number, number][] = []; for (let i = 5; i < k.n; i++) { if (C.di[i] !== day) { day = C.di[i]; Y = dayBefore(k, day); } if (!Y) continue; const m = at(C, i);
      if (h && i - h.at > 96) h = null; if (h && h.ok && weekday(C, i) && ((m >= 120 && m < 300) || (m >= 510 && m < 720)) && wentInto(x, i, h)) { const st = h.dir > 0 ? lo(x, i - 8, i) : hi(x, i - 8, i); k.putR(i, h.dir, st - h.dir * 0.1 * a[i], 2); h = null; continue; }
      if (x.l[i] < Y.l && (!h || h.dir < 0)) h = { dir: 1, ext: x.l[i], at: i, ok: false }; else if (x.h[i] > Y.h && (!h || h.dir > 0)) h = { dir: -1, ext: x.h[i], at: i, ok: false };
      const g = gapAt(x, i); if (g && g[1] - g[0] >= 0.3 * a[i]) { opp.push([g[0], g[1], g[2] * i]); if (opp.length > 12) opp.shift(); }
      if (h && !h.ok) { const d = h.dir; if (opp.some(q => Math.sign(q[2]) === -d && i - Math.abs(q[2]) <= 40 && Math.abs(q[2]) < i && (d > 0 ? x.c[i] > q[1] : x.c[i] < q[0]))) { h.ok = true; h.at = i; } } if (h && h.ok && g && g[2] === h.dir) { h.gap = [g[0], g[1]]; h.at = i; } } } },
  { n: 40, tf: "15m", group: "runners", warmup: 200, sides: shorts, family: "mean-reversion", // Steven Dux: a big run goes sideways; short the first breakdown
    scan: k => { const { x, a } = k; let last = -99; for (let i = 194; i < k.n; i++) { if (i - last < 24) continue; const H = hi(x, i - 32, i - 1); if (x.c[i] >= lo(x, i - 6, i - 1)) continue; const L = lo(x, i - 192, i - 7); if (H < L * 1.08) continue; const run = H - L, bl = lo(x, i - 6, i - 1), bh = hi(x, i - 6, i - 1); if (bh - bl <= 0.35 * run && bl >= L + 0.6 * run) { if (k.putR(i, -1, bh + 0.1 * a[i], 3)) last = i; } } },
    out: (_k, i, e) => i - e >= 96 },
  { n: 39, tf: "15m", group: "opening", warmup: 60, sides: both, family: "trend", // Jeff Holden (SMB): a small pause over the 9-bar average breaks with volume; stay until a close beyond it
    scan: k => { const { x, a, C } = k, e = I.ema(x, 9), V = I.volAvg(x, 20), W = vwap(x, 570); for (let i = 25; i < k.n; i++) { const m = at(C, i); if (!weekday(C, i) || m < 585 || m > 915 || !(W[i] > 0)) continue; const h = hi(x, i - 4, i - 1), l = lo(x, i - 4, i - 1); if (h - l > 2 * a[i] || x.v[i] < 1.2 * V[i - 1]) continue;
      if (x.c[i] > h && e[i] > e[i - 3] && l >= e[i - 1] - 0.4 * a[i] && x.c[i] > W[i]) k.put(i, 1, l); else if (x.c[i] < l && e[i] < e[i - 3] && h <= e[i - 1] + 0.4 * a[i] && x.c[i] < W[i]) k.put(i, -1, h); } },
    out: (k, i, e, d) => past(k, i, e, 945) || d * (k.x.c[i] - I.ema(k.x, 9)[i]) < 0 },
  { n: 38, tf: "1d", group: "big", warmup: 205, sides: longs, family: "trend", // Ted Zhang: only stage 2, the first base after the averages line up
    scan: k => { const { x, a } = k, s1 = I.sma(x, 50), s2 = I.sma(x, 100), s3 = I.sma(x, 150), s4 = I.sma(x, 200); let since = -1; for (let i = 200; i < k.n; i++) { const ok = x.c[i] > s1[i] && s1[i] > s2[i] && s2[i] > s3[i] && s3[i] > s4[i]; if (s1[i] > s2[i] && s2[i] > s3[i] && s3[i] > s4[i]) { if (since < 0) since = i; } else since = -1; if (ok && i - since <= 120 && x.c[i] > hi(x, i - 40, i - 1)) k.put(i, 1, Math.max(s2[i], x.c[i] - 5 * a[i])); } },
    out: (k, i) => I.sma(k.x, 50)[i] < I.sma(k.x, 100)[i] || k.x.c[i] < I.sma(k.x, 150)[i] },
  { n: 37, tf: "15m", group: "sessions", warmup: 80, sides: both, family: "mean-reversion", // Abraham Perez: a swing low is taken, a gap breaks the last high, buy the return on the right side of the average price
    scan: k => { const { x, a, C } = k, S = swings(x, 3), W = vwap(x, -360); let h: Hunt | null = null; for (let i = 12; i < k.n; i++) { const m = at(C, i); if (h && i - h.at > 24) h = null;
      if (h && weekday(C, i) && ((m >= -300 && m < -120) || (m >= 180 && m < 360) || (m >= 585 && m < 720)) && wentInto(x, i, h) && h.dir * (x.c[i] - W[i]) > 0) { k.putR(i, h.dir, h.ext - h.dir * 0.1 * a[i], 2); h = null; continue; }
      if (S.pli[i] >= 0 && x.l[i] < S.pl[i] && (!h || h.dir < 0 || !h.gap)) h = { dir: 1, ext: x.l[i], at: i }; else if (S.phi[i] >= 0 && x.h[i] > S.ph[i] && (!h || h.dir > 0 || !h.gap) && !(h?.dir === 1 && gapAt(x, i)?.[2] === 1)) h = { dir: -1, ext: x.h[i], at: i };
      if (h) { const g = gapAt(x, i); if (g && g[2] === h.dir && (h.dir > 0 ? x.c[i] > S.ph[i] : x.c[i] < S.pl[i])) { h.gap = [g[0], g[1]]; h.at = i; } } } } },
  { n: 36, tf: "15m", group: "day", warmup: 60, sides: both, family: "trend", // Fabio Valentini and Carmine Rosato live: the cage of the open must break with force
    scan: k => daily(k, () => ({ R: null as Range | null, done: 0 }), (i, s, d) => { const { x, a, C } = k, m = at(C, i); if (i < 25 || s.done >= 2 || !weekday(C, i) || m < 600 || m > 720) return; s.R ??= between(x, C, d, 570, 600, i); const R = s.R; if (!R) return; const c = x.c[i], v = x.v[i] > I.volAvg(x, 20)[i - 1]; if (rng(x, i) < 1.1 * a[i] || !v) return;
      if (c > R.h && c > x.h[i] - 0.3 * rng(x, i)) { if (k.putR(i, 1, (R.h + R.l) / 2, 4)) s.done++; } else if (c < R.l && c < x.l[i] + 0.3 * rng(x, i)) { if (k.putR(i, -1, (R.h + R.l) / 2, 4)) s.done++; } }),
    out: (k, i, e, d) => { const R = between(k.x, k.C, k.C.di[e], 570, 600, e); return past(k, i, e, 945) || (!!R && (d > 0 ? k.x.c[i] < R.h : k.x.c[i] > R.l)); } },
  { n: 35, tf: "15m", group: "day", warmup: 60, sides: both, family: "mean-reversion", // Yush: look below today's range and fail
    scan: k => daily(k, () => ({ l: false, s: false }), (i, s, d) => { const { x, a, C } = k, m = at(C, i), D = C.days[d]; if (!weekday(C, i) || m < 645 || m > 900 || D.r0 < 0 || D.r0 > i) return; const R = range(x, D.r0, i - 2); if (!R) return; const pl = lo(x, i - 1, i), ph = hi(x, i - 1, i), mid = (R.h + R.l) / 2, c = x.c[i];
      if (!s.l && pl < R.l && c > R.l) { s.l = true; const st = pl - 0.1 * a[i]; if (!k.put(i, 1, st, mid, 1, 1)) k.put(i, 1, st, R.h, 1, 1); } else if (!s.s && ph > R.h && c < R.h) { s.s = true; const st = ph + 0.1 * a[i]; if (!k.put(i, -1, st, mid, 1, 1)) k.put(i, -1, st, R.l, 1, 1); } }),
    out: (k, i, e) => past(k, i, e, 945) },
  { n: 34, tf: "15m", group: "day", warmup: 60, sides: both, family: "mean-reversion", // Okala: the 20 and 80 of every hundred points
    scan: k => { const { x, a, C } = k; for (let i = 20; i < k.n; i++) { const m = at(C, i); if (!weekday(C, i) || m < 420 || m > 930) continue; const q = roundStep(x.c[i]), base = Math.floor(x.l[i - 1] / q) * q; const lv = [base - 0.2 * q, base + 0.2 * q, base + 0.8 * q, base + 1.2 * q, base + 1.8 * q];
      const r = rng(x, i - 1); if (!(r > 0)) continue; const lowWick = Math.min(x.o[i - 1], x.c[i - 1]) - x.l[i - 1], upWick = x.h[i - 1] - Math.max(x.o[i - 1], x.c[i - 1]);
      for (let z = 0; z < lv.length; z++) { const L = lv[z]; if (x.l[i - 1] <= L && x.c[i - 1] > L && lowWick >= 0.5 * r && x.c[i - 5] - L >= 1.5 * a[i] && x.l[i] >= x.l[i - 1] && x.c[i] > x.c[i - 1]) { const T = lv.find(q2 => q2 > x.c[i]); if (T) k.put(i, 1, x.l[i - 1] - 0.1 * a[i], T, 1, 0.7); break; }
        if (x.h[i - 1] >= L && x.c[i - 1] < L && upWick >= 0.5 * r && L - x.c[i - 5] >= 1.5 * a[i] && x.h[i] <= x.h[i - 1] && x.c[i] < x.c[i - 1]) { const T = [...lv].reverse().find(q2 => q2 < x.c[i]); if (T) k.put(i, -1, x.h[i - 1] + 0.1 * a[i], T, 1, 0.7); break; } } } },
    out: (k, i, e) => past(k, i, e, 945) },
  { n: 33, tf: "15m", group: "day", warmup: 100, sides: both, family: "trend", // Andrea Cimi: 15-minute opening range with a volume filter, and failed auctions beyond yesterday's extremes
    scan: k => daily(k, d => ({ Y: prevSession(k.x, k.C, d), V: prevValue(k.x, k.C, d), R: null as Range | null, done: false, l: false, s: false }), (i, s, d) => { const { x, a, C } = k, m = at(C, i); if (i < 25 || !s.Y || !s.V || !weekday(C, i) || m < 585 || m > 870) return; s.R ??= between(x, C, d, 570, 585, i); const R = s.R, c = x.c[i]; if (!R) return; const w = R.h - R.l, loud = x.v[i] > I.volAvg(x, 20)[i - 1];
      if (!s.l && x.l[i] < s.Y.l && c > s.Y.l) { s.l = true; if (k.put(i, 1, x.l[i] - 0.1 * a[i], s.V.poc, 2, 1)) return; } if (!s.s && x.h[i] > s.Y.h && c < s.Y.h) { s.s = true; if (k.put(i, -1, x.h[i] + 0.1 * a[i], s.V.poc, 2, 1)) return; }
      if (s.done || m > 690 || !loud) return; if (c > R.h && c > s.V.vah) { s.done = true; k.put(i, 1, R.l, R.h + 1.5 * w, 1, 0.7); } else if (c < R.l && c < s.V.val) { s.done = true; k.put(i, -1, R.h, R.l - 1.5 * w, 1, 0.7); } }),
    out: (k, i, e) => past(k, i, e, 945) },
  { n: 32, tf: "1h", group: "hourly", warmup: 60, sides: both, family: "trend", // Marci Silfrain: measured move under a falling trend line
    scan: k => { const { x, a, C } = k, S = swings(x, 3), M = I.sma(x, 20); let us = -1, ul = -1; for (let i = 30; i < k.n; i++) { const m = C.m[i]; if (m >= 540 && m < 630) continue; const c = x.c[i];
      if (S.phi2[i] >= 0 && S.ph[i] < S.ph2[i] && S.pli[i] > S.phi2[i] && S.pli[i] !== us && c < M[i] && c < x.o[i] && c > S.pl[i]) { const d = line(S.ph2[i], S.phi2[i], S.ph[i], S.phi[i], S.pli[i]) - S.pl[i], now = line(S.ph2[i], S.phi2[i], S.ph[i], S.phi[i], i) + 0.25 * a[i], T = S.pl[i] - d; if (d > a[i] && now > c && hi(x, S.pli[i], i) >= S.pl[i] + 0.5 * d && k.put(i, -1, now, T, 1, 1)) us = S.pli[i]; }
      else if (S.pli2[i] >= 0 && S.pl[i] > S.pl2[i] && S.phi[i] > S.pli2[i] && S.phi[i] !== ul && c > M[i] && c > x.o[i] && c < S.ph[i]) { const d = S.ph[i] - line(S.pl2[i], S.pli2[i], S.pl[i], S.pli[i], S.phi[i]), now = line(S.pl2[i], S.pli2[i], S.pl[i], S.pli[i], i) - 0.25 * a[i], T = S.ph[i] + d; if (d > a[i] && now < c && lo(x, S.phi[i], i) <= S.ph[i] - 0.5 * d && k.put(i, 1, now, T, 1, 1)) ul = S.phi[i]; } } } },
  { n: 31, tf: "1h", group: "runners", warmup: 130, sides: shorts, family: "mean-reversion", // Marios Stamatoudis: a parabolic run loses the day's average price
    scan: k => { const { x, a } = k, W = vwap(x, -360); let last = -99; for (let i = 100; i < k.n; i++) { if (i - last < 24 || !(x.c[i] < W[i] && x.c[i - 1] >= W[i - 1])) continue; const H = hi(x, i - 24, i), L = lo(x, i - 96, i - 6); if (H < L * 1.12) continue; if (k.put(i, -1, H + 0.1 * a[i], H - 0.5 * (H - L), 1, 1)) last = i; } },
    out: (_k, i, e) => i - e >= 48 },
  { n: 30, tf: "1h", group: "hourly", warmup: 40, sides: both, family: "mean-reversion", // Lance Breitstein: an accelerating fall, bought on the right side of the V
    scan: k => { const { x, a } = k; for (let i = 20; i < k.n; i++) { let dn = 0, up = 0, r1 = 0, r2 = 0; for (let j = i - 5; j < i; j++) { if (x.c[j] < x.o[j]) dn++; else if (x.c[j] > x.o[j]) up++; } r1 = (rng(x, i - 1) + rng(x, i - 2)) / 2; for (let j = i - 7; j < i - 2; j++) r2 += rng(x, j) / 5; if (r1 < 1.3 * r2) continue;
      if (dn >= 4 && x.c[i] > x.h[i - 1]) { const H = hi(x, i - 8, i - 1), L = lo(x, i - 5, i); if (H - L >= 4 * a[i - 6]) k.put(i, 1, L - 0.1 * a[i], L + 0.5 * (H - L), 1, 0.7); } else if (up >= 4 && x.c[i] < x.l[i - 1]) { const L = lo(x, i - 8, i - 1), H = hi(x, i - 5, i); if (H - L >= 4 * a[i - 6]) k.put(i, -1, H + 0.1 * a[i], H - 0.5 * (H - L), 1, 0.7); } } },
    out: (_k, i, e) => i - e >= 24 },
  { n: 29, tf: "1d", group: "vix", warmup: 20, sides: both, family: "mean-reversion", // Dylan O'Neill: the S&P and the fear index should not move together (volume column = VIX close)
    scan: k => { const { x, a } = k; for (let i = 16; i < k.n; i++) { const s = x.c[i] / x.c[i - 1] - 1, v = x.v[i] / x.v[i - 1] - 1; if (!(x.v[i] > 0 && x.v[i - 1] > 0)) continue; if (s >= 0.005 && v >= 0.01) k.put(i, -1, x.c[i] + 1.5 * a[i]); else if (s <= -0.005 && v <= -0.01) k.put(i, 1, x.c[i] - 1.5 * a[i]); } },
    out: (_k, i, e) => i - e >= 2 },
  { n: 28, tf: "1d", group: "swing", warmup: 30, sides: shorts, family: "mean-reversion", // Kyle Williams: the first red day after a run
    scan: k => { const { x, a } = k; for (let i = 20; i < k.n; i++) { if (!(x.c[i] < x.o[i] && x.c[i] < x.c[i - 1])) continue; let g = 0; for (let j = i - 4; j < i; j++) if (x.c[j] > x.c[j - 1]) g++; const L = lo(x, i - 7, i - 1); if (g < 3 || x.c[i - 1] < L * (1 + Math.max(0.12, 2.5 * a[i] / x.c[i]))) continue; k.putR(i, -1, hi(x, i - 3, i) + 0.1 * a[i], 2); } },
    out: (k, i, e) => i - e >= 6 || k.x.c[i] > k.x.h[i - 1] },
  { n: 27, tf: "1d", group: "big", warmup: 205, sides: longs, family: "mean-reversion", // Naoufel: two-day RSI under 20 above the 200-day average
    scan: k => { const { x, a } = k, r = I.rsi(x, 2), s = I.sma(x, 200); for (let i = 201; i < k.n; i++) if (r[i] < 20 && x.c[i] > s[i]) k.put(i, 1, x.c[i] - 3 * a[i]); },
    out: (k, i) => I.rsi(k.x, 2)[i] > 70 },
  { n: 26, tf: "1d", group: "big", warmup: 40, sides: both, family: "trend", // Anthony Crudele: a close outside the 3-deviation band starts a trend
    scan: k => { const { x, a } = k, m = I.sma(x, 20), s = I.sd(x, 20); for (let i = 25; i < k.n; i++) { if (x.c[i] > m[i] + 3 * s[i]) k.put(i, 1, x.l[i] - 0.1 * a[i]); else if (x.c[i] < m[i] - 3 * s[i]) k.put(i, -1, x.h[i] + 0.1 * a[i]); } },
    out: (k, i, _e, d) => d * (k.x.c[i] - I.sma(k.x, 20)[i]) < 0 },
  { n: 25, tf: "15m", group: "sessions", warmup: 210, sides: both, family: "trend", // Forrest Knight: the busiest price of a past session, not touched since
    scan: k => { const { x, a, C } = k, f = I.ema(x, 50), s = I.ema(x, 200); let pocs: Value[] = [], day = -1, done = -1; for (let i = 205; i < k.n; i++) { if (C.di[i] !== day) { const p = C.prev[C.di[i]]; if (p >= 0 && p !== done) { done = p; const V = profile(x, C.days[p].r0, C.days[p].r1); if (V && !(lo(x, C.days[p].r1 + 1, i - 1) <= V.poc && hi(x, C.days[p].r1 + 1, i - 1) >= V.poc)) pocs.push(V); if (pocs.length > 5) pocs.shift(); } day = C.di[i]; }
      const m = at(C, i); for (const V of [...pocs]) { if (!(x.l[i] <= V.poc && x.h[i] >= V.poc)) continue; pocs = pocs.filter(q => q !== V); if (!weekday(C, i) || m < 120 || m > 930) continue; const w = Math.max(0.35 * (V.vah - V.val), 0.5 * a[i]);
        if (x.c[i - 1] > V.poc && x.c[i] > V.poc && f[i] > s[i]) { if (!k.put(i, 1, V.poc - w, V.vah, 1, 1)) k.putR(i, 1, V.poc - w, 2); } else if (x.c[i - 1] < V.poc && x.c[i] < V.poc && f[i] < s[i]) { if (!k.put(i, -1, V.poc + w, V.val, 1, 1)) k.putR(i, -1, V.poc + w, 2); } } } } },
  { n: 24, tf: "1d", group: "swing", warmup: 60, sides: both, family: "trend", // Pradeep Bonde: a news gap on huge volume, at once or after a quiet rest
    scan: k => { const { x, a } = k, V = I.volAvg(x, 50); let j = -1; for (let i = 52; i < k.n; i++) { const g = x.o[i] / x.c[i - 1] - 1, loud = x.v[i] >= 2.5 * V[i - 1]; if (g >= 0.06 && loud && x.c[i] >= x.o[i] * 0.98) { j = i; k.put(i, 1, x.l[i], undefined, 1); continue; } if (g <= -0.06 && loud && x.c[i] <= x.o[i] * 1.02) { k.put(i, -1, x.h[i], undefined, 1); continue; }
      if (j >= 0 && i - j >= 4 && i - j <= 15 && x.c[i] > x.l[j]) { const h = hi(x, i - 3, i - 1), l = lo(x, i - 3, i - 1); if (h - l <= 1.5 * a[i] && x.c[i] > h) { k.put(i, 1, Math.min(l, x.l[i]), undefined, 2); j = -1; } } } },
    out: (k, i, e, d) => i - e >= 2 && d * (k.x.c[i] - I.sma(k.x, 10)[i]) < 0 },
  { n: 23, tf: "15m", group: "stocksDay", warmup: 100, sides: shorts, family: "mean-reversion", // Kris Verma: fade a big gap up from the open to the close
    scan: k => daily(k, d => ({ Y: prevSession(k.x, k.C, d) }), (i, s) => { const { x, C } = k; if (!s.Y || !weekday(C, i) || at(C, i) !== 570) return; const g = x.o[i] - s.Y.c; if (g >= 0.04 * s.Y.c) k.put(i, -1, x.c[i] + g); }),
    out: (k, i, e) => past(k, i, e, 945) },
  { n: 22, tf: "1h", group: "hourly", warmup: 205, sides: both, family: "trend", // Zee: a key level breaks, comes back, holds
    scan: k => { const { x, a } = k, S = swings(x, 5), e = I.ema(x, 21), s = I.sma(x, 200); let b: { L: number; at: number; d: 1 | -1 } | null = null, uh = -1, ul = -1; for (let i = 201; i < k.n; i++) { if (b && i - b.at > 30) b = null;
      if (b && i > b.at + 1) { if (b.d > 0 ? x.c[i] < b.L - 0.5 * a[i] : x.c[i] > b.L + 0.5 * a[i]) b = null; else if (Math.abs(e[i] - b.L) < 1.2 * a[i] && (b.d > 0 ? x.l[i] <= b.L + 0.2 * a[i] && x.c[i] > b.L && x.c[i] > x.o[i] && x.c[i] > s[i] : x.h[i] >= b.L - 0.2 * a[i] && x.c[i] < b.L && x.c[i] < x.o[i] && x.c[i] < s[i])) { k.putR(i, b.d, b.d > 0 ? Math.min(x.l[i], b.L) - 0.5 * a[i] : Math.max(x.h[i], b.L) + 0.5 * a[i], 2); b = null; } }
      if (S.phi[i] >= 0 && S.phi[i] !== uh && x.c[i] > S.ph[i]) { uh = S.phi[i]; b = { L: S.ph[i], at: i, d: 1 }; } else if (S.pli[i] >= 0 && S.pli[i] !== ul && x.c[i] < S.pl[i]) { ul = S.pli[i]; b = { L: S.pl[i], at: i, d: -1 }; } } } },
  { n: 21, tf: "4h", group: "big", warmup: 60, sides: both, family: "trend", // Alistair Crooks: the first pullback to the 21 average, stop half the way to the old high
    scan: k => { const { x, a } = k, e = I.ema(x, 21), s = I.ema(x, 50); for (let i = 55; i < k.n; i++) { let far = true; for (let j = i - 8; j < i; j++) if (e[i] > s[i] ? x.l[j] <= e[j] : x.h[j] >= e[j]) { far = false; break; } if (!far) continue;
      if (e[i] > s[i] && e[i] > e[i - 5] && x.l[i] <= e[i] && x.c[i] > e[i] - 0.5 * a[i]) { const T = hi(x, i - 30, i - 1); k.put(i, 1, x.c[i] - 0.5 * (T - x.c[i]), T, 1, 1.2); } else if (e[i] < s[i] && e[i] < e[i - 5] && x.h[i] >= e[i] && x.c[i] < e[i] + 0.5 * a[i]) { const T = lo(x, i - 30, i - 1); k.put(i, -1, x.c[i] + 0.5 * (x.c[i] - T), T, 1, 1.2); } } } },
  { n: 20, tf: "1h", group: "hourly", warmup: 60, sides: both, family: "trend", // Jared Tendler: a plain trend rule with hard brakes: a pause after a loss, home after two
    scan: k => { const { x, a, C } = k, f = I.ema(x, 20), s = I.ema(x, 50); let day = -1, bad = 0, wait = -1, t: { d: 1 | -1; st: number; tg: number } | null = null; for (let i = 55; i < k.n; i++) { if (C.di[i] !== day) { day = C.di[i]; bad = 0; }
      if (t) { if (t.d > 0 ? x.l[i] <= t.st : x.h[i] >= t.st) { bad++; wait = i + 4; t = null; } else if (t.d > 0 ? x.h[i] >= t.tg : x.l[i] <= t.tg) t = null; continue; } if (bad >= 2 || i <= wait || !weekday(C, i)) continue; const c = x.c[i], r = 2 * a[i];
      if (f[i] > s[i] && x.l[i] <= f[i] && c > f[i] && c > x.o[i]) { if (k.putR(i, 1, c - r, 1.5)) t = { d: 1, st: c - r, tg: c + 1.5 * r }; } else if (f[i] < s[i] && x.h[i] >= f[i] && c < f[i] && c < x.o[i]) { if (k.putR(i, -1, c + r, 1.5)) t = { d: -1, st: c + r, tg: c - 1.5 * r }; } } } },
  { n: 19, tf: "15m", group: "stocksDay", warmup: 100, sides: both, family: "trend", // Jay Awtani: gap and go through the high of the morning, while the day still has range left
    scan: k => daily(k, d => ({ Y: prevSession(k.x, k.C, d), L: null as Range | null, done: false }), (i, s, d) => { const { x, a, C } = k, m = at(C, i); if (i < 100 || s.done || !s.Y || !weekday(C, i) || m < 600 || m > 780) return; s.L ??= between(x, C, d, 240, 600, i); const L = s.L, D = C.days[d]; if (!L || D.r0 < 0) return; const o = x.o[D.r0], g = o / s.Y.c - 1, loud = x.v[i] > I.volAvg(x, 20)[i - 1], day = hi(x, i - 96, i) - lo(x, i - 96, i); if (!loud || Math.abs(x.c[i] - s.Y.c) > 1.2 * day) return;
      if (g >= 0.01 && x.c[i] > L.h) s.done = k.put(i, 1, lo(x, i - 3, i)) || true; else if (g <= -0.01 && x.c[i] < L.l) s.done = k.put(i, -1, hi(x, i - 3, i)) || true; }),
    out: (k, i, e, d) => past(k, i, e, 945) || (i > e && d * (k.x.c[i] - k.x.o[i]) < -k.a[i] && k.x.v[i] > 1.5 * I.volAvg(k.x, 20)[i - 1]) },
  { n: 18, tf: "1h", group: "stocksDay", warmup: 60, sides: both, family: "trend", // Usman Ashraff: break of a level, each new swing becomes the stop
    scan: k => { const { x, a } = k, S = swings(x, 5); let uh = -1, ul = -1; for (let i = 20; i < k.n; i++) { if (S.phi[i] >= 0 && S.phi[i] !== uh && x.c[i] > S.ph[i]) { uh = S.phi[i]; k.put(i, 1, S.ph[i] - a[i]); } else if (S.pli[i] >= 0 && S.pli[i] !== ul && x.c[i] < S.pl[i]) { ul = S.pli[i]; k.put(i, -1, S.pl[i] + a[i]); } } },
    out: (k, i, e, d) => { const S = swings(k.x, 5); return d > 0 ? S.pli[i] >= e - 1 && k.x.c[i] < S.pl[i] : S.phi[i] >= e - 1 && k.x.c[i] > S.ph[i]; } },
  { n: 17, tf: "15m", group: "day", warmup: 60, sides: both, family: "mean-reversion", // Carmine Rosato: the early-morning low is broken on volume and taken back
    scan: k => daily(k, () => ({ P: null as Range | null, lo: Infinity, hi: -Infinity, v: 0, l: false, s: false }), (i, s, d) => { const { x, a, C } = k, m = at(C, i); if (i < 25 || !weekday(C, i) || m < 570 || m > 720) return; s.P ??= between(x, C, d, 240, 570, i); const P = s.P; if (!P) return; s.lo = Math.min(s.lo, x.l[i]); s.hi = Math.max(s.hi, x.h[i]); s.v = Math.max(s.v, x.v[i] / (I.volAvg(x, 20)[i - 1] || 1)); if (s.v < 1.3) return;
      if (!s.l && s.lo < P.l && x.c[i] > P.l) { s.l = true; k.putR(i, 1, s.lo - 0.1 * a[i], 2); } else if (!s.s && s.hi > P.h && x.c[i] < P.h) { s.s = true; k.putR(i, -1, s.hi + 0.1 * a[i], 2); } }),
    out: (k, i, e) => past(k, i, e, 945) },
  { n: 16, tf: "15m", group: "sessions", warmup: 120, sides: both, family: "trend", // Fabio Valentini: New York follows an impulse out of balance; London fades a failed breakout
    scan: k => daily(k, d => ({ V: prevValue(k.x, k.C, d), N: null as Range | null, l: false, s: false, ny: 0 }), (i, s, d) => { const { x, a, C } = k, m = at(C, i), D = C.days[d]; if (i < 30 || !weekday(C, i)) return; const c = x.c[i];
      if (m >= 135 && m < 330) { s.N ??= between(x, C, d, -240, 120, i); const N = s.N; if (!N) return; const mid = (N.h + N.l) / 2; if (!s.l && lo(x, i - 1, i) < N.l && c > N.l) { s.l = true; k.put(i, 1, lo(x, i - 1, i) - 0.1 * a[i], mid, 2, 1); } else if (!s.s && hi(x, i - 1, i) > N.h && c < N.h) { s.s = true; k.put(i, -1, hi(x, i - 1, i) + 0.1 * a[i], mid, 2, 1); } return; }
      if (!s.V || m < 600 || m > 840 || D.r0 < 0 || s.ny >= 2 || x.v[i] < I.volAvg(x, 20)[i - 1] * 0.8) return; let t = D.r0, b = D.r0; for (let j = D.r0; j <= i; j++) { if (x.h[j] > x.h[t]) t = j; if (x.l[j] < x.l[b]) b = j; } const size = x.h[t] - x.l[b]; if (size < 2.5 * a[i]) return;
      if (b < t && t < i && x.h[t] > s.V.vah) { const p = lo(x, t, i), q = (x.h[t] - p) / size; if (q >= 0.35 && q <= 0.66 && c > x.o[i] && c > x.c[i - 1]) { if (k.putR(i, 1, p - 0.2 * a[i], 3)) s.ny++; } } else if (t < b && b < i && x.l[b] < s.V.val) { const p = hi(x, b, i), q = (p - x.l[b]) / size; if (q >= 0.35 && q <= 0.66 && c < x.o[i] && c < x.c[i - 1]) { if (k.putR(i, -1, p + 0.2 * a[i], 3)) s.ny++; } } }),
    out: (k, i, e) => past(k, i, e, at(k.C, e) < 345 ? 570 : 945) },
  { n: 15, tf: "1h", group: "hourly", warmup: 250, sides: both, family: "mean-reversion", // Trader Mayne: buy the cheap half of the ten-day range once a low was swept and structure turned
    scan: k => { const { x, a } = k, S = swings(x, 3); let h: Hunt | null = null; for (let i = 241; i < k.n; i++) { if (h && i - h.at > 12) h = null; if (h) h.ext = h.dir > 0 ? Math.min(h.ext, x.l[i]) : Math.max(h.ext, x.h[i]);
      if (h && (h.dir > 0 ? x.c[i] > S.ph[i] : x.c[i] < S.pl[i])) { const H = hi(x, i - 240, i), L = lo(x, i - 240, i); k.put(i, h.dir, h.ext - h.dir * 0.1 * a[i], h.dir > 0 ? H : L, 1, 2); h = null; continue; }
      const dn = S.pli[i] >= 0 && x.l[i] < S.pl[i], up = S.phi[i] >= 0 && x.h[i] > S.ph[i]; if (!dn && !up) continue; let t = i - 240, b = i - 240; for (let j = i - 240; j <= i; j++) { if (x.h[j] >= x.h[t]) t = j; if (x.l[j] <= x.l[b]) b = j; } const mid = (x.h[t] + x.l[b]) / 2; if (dn && b < t && x.c[i] < mid) h = { dir: 1, ext: x.l[i], at: i }; else if (up && t < b && x.c[i] > mid) h = { dir: -1, ext: x.h[i], at: i }; } } },
  { n: 14, tf: "15m", group: "sessions", warmup: 120, sides: both, family: "mean-reversion", // Omor: yesterday's high is taken, price drops hard, sell the 62-79% return in New York
    scan: k => daily(k, d => ({ Y: dayBefore(k, d), up: false, dn: false }), (i, s, d) => { const { x, a, C } = k, m = at(C, i), D = C.days[d]; if (!s.Y || i < 30 || !weekday(C, i) || m < 420 || m > 660) return; let t = D.i0, b = D.i0; for (let j = D.i0; j <= i; j++) { if (x.h[j] >= x.h[t]) t = j; if (x.l[j] <= x.l[b]) b = j; }
      if (!s.dn && x.h[t] > s.Y.h) { let q = t; for (let j = t; j <= i; j++) if (x.l[j] < x.l[q]) q = j; const g = x.h[t] - x.l[q]; if (q > t && q < i && g >= 2.5 * a[i] && hi(x, q + 1, i) >= x.l[q] + 0.62 * g && x.c[i] < x.l[q] + 0.79 * g && x.c[i] < x.o[i]) { s.dn = true; k.put(i, -1, x.h[t] + 0.1 * a[i], x.l[q], 1, 1.2); } }
      if (!s.up && x.l[b] < s.Y.l) { let q = b; for (let j = b; j <= i; j++) if (x.h[j] > x.h[q]) q = j; const g = x.h[q] - x.l[b]; if (q > b && q < i && g >= 2.5 * a[i] && lo(x, q + 1, i) <= x.h[q] - 0.62 * g && x.c[i] > x.h[q] - 0.79 * g && x.c[i] > x.o[i]) { s.up = true; k.put(i, 1, x.l[b] - 0.1 * a[i], x.h[q], 1, 1.2); } } }),
    out: (k, i, e) => past(k, i, e, 945) },
  { n: 13, tf: "15m", group: "stocksDay", warmup: 200, sides: shorts, family: "mean-reversion", // Alex Temiz: first red day on the day's own chart
    scan: k => { const { x, a, C } = k; const closes: number[] = []; let seen = -1; daily(k, d => { const p = C.prev[d]; if (p >= 0 && p !== seen) { seen = p; closes.push(x.c[C.days[p].r1]); } return { done: false }; }, (i, s, d) => { const m = at(C, i), D = C.days[d], q = closes.length; if (s.done || q < 5 || !weekday(C, i) || m < 585 || m > 840 || D.r0 < 0) return; const [c4, c3, c2, c1] = closes.slice(-4); if (!(c1 > c2 && c2 > c3 && c3 > c4 && c1 / c4 >= 1.06)) return;
      if (x.c[i] < c1 && x.c[i] < lo(x, D.r0, i - 1)) { s.done = true; k.putR(i, -1, hi(x, D.r0, i) + 0.1 * a[i], 3); } }); },
    out: (k, i, e) => past(k, i, e, 945) },
  { n: 12, tf: "1d", group: "swing", warmup: 60, sides: longs, family: "trend", // Ariel Hernandez: price takes back the close of a huge-volume day
    scan: k => { const { x, a } = k, V = I.volAvg(x, 50); let j = -1, dip = false; for (let i = 52; i < k.n; i++) { if (j >= 0 && i - j > 20) j = -1; if (j >= 0) { if (dip && x.c[i] > x.c[j] && x.c[i] > x.o[i]) { k.put(i, 1, x.l[i] - 0.1 * a[i]); j = -1; } else if (x.c[i] < x.c[j]) dip = true; } if (x.v[i] >= 2.5 * V[i - 1] && x.c[i] / x.c[i - 1] >= 1.04) { j = i; dip = false; } } },
    out: (k, i, e) => i - e >= 1 && k.x.c[i] < I.sma(k.x, 10)[i] },
  { n: 11, tf: "15m", group: "sessions", warmup: 60, sides: both, family: "mean-reversion", // Marco Trades, liquidity trap: an old high is taken and rejected at the New York open; aim at the low on the other side
    scan: k => { const S = swings(k.x, 3); daily(k, () => ({ t: 0 }), (i, s) => { const { x, a, C } = k, m = at(C, i); if (s.t >= 2 || !weekday(C, i) || m < 570 || m > 690) return; if (S.phi[i] >= 0 && x.h[i] > S.ph[i] && x.c[i] < S.ph[i]) { if (k.put(i, -1, x.h[i] + 0.1 * a[i], Math.min(S.pl[i], S.pl2[i]), 1, 2)) s.t++; } else if (S.pli[i] >= 0 && x.l[i] < S.pl[i] && x.c[i] > S.pl[i]) { if (k.put(i, 1, x.l[i] - 0.1 * a[i], Math.max(S.ph[i], S.ph2[i]), 1, 2)) s.t++; } }); },
    out: (k, i, e) => past(k, i, e, 945) },
  { n: 10, tf: "30m", group: "sessions", warmup: 210, sides: both, family: "trend", // TG Capital: averages fanned out, a strong gap candle, a small candle that holds it, then ride
    scan: k => { const { x, a, C } = k, e = [5, 9, 13, 21].map(p => I.ema(x, p)), s = I.ema(x, 200); for (let i = 203; i < k.n; i++) { const m = at(C, i); if (!weekday(C, i) || m < 120 || m > 720) continue; const g = gapAt(x, i - 1); if (!g || body(x, i - 2) < 0.8 * a[i] || rng(x, i) > 0.8 * rng(x, i - 2)) continue; const mid = (g[0] + g[1]) / 2;
      if (g[2] > 0 && e[0][i] > e[1][i] && e[1][i] > e[2][i] && e[2][i] > e[3][i] && x.c[i] > s[i] && x.l[i] >= mid - 0.1 * a[i] && x.c[i] <= x.h[i - 1]) k.put(i, 1, x.l[i] - 0.1 * a[i]); else if (g[2] < 0 && e[0][i] < e[1][i] && e[1][i] < e[2][i] && e[2][i] < e[3][i] && x.c[i] < s[i] && x.h[i] <= mid + 0.1 * a[i] && x.c[i] >= x.l[i - 1]) k.put(i, -1, x.h[i] + 0.1 * a[i]); } },
    out: (k, i, _e, d) => d * (I.ema(k.x, 5)[i] - I.ema(k.x, 21)[i]) < 0 },
  { n: 9, tf: "15m", group: "day", warmup: 120, sides: both, family: "mean-reversion", // Tanja Trades: London's or yesterday's low is taken, structure turns, buy the gap after 9:30
    scan: k => { const S = swings(k.x, 2); daily(k, d => ({ Y: prevSession(k.x, k.C, d), Q: null as Range | null, h: null as (Hunt & { ok: boolean }) | null, t: 0 }), (i, s, d) => { const { x, a, C } = k, m = at(C, i); if (!weekday(C, i) || m < 300 || m > 780 || s.t >= 2) return; s.Q ??= between(x, C, d, 120, 300, i); const lows = [s.Q?.l, s.Y?.l].filter((q): q is number => !!q), highs = [s.Q?.h, s.Y?.h].filter((q): q is number => !!q);
      if (s.h && s.h.ok && m >= 570 && m < 720 && wentInto(x, i, s.h)) { const D = C.days[d], h = s.h; if (k.put(i, h.dir, h.ext - h.dir * 0.1 * a[i], h.dir > 0 ? hi(x, D.i0, i) : lo(x, D.i0, i), 1, 1.5)) s.t++; s.h = null; return; }
      if (lows.some(q => x.l[i] < q && x.l[i - 1] >= q)) s.h = { dir: 1, ext: x.l[i], at: i, ok: false }; else if (highs.some(q => x.h[i] > q && x.h[i - 1] <= q)) s.h = { dir: -1, ext: x.h[i], at: i, ok: false };
      if (s.h) { s.h.ext = s.h.dir > 0 ? Math.min(s.h.ext, x.l[i]) : Math.max(s.h.ext, x.h[i]); if (s.h.dir > 0 ? x.c[i] > S.ph[i] : x.c[i] < S.pl[i]) s.h.ok = true; const g = gapAt(x, i); if (g && g[2] === s.h.dir) { s.h.gap = [g[0], g[1]]; s.h.at = i; } } }); },
    out: (k, i, e) => past(k, i, e, 945) },
  { n: 8, tf: "4h", group: "big", warmup: 60, sides: both, family: "trend", // Tori Trades: the break of a trend line, entered close to the line only
    scan: k => { const { x, a } = k, S = swings(x, 3); let uh = -1, ul = -1; for (let i = 30; i < k.n; i++) {
      if (S.phi2[i] >= 0 && S.phi[i] !== uh && S.ph[i] < S.ph2[i] && S.phi[i] - S.phi2[i] >= 8 && i - S.phi2[i] >= 24) { const L = line(S.ph2[i], S.phi2[i], S.ph[i], S.phi[i], i), P = line(S.ph2[i], S.phi2[i], S.ph[i], S.phi[i], i - 1); if (x.c[i] > L && x.c[i - 1] <= P) { uh = S.phi[i]; if (x.c[i] - L <= a[i]) { k.put(i, 1, L - a[i]); continue; } } }
      if (S.pli2[i] >= 0 && S.pli[i] !== ul && S.pl[i] > S.pl2[i] && S.pli[i] - S.pli2[i] >= 8 && i - S.pli2[i] >= 24) { const L = line(S.pl2[i], S.pli2[i], S.pl[i], S.pli[i], i), P = line(S.pl2[i], S.pli2[i], S.pl[i], S.pli[i], i - 1); if (x.c[i] < L && x.c[i - 1] >= P) { ul = S.pli[i]; if (L - x.c[i] <= a[i]) k.put(i, -1, L + a[i]); } } } },
    out: (k, i, e, d) => { const S = swings(k.x, 3); return d > 0 ? S.pli[i] > e && k.x.c[i] < S.pl[i] : S.phi[i] > e && k.x.c[i] > S.ph[i]; } },
  { n: 7, tf: "1d", group: "big", warmup: 260, sides: longs, family: "mean-reversion", // Brando: a big old high seen again from above, or an old gap filled in an uptrend
    scan: k => { const { x, a } = k, s = I.sma(x, 200); let last = -99; for (let i = 255; i < k.n; i++) { if (i - last < 10) continue; const L = hi(x, Math.max(0, i - 750), i - 120), peak = hi(x, i - 120, i - 1);
      if (peak > L * 1.05 && x.c[i] < peak * 0.9 && x.l[i] <= L * 1.01 && x.c[i] >= L * 0.995) { if (k.putR(i, 1, x.c[i] - 2 * a[i], 3, 1)) last = i; continue; }
      if (x.c[i] > s[i]) for (let j = i - 2; j > i - 60; j--) { if (!(x.l[j] > x.h[j - 1] * 1.005)) continue; const g = x.h[j - 1]; if (x.l[i] <= g && lo(x, j, i - 1) > g && x.c[i] > g * 0.99) { if (k.putR(i, 1, x.c[i] - 1.5 * a[i], 2, 2)) last = i; break; } } } },
    out: (_k, i, e) => i - e >= 12 },
  { n: 6, tf: "15m", group: "opening", warmup: 60, sides: both, family: "trend", // Vincent Desiano: yesterday's high breaks, comes back, holds
    scan: k => daily(k, d => ({ Y: prevSession(k.x, k.C, d), u: -1, d: -1, lu: false, ld: false }), (i, s) => { const { x, a, C } = k, m = at(C, i), Y = s.Y; if (!Y || !weekday(C, i) || m < 570 || m > 870) return; const c = x.c[i];
      if (s.u >= 0 && !s.lu && i - s.u >= 1 && x.l[i] <= Y.h + 0.15 * a[i]) { s.lu = true; if (c > Y.h) { const st = Y.h - 0.5 * a[i]; if (!k.put(i, 1, st, hi(x, s.u, i), 1, 1)) k.putR(i, 1, st, 2); } } else if (s.u < 0 && c > Y.h && x.c[i - 1] <= Y.h) s.u = i;
      if (s.d >= 0 && !s.ld && i - s.d >= 1 && x.h[i] >= Y.l - 0.15 * a[i]) { s.ld = true; if (c < Y.l) { const st = Y.l + 0.5 * a[i]; if (!k.put(i, -1, st, lo(x, s.d, i), 1, 1)) k.putR(i, -1, st, 2); } } else if (s.d < 0 && c < Y.l && x.c[i - 1] >= Y.l) s.d = i; }),
    out: (k, i, e) => past(k, i, e, 945) },
  { n: 5, tf: "15m", group: "opening", warmup: 60, sides: shorts, family: "mean-reversion", // Umar Ashraf: morning top: a gap down pops without follow-through
    scan: k => daily(k, d => ({ Y: prevSession(k.x, k.C, d), done: false }), (i, s, d) => { const { x, a, C } = k, m = at(C, i), D = C.days[d]; if (s.done || !s.Y || !weekday(C, i) || m < 585 || m > 645 || D.r0 < 0 || D.r0 > i) return; const o = x.o[D.r0]; if (o > s.Y.c * 0.997) return; const H = hi(x, D.r0, i); if (H >= s.Y.c || H < o + 0.3 * a[i]) return;
      if (x.c[i] < x.l[i - 1] && x.c[i] < x.o[i]) { s.done = true; const st = H + 0.1 * a[i]; if (!k.put(i, -1, st, lo(x, D.r0, i), 1, 1)) k.putR(i, -1, st, 2); } }),
    out: (k, i, e) => past(k, i, e, 945) },
  { n: 4, tf: "15m", group: "sessions", warmup: 210, sides: both, family: "trend", // Carmine Rosato: yesterday's thin zone, first return, with the trend
    scan: k => { const { x, a, C } = k, f = I.ema(x, 50), s = I.ema(x, 200); let zones: { b: number; t: number; d: 1 | -1; at: number; day: number }[] = []; for (let i = 205; i < k.n; i++) { const g = gapAt(x, i), day = C.di[i], m = at(C, i);
      for (const z of [...zones]) { if (day - z.day > 3) { zones = zones.filter(q => q !== z); continue; } if (z.d > 0 ? x.l[i] > z.t : x.h[i] < z.b) continue; zones = zones.filter(q => q !== z); if (z.day === day || !weekday(C, i) || m < 120 || m > 930) continue;
        if (z.d > 0 && x.c[i] > z.b && f[i] > s[i]) k.put(i, 1, z.b - 0.5 * a[i], hi(x, z.at, i), 1, 1.5); else if (z.d < 0 && x.c[i] < z.t && f[i] < s[i]) k.put(i, -1, z.t + 0.5 * a[i], lo(x, z.at, i), 1, 1.5); }
      if (g && g[1] - g[0] >= 0.5 * a[i]) zones.push({ b: g[0], t: g[1], d: g[2], at: i, day }); } } },
  { n: 3, tf: "1h", group: "hourly", warmup: 205, sides: both, family: "trend", // Rajan Dhall: a sideways area breaks with the trend; buy its first retest, 2:1
    scan: k => { const { x, a } = k, s = I.sma(x, 200); let z: { t: number; b: number; d: 1 | -1; at: number } | null = null; for (let i = 201; i < k.n; i++) { if (z && i - z.at > 12) z = null;
      if (z && i > z.at) { const mid = (z.t + z.b) / 2; if (z.d > 0 ? x.c[i] < mid : x.c[i] > mid) z = null; else if (z.d > 0 ? x.l[i] <= z.t + 0.2 * a[i] && x.c[i] > z.t : x.h[i] >= z.b - 0.2 * a[i] && x.c[i] < z.b) { k.putR(i, z.d, mid - z.d * 0.1 * a[i], 2); z = null; } }
      const t = hi(x, i - 14, i - 1), b = lo(x, i - 14, i - 1); if (t - b <= 3.5 * a[i - 1]) { if (x.c[i] > t && x.c[i] > s[i]) z = { t, b, d: 1, at: i }; else if (x.c[i] < b && x.c[i] < s[i]) z = { t, b, d: -1, at: i }; } } } },
  { n: 2, tf: "15m", group: "day", warmup: 60, sides: both, family: "mean-reversion", // JadeCap: New York takes the side of Asia that London left alone, turns, and runs to the other side
    scan: k => { const S = swings(k.x, 2); daily(k, () => ({ A: null as Range | null, L: null as Range | null, dn: NaN, up: NaN, done: false }), (i, s, d) => { const { x, a, C } = k, m = at(C, i); if (s.done || !weekday(C, i) || m < 510 || m > 690) return; s.A ??= between(x, C, d, -240, 0, i); s.L ??= between(x, C, d, 120, 300, i); const A = s.A, L = s.L; if (!A || !L) return;
      if (L.l > A.l && x.l[i] < A.l) s.dn = Math.min(s.dn || Infinity, x.l[i]); if (L.h < A.h && x.h[i] > A.h) s.up = Math.max(s.up || -Infinity, x.h[i]); if (s.dn > 0 && x.l[i] < s.dn) s.dn = x.l[i]; if (s.up > 0 && x.h[i] > s.up) s.up = x.h[i];
      if (s.dn > 0 && x.c[i] > S.ph[i] && x.c[i] > A.l) { s.done = true; k.put(i, 1, s.dn - 0.1 * a[i], A.h, 1, 1.2); } else if (s.up > 0 && x.c[i] < S.pl[i] && x.c[i] < A.h) { s.done = true; k.put(i, -1, s.up + 0.1 * a[i], A.l, 1, 1.2); } }); },
    out: (k, i, e) => past(k, i, e, 780) },
  { n: 1, tf: "15m", group: "day", warmup: 60, sides: both, family: "mean-reversion", // Trader Kane: at 10:00 the last hour's high is swept; back under the 10:00 open, short to the middle of the hour
    scan: k => daily(k, () => ({ R: null as Range | null, o: NaN, hi: -Infinity, lo: Infinity, done: false }), (i, s, d) => { const { x, a, C } = k, m = at(C, i); if (s.done || !weekday(C, i) || m < 600 || m > 690) return; if (m === 600) s.o = x.o[i]; s.R ??= between(x, C, d, 540, 600, i); const R = s.R; if (!R || !(s.o > 0)) return; s.hi = Math.max(s.hi, x.h[i]); s.lo = Math.min(s.lo, x.l[i]); const mid = (R.h + R.l) / 2, c = x.c[i];
      if (s.hi > R.h && c < s.o) { s.done = true; const st = s.hi + 0.1 * a[i]; if (!k.put(i, -1, st, mid, 1, 0.8)) k.put(i, -1, st, R.l, 1, 0.8); } else if (s.lo < R.l && c > s.o) { s.done = true; const st = s.lo - 0.1 * a[i]; if (!k.put(i, 1, st, mid, 1, 0.8)) k.put(i, 1, st, R.h, 1, 0.8); } }),
    out: (k, i, e) => past(k, i, e, 720) },
];
export const ruleOf = (n: number) => RULES.find(r => r.n === n);

/** Run a rule once over a chart; the result is kept with the chart (one scan for both sides, the entry and the exit). */
export function kitFor(x: Ctx, r: Rule): Kit {
  return x.memo("fan" + r.n, () => {
    const n = x.n, a = I.atr(x, 14), S: Sig = { dir: new Int8Array(n), stop: new Float64Array(n).fill(NaN), tgt: new Float64Array(n).fill(NaN), kind: new Uint8Array(n) };
    const k: Kit = { x, C: cal(x), a, n, S, put(i, dir, stop, tgt, kind = 1, minR = 0.7) {
      if (S.dir[i] || i < r.warmup || !(a[i] > 0) || !Number.isFinite(stop)) return false; const c = x.c[i]; let risk = dir * (c - stop); if (!(risk > 0)) return false; if (risk < 0.5 * a[i]) { risk = 0.5 * a[i]; stop = c - dir * risk; }
      if (tgt !== undefined && !(dir * (tgt - c) >= minR * risk)) return false; S.dir[i] = dir; S.stop[i] = stop; if (tgt !== undefined) S.tgt[i] = tgt; S.kind[i] = kind; return true; },
      putR(i, dir, stop, q, kind = 1) { const risk = Math.max(dir * (x.c[i] - stop), 0.5 * a[i]); return dir * (x.c[i] - stop) > 0 && k.put(i, dir, stop, x.c[i] + dir * q * risk, kind, 0); } };
    r.scan(k); return k;
  });
}
export const fanId = (n: number, side: "long" | "short") => `cf${String(n).padStart(2, "0")}_${side}`;
/** The player's rule as an ordinary one-sided strategy. */
export function fanStrategy(r: Rule, side: "long" | "short", name = `Video ${r.n}`, plain = ""): Strategy {
  const d = side === "short" ? -1 : 1;
  return { id: fanId(r.n, side), name, family: r.family, side, plain, indicators: [], stopAtr: 2, params: {}, warmup: r.warmup,
    entry: (x, i) => kitFor(x, r).S.dir[i] === d, stopPrice: (x, i) => kitFor(x, r).S.stop[i], targetPrice: (x, i) => { const t = kitFor(x, r).S.tgt[i]; return Number.isFinite(t) ? t : undefined; },
    exit: (x, i, held) => !!r.out && r.out(kitFor(x, r), i, i - held + 1, d) };
}
