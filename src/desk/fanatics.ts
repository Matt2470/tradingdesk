// The Chart Fanatics guild (owner, 2026-12-30: "one player that represents each video ... a new office called CHART
// FANATICS GUILD, and we will test all of them as we are doing with our players ... the idea is to find the good players").
// A trial league beside the desk: one player per video (rules in src/core/fanatics.ts, cards in config/fanatics.json), each
// with its own 250 USD of pretend money, the same engine (src/bot/bot.ts), costs, funding and random twin as our players.
// The league has its own purse: it never touches the accountant, the bank's books or the 20 seats of the desk. It only
// writes JSON files. Nothing here can send an order.
import { join } from "node:path";
import { P, ROOT, readJson, writeJson, type AssetClass, type Settings } from "../config";
import { RULES, GROUPS, fanId, fanStrategy, kitFor, ruleOf, type FanTf, type Rule } from "../core/fanatics";
import type { Bar, Ctx, Strategy } from "../core/strategies";
import type { ExitPlan } from "../core/exits";
import { equityOf, newState, step, tfOf, underlying, unitHash, type BotState, type BotTrade, type MarketView } from "../bot/bot";
import { madridDay } from "../bot/accountant";

export interface PastTest { markets: number; trades: number; from?: string; to?: string; win?: number; /** Average result in multiples of the risk, after costs. */ avgR?: number; pf?: number; /** The same with random entries, and how many of those random runs it beat (%). */ luckR?: number; beats?: number; /** Before costs. */ rawR?: number }
export interface FanCard { n: number; id: string; date: string; title: string; guest: string; name: string; about: string; does: string; changed: string; test: { old: PastTest | null; now: PastTest | null } }
export interface FanPlayer { s: BotState; twin: BotState; /** One each time the account gains another grant (500, 750, ...). */ stars: number; best: number; worstPct: number; out?: { at: string; equity: number } | null;
  /** The twin's older trades, added up (only its last 60 are kept one by one). */ twinPast?: Sums }
interface Sums { trades: number; wins: number; up: number; dn: number; r: number }
export interface FanState { v: 1; startedAt: string; at?: string; by?: string; players: Record<string, FanPlayer> }
export const FAN_STATE = () => join(P.bot, "state-fanatics.json");
export const FAN_VIEW = () => join(P.derived, "fanatics.json");
export const fanCards = (): FanCard[] => readJson<{ players: FanCard[] }>(join(ROOT, "config", "fanatics.json"), { players: [] }).players;

const SINGLE: ExitPlan = { mode: "single", tpR: [], fractions: [], trailAtr: 0 };
/** Bars a live check reads per chart: enough for every rule's memory (200-bar averages, five sessions, ten days), and quick. */
const KEEP: Record<FanTf, number> = { "15m": 2600, "30m": 1500, "1h": 3000, "4h": 1500, "1d": 1300 };
/** Every market and timeframe the league reads, for the downloads (src/pipeline.ts) and the charts. */
export function fanCharts(): { sym: string; tf: FanTf }[] { const out = new Map<string, { sym: string; tf: FanTf }>(); for (const r of RULES) for (const sym of GROUPS[r.group]) out.set(`${sym}@${r.tf}`, { sym, tf: r.tf }); return [...out.values()]; }

/** What the pipeline gives the league: charts, costs, funding, and which markets are liquid now. */
export interface FanEnv { view(sym: string, tf: FanTf): MarketView | null; cost(sym: string): number; funding(sym: string): number; liquid(sym: string): boolean; cls(sym: string): AssetClass; live(sym: string): number | undefined; by: string }
const base = (key: string) => underlying(key).split("+")[0];

/** How a rule behaves on one chart lately, for its random twin: how often it signals at the hours it signals, and its usual stop and target. */
function habits(x: Ctx, r: Rule, side: "long" | "short"): { rate: number; hours: Set<number>; stopA: number; tgtR: number } {
  return x.memo(`habits${r.n}${side}`, () => { const k = kitFor(x, r), d = side === "short" ? -1 : 1, stops: number[] = [], tgts: number[] = [], hours = new Set<number>(); let n = 0;
    for (let i = r.warmup; i < x.n; i++) { if (k.S.dir[i] !== d) continue; n++; hours.add(k.C.m[i]); const risk = d * (x.c[i] - k.S.stop[i]); stops.push(risk / k.a[i]); if (Number.isFinite(k.S.tgt[i])) tgts.push((d * (k.S.tgt[i] - x.c[i])) / risk); }
    let slots = 0; for (let i = r.warmup; i < x.n; i++) if (hours.has(k.C.m[i])) slots++; const mid = (a: number[]) => [...a].sort((p, q) => p - q)[a.length >> 1] ?? NaN;
    return { rate: slots ? n / slots : 0, hours, stopA: mid(stops), tgtR: tgts.length ? mid(tgts) : NaN }; });
}
/** The twin of a rule on one chart: the same side, hours, stop, target and exits, but it enters at random as often as the rule does. */
export function fanTwin(r: Rule, side: "long" | "short", key: string): Strategy {
  const real = fanStrategy(r, side), d = side === "short" ? -1 : 1, H = (x: Ctx) => habits(x, r, side);
  return { ...real, id: `random|${key}|${real.id}|0`, name: "Random entry", entry: (x, i) => { const h = H(x); return h.rate > 0 && h.hours.has(kitFor(x, r).C.m[i]) && unitHash(`${key}|${side}|${x.d[i]}`) < h.rate; },
    stopPrice: (x, i) => x.c[i] - d * H(x).stopA * kitFor(x, r).a[i], targetPrice: (x, i) => { const h = H(x); return Number.isFinite(h.tgtR) ? x.c[i] + d * h.tgtR * h.stopA * kitFor(x, r).a[i] : undefined; } };
}
const memo = new Map<string, Strategy | undefined>();
function lookup(id: string): Strategy | undefined {
  if (memo.has(id)) return memo.get(id); const parts = id.split("|"), m = /^cf(\d+)_(long|short)$/.exec(parts[0] === "random" ? parts[2] ?? "" : id); const r = m ? ruleOf(+m[1]) : undefined;
  const s = !r ? undefined : parts[0] === "random" ? fanTwin(r, m![2] as "long" | "short", parts[1]) : fanStrategy(r, m![2] as "long" | "short", cardName(r.n)); memo.set(id, s); return s;
}
let names: Map<number, string> | null = null; const cardName = (n: number) => (names ??= new Map(fanCards().map(c => [c.n, c.name]))).get(n) ?? `Video ${n}`;

/** Older points of the account curve become one a day, and long logs are cut: 118 accounts share one file. */
export function slim(s: BotState, logs: number): void {
  if (s.log.length > logs) s.log.splice(0, s.log.length - logs);
  const c = s.equityCurve; if (c.length > 160) { const cut = c.length - 96, old = c.slice(0, cut), kept: typeof c = []; for (let i = 0; i < old.length; i++) if (i === old.length - 1 || madridDay(old[i].d) !== madridDay(old[i + 1].d)) kept.push(old[i]); s.equityCurve = [...kept, ...c.slice(cut)]; }
}

/** One check: every player and its twin live through the bars that closed since the last one. Same data, same result. */
export function stepFanatics(st: Settings, now: number, env: FanEnv): FanState | null {
  const F = st.competition.fanatics; if (!F) return null; const stamp = new Date(now).toISOString().slice(0, 16); const f = readJson<FanState | null>(FAN_STATE(), null) ?? { v: 1 as const, startedAt: stamp, players: {} };
  const charts = new Map<string, MarketView | null>(); const chart = (sym: string, tf: FanTf) => { const k = `${sym}@${tf}`; if (!charts.has(k)) { const v = env.view(sym, tf); charts.set(k, v && v.complete.length >= 260 ? { ...v, complete: v.complete.slice(-KEEP[tf]) } : null); } return charts.get(k)!; };
  const st2: Settings = { ...st, exits: SINGLE as Settings["exits"], backtest: { ...st.backtest, maxLosingBars: 0 }, bot: { ...st.bot, maxDrawdownPct: 0, maxLeverage: F.grossX, maxPositions: 99, maxPerGroup: 99, riskPctPerTrade: F.riskPct } }; delete (st2.bot as { lev?: unknown }).lev;
  for (const r of RULES) {
    const id = String(r.n); const p: FanPlayer = f.players[id] ??= { s: newState(F.grant, stamp), twin: newState(F.grant, stamp), stars: 0, best: F.grant, worstPct: 0 }; if (p.out) continue;
    const market: Record<string, MarketView> = {}, allowed: Record<string, string[]> = {}, twins: Record<string, string[]> = {}, core: Record<string, { ids: string[]; riskPct: number; exits: ExitPlan; maxX: number }> = {};
    for (const sym of GROUPS[r.group]) { const v = chart(sym, r.tf); if (!v) continue; const key = `${sym}@${r.tf}`, ids = r.sides.map(q => fanId(r.n, q)); market[key] = v; const ok = env.liquid(sym);
      allowed[key] = ok ? ids : []; twins[key] = ok ? ids.map(q => `random|${key}|${q}|0`) : []; core[key] = { ids, riskPct: F.riskPct, exits: SINGLE, maxX: F.maxX };
      if (r.tf === "1d" || r.tf === "4h") { const h = chart(base(sym), "1h"); if (h && (p.s.positions[key] || p.twin.positions[key] || p.s.pending[key] || p.twin.pending[key])) market[`${sym}@1h`] = h; } } // hourly closes keep a swing position's value fresh
    const o = { now, costBps: (k: string) => env.cost(base(k)), funding: (k: string) => env.funding(base(k)), lookup, fastExit: false, weekendPause: false, dayEnd: false, maxSlipAtr: 0, minRiskCosts: F.costGate, writeR: true, core: { charts: core as never, grossX: F.grossX } };
    step(p.s, market, allowed, st2, o); step(p.twin, market, twins, st2, o);
    const px = (k: string) => env.live(base(k)) ?? market[k]?.partial?.c ?? market[k]?.complete.at(-1)?.c; const eq = equityOf(p.s, px); p.best = Math.max(p.best, eq); p.worstPct = Math.min(p.worstPct, +((eq / p.best - 1) * 100).toFixed(2));
    const stars = Math.max(0, Math.floor(eq / F.grant) - 1); if (stars > p.stars) { p.stars = stars; p.s.log.push({ d: stamp, msg: `Star number ${stars}: my account reached ${(F.grant * (stars + 1)).toFixed(0)} USD.` }); }
    if (eq <= F.grant * F.stopAt) { step(p.s, market, {}, st2, { ...o, flatten: "guild-stop" }); p.s.pending = {}; const left = equityOf(p.s, px); p.out = { at: stamp, equity: +left.toFixed(2) }; p.s.log.push({ d: stamp, msg: `My account fell to half: I am out of the guild with ${left.toFixed(2)} USD.` }); }
    slim(p.s, 60); slim(p.twin, 1); if (p.twin.trades.length > 60) p.twinPast = addUp(p.twin.trades.splice(0, p.twin.trades.length - 60), p.twinPast); for (const s of [p.s, p.twin]) for (const k of Object.keys(s.last)) if (k.endsWith("@1h") && r.tf !== "1h" && !market[k]) delete s.last[k];
  }
  f.at = new Date(now).toISOString(); f.by = env.by; writeJson(FAN_STATE(), f); writeJson(FAN_VIEW(), fanView(st, f, env)); return f;
}

/** The account at evenly spaced moments of its life (the stored points are a day apart at first and 15 minutes apart at the end). */
export function even(c: { d: string; equity: number }[], n: number): { d: string; equity: number }[] {
  if (c.length < 3) return c.map(q => ({ d: q.d, equity: q.equity })); const T = (d: string) => Date.parse(d.length === 10 ? d + "T00:00:00Z" : d.slice(0, 16) + ":00Z"), a = T(c[0].d), z = T(c[c.length - 1].d); const out: { d: string; equity: number }[] = []; let i = 0;
  for (let k = 0; k < n; k++) { const t = a + ((z - a) * k) / (n - 1); while (i + 1 < c.length && T(c[i + 1].d) <= t) i++; out.push({ d: new Date(t).toISOString().slice(0, 16), equity: c[i].equity }); } return out;
}
/** Whole trades: these players close in one go, so each line is a trade. */
export interface TradeRecord { trades: number; wins: number; pnl: number; pf: number; avgR: number }
type Closed = Pick<BotTrade, "pnl" | "r" | "funding">;
function addUp(trades: Closed[], past?: Sums): Sums { const s = { trades: 0, wins: 0, up: 0, dn: 0, r: 0, ...past }; for (const t of trades) { const v = t.pnl - (t.funding ?? 0); s.trades++; if (v > 0) { s.wins++; s.up += v; } else s.dn -= v; s.r += t.r ?? 0; } return s; }
export function recordOf(trades: Closed[], past?: Sums): TradeRecord { const { trades: n, wins, up, dn, r } = addUp(trades, past); return { trades: n, wins, pnl: +(up - dn).toFixed(2), pf: dn > 0 ? +(up / dn).toFixed(2) : up > 0 ? 99 : 0, avgR: n ? +(r / n).toFixed(3) : 0 }; }
export type Verdict = "good" | "even" | "losing" | "early" | "out";
/** The label on a card. A verdict needs `minTrades` trades; "good" also has to beat the random twin. */
export function verdictOf(r: TradeRecord, resultPct: number, twinPct: number, out: boolean, minTrades: number): Verdict { return out ? "out" : r.trades < minTrades ? "early" : r.pnl > 0 && r.pf >= 1.2 && resultPct > twinPct ? "good" : r.pnl < 0 ? "losing" : "even"; }
/** What the old tests say, in one word: it made money after costs in both periods, in one of them, or in none. */
export function pastOf(t: FanCard["test"]): "both" | "one" | "none" | "few" { const ok = (q: PastTest | null) => !!q && q.trades >= 30 && (q.avgR ?? 0) > 0 && (q.pf ?? 0) > 1; const n = (t.old?.trades ?? 0) + (t.now?.trades ?? 0); if (n < 60) return "few"; return ok(t.old) && ok(t.now) ? "both" : ok(t.old) || ok(t.now) ? "one" : "none"; }

function openOf(s: BotState, px: (k: string) => number | undefined) { return Object.entries(s.positions).map(([k, q]) => { const now = px(k) ?? q.entry, d = q.side === "short" ? -1 : 1; return { key: k, symbol: base(k), tf: tfOf(k), side: q.side, qty: q.qty, entry: q.entry, entryDate: q.entryDate, now, pnl: +(d * q.qty * (now - q.entry) - (q.funding ?? 0)).toFixed(2), size: +(q.qty * now).toFixed(2), stop: q.stop, target: q.target ?? null }; }); }
function fanView(st: Settings, f: FanState, env: FanEnv) {
  const F = st.competition.fanatics!; const px = (tf: string) => (k: string) => env.live(base(k)) ?? env.view(base(k), "1h")?.complete.at(-1)?.c ?? env.view(underlying(k), tf as FanTf)?.complete.at(-1)?.c;
  const players = RULES.map(r => { const p = f.players[String(r.n)]; const look = px(r.tf); const eq = p.out?.equity ?? equityOf(p.s, look), te = equityOf(p.twin, look); const rec = recordOf(p.s.trades), tr = recordOf(p.twin.trades, p.twinPast); const res = +((eq / F.grant - 1) * 100).toFixed(2), tw = +((te / F.grant - 1) * 100).toFixed(2); const last = p.s.trades.at(-1);
    return { n: r.n, tf: r.tf, markets: GROUPS[r.group].length, sides: r.sides, equity: +eq.toFixed(2), resultPct: res, ...rec, twin: { resultPct: tw, trades: tr.trades, avgR: tr.avgR }, stars: p.stars, worstPct: p.worstPct, out: p.out ?? null, verdict: verdictOf(rec, res, tw, !!p.out, F.minTrades), open: p.out ? [] : openOf(p.s, look), waiting: Object.entries(p.s.pending).filter(([, q]) => q.type === "entry").map(([k, q]) => ({ symbol: base(k), tf: tfOf(k), side: q.strategyId.endsWith("short") ? "short" : "long" })),
      last: last ? { symbol: base(last.symbol), side: last.side, exitDate: last.exitDate, pnl: +(last.pnl - (last.funding ?? 0)).toFixed(2), r: last.r ?? null } : null, curve: even(p.s.equityCurve, 40) }; });
  const live = players.filter(p => !p.out), sum = (g: (p: (typeof players)[number]) => number) => +players.reduce((t, p) => t + g(p), 0).toFixed(2);
  return { at: f.at, by: f.by, startedAt: f.startedAt, rules: { grant: F.grant, riskPct: F.riskPct, stopAt: F.grant * F.stopAt, minTrades: F.minTrades, costGate: F.costGate, maxX: F.maxX, grossX: F.grossX }, totals: { players: players.length, playing: live.length, purse: players.length * F.grant, equity: sum(p => p.equity), trades: sum(p => p.trades), open: sum(p => p.open.length), winning: players.filter(p => p.resultPct > 0).length, good: players.filter(p => p.verdict === "good").length }, players };
}
/** One player's page: its trades, its log and its curve, straight from the ledger. */
export function fanDetail(n: number) { const f = readJson<FanState | null>(FAN_STATE(), null), p = f?.players[String(n)], r = ruleOf(n); if (!p || !r) return null;
  return { trades: [...p.s.trades].slice(-200).reverse().map(t => ({ symbol: base(t.symbol), tf: tfOf(t.symbol), side: t.side, entryDate: t.entryDate, exitDate: t.exitDate, entry: t.entry, exit: t.exit, qty: t.qty, pnl: +(t.pnl - (t.funding ?? 0)).toFixed(2), r: t.r ?? null, reason: t.reason })), log: [...p.s.log].reverse(), curve: even(p.s.equityCurve, 160), twinCurve: p.twin.equityCurve, markets: [...GROUPS[r.group]], checked: p.s.checked ?? null }; }

/** SPY's daily bars with the VIX's close in the volume column (the player of the fear index reads it there). */
export function withVix(spy: Bar[], vix: Bar[]): Bar[] { const v = new Map(vix.map(b => [b.d, b.c])); return spy.filter(b => v.has(b.d)).map(b => ({ ...b, v: v.get(b.d)! })); }
