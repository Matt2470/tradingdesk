// The evil twins (owner, 2026-11-26): each participant faces a copy of a ready-made bot from Pionex, the exchange known for
// its free bots, with the same money and the same rules, so we can see whether our bots beat the "off the shelf" ideas.
//   Nico     -> neutral futures grid: no position at the start, sells above and buys below on a ladder of 20 lines
//               spread over the last 14 days' range; the ladder moves when the price leaves it (Pionex "Trailing Move").
//   Lucas    -> short futures grid (Pionex's reverse grid on futures): short at the start, shorts more as the price rises
//               and buys back as it falls.
//   Catalina -> trailing buy / trailing sell: buys after a 2% bounce from a low, or sells short after a 2% fall from a
//               high, then closes after a 3% move back from the best price.
//   Valeria  -> martingale (DCA) short: a first short, then up to 5 more, each 1.5 times bigger, every 2% higher; closes
//               everything 1.5% below the average price and starts again.
// Same rules as the participants: a 250 USD grant, at most 3x, a badge at twice the grant (everything closes, back to
// 250), the stop line at half the grant (counted as "would have been stopped", then a fresh 250 so the comparison goes
// on), the weekend pause, hourly funding and the same Lighter costs. Replayed from the participant's hire on hourly
// bars, so the result is the same on the PC and on GitHub. Paper only: an evil twin never sends an order.
import type { Bar } from "../core/strategies";
import { track, accrue, decide, settle, payOut, countTrade, madridDay, type Accountant, type AccountantRules } from "./accountant";
import { ema as emaOf, adx as adxOf, sma as smaOf, atr as atrOf, hurst } from "../core/indicators";

export type EvilKind = "neutral-grid" | "short-grid" | "trailing" | "dca-short";
export const EVIL_NAMES: Record<EvilKind, string> = { "neutral-grid": "Neutral grid", "short-grid": "Short grid (reverse grid)", trailing: "Trailing buy / trailing sell", "dca-short": "Martingale (DCA) short" };
export const EVIL_PLAIN: Record<EvilKind, string> = {
  "neutral-grid": "A ladder of 20 orders over the last 14 days' range: it sells as the price rises and buys as it falls, starting with no position. Pionex's favourite for sideways markets.",
  "short-grid": "A ladder of 20 orders over the last 14 days' range, short from the start: it shorts more as the price rises and buys back as it falls. Pionex's reverse grid, on futures.",
  trailing: "Waits for a 2% bounce from a low to buy, or a 2% fall from a high to sell short, then closes after a 3% move back from the best price. Pionex's trailing buy and trailing sell.",
  "dca-short": "Sells short, then adds 5 bigger shorts (1.5 times each) every 2% higher, and closes everything 1.5% under the average price. Pionex's martingale bot, short.",
};
/** A guest's engine (owner, 2026-12-30: "analyse this video ... create a bot with the name of its creator or channel, we will
 *  try it in our system"): the moving-average cross with an averaging basket shown by Ignacio Ayago ("Ignacio Ayago |
 *  Trading con Bots", video wd-idGANtIM, 28 Dec 2026). Every number is the one on his screen, except the distances: his 30
 *  pips on EURUSD were 2.4 times its average hourly range (ATR 14, Aug 2020 to Mar 2022), so here a step is 2.4 ATR of the
 *  market played, and the first order is sized so that one step is worth the basket's 0.3% target, as his 0.1 lot was. */
export type EngineKind = EvilKind | "cross-basket";
export const BASKET = { fast: 9, slow: 21, hurstBars: 200, trendHurst: 0.55, atr: 14, stepAtr: 2.4, widenPer1Pct: 0.1, scale: 1.5, orders: 5, target: 0.003, stop: 0.2 } as const;
export const ENGINE_NAMES: Record<EngineKind, string> = { ...EVIL_NAMES, "cross-basket": "Average cross with an averaging basket" };
export const ENGINE_PLAIN: Record<EngineKind, string> = { ...EVIL_PLAIN,
  "cross-basket": "On hourly charts it buys when the 9-bar average crosses above the 21-bar average and sells short when it crosses below, only while the market is trending (Hurst exponent over 200 bars above 0.55). If the price goes against it, it adds up to 4 more orders, each 1.5 times bigger, further apart the more it is losing. It closes everything together at +0.3% of the account, or at -20%." };
/** Which evil twin each seat faces. */
export const EVIL_FOR: Record<string, EvilKind> = { "stocks-bull": "neutral-grid", "stocks-bear": "short-grid", "crypto-bull": "trailing", "crypto-bear": "dca-short" };

export interface EvilSpec { kind: EngineKind; sym: string; since: string; recruit: number; /** 1 for the first twin; a new twin is made when one is hired. */ gen?: number }
const ROMAN = ["", "", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];
/** The twin's own name: "Evil Catalina", then "Evil Catalina II" after the first one was hired, and so on. */
export const evilName = (participant: string, gen = 1) => `Evil ${participant}${gen > 1 ? ` ${ROMAN[gen] ?? gen}` : ""}`;
/** The key of the owner's "Hire" order for this twin (the first twin keeps the old key). */
export const hireKey = (seat: string, e: EvilSpec) => `hire-evil-${seat}-${e.recruit}${(e.gen ?? 1) > 1 ? `-g${e.gen}` : ""}`;
export interface EvilOpts {
  grant: number; leverage: number; costBps: number;
  /** Funding per hour (positive: longs pay) at a bar's end. */ fundingPerHour?: (endMs: number) => number;
  /** True when the bar ending then is in the weekend pause. */ paused?: (endMs: number) => boolean;
  /** A hired evil twin (owner, 2026-11-26: "so I can hire them"): the real accountant runs its books, as for a participant
   *  (badge locks the profit in the award, the award refills at the stop line or the bot is fired, weekly strikes). */
  accountant?: { a: Accountant; rules: AccountantRules };
  /** Angel improvements (owner, 2026-11-27: the angels "copy and get better the techniques of the evils"): trade only with
   *  the trend (hourly EMA 50), pause a neutral grid in a strong trend (ADX 14 above adxMax), a stop for the martingale. */
  trendFilter?: boolean; adxMax?: number; dcaStop?: number;
  /** Called at the start of each bar: new settings from then on (the angel's weekly lesson), or null. */
  tune?: (i: number) => (Partial<EvilParams> & { lesson?: string }) | null;
  /** The owner's orders, applied at the first bar from their time (owner, 2026-11-30): close the position, send the profit
   *  above the grant to the accountant, or fire. Kept with the hire so every replay applies them the same way. */
  actions?: { at: string; kind: "close" | "payout" | "fire" }[];
  /** The prices inside an hourly bar in their real order (from faster candles), or null when only the hour is known (audit,
   *  2026-12-24). Without it the path is guessed: see `pathOf`. */
  inside?: (d: string) => number[] | null;
  /** From this hour on (ISO, UTC) fills are honest: the real order of prices inside the hour when `inside` knows it, the
   *  order that hurts the bot when it does not, and after a gap the open price instead of the missed trigger. Before it
   *  the hour is replayed as it was booked at the time (the ledger is append-only). Undefined: honest from the start. */
  honestFrom?: string;
  /** The day-end rule (default on). The competition turned it off for everyone on 2026-12-01; honest hours follow that. */ dayEnd?: boolean;
  /** Cost per side for one hour (bps), when it is kept hour by hour (a hired engine's tape); else costBps. */
  costAt?: (d: string) => number | undefined;
  /** The guest's basket: trade every cross, without the trend filter (the first version in the video). */ noFilter?: boolean;
  /** The guest's random twin: the same baskets, opened at random hours with this chance per bar, in a random direction. */ randomEntries?: { seed: string; rate: number };
  rangeBars?: number; grids?: number; rebound?: number; trail?: number; dcaStep?: number; dcaScale?: number; dcaOrders?: number; dcaTp?: number;
}
export type EvilParams = Pick<EvilOpts, "grids" | "rangeBars" | "rebound" | "trail" | "dcaStep" | "dcaTp" | "dcaOrders" | "trendFilter" | "adxMax" | "dcaStop">;
export interface EvilResult {
  kind: EngineKind; name: string; sym: string; since: string; bars: number; equity: number; resultPct: number; index: number;
  trades: number; wins: number; pnl: number; fundingPaid: number; badges: number; stops: number; worstDropPct: number;
  position: number; positionUsd: number; avgEntry: number; cash: number; /** Costs already paid on the open position (they enter its result when it closes). */ openFee?: number;
  /** The guest's open basket: when it opened, where it closes at a loss and at its target, where the next order goes, orders so far. */ basket?: { since: string; stop: number; target: number; next: number | null; orders: number } | null;
  /** Closed trades (hired twins keep them for their profile and the accountant's reports). */ closed: { symbol: string; side: "long" | "short"; entryDate: string; exitDate: string; entry: number; exit: number; qty: number; pnl: number; reason: string; /** In words: why it closed. */ explain?: string }[];
  /** A hired twin the accountant fired. */ fired: { at: string; reason: string } | null;
  /** Performance index at the end of each Madrid day (for duels). */ daily: Record<string, number>; curve: { d: string; equity: number }[]; notes: { d: string; msg: string }[]; plain: string;
}

/** Only the hour is known: the order that hurts a holder first (as the backtester does: the stop before the target), and for
 *  a bot with no position the order that makes a trailing entry chase the wrong way. */
const worstPath = (b: Bar, u: number): number[] => (u > 0 || (u === 0 && b.c < b.o) ? [b.o, b.l, b.h, b.c] : [b.o, b.h, b.l, b.c]);
/** The guess used until 24 Dec 2026: an up candle fell first and a down candle rose first. It flattered every engine that
 *  trades inside the hour (the Good on MON, 5 to 24 Dec at 1x: +144% guessed, -22% with the real 5-minute order). */
const pathOf = (b: Bar): number[] => (b.c >= b.o ? [b.o, b.l, b.h, b.c] : [b.o, b.h, b.l, b.c]);
/** A fixed "random" number between 0 and 1 for a text, so every replay draws the same one. */
const unit = (text: string) => { let h = 0x811c9dc5; for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); } h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const startMs = (d: string) => Date.parse((d.length === 13 ? d + ":00" : d.slice(0, 16)) + ":00Z");

/** Replay one evil twin over hourly bars. `bars` must include up to `rangeBars` bars before `spec.since` for the first ladder. */
export function runEvil(bars: Bar[], spec: EvilSpec, o: EvilOpts): EvilResult {
  let N = o.grids ?? 20, RB = o.rangeBars ?? 336, rb = o.rebound ?? 0.02, tr = o.trail ?? 0.03, step = o.dcaStep ?? 0.02, orders = o.dcaOrders ?? 5, tp = o.dcaTp ?? 0.015;
  let trend = !!o.trendFilter, adxMax = o.adxMax ?? 0, dcaStop = o.dcaStop ?? 0;
  const lev = Math.min(o.leverage, 3), scale = o.dcaScale ?? 1.5; let cost = o.costBps / 1e4; let honest = !o.honestFrom, gapOpen = false;
  const filters = !!(o.trendFilter || o.adxMax || o.tune);
  const E50 = filters ? emaOf(bars.map(b => b.c), 50) : [], ADX = filters ? adxOf(bars.map(b => b.h), bars.map(b => b.l), bars.map(b => b.c), 14) : [];
  const daily: Record<string, number> = {}; let allowLong = true, allowShort = true, idle = false;
  const t0 = startMs(spec.since); const first = bars.findIndex(b => startMs(b.d) >= t0);
  let cash = o.grant, u = 0, avg = 0, index = 100, prevEq = o.grant, peak = 100, worst = 0;
  let trades = 0, wins = 0, pnl = 0, funding = 0, badges = 0, stops = 0;
  const curve: { d: string; equity: number }[] = []; const notes: { d: string; msg: string }[] = [];
  const note = (d: string, msg: string) => { notes.push({ d, msg }); if (notes.length > 60) notes.shift(); };
  const eq = (p: number) => cash + u * p;
  // Open lots, newest last. A closing fill is matched against the newest lots first, so a grid's sell is matched with the
  // buy one line below it (one grid profit), and a martingale's take-profit closes all its lots as one trade.
  let lots: { n: number; x: number; fee: number; d: string }[] = []; let curD = spec.since; let why = "grid"; let explain = "";
  const closed: EvilResult["closed"] = []; const A = o.accountant;
  /** Move the position to `target` units at price x. Each fill that closes something counts as one trade. */
  const fill = (target: number, x: number) => {
    const du = target - u; if (Math.abs(du) < 1e-12 || !(x > 0)) return;
    const fee = Math.abs(du) * x * cost; cash -= du * x + fee;
    let left = Math.abs(du);
    if (u !== 0 && Math.sign(du) !== Math.sign(u)) {
      let p = 0; const closing = Math.min(left, Math.abs(u));
      const opened = (closing >= Math.abs(u) - 1e-12 ? lots[0]?.d : lots[lots.length - 1]?.d) ?? curD; // all of it: since the first lot; part: the newest lot it closes
      while (left > 1e-12 && lots.length) { const lot = lots[lots.length - 1]; const k = Math.min(lot.n, left); const share = k / lot.n;
        p += (x - lot.x) * k * Math.sign(u) - lot.fee * share; lot.fee -= lot.fee * share; lot.n -= k; left -= k; if (lot.n <= 1e-12) lots.pop(); }
      p -= fee * (closing / Math.abs(du)); trades++; pnl += p; if (p > 0) wins++;
      const f2 = (v: number) => v.toFixed(v < 10 ? 4 : 2); const wasLong = u > 0;
      const said = explain || (why === "grid" && (spec.kind === "neutral-grid" || spec.kind === "short-grid") ? `Grid: the price ${wasLong ? "rose" : "fell"} to the next line (${f2(x)}), so it ${wasLong ? "sold" : "bought back"} one step it had ${wasLong ? "bought" : "sold"} at ${f2(avg)}: one grid profit${p < 0 ? " (less than the costs this time)" : ""}.`
        : why === "weekend" ? "Weekend pause: everything is closed from Friday 22:00 to Monday 00:00 (Madrid)." : why === "filter" ? "Angel filter: the trend went against the bot, so it paused and closed." : `Closed (${why}).`);
      closed.push({ symbol: `${spec.sym}@1h`, side: u > 0 ? "long" : "short", entryDate: opened, exitDate: curD, entry: +avg.toFixed(6), exit: x, qty: closing, pnl: +p.toFixed(4), reason: why, explain: said });
      if (closed.length > 600) closed.shift();
      if (A) countTrade(A.a, curD, p, true, p);
    }
    if (left > 1e-12) lots.push({ n: left, x, fee: fee * (left / Math.abs(du)), d: curD });
    u = Math.abs(target) < 1e-12 ? 0 : target; if (u === 0) lots = [];
    avg = lots.length ? lots.reduce((t, l) => t + l.n * l.x, 0) / lots.reduce((t, l) => t + l.n, 0) : 0;
  };
  // ---- engine state ----
  let lines: number[] = [], q = 0, lev0 = 0, refLev = 0, built = false; // grids
  let lo = 0, hi = 0, best = 0; // trailing
  let dcaBase = 0, dcaFirst = 0, dcaNext = 0; // martingale: base notional, first entry price, safety orders placed
  // The guest's basket (kind "cross-basket"): it is open while there is a position, so a close from anywhere ends it.
  const B = BASKET, isBasket = spec.kind === "cross-basket"; const closes = isBasket ? bars.map(b => b.c) : [];
  const FAST = isBasket ? smaOf(closes, B.fast) : [], SLOW = isBasket ? smaOf(closes, B.slow) : [], ATR = isBasket ? atrOf(bars.map(b => b.h), bars.map(b => b.l), closes, B.atr) : [];
  let xStep = 0, xUsd = 0, xBal = 0, xLast = 0;
  /** The signal at the close of bar i: +1 the fast average crossed above, -1 below, 0 nothing (or not trending). */
  const cross = (i: number): number => {
    if (i < B.hurstBars) return 0; const ro = o.randomEntries;
    if (ro) return unit(`${ro.seed}|${bars[i].d}`) < ro.rate ? (unit(`${ro.seed}|side|${bars[i].d}`) < 0.5 ? 1 : -1) : 0;
    const s = FAST[i] > SLOW[i] && FAST[i - 1] <= SLOW[i - 1] ? 1 : FAST[i] < SLOW[i] && FAST[i - 1] >= SLOW[i - 1] ? -1 : 0;
    return s && (o.noFilter || hurst(closes, i, B.hurstBars) > B.trendHurst) ? s : 0; };
  /** The basket's result is `g` (after every cost) at this price. */
  const priceFor = (g: number) => { const s = Math.sign(u), n = Math.abs(u), fees = lots.reduce((t, l) => t + l.fee, 0); return (g + fees + s * n * avg) / (n * (s - cost)); };
  /** Only the hour is known: a basket is hurt when the price goes its way first, just short of the target, and then falls
   *  and adds (the other order would add low and then sell high in the same hour), unless the hour reaches both ends. */
  const basketPath = (b: Bar): number[] => { if (u === 0) return worstPath(b, 0); const both = u > 0 ? b.h >= priceFor(B.target * xBal) && b.l <= priceFor(-B.stop * xBal) : b.l <= priceFor(B.target * xBal) && b.h >= priceFor(-B.stop * xBal);
    return (u > 0) === both ? [b.o, b.l, b.h, b.c] : [b.o, b.h, b.l, b.c]; };
  /** Where the next order goes: a step from the last one, 10% wider for every 1% of the account it would be losing there. */
  const nextAdd = (): number | null => { if (lots.length >= B.orders) return null; const s = Math.sign(u), n = Math.abs(u); const w = B.widenPer1Pct * 100 * n / xBal;
    const d = xStep * (1 + w * s * (avg - xLast)) / Math.max(0.2, 1 - xStep * w); return xLast - s * Math.max(xStep, d); };
  // Classic grid: the line last traded has no order; a sell waits one line above and a buy one line below.
  const nearest = (p: number) => Math.max(0, Math.min(N, Math.round((p - lines[0]) / (lines[1] - lines[0]))));
  const target = (lv: number) => (spec.kind === "neutral-grid" ? q * (refLev - lv) : -q * lv);
  const build = (i: number, p: number, d: string) => {
    const win = bars.slice(Math.max(0, i - RB), i + 1); const top = Math.max(...win.map(b => b.h)), bot = Math.min(...win.map(b => b.l));
    const lo2 = Math.min(bot, p * 0.99), hi2 = Math.max(top, p * 1.01); const gap = (hi2 - lo2) / N;
    lines = Array.from({ length: N + 1 }, (_, k) => lo2 + gap * k); const e = eq(p);
    q = spec.kind === "neutral-grid" ? (e * lev / (N / 2)) / p : (e * lev / N) / p;
    lev0 = nearest(p); refLev = lev0; built = true; fill(target(lev0), p);
    note(d, `New ladder ${lo2.toFixed(2)} to ${hi2.toFixed(2)} (${N} lines, ${(gap / p * 100).toFixed(2)}% apart).`);
  };
  const startDca = (p: number) => { dcaBase = eq(p) * lev / Array.from({ length: orders + 1 }, (_, k) => scale ** k).reduce((t, x) => t + x, 0); dcaFirst = p; dcaNext = 1; fill(-dcaBase / p, p); };
  const reset = (d: string, p: number, why: "badge" | "stop") => {
    explain = why === "badge" ? `Badge: the account reached ${eq(p).toFixed(0)} USD, twice the grant; everything closed and it started again at ${o.grant}.` : `Stop line: the account fell to ${eq(p).toFixed(0)} USD, half the grant; everything closed (it would have been stopped).`; fill(0, p); explain = ""; built = false; lo = hi = best = p; dcaBase = 0;
    if (why === "badge") { badges++; note(d, `Badge: ${eq(p).toFixed(2)} USD, twice the grant. Back to ${o.grant}.`); }
    else { stops++; note(d, `Would have been stopped: ${eq(p).toFixed(2)} USD, under half the grant. A fresh ${o.grant} to keep comparing.`); }
    index *= eq(p) / prevEq; cash = o.grant; prevEq = o.grant;
  };
  /** One price on the bar's path. Returns false after a stop. */
  // A trailing order or a stop is a market order: when the bar opens beyond its trigger it fills at the open, never at the
  // missed price (invariant 4).
  const buyAt = (x: number, p: number) => (honest && gapOpen ? Math.max(x, p) : x), sellAt = (x: number, p: number) => (honest && gapOpen ? Math.min(x, p) : x);
  const at = (p: number, d: string): boolean => {
    if (spec.kind === "neutral-grid" || spec.kind === "short-grid") {
      if (!built || idle) return true;
      while (lev0 < N && p >= lines[lev0 + 1]) { lev0++; fill(target(lev0), lines[lev0]); }
      while (lev0 > 0 && p <= lines[lev0 - 1]) { lev0--; fill(target(lev0), lines[lev0]); }
    } else if (spec.kind === "trailing") {
      if (u === 0) {
        if (allowLong && lo > 0 && p >= lo * (1 + rb)) { const x = buyAt(lo * (1 + rb), p); fill(eq(x) * lev / x, x); best = p; }
        else if (allowShort && hi > 0 && p <= hi * (1 - rb)) { const x = sellAt(hi * (1 - rb), p); fill(-eq(x) * lev / x, x); best = p; }
        else { lo = lo > 0 ? Math.min(lo, p) : p; hi = Math.max(hi, p); }
      } else if (u > 0) { best = Math.max(best, p); if (p <= best * (1 - tr)) { const x = sellAt(best * (1 - tr), p); explain = `Trailing sell: after buying at ${avg.toFixed(2)} the price reached ${best.toFixed(2)}, then fell ${(tr * 100).toFixed(1)}% from there, so it sold at ${x.toFixed(2)}.`; fill(0, x); explain = ""; lo = hi = x; } }
      else { best = Math.min(best, p); if (p >= best * (1 + tr)) { const x = buyAt(best * (1 + tr), p); explain = `Trailing buy-back: after selling short at ${avg.toFixed(2)} the price fell to ${best.toFixed(2)}, then rose ${(tr * 100).toFixed(1)}% from there, so it bought back at ${x.toFixed(2)}.`; fill(0, x); explain = ""; lo = hi = x; } }
    } else if (isBasket) {
      for (let k = 0; u !== 0 && k <= B.orders; k++) { const s = Math.sign(u); const tp = priceFor(B.target * xBal);
        if (s * (p - tp) >= 0) { why = "target"; explain = `Basket target: ${lots.length} order${lots.length === 1 ? "" : "s"} at ${avg.toPrecision(6)} on average; at ${tp.toPrecision(6)} the whole basket was 0.3% of the account up after costs, so it closed.`; fill(0, tp); explain = ""; why = "grid"; break; }
        const sl = priceFor(-B.stop * xBal), next = nextAdd();
        if (next != null && s * (next - sl) >= 0 && s * (next - p) >= 0) { fill(u + s * xUsd * B.scale ** lots.length / next, next); xLast = next; continue; }
        if (s * (sl - p) >= 0) { const x = s > 0 ? sellAt(sl, p) : buyAt(sl, p); why = "stop"; explain = `Basket stop: ${lots.length} orders at ${avg.toPrecision(6)} on average were losing 20% of the account at ${x.toPrecision(6)}, so it closed them all.`; note(d, explain); fill(0, x); explain = ""; why = "grid"; }
        break; }
    } else {
      if (dcaBase === 0) { if (idle) return true; startDca(p); }
      if (dcaStop && u < 0 && p >= dcaFirst * (1 + dcaStop)) { const x = buyAt(dcaFirst * (1 + dcaStop), p); why = "stop"; explain = `Angel stop: the price rose ${(dcaStop * 100).toFixed(0)}% above the first short (${dcaFirst.toFixed(4)}), so it closed all the shorts at a loss instead of adding more.`; fill(0, x); explain = ""; why = "grid"; dcaBase = 0; note(d, `Angel stop: closed the shorts ${(dcaStop * 100).toFixed(0)}% above the first entry.`); return eq(x) > o.grant / 2 || (A ? (book(d, x), !firedAt) : (reset(d, x, "stop"), false)); }
      while (dcaNext <= orders && p >= dcaFirst * (1 + step * dcaNext)) { const x = dcaFirst * (1 + step * dcaNext); fill(u - dcaBase * scale ** dcaNext / x, x); dcaNext++; }
      if (u < 0 && p <= avg * (1 - tp)) { const x = avg * (1 - tp); explain = `Martingale take-profit: the price fell ${(tp * 100).toFixed(1)}% under the average short price (${avg.toFixed(4)}) of its ${dcaNext} short${dcaNext === 1 ? "" : "s"}, so it bought them all back.`; fill(0, x); explain = ""; dcaBase = 0; startDca(x); }
    }
    if (eq(p) <= o.grant / 2) { if (A) { book(d, p); return !firedAt; } reset(d, p, "stop"); return false; }
    return true;
  };
  let firedAt: { at: string; reason: string } | null = null;
  /** The accountant looks at the account (hired twins): nothing, a badge, a refill from the award, or the end. */
  const book = (d: string, p: number) => {
    const a = A!.a; let e = eq(p); track(a, d, e); const fee = accrue(a, d, A!.rules); if (fee > 0) { cash -= fee; prevEq -= fee; note(d, a.events.at(-1)!.msg); e = eq(p); }
    const dec = decide(a, e, A!.rules); if (!dec) return;
    if (dec.kind === "level") { settle(a, d, e, dec); badges++; note(d, a.events.at(-1)!.msg); return; } // the loan is repaid: a badge, nothing closes
    why = dec.kind === "milestone" ? "milestone" : "bust"; explain = dec.kind === "milestone" ? `Badge: the account reached ${e.toFixed(0)} USD, twice the grant; everything closed and the profit was delivered to the accountant.` : `Stop line: the account fell to ${e.toFixed(0)} USD, half the grant; everything closed for the accountant.`; fill(0, p); explain = ""; why = "grid"; built = false; lo = hi = best = p; dcaBase = 0; e = eq(p); track(a, d, e);
    const final = dec.kind === "milestone" || dec.why === "strikes" ? dec : { kind: a.award >= a.grant - e ? "save" as const : "fired" as const };
    cash = settle(a, d, e, final); const ev = a.events.at(-1)!; note(d, ev.msg);
    if (final.kind === "milestone") badges++; if (ev.kind === "fired") firedAt = { at: d, reason: ev.msg }; else if (final.kind === "save") stops++;
    prevEq = cash;
  };
  let wasPaused = false;
  const acts = [...(o.actions ?? [])].sort((x, y) => (x.at < y.at ? -1 : 1)); let ai = 0;
  // "Send profits" (owner, 2026-12-24: sent while the Good held a position, and nothing came): the engines count a
  // position's cost out of cash, so the order waits and pays what is free now (profit above the grant, keeping an open
  // position within the leverage limit), then the rest at later bars, until everything above the grant is sent.
  let payoutDue = false;
  const payNow = (d: string, p: number) => { if (!payoutDue || !A) return; const e = eq(p); const free = Math.min(e - A.a.grant, e - Math.abs(u * p) / Math.max(1, Math.min(o.leverage, 3)));
    if (free >= 0.01) { const paid = payOut(A.a, d, e, free); if (paid > 0) { cash -= paid; prevEq -= paid; note(d, A.a.events.at(-1)!.msg); } }
    if (u === 0 || eq(p) - A.a.grant < 0.01) payoutDue = false; };
  const ownerAct = (ac: { kind: string }, b: Bar) => {
    if (ac.kind === "close" && u !== 0) { why = "owner-close"; explain = "Closed by the owner."; fill(0, b.o); why = "grid"; explain = ""; built = false; dcaBase = 0; lo = hi = best = b.o; note(b.d, "The owner closed the position."); }
    if (ac.kind === "payout" && A) payoutDue = true;
    if (ac.kind === "fire" && A) { if (u !== 0) { why = "fired"; explain = "Fired by the owner: everything was closed."; fill(0, b.o); why = "grid"; explain = ""; }
      const e = eq(b.o); track(A.a, b.d, e); cash = settle(A.a, b.d, e, { kind: "fired", why: "owner" }); const ev = A.a.events.at(-1)!; note(b.d, ev.msg); firedAt = { at: b.d, reason: ev.msg }; }
  };
  for (let i = Math.max(first, 0); first >= 0 && i < bars.length; i++) {
    const b = bars[i]; const end = startMs(b.d) + 3600_000; curD = b.d; if (firedAt) break;
    while (ai < acts.length && startMs(acts[ai].at) <= startMs(b.d)) ownerAct(acts[ai++], b);
    payNow(b.d, b.o);
    if (firedAt) break;
    if (o.paused?.(end)) { if (!wasPaused) { if (u !== 0) note(b.d, "Weekend pause: everything closed."); why = "weekend"; fill(0, b.o); why = "grid"; built = false; dcaBase = 0; lo = hi = 0; } wasPaused = true; curve.push({ d: b.d, equity: +eq(b.c).toFixed(2) }); continue; }
    wasPaused = false;
    const t = o.tune?.(i);
    if (t) { N = t.grids ?? N; RB = t.rangeBars ?? RB; rb = t.rebound ?? rb; tr = t.trail ?? tr; step = t.dcaStep ?? step; tp = t.dcaTp ?? tp; orders = t.dcaOrders ?? orders;
      trend = t.trendFilter ?? trend; adxMax = t.adxMax ?? adxMax; dcaStop = t.dcaStop ?? dcaStop; if (t.lesson) note(b.d, t.lesson); if (spec.kind !== "trailing" && spec.kind !== "dca-short") built = false; }
    // The angel's filters, from the bar before (no peeking at this bar).
    const up = i > 0 && Number.isFinite(E50[i - 1]) ? bars[i - 1].c > E50[i - 1] : true, dn = i > 0 && Number.isFinite(E50[i - 1]) ? bars[i - 1].c < E50[i - 1] : true;
    allowLong = !trend || up; allowShort = !trend || dn;
    const wasIdle = idle;
    idle = (spec.kind === "neutral-grid" && adxMax > 0 && i > 0 && ADX[i - 1] > adxMax) || (spec.kind === "short-grid" && trend && !dn) || (spec.kind === "dca-short" && trend && !dn && dcaBase === 0);
    if (idle && !wasIdle && (spec.kind === "neutral-grid" || spec.kind === "short-grid")) { if (u !== 0) { why = "filter"; fill(0, b.o); why = "grid"; } built = false; note(b.d, spec.kind === "neutral-grid" ? "Angel: strong trend (ADX), grid paused and closed." : "Angel: the trend turned up, short grid paused and closed."); }
    if ((spec.kind === "neutral-grid" || spec.kind === "short-grid") && !built && !idle) build(i, b.o, b.d);
    if (spec.kind === "trailing" && lo === 0) lo = hi = b.o;
    if (isBasket) { cost = (o.costAt?.(b.d.slice(0, 16)) ?? o.costBps) / 1e4; const s = u === 0 && eq(b.o) > 0 ? cross(i - 1) : 0; const a = ATR[i - 1];
      if (s && a > 0) { xBal = eq(b.o); xStep = B.stepAtr * a; xLast = b.o; const all = Array.from({ length: B.orders }, (_, k) => B.scale ** k).reduce((t, x) => t + x, 0);
        xUsd = Math.min(B.target * xBal * b.o / xStep, lev * xBal / all); fill(s * xUsd / b.o, b.o);
        note(b.d, `${s > 0 ? "Bought" : "Sold short"} ${xUsd.toFixed(0)} USD at ${b.o.toPrecision(6)}: ${o.randomEntries ? "a random hour" : `the 9-hour average crossed ${s > 0 ? "above" : "below"} the 21-hour one${o.noFilter ? "" : " in a trending market"}`}.`); } }
    honest = !o.honestFrom || b.d.slice(0, 16) >= o.honestFrom; cost = (o.costAt?.(b.d.slice(0, 16)) ?? o.costBps) / 1e4;
    const path = (honest ? o.inside?.(b.d.slice(0, 16)) ?? (isBasket ? basketPath(b) : worstPath(b, u)) : null) ?? pathOf(b);
    for (let k = 0; k < path.length; k++) { gapOpen = k === 0; if (!at(path[k], b.d)) break; }
    const f = (o.fundingPerHour?.(end) ?? 0) * u * b.c; cash -= f; funding += f;
    // The ladder follows the price when it leaves the range (Pionex's Trailing Move).
    if ((spec.kind === "neutral-grid" || spec.kind === "short-grid") && built && !idle && (b.c > lines[N] || b.c < lines[0])) build(i, b.c, b.d);
    // Day-end rule (owner, 2026-11-27), the same for every player: holding more than the account (borrowed money) at the
    // last bar of a Madrid day, in profit or at a loss, it closes everything and starts again the next day.
    if (u !== 0 && !idle && !(o.dayEnd === false && honest) && Math.abs(u) * b.c > 1.02 * eq(b.c) && madridDay(new Date(end).toISOString().slice(0, 16)) !== madridDay(b.d.length === 10 ? b.d + "T12:00" : b.d.slice(0, 16))) {
      const held = Math.abs(u) * b.c, had = eq(b.c); why = "day-end"; explain = `Day-end rule: it held ${held.toFixed(0)} USD with an account of ${had.toFixed(0)} USD, more than its own money, so it closed everything at the end of the day (${u * (b.c - avg) >= 0 ? "profit taken" : "loss cut"}).`; fill(0, b.c); explain = ""; why = "grid"; built = false; dcaBase = 0; lo = hi = best = b.c;
      note(b.d, `Day-end rule: held ${held.toFixed(0)} USD with an account of ${had.toFixed(0)} USD, more than its own money, so it closed everything (${u * (b.c - avg) >= 0 ? "profit taken" : "loss cut"}). It starts again tomorrow.`);
    }
    const e = eq(b.c);
    if (A) { if (!firedAt) book(b.d, b.c); index = A.a.index; prevEq = A.a.lastEquity > 0 ? A.a.lastEquity : eq(b.c); }
    else if (e >= o.grant * 2) reset(b.d, b.c, "badge"); else { index *= e / prevEq; prevEq = e; }
    peak = Math.max(peak, index); worst = Math.min(worst, (index / peak - 1) * 100);
    curve.push({ d: b.d, equity: +eq(b.c).toFixed(2) }); daily[madridDay(b.d.length === 10 ? b.d + "T12:00" : b.d.slice(0, 16))] = +index.toFixed(4);
  }
  const last = bars.at(-1)?.c ?? 0; const e = eq(last);
  return { kind: spec.kind, name: ENGINE_NAMES[spec.kind], sym: spec.sym, since: spec.since, bars: first >= 0 ? bars.length - first : 0, equity: +e.toFixed(2), resultPct: +(index * (prevEq > 0 ? e / prevEq : 1) - 100).toFixed(2), index: +index.toFixed(4),
    trades, wins, pnl: +pnl.toFixed(2), fundingPaid: +funding.toFixed(4), badges, stops, worstDropPct: +worst.toFixed(2), position: u, positionUsd: +(u * last).toFixed(2), avgEntry: avg, cash, openFee: lots.reduce((t, l) => t + l.fee, 0), closed, fired: firedAt, daily,
    curve: curve.slice(-600), notes: [...notes].reverse(), plain: ENGINE_PLAIN[spec.kind],
    ...(isBasket ? { basket: u !== 0 ? { since: lots[0].d, stop: priceFor(-B.stop * xBal), target: priceFor(B.target * xBal), next: nextAdd(), orders: lots.length } : null } : {}) };
}
/** How often the guest's signal came in the bars before `since` (per bar): the pace of its random twin. */
export function basketRate(bars: Bar[], since: string): number {
  const t0 = startMs(since); const c = bars.filter(b => startMs(b.d) < t0).map(b => b.c); const f = smaOf(c, BASKET.fast), s = smaOf(c, BASKET.slow); let n = 0;
  for (let i = BASKET.hurstBars; i < c.length; i++) if ((f[i] > s[i] && f[i - 1] <= s[i - 1]) || (f[i] < s[i] && f[i - 1] >= s[i - 1])) if (hurst(c, i, BASKET.hurstBars) > BASKET.trendHurst) n++;
  return c.length - BASKET.hurstBars >= 300 ? n / (c.length - BASKET.hurstBars) : 1 / 40;
}

/** The market an evil twin plays: the one its participant traded most (latest on a tie), else its first chart. */
export function evilMarket(trades: { symbol: string; exitDate: string }[], playbookKeys: string[], fallback: string): string {
  const n = new Map<string, { c: number; last: string }>();
  for (const t of trades) { const s = t.symbol.split("@")[0]; const x = n.get(s) ?? { c: 0, last: "" }; x.c++; if (t.exitDate > x.last) x.last = t.exitDate; n.set(s, x); }
  const top = [...n].sort((a, b) => b[1].c - a[1].c || (a[1].last < b[1].last ? 1 : -1))[0]?.[0];
  return top ?? playbookKeys[0]?.split("@")[0] ?? fallback;
}

// ---- The angel twins (owner, 2026-11-27: "the evils should have a twin too, but this one should be the angel one. And
// they will copy and get better the techniques of the evils"). A hired evil twin's angel copies its bot on the same market
// and improves it: it trades only with the trend (and a neutral grid pauses in a strong trend), the martingale gets a
// stop and fewer additions, and every week it tests a handful of settings on the last 14 days (only data it could have
// seen) and keeps the best, so it learns as it goes. Paper only, like the random twins: it never sends an order.
const ANGEL_BASE: Record<EvilKind, EvilParams> = {
  "neutral-grid": { adxMax: 25 }, "short-grid": { trendFilter: true }, trailing: { trendFilter: true }, "dca-short": { trendFilter: true, dcaStop: 0.12, dcaOrders: 4 },
};
const ANGEL_TRIES: Record<EvilKind, EvilParams[]> = {
  "neutral-grid": [10, 20, 30].flatMap(g => [25, 35].map(a => ({ grids: g, adxMax: a }))),
  "short-grid": [10, 20, 30].flatMap(g => [168, 336].map(r => ({ grids: g, rangeBars: r }))),
  trailing: [0.01, 0.02, 0.03].flatMap(r => [0.02, 0.03, 0.05].map(t => ({ rebound: r, trail: t }))),
  "dca-short": [0.015, 0.02, 0.03].flatMap(st => [0.01, 0.015, 0.025].map(t => ({ dcaStep: st, dcaTp: t }))),
};
const describe = (k: EvilKind, p: EvilParams) => k === "neutral-grid" ? `${p.grids} grid lines, paused when ADX is above ${p.adxMax}`
  : k === "short-grid" ? `${p.grids} grid lines over ${((p.rangeBars ?? 336) / 24).toFixed(0)} days, only in a downtrend`
  : k === "trailing" ? `a ${((p.rebound ?? 0.02) * 100).toFixed(0)}% bounce and a ${((p.trail ?? 0.03) * 100).toFixed(0)}% trail, only with the trend`
  : `${((p.dcaStep ?? 0.02) * 100).toFixed(1)}% steps and a ${((p.dcaTp ?? 0.015) * 100).toFixed(1)}% take-profit, a 12% stop, only in a downtrend`;
const ANGEL_PLAIN: Record<EvilKind, string> = { "neutral-grid": "pauses and closes the grid in a strong trend", "short-grid": "runs the short grid only in a downtrend",
  trailing: "trades only in the direction of the trend", "dca-short": "starts shorts only in a downtrend, adds at most 4 times and has a 12% stop" };
export interface AngelResult extends EvilResult { lessons: { d: string; text: string }[] }
/** Replay an angel twin: the evil twin's bot, improved, with a weekly lesson from the last 14 days. */
/** `from`: a Good (owner, 2026-11-30: a hired evil twin and its angel "join their forces"): the evil twin's engine until
 *  then, the angel's improved and weekly re-tuned engine from then on, on the same account. */
export function runAngel(bars: Bar[], spec: EvilSpec, o: EvilOpts, evilName = "the evil twin", from?: string): AngelResult {
  const base = { ...ANGEL_BASE[spec.kind] }; const tries = ANGEL_TRIES[spec.kind].map(t => ({ ...base, ...t })); const lessons: { d: string; text: string }[] = [];
  let nextAt = startMs(from ?? spec.since);
  const tune = (i: number) => {
    const t = startMs(bars[i].d); if (t < nextAt) return null; nextAt = t + 7 * 864e5;
    const from = bars.findIndex(b => startMs(b.d) >= t - 14 * 864e5); if (from < 0 || i - from < 72) return null;
    const win = bars.slice(Math.max(0, from - 336), i); const since = bars[from].d;
    const guess = !!o.honestFrom && bars[i].d.slice(0, 16) < o.honestFrom; // a lesson booked before the fills were honest stays as it was
    const score = (p: EvilParams) => { const r = runEvil(win, { ...spec, since }, { ...o, accountant: undefined, tune: undefined, honestFrom: guess ? "9999" : undefined, ...p }); return r.resultPct + 0.5 * r.worstDropPct - 25 * r.stops; };
    const ranked = tries.map(p => ({ p, s: score(p) })).sort((a, b) => b.s - a.s); const best = ranked[0].p;
    const text = `Lesson of the week: copied ${evilName}'s ${EVIL_NAMES[spec.kind].toLowerCase()} and tested ${tries.length} versions on the last 14 days. Best: ${describe(spec.kind, best)}.`;
    lessons.push({ d: bars[i].d, text }); return { ...best, lesson: text };
  };
  const r = from ? runEvil(bars, spec, { ...o, tune }) : runEvil(bars, spec, { ...o, ...base, tune });
  return { ...r, name: `${EVIL_NAMES[spec.kind]}, improved`, plain: `Copies ${evilName}'s ${EVIL_NAMES[spec.kind].toLowerCase()} on the same market and improves it: it ${ANGEL_PLAIN[spec.kind]}. Every week it tests ${tries.length} settings on the last 14 days (only data it could have seen) and keeps the best.`, lessons: lessons.reverse() };
}
/** The angel's name: "Angel Catalina" for "Evil Catalina". */
export const angelName = (evil: string) => evil.replace(/^Evil /, "Angel ");

/** A Good's random twin (owner, 2026-11-30: the Good "doesn't need another twin, just the random one to check luck"): the
 *  same money, market and rules, entering at random hours (about one a day) in a random direction, closing after a 3% move
 *  either way or two days. Seeded, so every replay gives the same random twin. */
export function runRandom(bars: Bar[], since: string, o: EvilOpts, seed: string): { equity: number; resultPct: number; trades: number; wins: number; curve: { d: string; equity: number }[] } {
  let h = 2166136261; for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); } let a = h >>> 0;
  const rnd = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const lev = Math.min(o.leverage, 3), cost = o.costBps / 1e4; let cash = o.grant, u = 0, entry = 0, at = 0, trades = 0, wins = 0; const curve: { d: string; equity: number }[] = [];
  const t0 = startMs(since);
  for (let i = 0; i < bars.length; i++) { const b = bars[i]; if (startMs(b.d) < t0) continue; const end = startMs(b.d) + 3600_000;
    if (o.paused?.(end)) { if (u) { const x = b.o * (1 - Math.sign(u) * cost); const p = u * (x - entry); cash += p; trades++; if (p > 0) wins++; u = 0; } curve.push({ d: b.d, equity: +cash.toFixed(2) }); continue; }
    if (u) { const move = (b.c / entry - 1) * Math.sign(u); if (Math.abs(move) >= 0.03 || i - at >= 48) { const x = b.c * (1 - Math.sign(u) * cost); const p = u * (x - entry); cash += p; trades++; if (p > 0) wins++; u = 0; } }
    else if (rnd() < 1 / 24) { const dir = rnd() < 0.5 ? 1 : -1; entry = b.c * (1 + dir * cost); u = dir * (cash * lev) / entry; at = i; }
    if (cash + u * (b.c - entry) <= o.grant / 2 && u) { const p = u * (b.c - entry); cash += p; trades++; u = 0; }
    curve.push({ d: b.d, equity: +(cash + u * (b.c - entry)).toFixed(2) }); }
  const last = bars.at(-1)?.c ?? entry; const eqv = cash + u * (last - entry);
  return { equity: +eqv.toFixed(2), resultPct: +((eqv / o.grant - 1) * 100).toFixed(2), trades, wins, curve: curve.slice(-600) };
}

