// The Chart Fanatics guild (owner, 2026-12-30: "one player that represents each video ... a new office called CHART
// FANATICS GUILD, and we will test all of them as we are doing with our players ... the idea is to find the good players").
// A trial league beside the desk: one player per video (rules in src/core/fanatics.ts, cards in config/fanatics.json), each
// with its own 250 USD of pretend money, the same engine (src/bot/bot.ts), costs, funding and random twin as our players.
// The league has its own purse: it never touches the accountant, the bank's books or the 20 seats of the desk. It only
// writes JSON files. Nothing here can send an order.
import { join } from "node:path";
import { P, readJson, writeJson, type AssetClass, type Settings } from "../config";
import { RULES, GROUPS, fanId, fanStrategy, kitFor, ruleOf, type FanTf, type Rule } from "../core/fanatics";
import type { Bar, Ctx, Strategy } from "../core/strategies";
import type { ExitPlan } from "../core/exits";
import { equityOf, newState, step, tfOf, underlying, unitHash, type BotOpts, type BotState, type BotTrade, type MarketView } from "../bot/bot";
import { debtFree, madridDay, newAccountant } from "../bot/accountant";
import { fanBot, fanCard, fanCards, fanSeat, pastOf, type FanHire } from "./fancards";
import { ROSTER, bankOf, botFiles, deskFull, readRoster, rulesOf } from "./roster";
export { fanCards, pastOf, type FanCard, type PastTest } from "./fancards";

export interface FanPlayer { s: BotState; twin: BotState; /** One each time the account gains another grant (500, 750, ...). */ stars: number; best: number; worstPct: number; out?: { at: string; equity: number } | null;
  /** The owner brought it to the desk: its trial closed at `at`; `left` when it no longer sits there. */ desk?: { id: string; at: string; equity: number; left?: { at: string; why: string; resultPct: number } } | null;
  /** The twin's older trades, added up (only its last 60 are kept one by one). */ twinPast?: Sums }
interface Sums { trades: number; wins: number; up: number; dn: number; r: number }
export interface FanState { v: 1; startedAt: string; at?: string; by?: string; players: Record<string, FanPlayer> }
export const FAN_STATE = () => join(P.bot, "state-fanatics.json");
export const FAN_VIEW = () => join(P.derived, "fanatics.json");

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

/** The charts of one check, read once and cut to what the rules need. */
const CHARTS = new WeakMap<FanEnv, Map<string, MarketView | null>>();
function chartOf(env: FanEnv, sym: string, tf: FanTf): MarketView | null {
  const m = CHARTS.get(env) ?? CHARTS.set(env, new Map()).get(env)!; const k = `${sym}@${tf}`;
  if (!m.has(k)) { const v = env.view(sym, tf); m.set(k, v && v.complete.length >= 260 ? { ...v, complete: v.complete.slice(-KEEP[tf]) } : null); } return m.get(k)!;
}
type League = NonNullable<Settings["competition"]["fanatics"]>;
/** What a player trades with, in the guild and at the desk alike: its markets, its rule on each, its twin's, and its size. A
 *  player with several rules has them all on the charts they share; a rule it no longer uses is there only while a trade of it is open. */
function kitOfPlayer(rules: Rule[], env: FanEnv, F: League, riskPct: number, held: BotState[]) {
  const market: Record<string, MarketView> = {}, allowed: Record<string, string[]> = {}, twins: Record<string, string[]> = {}, core: Record<string, { ids: string[]; riskPct: number; exits: ExitPlan; maxX: number }> = {};
  for (const r of rules) for (const sym of GROUPS[r.group]) { const v = chartOf(env, sym, r.tf); if (!v) continue; const key = `${sym}@${r.tf}`, ids = r.sides.map(q => fanId(r.n, q)); market[key] = v; const ok = env.liquid(sym);
    allowed[key] = [...(allowed[key] ?? []), ...(ok ? ids : [])]; twins[key] = [...(twins[key] ?? []), ...(ok ? ids.map(q => `random|${key}|${q}|0`) : [])]; core[key] = { ids: [...(core[key]?.ids ?? []), ...ids], riskPct, exits: SINGLE, maxX: F.maxX };
    if (r.tf === "1d" || r.tf === "4h") { const h = chartOf(env, base(sym), "1h"); if (h && held.some(s => s.positions[key] || s.pending[key])) market[`${sym}@1h`] ??= h; } } // hourly closes keep a swing position's value fresh
  for (const s of held) for (const [key, p] of Object.entries(s.positions)) if (!core[key]) { const v = chartOf(env, underlying(key), tfOf(key) as FanTf); if (v) { market[key] = v; allowed[key] = []; twins[key] = []; core[key] = { ids: [p.strategyId], riskPct, exits: SINGLE, maxX: F.maxX }; } }
  const o: BotOpts = { costBps: k => env.cost(base(k)), funding: k => env.funding(base(k)), lookup, fastExit: false, weekendPause: false, dayEnd: false, maxSlipAtr: 0, minRiskCosts: F.costGate, writeR: true, core: { charts: core, grossX: F.grossX } };
  return { market, allowed, twins, o, px: (k: string) => env.live(base(k)) ?? market[k]?.partial?.c ?? market[k]?.complete.at(-1)?.c };
}
/** The settings the engine reads for these players: single exits, no time stop, no circuit breaker, size from the risk. */
function fanSettings(st: Settings, F: League): Settings { const st2: Settings = { ...st, exits: SINGLE as Settings["exits"], backtest: { ...st.backtest, maxLosingBars: 0 }, bot: { ...st.bot, maxDrawdownPct: 0, maxLeverage: F.grossX, maxPositions: 99, maxPerGroup: 99, riskPctPerTrade: F.riskPct } }; delete (st2.bot as { lev?: unknown }).lev; return st2; }
const stampOf = (now: number) => new Date(now).toISOString().slice(0, 16);
const forgetHours = (s: BotState, r: Rule, market: Record<string, MarketView>) => { for (const k of Object.keys(s.last)) if (k.endsWith("@1h") && r.tf !== "1h" && !market[k]) delete s.last[k]; };

/** One check: every player and its twin live through the bars that closed since the last one. Same data, same result. */
export function stepFanatics(st: Settings, now: number, env: FanEnv): FanState | null {
  const F = st.competition.fanatics; if (!F) return null; const stamp = stampOf(now); const f = readJson<FanState | null>(FAN_STATE(), null) ?? { v: 1 as const, startedAt: stamp, players: {} }; const st2 = fanSettings(st, F);
  for (const r of RULES) {
    const id = String(r.n); const p: FanPlayer = f.players[id] ??= { s: newState(F.grant, stamp), twin: newState(F.grant, stamp), stars: 0, best: F.grant, worstPct: 0 }; if (p.out || p.desk) continue;
    const { market, allowed, twins, o: o0, px } = kitOfPlayer([r], env, F, F.riskPct, [p.s, p.twin]); const o = { ...o0, now };
    step(p.s, market, allowed, st2, o); step(p.twin, market, twins, st2, o);
    const eq = equityOf(p.s, px); p.best = Math.max(p.best, eq); p.worstPct = Math.min(p.worstPct, +((eq / p.best - 1) * 100).toFixed(2));
    const stars = Math.max(0, Math.floor(eq / F.grant) - 1); if (stars > p.stars) { p.stars = stars; p.s.log.push({ d: stamp, msg: `Star number ${stars}: my account reached ${(F.grant * (stars + 1)).toFixed(0)} USD.` }); }
    if (eq <= F.grant * F.stopAt) { step(p.s, market, {}, st2, { ...o, flatten: "guild-stop" }); p.s.pending = {}; const left = equityOf(p.s, px); p.out = { at: stamp, equity: +left.toFixed(2) }; p.s.log.push({ d: stamp, msg: `My account fell to half: I am out of the guild with ${left.toFixed(2)} USD.` }); }
    slim(p.s, 60); slim(p.twin, 1); if (p.twin.trades.length > 60) p.twinPast = addUp(p.twin.trades.splice(0, p.twin.trades.length - 60), p.twinPast); for (const s of [p.s, p.twin]) forgetHours(s, r, market);
  }
  f.at = new Date(now).toISOString(); f.by = env.by; writeJson(FAN_STATE(), f); writeJson(FAN_VIEW(), fanView(st, f, env)); return f;
}

// ---- From the guild to the desk (owner, 2026-12-30: a "Bring to the desk" button for a guild player that proves itself) ----
/** The owner's order in the answers file: hire-cf-<n>. */
export const fanOrder = (n: number) => `hire-cf-${n}`;
/** Carry out the owner's orders: the player's trial closes at the latest prices and it starts at the desk with a loan of its
 *  own from the accountant, as every hire does, playing the same rules, costs and sizes. It waits while the desk is full or
 *  this week's budget has no grant left. Returns the orders that are done (the caller takes them out of the answers). */
export function bringToDesk(st: Settings, now: number, env: FanEnv, answers: Record<string, { answer: string }>): string[] {
  const F = st.competition.fanatics; const orders = Object.keys(answers).filter(k => /^hire-cf-\d+$/.test(k)); if (!F || !orders.length) return []; const f = readJson<FanState | null>(FAN_STATE(), null); if (!f) return [];
  const done: string[] = []; const stamp = stampOf(now), g = st.competition.startGrant;
  for (const k of orders) { const n = Number(k.slice(8)), r = ruleOf(n), c = fanCard(n), p = f.players[String(n)]; const roster = readRoster(); const mine = (roster.fans ?? []).filter(h => h.n === n);
    if (answers[k].answer !== "yes" || !r || !c || !p || p.out || mine.some(h => !h.firedAt)) { done.push(k); continue; } // taken back, or there is nobody to bring
    if (deskFull(st) || bankOf(st).available < g) continue;
    if (!p.desk) { const { market, o, px } = kitOfPlayer([r], env, F, F.riskPct, [p.s, p.twin]); const st2 = fanSettings(st, F); for (const s of [p.s, p.twin]) { step(s, market, {}, st2, { ...o, now, flatten: "to-desk" }); s.pending = {}; }
      p.s.log.push({ d: stamp, msg: `The owner brought me to the desk. My trial ends here with ${equityOf(p.s, px).toFixed(2)} USD.` }); p.desk = { id: "", at: stamp, equity: +equityOf(p.s, px).toFixed(2) }; }
    const pct = (s: BotState) => +((s.cash / s.startEquity - 1) * 100).toFixed(2); const rec = recordOf(p.s.trades);
    const h: FanHire = { id: fanSeat(n, mine.length), n, name: c.name, hiredAt: stamp, trial: { trades: rec.trades, resultPct: pct(p.s), twinPct: pct(p.twin), from: p.s.startedAt } }; p.desk = { id: h.id, at: p.desk.at, equity: p.desk.equity };
    const a = newAccountant(g, stamp, rulesOf(st)); a.events.push({ d: stamp, kind: "hired", badges: 0, msg: `${c.name} came from the Chart Fanatics guild with a ${g} USD loan.` });
    const s: BotState = { ...newState(g, stamp), accountant: a, side: fanBot(h).side, persona: { name: c.name, recruit: 1, slot: h.id }, playbook: [], twin: newState(g, stamp) }; s.log.push({ d: stamp, msg: `${c.name} sits down at the desk with a ${g} USD loan from the accountant.` });
    writeJson(botFiles(h.id).state, s); if (!roster.used.includes(c.name)) roster.used.push(c.name); writeJson(ROSTER(), { ...roster, fans: [...(roster.fans ?? []), h] }); writeJson(FAN_STATE(), f); done.push(k); }
  return done;
}
// ---- A player that may use every rule of the guild (owner, 2026-12-31, for The Good of Trailing Bulls: "he must be back as it
// was and continue the race ... he can use any strategy of the fanatics guild now") ----
/** At most this many rules at once. */
export const MAX_RULES = 8;
/** A rule's old tests in one number: the average result in multiples of the risk, after costs, over both (at most 300 trades of
 *  each count, and 100 trades at zero are added, so a short test stays near zero). Only used to put the better rules first. */
export function scoreOf(n: number): number { const c = fanCard(n); let sum = 0, w = 0; for (const t of [c?.test.old, c?.test.now]) if (t?.trades) { const m = Math.min(300, t.trades); sum += m * (t.avgR ?? 0); w += m; } return w ? +(sum / (w + 100)).toFixed(4) : 0; }
const lastPct = (s: BotState) => ((s.equityCurve.at(-1)?.equity ?? s.startEquity) / s.startEquity - 1) * 100;
/** The rules it may play this week. A rule qualifies when it held up in both old tests, or when its player in the guild is
 *  "Good so far" (30 trades, a profit after costs, ahead of its random twin) and the old tests together made money too: one
 *  good week does not outweigh thousands of old trades. It goes when its player is losing after 30 trades or is out, or when
 *  this player lost money with it over 30 trades of its own. An empty list is valid: then it waits. */
export function chooseRules(f: FanState | null, own: BotTrade[] = [], minTrades = 30): number[] {
  return RULES.map(r => r.n).filter(n => { const c = fanCard(n), p = f?.players[String(n)]; if (!c) return false; const live = p ? verdictOf(recordOf(p.s.trades), lastPct(p.s), lastPct(p.twin), !!p.out, minTrades) : "early";
    const re = new RegExp(`^cf${n}_`), mine = recordOf(own.filter(t => re.test(t.strategyId))); if (live === "losing" || live === "out" || (mine.trades >= minTrades && mine.pnl <= 0)) return false; return pastOf(c.test) === "both" || (live === "good" && scoreOf(n) > 0); })
    .sort((x, y) => scoreOf(y) - scoreOf(x) || x - y).slice(0, MAX_RULES);
}
const mondayOf = (now: number) => { const d = madridDay(stampOf(now)); const t = Date.parse(d + "T00:00:00Z"); return new Date(t - ((new Date(t).getUTCDay() + 6) % 7) * 864e5).toISOString().slice(0, 10); };
const listed = (names: string[]) => names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
/** The owner's comebacks (competition.comebacks), each carried out once: a stopped player that had repaid its loan takes back
 *  the money the bank took from it at the stop. The account goes on as it was, with its trades, stars and index; the positions
 *  closed at the stop stay closed (append-only). It needs the player's own file, so only the machine that has it can do it. */
export function comeBack(st: Settings, now: number): string[] {
  const done: string[] = []; const stamp = stampOf(now);
  for (const c of st.competition.comebacks ?? []) { const roster = readRoster(); if ((roster.fans ?? []).some(h => h.id === c.id) || deskFull(st)) continue;
    const rec = roster.fired.find(x => x.slot === c.id), s = readJson<BotState | null>(botFiles(c.id).state, null), a = s?.accountant; if (!rec || !s?.fired || !a) continue;
    const ev = [...a.events].reverse().find(e => e.kind === "fired"), pool = ev?.equity ?? 0; if (!(a.repaid >= a.startGrant - 0.01) || (a.recovered ?? 0) > 0.005 || (a.writtenOff ?? 0) > 0.005 || !(pool > 0)) continue; // only a player that owed nothing
    a.returned = Math.max(0, (a.returned ?? 0) - pool); a.recovered = 0; a.writtenOff = 0; a.strikes = 0; a.lastEquity = pool; s.cash = pool; s.peak = pool; s.positions = {}; s.pending = {}; s.last = {};
    for (const p of s.equityCurve) if (p.d >= s.fired.at.slice(0, 13) && p.equity === 0) p.equity = +pool.toFixed(2); // the account was not worth nothing: its money was at the bank
    const msg = `Back in the race: the loan was repaid, so the ${pool.toFixed(2)} USD the bank took at the stop was this player's own money. The bank gave it back; the trades closed then stay closed. From now on it may use any rule of the Chart Fanatics guild.`;
    a.events.push({ d: stamp, kind: "unfire", amount: -+pool.toFixed(2), badges: a.badges, msg }); s.log.push({ d: stamp, msg }); s.fired = null; delete s.evil; s.twin = newState(+pool.toFixed(2), stamp); s.persona ??= { name: rec.name, recruit: 1, slot: c.id };
    const old = [...(roster.evil ?? []), ...(roster.guests ?? [])].find(h => h.id === c.id); const h: FanHire = { id: c.id, n: 0, name: rec.name, hiredAt: rec.hiredAt, free: { at: stamp, equity: +pool.toFixed(2), index: a.index }, ...(old?.good ? { good: old.good } : {}), ...(old?.of ? { of: old.of } : {}) };
    writeJson(botFiles(c.id).state, s); writeJson(ROSTER(), { ...roster, fired: roster.fired.filter(x => x !== rec), fans: [...(roster.fans ?? []), h] }); done.push(c.id); }
  return done;
}
/** One check of a guild player at the desk: its account and its random twin at the same size. Same rules as in the guild,
 *  with the accountant's on top (star at twice the loan, out at half, interest); no strikes for quiet weeks, because its
 *  rules are what is being tested. Null when its account is not here: a GitHub run whose copy of the data was written by
 *  older code leaves it to the PC instead of starting it again. */
export function stepDeskFan(h: FanHire, st: Settings, now: number, env: FanEnv, orders: { fire?: boolean; closeKeys?: string[]; payout?: boolean } = {}): BotState | null {
  const F = st.competition.fanatics, s = readJson<BotState | null>(botFiles(h.id).state, null); if (!F || !s?.accountant || (!h.free && !ruleOf(h.n))) return null; if (s.fired) return s; const stamp = stampOf(now);
  // Its own money (competition.ownMoney): once the loan is repaid every trade is bigger, as for everyone at the desk.
  const own = st.competition.ownMoney && debtFree(s.accountant) ? st.competition.ownMoney.size : 1; if (own > 1 && !s.ownNoted) { s.ownNoted = true; s.log.push({ d: stamp, msg: `My loan is repaid: from now on I trade my own money, with ${own}x bigger trades.` }); }
  if (h.free) { const week = mondayOf(now); if (s.guildRules?.week !== week) { const ns = chooseRules(readJson<FanState | null>(FAN_STATE(), null), s.trades, F.minTrades); const was = new Set(s.guildRules?.ns ?? []); const same = ns.length === was.size && ns.every(n => was.has(n)); s.guildRules = { week, ns };
    if (!same) s.log.push({ d: stamp, msg: ns.length ? `This week I play the rules of ${listed(ns.map(cardName))}: the ones that held up best in the Chart Fanatics guild.` : "No rule of the Chart Fanatics guild holds up this week, so I wait." }); } }
  const rules = h.free ? s.guildRules!.ns.map(n => ruleOf(n)!).filter(Boolean) : [ruleOf(h.n)!];
  const tw = (s.twin ??= newState(s.startEquity, s.startedAt)); const { market, allowed, twins, o } = kitOfPlayer(rules, env, F, F.riskPct * own, [s, tw]); const st0 = fanSettings(st, F); const st2: Settings = { ...st0, competition: { ...st0.competition, minTradesPerWeek: 0 } };
  // A chart that was away (a rule not used for a while) starts at its newest bar: its past is never traded afterwards.
  if (h.free) for (const q of [s, tw]) for (const k of Object.keys(q.last)) if (!market[k]) delete q.last[k];
  step(s, market, allowed, st2, { ...o, now, ...orders }); step(tw, market, twins, st2, { ...o, now }); if (!h.free) for (const q of [s, tw]) forgetHours(q, rules[0], market); if (s.checked) s.checked.by = env.by;
  const fired = s.fired as BotState["fired"]; // nobody takes this seat after it: it is simply free again
  if (fired) { const plain = (t: string) => t.replace(/ A recruit takes this seat[^.]*\./, ""); fired.reason = plain(fired.reason); const ev = s.accountant.events.at(-1); if (ev) ev.msg = plain(ev.msg); const l = s.log.at(-1); if (l) l.msg = plain(l.msg); }
  writeJson(botFiles(h.id).state, s); return s;
}
/** The guild's page of a player that left the desk says so, and the owner may bring it again. */
export function leftDesk(st: Settings, env: FanEnv, h: FanHire, why: string, resultPct: number): void { const f = readJson<FanState | null>(FAN_STATE(), null), p = f?.players[String(h.n)]; if (!f || !p?.desk || p.desk.id !== h.id || !h.firedAt) return; p.desk.left = { at: h.firedAt, why, resultPct: +resultPct.toFixed(2) }; writeJson(FAN_STATE(), f); writeJson(FAN_VIEW(), fanView(st, f, env)); }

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

function openOf(s: BotState, px: (k: string) => number | undefined) { return Object.entries(s.positions).map(([k, q]) => { const now = px(k) ?? q.entry, d = q.side === "short" ? -1 : 1; return { key: k, symbol: base(k), tf: tfOf(k), side: q.side, qty: q.qty, entry: q.entry, entryDate: q.entryDate, now, pnl: +(d * q.qty * (now - q.entry) - (q.funding ?? 0)).toFixed(2), size: +(q.qty * now).toFixed(2), stop: q.stop, target: q.target ?? null }; }); }
function fanView(st: Settings, f: FanState, env: FanEnv) {
  const F = st.competition.fanatics!; const px = (tf: string) => (k: string) => env.live(base(k)) ?? env.view(base(k), "1h")?.complete.at(-1)?.c ?? env.view(underlying(k), tf as FanTf)?.complete.at(-1)?.c;
  const players = RULES.map(r => { const p = f.players[String(r.n)]; const look = px(r.tf); const eq = p.out?.equity ?? equityOf(p.s, look), te = equityOf(p.twin, look); const rec = recordOf(p.s.trades), tr = recordOf(p.twin.trades, p.twinPast); const res = +((eq / F.grant - 1) * 100).toFixed(2), tw = +((te / F.grant - 1) * 100).toFixed(2); const last = p.s.trades.at(-1);
    return { n: r.n, tf: r.tf, markets: GROUPS[r.group].length, sides: r.sides, equity: +eq.toFixed(2), resultPct: res, ...rec, twin: { resultPct: tw, trades: tr.trades, avgR: tr.avgR }, stars: p.stars, worstPct: p.worstPct, out: p.out ?? null, verdict: verdictOf(rec, res, tw, !!p.out, F.minTrades), desk: p.desk ?? null, open: p.out || p.desk ? [] : openOf(p.s, look), waiting: Object.entries(p.s.pending).filter(([, q]) => q.type === "entry").map(([k, q]) => ({ symbol: base(k), tf: tfOf(k), side: q.strategyId.endsWith("short") ? "short" : "long" })),
      last: last ? { symbol: base(last.symbol), side: last.side, exitDate: last.exitDate, pnl: +(last.pnl - (last.funding ?? 0)).toFixed(2), r: last.r ?? null } : null, curve: even(p.s.equityCurve, 40) }; });
  const live = players.filter(p => !p.out && !p.desk), sum = (g: (p: (typeof players)[number]) => number) => +players.reduce((t, p) => t + g(p), 0).toFixed(2);
  return { at: f.at, by: f.by, startedAt: f.startedAt, rules: { grant: F.grant, riskPct: F.riskPct, stopAt: F.grant * F.stopAt, minTrades: F.minTrades, costGate: F.costGate, maxX: F.maxX, grossX: F.grossX }, totals: { players: players.length, playing: live.length, desk: players.filter(p => p.desk && !p.desk.left).length, purse: players.length * F.grant, equity: sum(p => p.equity), trades: sum(p => p.trades), open: sum(p => p.open.length), winning: players.filter(p => p.resultPct > 0).length, good: players.filter(p => p.verdict === "good").length }, players };
}
/** One player's page: its trades, its log and its curve, straight from the ledger. */
export function fanDetail(n: number) { const f = readJson<FanState | null>(FAN_STATE(), null), p = f?.players[String(n)], r = ruleOf(n); if (!p || !r) return null;
  return { trades: [...p.s.trades].slice(-200).reverse().map(t => ({ symbol: base(t.symbol), tf: tfOf(t.symbol), side: t.side, entryDate: t.entryDate, exitDate: t.exitDate, entry: t.entry, exit: t.exit, qty: t.qty, pnl: +(t.pnl - (t.funding ?? 0)).toFixed(2), r: t.r ?? null, reason: t.reason })), log: [...p.s.log].reverse(), curve: even(p.s.equityCurve, 160), twinCurve: p.twin.equityCurve, markets: [...GROUPS[r.group]], checked: p.s.checked ?? null }; }

/** SPY's daily bars with the VIX's close in the volume column (the player of the fear index reads it there). */
export function withVix(spy: Bar[], vix: Bar[]): Bar[] { const v = new Map(vix.map(b => [b.d, b.c])); return spy.filter(b => v.has(b.d)).map(b => ({ ...b, v: v.get(b.d)! })); }
