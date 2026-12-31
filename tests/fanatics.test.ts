// The Chart Fanatics guild (owner, 2026-12-30: "one player that represents each video ... we will test all of them as we are
// doing with our players"): the rules see no future, their cards are complete, and the league keeps its own money.
import { test, expect, describe } from "bun:test";
import "./tmpdata";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { RULES, GROUPS, fanId, fanStrategy, kitFor, ruleOf } from "../src/core/fanatics";
import { cal, nyOffset, profile, roundStep, swings, vwap, gapAt, between } from "../src/core/session";
import { buildCtx, type Bar, type Strategy } from "../src/core/strategies";
import { runBacktest } from "../src/core/backtest";
import { step, newState, equityOf, type BotState, type MarketView } from "../src/bot/bot";
import { decide, newAccountant, reconcile, settle, stopLine } from "../src/bot/accountant";
import { characterOf } from "../src/bot/voice";
import { fanBot, fanRuleName } from "../src/desk/fancards";
import { explainTrade } from "../src/desk/views";
import { settings, readJson, writeJson, P } from "../src/config";
import { MAX_RULES, bringToDesk, chooseRules, comeBack, leftDesk, scoreOf, stepDeskFan, fanCards, stepFanatics, recordOf, verdictOf, pastOf, even, fanTwin, slim, withVix, FAN_STATE, FAN_VIEW, type FanEnv, type FanState } from "../src/desk/fanatics";
import { BOOKS, ROSTER, bankOf, botFiles, competitors, participants, publishedFiles, readRoster, workingPlayers } from "../src/pipeline";

const rng = (seed: number) => () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const T0 = Date.UTC(2026, 8, 7); // a Monday
/** A made-up market that trends, rests, jumps and has loud bars, so every kind of rule finds something. */
function market(n: number, minutes: number, seed: number, vol = 0.004): Bar[] { const r = rng(seed); let c = 100, drift = 0; const out: Bar[] = [];
  for (let i = 0; i < n; i++) { if (r() < 0.03) drift = (r() - 0.5) * vol * 0.9; const loud = r() < 0.04, w = vol * (loud ? 3 : 1), o = c * (1 + (r() < 0.02 ? (r() - 0.5) * vol * 12 : 0)); c = o * (1 + drift + (r() - 0.5) * 2 * w); const h = Math.max(o, c) * (1 + r() * w * 0.7), l = Math.min(o, c) * (1 - r() * w * 0.7); const t = new Date(T0 + i * minutes * 6e4).toISOString(); out.push({ d: minutes === 1440 ? t.slice(0, 10) : t.slice(0, 16), o, h, l, c, v: 1000 * (0.5 + r()) * (loud ? 5 : 1) }); } return out; }
const MIN = { "15m": 15, "30m": 30, "1h": 60, "4h": 240, "1d": 1440 } as const;

describe("the New York clock and the building blocks", () => {
  test("summer time starts on the second Sunday of March and ends on the first of November", () => {
    expect(nyOffset(Date.parse("2026-03-08T06:59:00Z")) / 36e5).toBe(-5); expect(nyOffset(Date.parse("2026-03-08T07:01:00Z")) / 36e5).toBe(-4); expect(nyOffset(Date.parse("2026-11-01T05:59:00Z")) / 36e5).toBe(-4); expect(nyOffset(Date.parse("2026-11-01T06:01:00Z")) / 36e5).toBe(-5); });
  test("the 9:30 bar is 14:30 UTC in winter and 13:30 in summer, and the trading day starts at 18:00 the evening before", () => {
    const at = (d: string) => { const x = buildCtx(Array.from({ length: 200 }, (_, i) => ({ d: new Date(Date.parse(d + ":00Z") + (i - 100) * 9e5).toISOString().slice(0, 16), o: 1, h: 2, l: 0.5, c: 1, v: 1 }))); return { C: cal(x), x }; };
    expect(at("2026-01-14T14:30").C.m[100]).toBe(570); expect(at("2026-07-15T13:30").C.m[100]).toBe(570); const { C } = at("2026-01-14T23:00"); expect(C.m[100]).toBe(1080); expect(C.di[100]).toBe(C.di[99] + 1); expect(C.days[C.di[100]].wd).toBe(4); expect(C.tf).toBe(15); });
  test("volume profile by hand: one price step holds most of the volume, and the value area grows to 70%", () => {
    const x = buildCtx([{ d: "2026-01-05T15:00", o: 10, h: 10, l: 0, c: 0, v: 10 }, { d: "2026-01-05T15:15", o: 4.5, h: 4.9, l: 4.1, c: 4.5, v: 30 }]); const V = profile(x, 0, 1, 10)!; // steps of 1: one unit each from the first bar, 30 more in 4-5
    expect(V.bins[4]).toBeCloseTo(31, 9); expect(V.bins[0]).toBeCloseTo(1, 9); expect(V.poc).toBeCloseTo(4.5, 9); expect(V.vah - V.val).toBeCloseTo(1, 9); });
  test("a swing counts only once the bars after it are known; a gap needs three bars; round prices", () => {
    const b = [1, 2, 3, 9, 3, 2, 1, 1, 1].map((h, i) => ({ d: `2026-01-05T${10 + i}:00`, o: h, h, l: h - 0.5, c: h, v: 1 })); const S = swings(buildCtx(b), 2); expect(S.phi[4]).toBe(-1); expect(S.phi[5]).toBe(3); expect(S.ph[5]).toBe(9);
    const g = buildCtx([{ d: "a", o: 1, h: 2, l: 1, c: 2, v: 1 }, { d: "b", o: 2, h: 5, l: 2, c: 5, v: 1 }, { d: "c", o: 5, h: 6, l: 4, c: 6, v: 1 }]); expect(gapAt(g, 2)).toEqual([2, 4, 1]); expect(gapAt(g, 1)).toBeNull(); expect(roundStep(25000)).toBe(100); expect(roundStep(600)).toBe(2.5); });
  test("the day's average price starts again at 9:30, and a session window never looks past the bar it is asked about", () => {
    const b = market(400, 15, 3), x = buildCtx(b), C = cal(x), W = vwap(x, 570); const i = C.m.indexOf(570); expect(W[i]).toBeCloseTo((x.h[i] + x.l[i] + x.c[i]) / 3, 9); expect(W[i - 1]).toBeNaN();
    const j = C.m.indexOf(600, i), R = between(x, C, C.di[j], 570, 700, j)!; expect(R.h).toBe(Math.max(...x.h.slice(i, j + 1))); });
});

describe("the 59 rules", () => {
  test("one rule and one complete card per video", () => {
    const cards = fanCards(); expect(RULES).toHaveLength(59); expect(cards).toHaveLength(59); expect(new Set(RULES.map(r => r.n)).size).toBe(59); expect(cards.map(c => c.n).sort((a, b) => a - b)).toEqual(RULES.map(r => r.n).sort((a, b) => a - b));
    expect(new Set(cards.map(c => c.id)).size).toBe(59); expect(new Set(cards.map(c => c.name)).size).toBe(59);
    for (const c of cards) { expect(c.id).toMatch(/^[\w-]{11}$/); expect(c.date).toMatch(/^202[56]-\d\d-\d\d$/); for (const k of ["title", "guest", "name", "about", "does", "changed"] as const) expect(c[k].length, `${c.n} ${k}`).toBeGreaterThan(3); expect(c.name.length).toBeLessThanOrEqual(16); expect(c.test.now, `${c.n}`).not.toBeUndefined(); }
    // Numbered from the oldest video to the newest.
    const byN = [...cards].sort((a, b) => a.n - b.n); for (let i = 1; i < byN.length; i++) expect(byN[i].date >= byN[i - 1].date).toBe(true); });
  test("no rule sees the future: cutting it off changes no signal, stop, target or exit", () => {
    let signals = 0; const quiet: number[] = [];
    for (const r of RULES) { let mine = 0; for (const seed of [11, 12]) { const n = r.tf === "1d" ? 1100 : 2200, b = market(n, MIN[r.tf], seed * 100 + r.n, r.tf === "1d" ? 0.02 : r.tf === "15m" ? 0.003 : 0.006); const full = kitFor(buildCtx(b), r);
        for (const cut of [Math.floor(n * 0.6), Math.floor(n * 0.87)]) { const k = kitFor(buildCtx(b.slice(0, cut)), r); for (let i = 0; i < cut; i++) if (full.S.dir[i] || k.S.dir[i]) { mine++; expect([k.S.dir[i], k.S.stop[i], k.S.tgt[i]], `rule ${r.n} bar ${i}`).toEqual([full.S.dir[i], full.S.stop[i], full.S.tgt[i]]); }
          if (r.out) for (let e = 300; e < cut - 12; e += 97) for (const d of [1, -1] as const) for (const h of [0, 4, 11]) expect(r.out(k, e + h, e, d), `rule ${r.n} exit`).toBe(r.out(full, e + h, e, d)); } }
      signals += mine; if (!mine) quiet.push(r.n); }
    expect(signals).toBeGreaterThan(2000); expect(quiet.length, `rules without one signal here: ${quiet}`).toBeLessThanOrEqual(6); });
  test("every signal has its stop on the right side, at least half an average bar away, and its target beyond the price", () => {
    for (const r of RULES) { const b = market(r.tf === "1d" ? 1100 : 2200, MIN[r.tf], 7 * r.n, r.tf === "1d" ? 0.02 : 0.004), x = buildCtx(b), k = kitFor(x, r); for (let i = 0; i < x.n; i++) { const d = k.S.dir[i]; if (!d) continue; expect(r.sides).toContain(d > 0 ? "long" : "short"); expect(d * (x.c[i] - k.S.stop[i])).toBeGreaterThanOrEqual(0.4999 * k.a[i]); if (Number.isFinite(k.S.tgt[i])) expect(d * (k.S.tgt[i] - x.c[i])).toBeGreaterThan(0); } } });
  test("the opening range by hand: the first close over 9:30-10:00 buys, stop at the other side, target the same distance", () => {
    // Tuesday 13 January 2026 in New York (14:30 UTC = 9:30): two bars between 100 and 102, a quiet one, then a close at 102.5.
    const day = Array.from({ length: 200 }, (_, i): Bar => ({ d: new Date(Date.parse("2026-01-13T14:30:00Z") + (i - 100) * 9e5).toISOString().slice(0, 16), o: 101, h: 101.4, l: 100.6, c: 101, v: 1 })); Object.assign(day[100], { h: 102, l: 100 }); Object.assign(day[103], { o: 101.5, c: 102.5, h: 102.6 });
    const k = kitFor(buildCtx(day), ruleOf(59)!); expect([...k.S.dir].map((d, i) => (d ? i : 0)).filter(Boolean)).toEqual([103]); expect(k.S.stop[103]).toBe(100); expect(k.S.tgt[103]).toBeCloseTo(105, 9); });
});

describe("target prices and the cost rule, in the backtester and in the bots", () => {
  const flat = (n: number): Bar[] => Array.from({ length: n }, (_, i) => ({ d: new Date(T0 + i * 36e5).toISOString().slice(0, 16), o: 100, h: 100.5, l: 99.5, c: 100, v: 1 }));
  const s = (target: number, stop = 98): Strategy => ({ id: "t", name: "t", family: "trend", side: "long", plain: "", indicators: [], stopAtr: 1, params: {}, warmup: 20, entry: (_x, i) => i === 300, exit: () => false, stopPrice: () => stop, targetPrice: () => target });
  const bars = flat(320); Object.assign(bars[302], { h: 104.2 });
  test("the target fills at its price; an open already at the target is no trade", () => {
    const r = runBacktest(bars, s(104), { costBps: 0, maxLosingBars: 0 }); expect(r.trades).toHaveLength(1); expect(r.trades[0].exit).toBeCloseTo(104, 9); expect(r.trades[0].riskPct).toBeCloseTo(2, 9); expect(runBacktest(bars, s(100.2), { costBps: 0, maxLosingBars: 0 }).trades).toHaveLength(0); });
  test("a stop nearer than four round trips of costs is not worth trading", () => { // 25 bps a side: 0.5% a round trip, 2% for four of them
    expect(runBacktest(bars, s(104), { costBps: 25, maxLosingBars: 0, minRiskCosts: 4 }).trades).toHaveLength(1); expect(runBacktest(bars, s(104, 98.1), { costBps: 25, maxLosingBars: 0, minRiskCosts: 4 }).trades).toHaveLength(0); });
  test("the bot takes the same trades as the backtester, with the risk to the stop deciding the size", () => {
    const r = ruleOf(58)!, b = market(1200, 60, 58, 0.008), st = settings(); const strat = fanStrategy(r, "long"), key = "X@1h"; const bt = runBacktest(b, strat, { costBps: 5, maxLosingBars: 0, minRiskCosts: 4 }).trades;
    const st2 = { ...st, exits: { mode: "single" as const, tpR: [], fractions: [], trailAtr: 0 }, backtest: { ...st.backtest, maxLosingBars: 0 }, bot: { ...st.bot, maxDrawdownPct: 0, maxLeverage: 6 } }; const s0 = newState(250, "2026-01-01"); s0.last[key] = b[0].d;
    const mk = { [key]: { cls: "crypto" as const, tf: "1h" as const, complete: b, partial: null, clock: "utc" as const } }; const o = { costBps: 5, lookup: (id: string) => (id === strat.id ? strat : undefined), fastExit: false, weekendPause: false, dayEnd: false, minRiskCosts: 4, writeR: true, core: { charts: { [key]: { ids: [strat.id], riskPct: 2, exits: st2.exits, maxX: 3 } }, grossX: 6 } };
    step(s0, mk, { [key]: [strat.id] }, st2, o); expect(bt.length).toBeGreaterThan(10); expect(s0.trades.map(t => [t.entryDate, t.exitDate, +t.exit.toFixed(8), t.reason])).toEqual(bt.map(t => [t.entryDate, t.exitDate, +t.exit.toFixed(8), t.reason]));
    // 2% of 250 is 5 USD at the stop, unless that trade would be larger than three accounts.
    const f = s0.trades[0], risk = bt[0].riskPct! / 100 * (f.entry / 1.0005); expect(f.qty).toBeCloseTo(Math.min(5 / risk, 750 / f.entry), 6); expect(f.r).toBeCloseTo(f.pnl / (risk * f.qty), 2); });
});

describe("the league", () => {
  const syms = [...new Set(Object.values(GROUPS).flat())] as string[]; const data = new Map<string, Bar[]>(); const N = { "15m": 1500, "30m": 750, "1h": 700, "4h": 400, "1d": 900 } as const; const END = T0 + 1500 * 9e5;
  const barsOf = (sym: string, tf: keyof typeof N) => { const k = `${sym}@${tf}`; if (!data.has(k)) { const b = market(N[tf], MIN[tf], [...k].reduce((t, c) => t * 31 + c.charCodeAt(0) | 0, 7), tf === "1d" ? 0.02 : tf === "15m" ? 0.004 : 0.007); const off = END - N[tf] * MIN[tf] * 6e4 - T0; data.set(k, b.map(q => { const t = new Date(Date.parse(q.d.length === 10 ? q.d + "T00:00:00Z" : q.d + ":00Z") + off).toISOString(); return { ...q, d: tf === "1d" ? t.slice(0, 10) : t.slice(0, 16) }; })); } return data.get(k)!; };
  const env = (now: number): FanEnv => ({ cls: s => (["BTC", "ETH", "SOL"].includes(s) ? "crypto" : "stock"), cost: () => 5, funding: () => 0.00001, liquid: s => s !== "WTI", live: () => undefined, by: "TEST",
    view: (sym, tf): MarketView | null => { const all = barsOf(sym, tf), done = all.filter(b => Date.parse(b.d.length === 10 ? b.d + "T21:00:00Z" : b.d + ":00Z") + (tf === "1d" ? 0 : MIN[tf] * 6e4) <= now); return { cls: "crypto", tf, complete: done, partial: all[done.length] ?? null, clock: "utc" }; } });
  const go = (from: number, to: number, hours: number) => { for (let t = from; t <= to; t += hours * 36e5) stepFanatics(settings(), t, env(t)); return readJson<FanState>(FAN_STATE(), null as never); };
  const start = END - 6 * 864e5, end = END - 36e5;
  test("59 accounts of 250 USD trade on their own money, and nothing of the desk is touched", () => {
    rmSync(FAN_STATE(), { force: true }); const f = go(start, end, 12); expect(Object.keys(f.players)).toHaveLength(59); expect(Object.values(f.players).every(p => p.s.startEquity === 250 && p.twin.startEquity === 250)).toBe(true);
    const n = Object.values(f.players).reduce((t, p) => t + p.s.trades.length, 0); expect(n).toBeGreaterThan(50); expect(existsSync(BOOKS())).toBe(false); expect(existsSync(ROSTER())).toBe(false);
    const v = readJson<any>(FAN_VIEW(), null); expect(v.totals.players).toBe(59); expect(v.totals.purse).toBe(59 * 250); expect(v.players).toHaveLength(59); expect(f.players["57"].s.trades.concat(f.players["56"].s.trades).some(t => t.symbol.startsWith("WTI"))).toBe(false); // not liquid: no trade
    // The books of every account: start + closed results - funding + open results = what the screen shows.
    for (const p of v.players) { const s = f.players[String(p.n)].s; expect(s.cash).toBeCloseTo(250 + s.trades.reduce((t, q) => t + q.pnl, 0) - (s.fundingPaid ?? 0), 6); expect(Object.values(s.positions).reduce((t, q) => t + q.qty * q.entry, 0)).toBeLessThanOrEqual(6.2 * Math.max(...s.equityCurve.map(e => e.equity), 250)); } }, 30000);
  test("a second check on the same data changes nothing, and small or large steps give the same trades", () => {
    stepFanatics(settings(), end, env(end)); const a = readJson<FanState>(FAN_STATE(), null as never); stepFanatics(settings(), end, env(end)); const b = readJson<FanState>(FAN_STATE(), null as never); const key = (f: FanState) => Object.entries(f.players).map(([n, p]) => [n, p.s.trades, p.s.positions, p.s.cash, p.twin.trades.length]); expect(key(b)).toEqual(key(a));
    rmSync(FAN_STATE(), { force: true }); stepFanatics(settings(), start, env(start)); const c = go(end, end, 1); for (const n of ["59", "58", "53", "50", "30"]) if (!a.players[n].out && !c.players[n].out) expect(c.players[n].s.trades.map(t => [t.symbol, t.entryDate, t.exitDate, t.reason])).toEqual(a.players[n].s.trades.map(t => [t.symbol, t.entryDate, t.exitDate, t.reason])); });
  test("an account at half closes everything, leaves, and never trades again", () => {
    const f = readJson<FanState>(FAN_STATE(), null as never); f.players["58"].s.cash = 120; writeJson(FAN_STATE(), f); stepFanatics(settings(), end + 36e5, env(end + 36e5)); const g = readJson<FanState>(FAN_STATE(), null as never).players["58"]; expect(g.out?.equity).toBeGreaterThan(0); expect(Object.keys(g.s.positions)).toHaveLength(0); const n = g.s.trades.length, look = readJson<any>(FAN_VIEW(), null).players.find((p: any) => p.n === 58); expect(look.verdict).toBe("out"); expect(look.open).toEqual([]);
    stepFanatics(settings(), END + 864e5, env(END + 864e5)); expect(readJson<FanState>(FAN_STATE(), null as never).players["58"].s.trades).toHaveLength(n); });
  test("a star for every 250 USD earned", () => { const f = readJson<FanState>(FAN_STATE(), null as never); f.players["2"].s.cash = 760; writeJson(FAN_STATE(), f); stepFanatics(settings(), end + 72e5, env(end + 72e5)); expect(readJson<FanState>(FAN_STATE(), null as never).players["2"].stars).toBe(2); });
  test("the random twin enters at the hours of the rule and about as often, with its usual stop", () => {
    const r = ruleOf(59)!, b = market(3000, 15, 99, 0.004), x = buildCtx(b), t = fanTwin(r, "long", "X@15m"), k = kitFor(x, r); const real = [...k.S.dir].filter(d => d > 0).length, hours = new Set([...k.S.dir].flatMap((d, i) => (d > 0 ? [k.C.m[i]] : []))); let n = 0; for (let i = 60; i < x.n; i++) if (t.entry(x, i)) { n++; expect(hours.has(k.C.m[i])).toBe(true); expect(t.stopPrice!(x, i)).toBeLessThan(x.c[i]); }
    expect(real).toBeGreaterThan(8); expect(n).toBeGreaterThan(real * 0.4); expect(n).toBeLessThan(real * 2.2); expect(fanTwin(r, "long", "X@15m").entry(x, 100)).toBe(t.entry(x, 100)); });
  test("GitHub gets the league's two files, and only with the league switched on", () => { const names = publishedFiles().map(q => q[0]); expect(names).toContain("bot/state-fanatics.json"); expect(names).toContain("derived/fanatics.json"); const st = settings(); expect(publishedFiles({ ...st, competition: { ...st.competition, fanatics: null } }).map(q => q[0])).not.toContain("bot/state-fanatics.json"); expect(stepFanatics({ ...st, competition: { ...st.competition, fanatics: null } }, end, env(end))).toBeNull(); });
});

describe("what the cards say", () => {
  const R = (trades: number, pnl: number, pf: number) => ({ trades, wins: 0, pnl, pf, avgR: 0 });
  test("a verdict needs 30 trades, and good also needs to beat the random twin", () => { expect(verdictOf(R(29, 50, 3), 20, 0, false, 30)).toBe("early"); expect(verdictOf(R(30, 50, 1.3), 20, 5, false, 30)).toBe("good"); expect(verdictOf(R(30, 50, 1.3), 20, 25, false, 30)).toBe("even"); expect(verdictOf(R(30, -1, 0.9), -1, -5, false, 30)).toBe("losing"); expect(verdictOf(R(3, -130, 0), -52, 0, true, 30)).toBe("out"); });
  test("old tests: both, one, none, or too few trades", () => { const t = (trades: number, avgR: number, pf: number) => ({ markets: 1, trades, avgR, pf }); expect(pastOf({ old: t(100, 0.1, 1.2), now: t(40, 0.1, 1.1) })).toBe("both"); expect(pastOf({ old: t(100, -0.1, 0.9), now: t(40, 0.1, 1.1) })).toBe("one"); expect(pastOf({ old: null, now: t(400, -0.1, 0.9) })).toBe("none"); expect(pastOf({ old: t(20, 1, 5), now: t(20, 1, 5) })).toBe("few");
    expect(fanCards().filter(c => pastOf(c.test) === "both").map(c => c.n).sort((a, b) => a - b)).toEqual([10, 12, 38, 51]); });
  test("records count funding, and the twin's older trades stay in the sums", () => { const a = recordOf([{ pnl: 10, funding: 1, r: 2 }, { pnl: -4, r: -1 }]); expect(a).toEqual({ trades: 2, wins: 1, pnl: 5, pf: 2.25, avgR: 0.5 }); expect(recordOf([{ pnl: -4, r: -1 }], { trades: 1, wins: 1, up: 9, dn: 0, r: 2 })).toEqual(a); });
  test("curves are thinned to one point a day and drawn evenly in time", () => { const s = newState(250, "2026-01-01"); s.equityCurve = Array.from({ length: 960 }, (_, i) => ({ d: new Date(T0 + i * 9e5).toISOString().slice(0, 16), equity: 250 + i })); s.log = Array.from({ length: 90 }, () => ({ d: "x", msg: "y" })); slim(s, 60); expect(s.log).toHaveLength(60); expect(s.equityCurve.length).toBeLessThan(110); expect(s.equityCurve.at(-1)!.equity).toBe(1209); const e = even(s.equityCurve, 11); expect(e).toHaveLength(11); expect(e[0].equity).toBeLessThan(e[5].equity); expect(e[10].equity).toBe(1209); });
  test("the fear player reads the VIX from the volume column, only on days both have", () => { const b = (d: string, c: number): Bar => ({ d, o: c, h: c, l: c, c, v: 5 }); expect(withVix([b("2026-01-05", 600), b("2026-01-06", 603)], [b("2026-01-06", 17)])).toEqual([{ ...b("2026-01-06", 603), v: 17 }]); expect(fanId(7, "short")).toBe("cf07_short"); expect(equityOf(newState(250, "x"), () => undefined)).toBe(250); });
});

describe("from the guild to the desk", () => {
  // A price that rises and dips so that the rule of video 58 (12-hour lows on 1-hour charts) trades; only BTC is liquid here, so it trades one market.
  const bars = market(1400, 60, 58, 0.02); const T = (i: number) => Date.parse(bars[i].d + ":00Z") + 36e5 + 6e4;
  const env = (i: number): FanEnv => ({ cls: () => "crypto", cost: () => 5, funding: () => 0, liquid: s => s === "BTC", live: () => undefined, by: "TEST", view: (_s, tf) => (tf === "1h" ? { cls: "crypto", tf, complete: bars.slice(0, i + 1), partial: bars[i + 1] ?? null, clock: "utc" } : null) });
  const fresh = () => { for (const f of [FAN_STATE(), FAN_VIEW(), ROSTER(), BOOKS()]) rmSync(f, { force: true }); for (const id of ["guest-cf-58", "guest-cf-58b2", "guest-cf-10"]) rmSync(botFiles(id).state, { force: true }); };
  const yes = { answer: "yes" }; const league = () => readJson<FanState>(FAN_STATE(), null as never); const seat = () => readRoster().fans ?? [];
  const st = () => { const s = settings(); return { ...s, competition: { ...s.competition, guests: [] } }; };
  const run = (from: number, to: number) => { for (let i = from; i <= to; i += 6) stepFanatics(st(), T(i), env(i)); };

  test("the order closes the trial, takes a seat and a loan, and is carried out once", () => {
    fresh(); run(700, 900); const before = league().players["58"]; expect(before.s.trades.length).toBeGreaterThan(5); const money0 = bankOf(st()).available, seats0 = workingPlayers(st());
    expect(bringToDesk(st(), T(901), env(901), { "hire-cf-58": yes, "hire-guild-g1-1": yes })).toEqual(["hire-cf-58"]);
    const p = league().players["58"]; expect(Object.keys(p.s.positions)).toHaveLength(0); expect(Object.keys(p.twin.positions)).toHaveLength(0); expect(p.desk).toMatchObject({ id: "guest-cf-58", equity: +p.s.cash.toFixed(2) });
    expect(seat()).toHaveLength(1); expect(seat()[0]).toMatchObject({ id: "guest-cf-58", n: 58, name: "Turtle Soup" }); expect(seat()[0].trial!.trades).toBe(p.s.trades.length); expect(workingPlayers(st())).toBe(seats0 + 1); expect(bankOf(st()).available).toBe(money0 - 250);
    const b = competitors(st()).find(x => x.id === "guest-cf-58")!; expect(b.evil).toMatchObject({ kind: "fan", of: "guest", fan: 58 }); expect(b.evil!.guest!.from.url).toBe("https://www.youtube.com/watch?v=" + fanCards().find(c => c.n === 58)!.id); expect(b.evil!.guest!.tests.join(" ")).toContain("On trial in the guild"); expect(participants(st()).some(x => x.id === b.id)).toBe(false);
    const s = readJson<BotState>(botFiles(b.id).state, null as never); expect(s.cash).toBe(250); expect(s.accountant!.debt).toBe(250); expect(s.twin!.cash).toBe(250); expect(publishedFiles(st()).map(q => q[0])).toContain("bot/state-guest-cf-58.json");
    expect(bringToDesk(st(), T(902), env(902), { "hire-cf-58": yes })).toEqual(["hire-cf-58"]); expect(seat()).toHaveLength(1); // a second click changes nothing
    const n = p.s.trades.length; run(903, 960); expect(league().players["58"].s.trades).toHaveLength(n); const v = readJson<any>(FAN_VIEW(), null); expect(v.totals.desk).toBe(1); expect(v.totals.playing).toBe(58); expect(v.players.find((q: any) => q.n === 58).open).toEqual([]); });
  test("at the desk it takes the trades its rule takes, never one from before it was hired, and its books balance", () => {
    const h = seat()[0]; for (let i = 901; i <= 1300; i += 7) stepDeskFan(h, st(), T(i), env(i)); const s = stepDeskFan(h, st(), T(1300), env(1300))!; expect(s.trades.length).toBeGreaterThan(10); expect(s.trades.every(t => t.entryDate >= h.hiredAt.slice(0, 13))).toBe(true);
    expect(Math.abs(reconcile(s.accountant!, s.cash, s.trades.reduce((t, q) => t + q.pnl, 0), s.fundingPaid ?? 0))).toBeLessThan(1e-6); expect(s.accountant!.strikes ?? 0).toBe(0); expect(s.twin!.trades.length).toBeGreaterThan(3);
    // The same trades as a guild account opened at the same moment (until its first star moves the money).
    const keep = readFileSync(FAN_STATE(), "utf8"); const g = JSON.parse(keep) as FanState; const like = newState(250, h.hiredAt); g.players["58"] = { ...g.players["58"], s: like, twin: newState(250, h.hiredAt), desk: null, out: null }; writeJson(FAN_STATE(), g);
    for (let i = 901; i <= 1000; i += 9) stepFanatics(st(), T(i), env(i)); const cut = bars[995].d, pick = (ts: { symbol: string; entryDate: string; exitDate: string; reason: string }[]) => ts.filter(t => t.exitDate < cut && t.reason !== "guild-stop").map(t => [t.symbol, t.entryDate, t.exitDate, t.reason]); const mine = pick(s.trades), theirs = pick(league().players["58"].s.trades); expect(mine.length).toBeGreaterThan(3); expect(mine).toEqual(theirs); writeJson(FAN_STATE(), JSON.parse(keep)); });
  test("the owner's orders: close one trade, send profits, fire; the seat is free again and the guild page says it left", () => {
    const h = seat()[0]; let i = 1300, s = readJson<BotState>(botFiles(h.id).state, null as never); while (!Object.keys(s.positions).length && i < 1390) s = stepDeskFan(h, st(), T(++i), env(i))!; const key = Object.keys(s.positions)[0]; expect(key).toBeTruthy();
    s = stepDeskFan(h, st(), T(i), env(i), { closeKeys: [key] })!; expect(s.positions[key]).toBeUndefined(); expect(s.trades.at(-1)!.reason).toBe("owner-close");
    s.cash += 40; writeJson(botFiles(h.id).state, s); const debt = s.accountant!.debt, eq = equityOf(s, () => undefined); s = stepDeskFan(h, st(), T(i), env(i), { payout: true })!; if (eq > 251) expect(s.accountant!.debt).toBeLessThan(debt);
    s = stepDeskFan(h, st(), T(i), env(i), { fire: true })!; expect(s.fired).toBeTruthy(); expect(s.fired!.reason).not.toContain("recruit"); expect(Object.keys(s.positions)).toHaveLength(0); expect(stepDeskFan(h, st(), T(i + 1), env(i + 1))!.trades).toHaveLength(s.trades.length);
    const r = readRoster(); r.fans![0].firedAt = s.fired!.at; writeJson(ROSTER(), r); leftDesk(st(), env(i), r.fans![0], s.fired!.reason, s.accountant!.index - 100); expect(league().players["58"].desk!.left!.at).toBe(s.fired!.at); expect(competitors(st()).some(b => b.id === h.id)).toBe(false);
    expect(bringToDesk(st(), T(1392), env(1392), { "hire-cf-58": yes })).toEqual(["hire-cf-58"]); expect(seat().map(x => x.id)).toEqual(["guest-cf-58", "guest-cf-58b2"]); expect(league().players["58"].desk).toMatchObject({ id: "guest-cf-58b2" }); expect(league().players["58"].desk!.left).toBeUndefined(); });
  test("it waits for a free seat and for money; a player that is out cannot come; a taken-back order is dropped", () => {
    fresh(); run(700, 712); const s = st(); const full = { ...s, competition: { ...s.competition, maxPlayers: workingPlayers(s) } }, poor = { ...s, competition: { ...s.competition, books: undefined, deposits: [], bankUsd: 0 } };
    expect(bringToDesk(full as never, T(713), env(713), { "hire-cf-10": yes })).toEqual([]); expect(bringToDesk(poor as never, T(713), env(713), { "hire-cf-10": yes })).toEqual([]); expect(seat()).toHaveLength(0); expect(league().players["10"].desk).toBeUndefined();
    expect(bringToDesk(s, T(713), env(713), { "hire-cf-10": { answer: "no" } })).toEqual(["hire-cf-10"]); const g = league(); g.players["10"].out = { at: "2026-01-01T00:00", equity: 120 }; writeJson(FAN_STATE(), g); expect(bringToDesk(s, T(713), env(713), { "hire-cf-10": yes })).toEqual(["hire-cf-10"]); expect(seat()).toHaveLength(0); });
  test("without its account here (older code published the data) a check leaves it alone instead of starting it again", () => {
    expect(bringToDesk(st(), T(714), env(714), { "hire-cf-58": yes })).toEqual(["hire-cf-58"]); rmSync(botFiles("guest-cf-58").state); expect(stepDeskFan(seat()[0], st(), T(715), env(715))).toBeNull(); expect(existsSync(botFiles("guest-cf-58").state)).toBe(false); fresh(); });
  test("its own money makes its trades bigger once the loan is repaid, and its twin's too", () => {
    fresh(); run(700, 712); bringToDesk(st(), T(713), env(713), { "hire-cf-58": yes }); const f = botFiles("guest-cf-58").state, base0 = readFileSync(f, "utf8"); const first = (free: boolean) => { const s = JSON.parse(base0) as BotState; if (free) { s.accountant!.debt = 0; s.accountant!.repaid = 250; } writeJson(f, s); let o = s; for (let i = 713; i < 900 && !o.trades.length && !Object.keys(o.positions).length; i++) o = stepDeskFan(seat()[0], st(), T(i), env(i))!; const p = Object.values(o.positions)[0]; return p ? p.qty : o.trades[0].qty; };
    const a = first(false), b = first(true); expect(b / a).toBeGreaterThan(1.2); expect(b / a).toBeLessThanOrEqual(1.5001); fresh(); });
  test("its trades and its profile speak plainly", () => {
    expect(fanRuleName("cf10_long")).toBe("the rules of its video (Runaway)"); expect(fanRuleName("supertrend")).toBe("supertrend"); expect(explainTrade({ strategyId: "cf10_long", reason: "target", side: "long", entry: 10, exit: 12 })).toContain("Opened by the rules of its video (Runaway)"); expect(characterOf("guest-cf-10")).toBe("fan"); expect(characterOf("guest-ayago")).toBe("guest"); expect(fanBot({ id: "guest-cf-10", n: 10, name: "Runaway", hiredAt: "2026-01-01T00:00" }).view).toBeDefined(); });
});

describe("back with its own money, and every rule of the guild (owner, 2026-12-31: The Good of Trailing Bulls)", () => {
  const ID = "evil-crypto-bull-1"; const bars = market(1400, 60, 58, 0.02); const T = (i: number) => Date.parse(bars[i].d + ":00Z") + 36e5 + 6e4; const at = (i: number) => new Date(T(i)).toISOString().slice(0, 16);
  const env = (i: number): FanEnv => ({ cls: () => "crypto", cost: () => 5, funding: () => 0, liquid: s => s === "BTC", live: () => undefined, by: "TEST", view: (_s, tf) => (tf === "1h" ? { cls: "crypto", tf, complete: bars.slice(0, i + 1), partial: bars[i + 1] ?? null, clock: "utc" } : null) });
  const st = () => { const s = settings(); return { ...s, competition: { ...s.competition, guests: [], maxPlayers: 20, comebacks: [{ id: ID, at: "2026-12-31T08:22", why: "test" }] } }; };
  const clean = () => { for (const f of [FAN_STATE(), FAN_VIEW(), ROSTER(), BOOKS(), botFiles(ID).state]) rmSync(f, { force: true }); }; const load = () => readJson<BotState>(botFiles(ID).state, null as never);
  /** Its file and record as the stop on 30 Dec 2026 left them: loan repaid, 2 stars, 120.65 of its own handed to the bank. */
  const stopped = (o: { repaid?: number; recovered?: number } = {}) => { clean(); const s = newState(250, "2026-01-01T00:00"); const a = newAccountant(250, "2026-01-01T00:00"); a.debt = 0; a.repaid = o.repaid ?? 250; a.recovered = o.recovered ?? 0; a.returned = 392.53; a.badges = 2; a.index = 200.72; a.level = 500; a.lastEquity = 0;
    a.events.push({ d: "2026-01-02T00:00", kind: "fired", equity: 120.65, amount: 120.65, badges: 2, msg: "Stopped" }); s.accountant = a; s.cash = 0; s.persona = { name: "The Good of Trailing Bulls", recruit: 1, slot: ID }; s.fired = { at: "2026-01-02T00:00", reason: "Stopped" }; s.last = { "MON@1h": bars[10].d };
    s.trades = [{ symbol: "MON@1h", side: "long", strategyId: "trailing", entryDate: "2026-01-01T01:00", exitDate: "2026-01-01T05:00", entry: 1, exit: 2, qty: 392.53, pnl: 392.53, retPct: 1, reason: "grid" } as never]; s.equityCurve = [{ d: "2026-01-01T20:00", equity: 129 }, { d: "2026-01-02T00:00", equity: 0 }]; writeJson(botFiles(ID).state, s);
    const good = { at: "2026-01-01T10:00", from: "Evil Catalina", angel: "Angel Catalina" }; writeJson(ROSTER(), { used: [], fired: [{ slot: ID, name: "The Good of Trailing Bulls", recruit: 1, hiredAt: "2026-01-01T00:00", firedAt: "2026-01-02T00:00", badges: 2, repaid: 250, debtLeft: 0, returned: 392.53 }], banned: {}, evil: [{ id: ID, key: "hire-" + ID, of: "crypto-bull", kind: "trailing", sym: "MON", name: "The Good of Trailing Bulls", hiredAt: "2026-01-01T00:00", since: "2026-01-01T00:00", firedAt: "2026-01-02T00:00", good }] }); };

  test("its own money comes back from the bank, once, and the account goes on as it was", () => {
    stopped(); const bank0 = bankOf(st()).bank; expect(comeBack(st(), T(900))).toEqual([ID]); const s = load(), a = s.accountant!; expect(s.fired).toBeNull(); expect(s.cash).toBe(120.65); expect(a.debt).toBe(0); expect(a.badges).toBe(2); expect(a.index).toBe(200.72); expect(a.returned).toBeCloseTo(271.88, 6); expect(s.trades).toHaveLength(1); expect(s.equityCurve.at(-1)!.equity).toBe(120.65); expect(s.twin!.cash).toBe(120.65);
    expect(Math.abs(reconcile(a, s.cash, 392.53, 0))).toBeLessThan(1e-6); expect(bankOf(st()).bank).toBeCloseTo(bank0 - 120.65, 2); expect(bankOf(st()).owed).toBe(bankOf(st()).lent - 250); const r = readRoster(); expect(r.fired).toHaveLength(0); expect(r.fans![0]).toMatchObject({ id: ID, n: 0, name: "The Good of Trailing Bulls", hiredAt: "2026-01-01T00:00", of: "crypto-bull", free: { equity: 120.65, index: 200.72 } });
    const b = competitors(st()).filter(x => x.id === ID); expect(b).toHaveLength(1); expect(b[0].evil).toMatchObject({ kind: "fan", fan: 0, good: true, of: "crypto-bull" }); expect(publishedFiles(st()).map(q => q[0])).toContain(`bot/state-${ID}.json`);
    expect(comeBack(st(), T(901))).toEqual([]); expect(load().cash).toBe(120.65); });
  test("nothing happens without its own file, for a player that still owed money, or while the desk is full", () => {
    stopped(); const keep = readFileSync(botFiles(ID).state, "utf8"); rmSync(botFiles(ID).state); expect(comeBack(st(), T(900))).toEqual([]); expect(readRoster().fired).toHaveLength(1); writeJson(botFiles(ID).state, JSON.parse(keep));
    expect(comeBack({ ...st(), competition: { ...st().competition, maxPlayers: workingPlayers(st()) } } as never, T(900))).toEqual([]); stopped({ repaid: 200 }); expect(comeBack(st(), T(900))).toEqual([]); stopped({ recovered: 60 }); expect(comeBack(st(), T(900))).toEqual([]); });
  test("the rules it may use: held up in both old tests, or good in the guild with old tests above zero; never a losing one", () => {
    expect(chooseRules(null).sort((a, b) => a - b)).toEqual(fanCards().filter(c => pastOf(c.test) === "both").map(c => c.n).sort((a, b) => a - b)); expect(chooseRules(null)[0]).toBe(10); for (const n of chooseRules(null)) expect(scoreOf(n)).toBeGreaterThan(0);
    const rec = (pnl: number, eq: number) => { const s = newState(250, "2026-01-01T00:00"); s.trades = Array.from({ length: 40 }, (_, i) => ({ symbol: "BTC@1h", side: "long", strategyId: "x", entryDate: `2026-01-02T${String(i % 24).padStart(2, "0")}:00`, exitDate: "2026-01-03T00:00", entry: 1, exit: 1, qty: 1, pnl: i % 4 ? pnl : -pnl / 2, retPct: 0, reason: "stop", r: pnl / 5 })) as never; s.equityCurve = [{ d: "2026-01-03T00:00", equity: eq }]; return s; };
    const f = (n: number, s: BotState, tw = newState(250, "2026-01-01T00:00")) => ({ v: 1, startedAt: "", players: { [n]: { s, twin: tw, stars: 0, best: 250, worstPct: 0 } } }) as unknown as FanState; const up = rec(2, 300), down = rec(-2, 200); const plus = fanCards().find(c => pastOf(c.test) !== "both" && scoreOf(c.n) > 0)!.n, minus = fanCards().find(c => scoreOf(c.n) < 0)!.n;
    expect(chooseRules(f(plus, up))).toContain(plus); expect(chooseRules(f(plus, up, rec(2, 400)))).not.toContain(plus); expect(chooseRules(f(minus, up))).not.toContain(minus); expect(chooseRules(f(10, down))).not.toContain(10);
    const mine = down.trades.map(t => ({ ...t, strategyId: "cf12_long" })); expect(chooseRules(null, mine)).not.toContain(12); expect(chooseRules(null, mine.slice(0, 20))).toContain(12); expect(chooseRules(null).length).toBeLessThanOrEqual(MAX_RULES); });
  test("it plays the rules of the week, keeps a dropped rule's trade to its exit, and never trades the past of a chart that was away", () => {
    stopped(); comeBack(st(), T(900)); const h = () => readRoster().fans![0]; const f0 = { v: 1, startedAt: at(900), players: {} } as FanState; writeJson(FAN_STATE(), f0);
    let s = stepDeskFan(h(), st(), T(900), env(900))!; expect(s.guildRules!.ns).toEqual(chooseRules(null)); expect(s.log.some(l => /This week I play the rules of Runaway/.test(l.msg))).toBe(true); expect(stepDeskFan(h(), st(), T(900), env(900))!.log).toHaveLength(s.log.length); // the same check twice adds nothing
    // This market has only hourly bars, so play Turtle Soup's rule (58) for this week.
    const week = s.guildRules!.week; const use = (ns: number[], i: number) => { const q = load(); const d = new Date(T(i)); const mon = new Date(Date.parse(at(i).slice(0, 10) + "T00:00:00Z") - ((d.getUTCDay() + 6) % 7) * 864e5).toISOString().slice(0, 10); q.guildRules = { week: mon, ns }; writeJson(botFiles(ID).state, q); }; expect(week).toBeTruthy();
    let i = 900; while (i < 1300 && !Object.keys(s.positions).length) { i++; use([58], i); s = stepDeskFan(h(), st(), T(i), env(i))!; } const key = Object.keys(s.positions)[0]; expect(key).toBe("BTC@1h"); expect(s.positions[key].strategyId).toMatch(/^cf58_/); expect(s.trades.filter(t => t.strategyId !== "trailing").every(t => t.entryDate >= at(900).slice(0, 13))).toBe(true);
    const entry = s.positions[key].entryDate; while (i < 1390 && s.positions[key]?.entryDate === entry) { i++; use([], i); s = stepDeskFan(h(), st(), T(i), env(i))!; } expect(s.trades.at(-1)).toMatchObject({ symbol: "BTC@1h", entryDate: entry }); expect(s.positions[key]).toBeUndefined(); // managed to its own exit
    i++; use([], i); s = stepDeskFan(h(), st(), T(i), env(i))!; expect(s.last["BTC@1h"]).toBeUndefined(); const n = s.trades.length; const back = i + 40 < 1399 ? i + 40 : 1398; use([58], back); s = stepDeskFan(h(), st(), T(back), env(back))!; expect(s.trades).toHaveLength(n); expect(Object.values(s.positions).every(p => p.entryDate >= at(back).slice(0, 13))).toBe(true); });
  test("under half the grant it plays on; with too little left it stops, and the text says it was its own money", () => {
    stopped(); comeBack(st(), T(900)); const h = readRoster().fans![0]; let s = load(); s.cash = 60; s.accountant!.lastEquity = 60; writeJson(botFiles(ID).state, s); s = stepDeskFan(h, st(), T(900), env(900))!; const go = (i: number, cash?: number) => { const q = load(); q.guildRules = { week: "x", ns: [] }; if (cash != null) q.cash = cash; writeJson(botFiles(ID).state, q); return stepDeskFan(h, st(), T(i), env(i))!; };
    const a = load().accountant!; expect(decide(a, 60)).toBeNull(); expect(stopLine(a)).toBe(25); expect(decide(a, 24)).toEqual({ kind: "fired" }); expect(settle(a, "2026-02-01T00:00", 24, { kind: "fired" })).toBe(0); expect(a.events.at(-1)!.msg).toContain("own money is too little"); expect(go(901).fired).toBeNull(); clean(); });
});
