// The paper bots: simulated margin accounts that follow the app's own signals with fake money.
// They NEVER send an order anywhere. They only write JSON files under data/bot.
// A bot watches many "markets": one per symbol and timeframe, keyed "SYMBOL@tf" (for example "BTC@15m").
// Invariants (tests/bot.test.ts): append-only trade list; running a step twice on the same data changes nothing;
// signals come from finished bars only and fill at the next bar's open, exactly like the backtester;
// bars of different timeframes are processed in the order they closed; at most one position per symbol;
// total exposure never exceeds bot.maxLeverage times the account value at the moment of entry;
// positions close by the shared exit engine (src/core/exits.ts): stop, take-profits in steps, trailing stop;
// a fall of bot.maxDrawdownPct from the account's peak closes everything and halts the bot until the owner resumes it.
// Accounting: `cash` is the realised balance. Opening a position does not move cash; closing adds its profit or loss.
import { buildCtx, I, strategyById, type Bar, type Strategy } from "../core/strategies";
import { barEndMs, type Timeframe } from "../data/prices";
import type { Settings, AssetClass, TradeLeverage } from "../config";
import { decide, settle, track, countTrade, accrue, weekendPaused, madridDay, payOut, DEFAULT_RULES, type Accountant } from "./accountant";
import { MIN_TARGET_R } from "../core/backtest";
import { DEFAULT_EXITS, openLegs, onBar, onClose, nextTarget, nextStop, type Legs } from "../core/exits";

export interface BotPosition { side: "long" | "short"; qty: number; entry: number; entryDate: string; stop: number; target?: number | null; strategyId: string; held: number;
  /** Paper competition: the leverage it was opened with (margin = value / lev). */ lev?: number;
  /** Opened by the desk's base system (BotOpts.core): it keeps the exits that were tested, whatever the player's genes say. */ core?: boolean;
  /** The 5-minute bar that signalled a fast exit (it closes at the next 5-minute open). */ fastAt?: string;
  /** Size at entry; qty shrinks as take-profits fill. */ qty0?: number; /** Profit of the parts already closed. */ realized?: number; /** Funding paid (+) or received (-) so far, and when it was last charged (ms). */ funding?: number; fundingAt?: number; /** Next price where part of it closes at a loss, and its name (SL1, SL2, SL3, rising stop). */ nextStop?: { px: number; name: string }; /** Exit engine state (stop, take-profits filled, trailing). */ legs?: Legs; /** Pyramid gene: already added to once. */ added?: boolean }
export interface BotPending { type: "entry" | "exit"; signalDate: string; strategyId: string; stopDist?: number; stopPrice?: number; reason?: string; /** Entry signals: the signal bar's close and ATR (14), for the slippage cap. */ signalPx?: number; atr?: number; /** Take-profit price known at the signal (strategies with targetPrice). */ targetPrice?: number }
export interface BotTrade { symbol: string; side: "long" | "short"; strategyId: string; entryDate: string; exitDate: string; entry: number; exit: number; qty: number; pnl: number; retPct: number; reason: string; /** Funding paid over the whole trade (on its last part only); already in cash, not in pnl. */ funding?: number; /** In words: why it closed (ready-made bots write their own). */ explain?: string; /** Result in multiples of what the whole trade risked at its stop (the Chart Fanatics guild). */ r?: number }
export interface BotState {
  startedAt: string; startEquity: number; cash: number; peak?: number; halted?: { at: string; reason: string } | null;
  positions: Record<string, BotPosition>; pending: Record<string, BotPending>; last: Record<string, string>;
  /** The latest bar moment this bot has already lived through (ms). A weekend-pause moment older than it is stale. */ clockMs?: number;
  /** Its charts at the last check, to log when they change. */ playbookSig?: string;
  trades: BotTrade[]; equityCurve: { d: string; equity: number }[]; log: { d: string; msg: string }[];
  /** Heartbeat: when the bot last looked, and what it saw then. */
  checked?: { at: string; markets: number; withStrategy: number; newBars: number; /** "GitHub" or "PC": who ran this check. */ by?: string };
  /** Competition bots only (src/bot/accountant.ts): grant, badges, busts, performance index, monthly ledger. Replaces the circuit breaker. */
  accountant?: Accountant;
  /** Competition bots only: the side this bot trades ("long" = bullish, "short" = bearish, "both" = free to choose). */
  side?: "long" | "short" | "both";
  /** Competition bots only: who this is. A fired bot is replaced by a recruit with a new name. */
  persona?: { name: string; recruit: number; slot: string };
  /** Set when the accountant fired the bot. A fired bot never trades again. */
  fired?: { at: string; reason: string; /** When a recruit may take the seat (stopped bots wait for the end of the week). */ replaceAt?: string } | null;
  /** Competition bots only: the charts and the strategy on each that this bot chose to trade (src/core/select.ts). */
  playbook?: { key: string; id: string; rate?: number; /** Compete mode: every strategy that may enter on this chart. */ ids?: string[]; perDay?: number; /** Profit factor on the newer data. */ testPF?: number }[];
  /** Funding paid (+) or received (-) over the bot's life; already taken from (or added to) cash. */
  fundingPaid?: number;
  /** Last in the month and behind: may trade a few more charts until it catches up. */
  hungry?: boolean;
  /** Close everything over the competition's weekend pause even without an accountant (the random twin). */
  weekends?: boolean;
  /** The random twin: same charts, side, sizing, exits and weekends as its bot, but it enters at random as often as the
   *  bot's strategy did. If the bot cannot beat it, its results are luck. Reset when the bot is replaced. */
  twin?: BotState;
  /** A player that may use every rule of the Chart Fanatics guild: the ones it chose for this week (Monday, Madrid). */ guildRules?: { week: string; ns: number[] };
  /** The evil and angel clones (src/bot/genes.ts): grown from this bot, the same charts and strategies, with its dark or
   *  light genes switched on. Paper previews of what the genes would do; reset when the bot is replaced. */
  clones?: { evil?: BotState; angel?: BotState };
  /** Its devils and angels (src/bot/genes.ts): the one alive now and the ones before (liquidated or hired). */
  lineage?: { recruit: number; gen: number; cur?: { kind: "devil" | "angel"; gen: number; name: string; genes: string[]; born: string; why: string; s: BotState; lessons: { d: string; text: string }[]; tuned?: string; /** An angel grown from a hired devil: that player's id (they can join their forces). */ from?: string };
    past: { kind: "devil" | "angel"; gen: number; name: string; genes: string[]; born: string; ended: string; how: "liquidated" | "hired" | "joined" | "moved"; resultPct: number; trades: number; id?: string }[] };
  /** The Madrid day of the last moment looked at (the day-end rule on borrowed money). */
  day?: string;
  /** Quant lab gene: the playbook it chose today from a replay of the last 7 days. */
  quant?: { day: string; picks: { key: string; id: string }[]; note: string };
  /** The evil twin it faces (src/bot/evil.ts): a Pionex-style bot replayed on one market from the hire. */ evil?: import("./evil").EvilSpec;
  /** Probe pairs (owner review 2026-12-01): untested chart-and-strategy pairs at half risk, kept when they make money. */
  probes?: { key: string; id: string; since: string; status: "testing" | "kept" | "dropped" | "expired"; trades: number; pnl: number; ended?: string }[];
  /** What it learned from its own trades and the other traders' (src/bot/memory.ts). */ lessons?: { d: string; id: string; kind: "win" | "copy" | "mistake"; text: string }[];
  /** Its log already says that it trades its own money (the loan is repaid). */ ownNoted?: boolean;
  /** The week its style genes were last tested (one-change mutations on the last 14 days), and what that test found. */
  styleTest?: { week: string; note: string; tried: { change: string; pct: number }[] };
}
export interface MarketView { cls: AssetClass; group?: string; tf?: Timeframe; complete: Bar[]; partial: Bar | null; /** "utc": around-the-clock bars (Lighter): daily bars close at midnight UTC. */ clock?: "utc" }
/** Leverage for one paper competition trade (owner, 2026-12-03: "between 3 and 20x"): min for a probe or a chart with no
 *  record, rising to max as the chart's profit factor on the newer data goes from 1 to 2; never above the Lighter market's
 *  limit, and never so high that liquidation (about half the margin lost, with Lighter's maintenance margin) could come
 *  before the stop: the stop may use at most 40% of the margin, so leverage <= 0.4 / stop distance. */
export function tradeLeverage(lev: TradeLeverage, playbook: BotState["playbook"], key: string, stopFrac: number, probe: boolean): number {
  const pf = playbook?.find(p => p.key === key)?.testPF;
  let L = probe || pf == null ? lev.min : Math.min(lev.max, (lev.min + (lev.max - lev.min) * Math.max(0, Math.min(1, pf - 1))) * (lev.boost ?? 1));
  const cap = lev.caps?.[key.split("@")[0]]; if (cap) L = Math.min(L, cap);
  if (stopFrac > 0) L = Math.min(L, 0.4 / stopFrac);
  return Math.max(1, Math.floor(L * 10) / 10);
}
export interface BotOpts { costBps?: number | ((key: string) => number); now?: number;
  /** Funding per hour for a chart key, as a fraction of the position's value (Lighter: positive = longs pay shorts). */ funding?: (key: string) => number; /** Strategies that are not in the list (the random twin's). */ lookup?: (id: string) => Strategy | undefined;
  /** Why a new entry may not open on this chart and side (the desk's correlation cap), or null. */ blocked?: (key: string, side: "long" | "short") => string | null;
  /** Close every position with this reason and open nothing (the desk's daily loss limit). */ flatten?: string;
  /** Cancel an entry when the open is more than this many ATRs from the signal bar's close (the price ran away). */ maxSlipAtr?: number;
  /** Second opinion gene: on a chart with two strategies, enter only when both signal on the same bar. */ agree?: boolean;
  /** Pyramid gene: add once to a winning trade after its first take-profit (as much as was sold), the stop staying at break-even. */ pyramid?: boolean;
  /** Fast exit (owner, 2026-12-01: "exit with profits taken before the drop"): a position on a slower chart that is at least
   *  1R in profit closes at the next 5-minute open when a 5-minute close crosses its 20-bar average against it. Default:
   *  on for every bot. */ fastExit?: boolean;
  /** The owner fired this bot: at its next bar everything is closed and the accountant settles the loan. */ fire?: boolean;
  /** The owner closes these positions (chart keys) at the latest prices. */ closeKeys?: string[];
  /** The owner sends the profit above the grant to the accountant (the loan first, then the bank). */ payout?: boolean;
  /** Fast exit threshold in R (default 1; a style gene can make it 0.5). */ fastR?: number;
  /** Size multiplier per chart (probe charts trade at half risk). */ riskScale?: (key: string) => number;
  /** The desk's base system (competition.core): on these charts and strategies the size comes from the risk to the stop, not
   *  from the leverage, all of them together stay under grossX times the account, and the tested exits are used as they are.
   *  Its trades do not count for (or wait for) the position, group and correlation limits: it is one basket on purpose. */
  core?: { charts: Record<string, { ids: string[]; riskPct: number; exits: NonNullable<Settings["exits"]>; /** Largest single trade, in accounts (default 1). */ maxX?: number }>; grossX: number };
  /** Skip an entry whose stop is nearer than this many round-trip costs (the Chart Fanatics guild: 4). */ minRiskCosts?: number;
  /** Write each trade's result in multiples of its risk. */ writeR?: boolean;
  /** The weekend pause (default on; the competition turned it off on 2026-12-01: "24/7 365 days"). */ weekendPause?: boolean;
  /** The day-end rule (default on; off for the competition since 2026-12-01). */ dayEnd?: boolean }
type Px = (key: string) => number | undefined;
const sign = (p: { side: "long" | "short" }) => (p.side === "short" ? -1 : 1);
const findStrategy = strategyById;
/** A number in [0, 1) from a text, always the same for the same text (FNV-1a). */
export function unitHash(text: string): number { let h = 0x811c9dc5; for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0) / 4294967296; }
/** The random twin's strategy id for one chart: it copies the real strategy's side, stop and warm-up, and enters on a bar
 *  when unitHash(chart and bar) is below `rate` (the real strategy's signals per bar). It has no exit rule of its own. */
export const twinId = (key: string, baseId: string, rate: number) => `random|${key}|${baseId}|${rate.toFixed(6)}`;
export function twinStrategy(id: string): Strategy | undefined {
  const [tag, key, baseId, r] = id.split("|"); if (tag !== "random") return undefined; const base = strategyById(baseId); const rate = Number(r); if (!base || !(rate >= 0)) return undefined;
  return { ...base, id, name: `Random (${base.side === "short" ? "sell" : "buy"}) instead of ${base.name}`, stopPrice: undefined, targetR: undefined, entry: (x, i) => unitHash(`${key}|${x.d[i]}`) < rate, exit: () => false };
}
/** "BTC@15m" -> "BTC". Keys without "@" are whole symbols (older state files and tests). */
export const underlying = (key: string) => key.split("@")[0];
export const tfOf = (key: string): Timeframe => (key.split("@")[1] as Timeframe) ?? "1d";

export const newState = (startEquity: number, today: string): BotState => ({ startedAt: today, startEquity, cash: startEquity, peak: startEquity, halted: null, positions: {}, pending: {}, last: {}, trades: [], equityCurve: [], log: [] });
export function equityOf(s: BotState, px: Px): number { let e = s.cash; for (const [k, p] of Object.entries(s.positions)) e += sign(p) * p.qty * ((px(k) ?? p.entry) - p.entry); return e; }
export function exposureOf(s: BotState, px: Px): number { let e = 0; for (const [k, p] of Object.entries(s.positions)) e += p.qty * (px(k) ?? p.entry); return e; }
/** The owner's manual review: clear the halt and measure the next drawdown from the current account value. */
export function resume(s: BotState, px: Px, when: string): BotState { s.halted = null; s.peak = equityOf(s, px); s.log.push({ d: when, msg: "Bot resumed by the owner." }); return s; }
/** State files written before timeframes existed used plain symbols as keys. Give those keys the timeframe they ran on. */
export function migrate(s: BotState, tf: Timeframe): BotState {
  const fix = <T,>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k.includes("@") ? k : `${k}@${tf}`, v]));
  s.positions = fix(s.positions); s.pending = fix(s.pending); s.last = fix(s.last);
  for (const k of Object.keys(s.last)) if (s.last[k].length === 13) s.last[k] += ":00";
  return s;
}

/** `allowed[key]` lists the strategy ids that passed the quality gate for that symbol and timeframe (at most one long and one short). */
export function step(s: BotState, market: Record<string, MarketView>, allowed: Record<string, string[]>, st: Settings, o: BotOpts = {}): BotState {
  if (s.fired) return s;
  const strategyById = (id: string) => o.lookup?.(id) ?? findStrategy(id);
  const rules = st.competition ? { graceDays: st.competition.graceDays, tiers: st.competition.tiers, minTradesPerWeek: st.competition.minTradesPerWeek, maxStrikes: st.competition.maxStrikes, interestPctWeek: st.competition.interestPctWeek ?? 0, interestFrom: st.competition.alwaysOpenFrom?.slice(0, 16) } : DEFAULT_RULES;
  const hired = Date.parse(s.startedAt.length === 10 ? s.startedAt + "T00:00:00Z" : s.startedAt.slice(0, 16) + ":00Z") || 0;
  const paused = (t: number) => (!!s.accountant || !!s.weekends) && (o.weekendPause ?? true) && weekendPaused(t, { weekendPause: true });
  // Positions are valued at the newest close of the same symbol on any timeframe (a 4h position moves with the 15m bars),
  // so the account value between bars follows the market instead of waiting for the position's own bar to close.
  const lastPx: Record<string, number> = {}; const symPx: Record<string, { t: number; c: number }> = {};
  const seen = (k: string, t: number, c: number) => { lastPx[k] = c; const u = underlying(k); if (!symPx[u] || t >= symPx[u].t) symPx[u] = { t, c }; };
  const px: Px = k => symPx[underlying(k)]?.c ?? lastPx[k]; const plan = st.exits ?? DEFAULT_EXITS;
  const coreOf = (k: string, id: string) => { const c = o.core?.charts[k]; return c?.ids.includes(id.startsWith("random|") ? id.split("|")[2] : id) ? c : undefined; };
  const planOf = (k: string, p: BotPosition) => (p.core ? o.core?.charts[k]?.exits ?? plan : plan);
  // Positions opened before the exit engine existed get its state now, measured from their entry and current stop.
  for (const p of Object.values(s.positions)) if (!p.legs) { p.qty0 = p.qty; p.legs = openLegs(plan, sign(p) as 1 | -1, p.entry, p.stop, strategyById(p.strategyId)?.targetR); if (!(p.legs.risk > 0)) p.legs.risk = Math.abs(p.entry) * 0.01; p.target = nextTarget(p.legs, plan); }
  for (const [k, p] of Object.entries(s.positions)) if (p.legs) { p.nextStop = nextStop(p.legs, planOf(k, p)); p.target = nextTarget(p.legs, planOf(k, p)); }
  const costOf = (k: string) => (typeof o.costBps === "function" ? o.costBps(k) : o.costBps ?? st.costBps[market[k].cls]) / 1e4;
  const note = (d: string, msg: string) => { s.log.push({ d, msg }); if (s.log.length > 300) s.log.shift(); };
  const label = (k: string) => (k.includes("@") ? `${underlying(k)} ${tfOf(k)}` : k);
  const fillEntry = (k: string, d: string, open: number, p: BotPending, cost: number) => {
    delete s.pending[k]; const strat = strategyById(p.strategyId); if (!strat || s.halted || o.flatten) return;
    const dir = strat.side === "short" ? -1 : 1; const word = dir > 0 ? "buy" : "short sale";
    if (o.maxSlipAtr && p.signalPx && p.atr && p.atr > 0 && Math.abs(open - p.signalPx) > o.maxSlipAtr * p.atr)
      return note(d, `${label(k)}: ${word} cancelled, the price ran away (open ${open.toFixed(2)} is ${(Math.abs(open - p.signalPx) / p.atr).toFixed(2)} ATR from the signal close ${p.signalPx.toFixed(2)}, limit ${o.maxSlipAtr}).`);
    const core = coreOf(k, p.strategyId); const why = core ? null : o.blocked?.(k, strat.side); if (why) return note(d, `${label(k)}: ${word} skipped, ${why} (the desk's correlation cap).`);
    const held = Object.keys(s.positions).find(q => underlying(q) === underlying(k));
    if (held) return note(d, `${label(k)}: ${word} skipped, already holding ${underlying(k)} on ${tfOf(held)}.`);
    const lab = Object.entries(s.positions).filter(([, x]) => !x.core); // the base system has its own limits
    if (!core && lab.length >= st.bot.maxPositions) return note(d, `${label(k)}: ${word} skipped, already holding ${st.bot.maxPositions} positions.`);
    const g = market[k]?.group; const same = lab.filter(([q, x]) => x.side === strat.side && g && market[q]?.group === g).length;
    if (!core && same >= st.bot.maxPerGroup) return note(d, `${label(k)}: ${word} skipped, already ${same} ${strat.side} positions in "${g}" (they tend to move together).`);
    const stop = p.stopPrice ?? open - dir * p.stopDist!; const dist = dir * (open - stop);
    if (!(dist > 0)) return note(d, `${label(k)}: ${word} skipped, the open was already beyond the stop.`);
    if (o.minRiskCosts && dist / open < 2 * cost * o.minRiskCosts) return note(d, `${label(k)}: ${word} skipped, costs would take more than a quarter of the risk (stop ${((dist / open) * 100).toFixed(2)}% away, costs ${(2 * cost * 100).toFixed(2)}%).`);
    const targetR = p.targetPrice === undefined ? strat.targetR : (dir * (p.targetPrice - open)) / dist;
    if (p.targetPrice !== undefined && !(targetR! > MIN_TARGET_R)) return note(d, `${label(k)}: ${word} skipped, the open was already at the target.`);
    const eq = equityOf(s, px); const fill = open * (1 + dir * cost);
    const room = st.bot.maxLeverage * eq - exposureOf(s, px); const scale = o.riskScale?.(k) ?? 1;
    // Paper competition: margin x leverage (owner, 2026-12-03); everyone else: the risk-based size under the 3:1 cap.
    const lev = core ? st.bot.lev?.min ?? 0 : st.bot.lev ? tradeLeverage(st.bot.lev, s.playbook, k, dist / open, scale < 1) : 0;
    // The base system: the loss at the stop is riskPct of the account, never more than one account in one trade.
    const coreRoom = core ? o.core!.grossX * eq - Object.entries(s.positions).filter(([, x]) => x.core).reduce((t, [q, x]) => t + x.qty * (px(q) ?? x.entry), 0) : 0;
    const qty = core ? Math.min((eq * core.riskPct) / 100 / dist, ((core.maxX ?? 1) * eq) / fill, coreRoom / fill, room / fill) : lev ? Math.min(lev * eq * st.bot.lev!.marginPct / 100 * (st.bot.riskPctPerTrade / (st.bot.lev!.baseRisk ?? st.bot.riskPctPerTrade)) * scale / fill, room / fill)
      : Math.min((eq * st.bot.riskPctPerTrade * scale) / 100 / dist, (eq * st.bot.maxPositionPct) / 100 / fill, room / fill);
    if (!(eq > 0 && qty * fill >= 20)) return note(d, `${label(k)}: ${word} skipped, no room left under the ${core ? o.core!.grossX : st.bot.maxLeverage}:1 exposure limit${core ? " of the base system" : ""}.`);
    const pl = core ? core.exits : plan; const legs = openLegs(pl, dir as 1 | -1, open, stop, targetR); const target = nextTarget(legs, pl);
    s.positions[k] = { side: strat.side, qty, qty0: qty, entry: fill, entryDate: d, stop, target, strategyId: p.strategyId, held: 0, legs, nextStop: nextStop(legs, pl), ...(core ? { core: true } : {}), funding: 0, fundingAt: Date.parse(d.length === 10 ? d + "T00:00:00Z" : d.slice(0, 16) + ":00Z"), ...(lev ? { lev } : {}) };
    note(d, `${label(k)}: ${dir > 0 ? "bought" : "sold short"} ${qty.toFixed(4)} at ${fill.toFixed(2)}${lev ? ` at ${lev}x (margin ${(qty * fill / lev).toFixed(2)})` : ""}, stop ${stop.toFixed(2)}${target ? `, first take-profit ${target.toFixed(2)}` : ""} (${strat.name}).`);
  };
  /** Funding at every full hour a position was open, at its value then (Lighter pays funding hourly). Taken from cash. */
  const payFunding = (t: number) => {
    if (!o.funding) return;
    for (const [k, p] of Object.entries(s.positions)) {
      const from = p.fundingAt ?? t; const hours = Math.floor(t / 3600e3) - Math.floor(from / 3600e3); p.fundingAt = t;
      if (hours <= 0) continue; const rate = o.funding(k); if (!rate) continue;
      const pay = sign(p) * p.qty * (px(k) ?? p.entry) * rate * hours; s.cash -= pay; p.funding = (p.funding ?? 0) + pay; s.fundingPaid = (s.fundingPaid ?? 0) + pay;
    }
  };
  /** Close `qty` units (all that is left when omitted). Every partial close is its own line in the trade list. */
  const closePos = (k: string, d: string, raw: number, reason: string, cost: number, qty?: number) => {
    const p = s.positions[k]; const dir = sign(p); const q = Math.min(qty ?? p.qty, p.qty); const fill = raw * (1 - dir * cost); const pnl = dir * q * (fill - p.entry);
    s.cash += pnl; p.qty -= q; const all = p.qty <= (p.qty0 ?? q) * 1e-6; p.realized = (p.realized ?? 0) + pnl;
    if (all) { delete s.positions[k]; delete s.pending[k]; }
    if (s.accountant) countTrade(s.accountant, d, pnl, all, p.realized - (p.funding ?? 0));
    s.trades.push({ symbol: k, side: p.side, strategyId: p.strategyId, entryDate: p.entryDate, exitDate: d, entry: p.entry, exit: fill, qty: q, pnl, retPct: dir * (fill / p.entry - 1) * 100, reason, ...(all && p.funding ? { funding: +p.funding.toFixed(4) } : {}), ...(o.writeR && p.legs && p.legs.risk > 0 ? { r: +(pnl / (p.legs.risk * (p.qty0 ?? q))).toFixed(3) } : {}) });
    note(d, `${label(k)}: ${all ? "closed" : `sold ${q.toFixed(4)} (part)`} at ${fill.toFixed(2)} (${reason}), ${pnl >= 0 ? "+" : ""}${pnl.toFixed(2)}.`);
  };
  // An entry waiting for the next open is dropped if its strategy is no longer allowed on that chart (e.g. the weekly short list changed).
  for (const [k, pend] of Object.entries(s.pending)) if (pend.type === "entry" && !(allowed[k] ?? []).includes(pend.strategyId)) { delete s.pending[k]; note(pend.signalDate, `${label(k)}: order from ${pend.strategyId} cancelled, that strategy is no longer used on this chart.`); }
  // First sight of a market: start from its latest finished bar so the bot has no invented history.
  const ctx: Record<string, ReturnType<typeof buildCtx>> = {}; const events: { end: number; k: string; i: number }[] = [];
  for (const [k, m] of Object.entries(market)) {
    if (m.complete.length < 260) continue;
    ctx[k] = buildCtx(m.complete); const tf = m.tf ?? tfOf(k);
    if (!s.last[k]) s.last[k] = m.complete[m.complete.length - 2].d;
    for (let i = m.complete.length - 1; i >= 0; i--) {
      const d = m.complete[i].d; if (d <= s.last[k]) { seen(k, barEndMs(d, tf, m.clock === "utc" ? "crypto" : m.cls), m.complete[i].c); break; }
      events.push({ end: barEndMs(d, tf, m.clock === "utc" ? "crypto" : m.cls), k, i });
    }
  }
  events.sort((a, b) => a.end - b.end || (a.k < b.k ? -1 : 1));
  const withStrategy = Object.keys(ctx).filter(k => (allowed[k] ?? []).length).length;
  for (let e = 0; e < events.length; e++) {
    const { k, i } = events[e]; const x = ctx[k]; const d = x.d[i]; const cost = costOf(k);
    // The competition's weekend pause (Friday 22:00 to Monday 00:00, Madrid): close everything, cancel orders, open nothing.
    if (paused(events[e].end)) {
      // A pause moment the bot already lived past (a chart's older bars that arrived late, e.g. the PC and GitHub hold
      // different data) changes nothing: it must not close positions opened after it. Audit 2026-12-01: Lucas's NBIS
      // short opened Monday 01:00 was "closed for the weekend" at a Sunday bar that arrived in a later check.
      if (events[e].end < (s.clockMs ?? 0)) { seen(k, events[e].end, x.c[i]); s.last[k] = d; continue; }
      const open = Object.keys(s.positions);
      for (const q of open) closePos(q, d, lastPx[q] ?? s.positions[q].entry, "weekend", market[q] ? costOf(q) : 0);
      if (open.length || Object.keys(s.pending).length) note(d, `Weekend pause: ${open.length} position${open.length === 1 ? "" : "s"} closed and orders cancelled. Trading starts again on Monday.`);
      s.pending = {}; seen(k, events[e].end, x.c[i]); s.last[k] = d; if (events[e].end > (s.clockMs ?? 0)) s.clockMs = events[e].end;
      if (e + 1 < events.length && events[e + 1].end === events[e].end) continue;
      const eq = equityOf(s, px); if (s.accountant) { track(s.accountant, d, eq); const fee = accrue(s.accountant, d, rules); if (fee > 0) { s.cash -= fee; note(d, s.accountant.events.at(-1)!.msg); } }
      s.equityCurve.push({ d: new Date(events[e].end).toISOString().slice(0, 16), equity: +eq.toFixed(2) }); if (s.equityCurve.length > 3000) s.equityCurve.splice(0, s.equityCurve.length - 3000);
      continue;
    }
    const pend = s.pending[k];
    if (pend && pend.signalDate < d) { if (pend.type === "entry" && !s.positions[k]) fillEntry(k, d, x.o[i], pend, cost); else if (pend.type === "exit" && s.positions[k]) closePos(k, d, x.o[i], pend.reason ?? "rule", cost); else delete s.pending[k]; }
    const p = s.positions[k];
    if (p) {
      const strat = strategyById(p.strategyId); const dir = sign(p); const L = p.legs!; const q0 = p.qty0 ?? p.qty; const pl = planOf(k, p);
      const fills = onBar(L, pl, x.o[i], x.h[i], x.l[i]); // every fill at its own price; only the last one takes what is left (audit 2026-12-30)
      for (const [fi, f] of fills.entries()) { closePos(k, d, f.px, f.reason, cost, L.left === 0 && fi === fills.length - 1 ? undefined : f.frac * q0); if (!s.positions[k]) break;
        if (o.pyramid && !p.core && f.reason === "tp1" && !p.added) { // Pyramid: buy back what was sold, at the take-profit price, if the exposure limit allows
          const fillAdd = f.px * (1 + dir * cost); const room = st.bot.maxLeverage * equityOf(s, px) - exposureOf(s, px); const add = Math.min(f.frac * q0, room / fillAdd);
          if (add * fillAdd >= 20) { p.entry = (p.qty * p.entry + add * fillAdd) / (p.qty + add); p.qty += add; p.added = true; note(d, `${label(k)}: pyramid, added ${add.toFixed(4)} at ${fillAdd.toFixed(2)} after the first take-profit (new average ${p.entry.toFixed(2)}).`); } } }
      if (s.positions[k]) { p.held++; const before = p.stop; onClose(L, pl, x.c[i], I.atr(x, 14)[i]); p.stop = L.stop; p.target = nextTarget(L, pl); p.nextStop = nextStop(L, pl);
        if (p.stop !== before) note(d, `${label(k)}: stop moved to ${p.stop.toFixed(2)}${L.hits ? " (protecting the profit)" : ""}.`);
        if (strat?.exit(x, i, p.held)) s.pending[k] = { type: "exit", signalDate: d, strategyId: p.strategyId, reason: "rule" };
        else if (st.backtest.maxLosingBars > 0 && p.held >= st.backtest.maxLosingBars && L.hits === 0 && dir * (x.c[i] - p.entry) < 0) s.pending[k] = { type: "exit", signalDate: d, strategyId: p.strategyId, reason: "time-stop" };
      }
    } else if (!s.pending[k] && !s.halted && !o.flatten && events[e].end >= hired - 30 * 60e3) { // never act on a bar that closed before the bot was hired
      const ids = allowed[k] ?? []; const firing = o.agree && !o.core?.charts[k] && ids.length >= 2 ? ids.filter(id => { const q = strategyById(id); return q && i >= q.warmup && q.entry(x, i); }) : null;
      const agreed = !firing || (firing.length >= 2 && new Set(firing.map(id => strategyById(id)!.side)).size === 1);
      if (firing && firing.length === 1) note(d, `${label(k)}: ${strategyById(firing[0])!.name} signalled, but the second opinion did not agree; no trade.`);
      for (const id of agreed ? ids : []) {
        const strat = strategyById(id);
        if (strat && i >= strat.warmup && strat.entry(x, i)) { const atr = I.atr(x, 14)[i]; s.pending[k] = { type: "entry", signalDate: d, strategyId: strat.id, stopDist: strat.stopAtr * atr, signalPx: x.c[i], ...(atr > 0 ? { atr } : {}), ...(strat.stopPrice ? { stopPrice: strat.stopPrice(x, i) } : {}), ...(strat.targetPrice?.(x, i) !== undefined ? { targetPrice: strat.targetPrice(x, i) } : {}) }; break; }
      }
    }
    // Fast exit on the 5-minute chart of a symbol held on a slower chart (see BotOpts.fastExit).
    if ((o.fastExit ?? true) && tfOf(k) === "5m") {
      const q = Object.keys(s.positions).find(z => underlying(z) === underlying(k) && !/@(1m|5m)$/.test(z)); const p = q ? s.positions[q] : undefined;
      if (q && p && !p.core) {
        if (p.fastAt && p.fastAt < d) { closePos(q, d, x.o[i], "fast-exit", market[q] ? costOf(q) : cost); note(d, `${label(q)}: fast exit at the 5-minute open, taking the profit before the drop.`); }
        else if (!p.fastAt && i > 0 && p.legs && p.legs.risk > 0) { const dir = sign(p); const ema = I.ema(x, 20);
          if (dir * (x.c[i] - p.entry) >= (o.fastR ?? 1) * p.legs.risk && dir * (x.c[i] - ema[i]) < 0 && dir * (x.c[i - 1] - ema[i - 1]) >= 0) { p.fastAt = d; note(d, `${label(q)}: the 5-minute chart turned (close ${x.c[i].toFixed(2)} crossed its 20-bar average) with the trade 1R or more in profit; it closes at the next 5-minute open.`); } }
      }
    }
    seen(k, events[e].end, x.c[i]); s.last[k] = d; if (events[e].end > (s.clockMs ?? 0)) s.clockMs = events[e].end;
    if (e + 1 < events.length && events[e + 1].end === events[e].end) continue; // finish every bar that closed at this moment first
    payFunding(events[e].end);
    // Day-end rule (owner, 2026-11-27): a bot holding more than the money it has (exposure above its account) does not
    // carry it into another day. At the first close of a new Madrid day it takes the profit on its winners (biggest first),
    // then cuts its losers (biggest loss first; "they should cut back the loss too or they will be liquidated"), until what
    // it holds is no more than its account. It may trade again that day.
    const dayNow = madridDay(new Date(events[e].end).toISOString().slice(0, 16));
    if ((o.dayEnd ?? true) && s.day && dayNow > s.day && Object.keys(s.positions).length && exposureOf(s, px) > 1.02 * equityOf(s, px)) {
      const held = exposureOf(s, px), had = equityOf(s, px);
      const all = Object.entries(s.positions).map(([q, p]) => { const now = px(q) ?? p.entry; return { q, gain: sign(p) * p.qty * (now - p.entry) - p.qty * now * (market[q] ? costOf(q) : 0) }; });
      const order = [...all.filter(w => w.gain > 0).sort((a, b) => b.gain - a.gain), ...all.filter(w => w.gain <= 0).sort((a, b) => a.gain - b.gain)];
      const took: string[] = [];
      for (const w of order) { if (exposureOf(s, px) <= equityOf(s, px)) break; took.push(`${label(w.q)} ${w.gain >= 0 ? "+" : "-"}${Math.abs(w.gain).toFixed(2)}`); closePos(w.q, d, px(w.q) ?? s.positions[w.q].entry, "day-end", market[w.q] ? costOf(w.q) : 0); }
      if (took.length) note(d, `Day-end rule: held ${held.toFixed(0)} USD with an account of ${had.toFixed(0)} USD, more than its own money, so it closed ${took.join(", ")}. It may trade again today.`);
    }
    s.day = dayNow;
    let eq = equityOf(s, px); s.peak = Math.max(s.peak ?? s.startEquity, eq);
    // Competition bots: the accountant checks the milestone (twice the grant) and the bust line (half the grant).
    if (s.accountant) {
      // Decide on what the account would really hold after closing everything (closing costs taken off), not on the marked value.
      const liq = eq - Object.entries(s.positions).reduce((t, [q, p]) => t + p.qty * (px(q) ?? p.entry) * (market[q] ? costOf(q) : 0), 0);
      const a = s.accountant; track(a, d, eq); const fee = accrue(a, d, rules); if (fee > 0) { s.cash -= fee; note(d, a.events.at(-1)!.msg); eq = equityOf(s, px); }
      const dec: ReturnType<typeof decide> = o.fire ? { kind: "fired", why: "owner" } : decide(a, liq - fee, rules);
      // The loan is repaid: a new level is a badge and the money stays (nothing closes).
      if (dec?.kind === "level") { settle(a, d, eq, dec); note(d, a.events.at(-1)!.msg); }
      else if (dec) {
        for (const q of Object.keys(s.positions)) closePos(q, d, lastPx[q] ?? s.positions[q].entry, dec.kind === "milestone" ? "milestone" : dec.why === "owner" ? "fired" : "bust", market[q] ? costOf(q) : 0);
        s.pending = {}; eq = equityOf(s, px); track(a, d, eq);
        // Closing costs a little: a save or a firing is decided again on the money actually left.
        const final = dec.kind === "milestone" || dec.why === "strikes" || dec.why === "owner" ? dec : { kind: a.award >= a.grant - eq ? "save" as const : "fired" as const };
        s.cash = settle(a, d, eq, final); const ev = a.events.at(-1)!; note(d, ev.msg);
        if (ev.kind === "fired") { s.fired = { at: d, reason: ev.msg }; s.equityCurve.push({ d: new Date(events[e].end).toISOString().slice(0, 16), equity: +eq.toFixed(2) }); break; }
        eq = s.cash; s.peak = eq;
      }
    }
    // Circuit breaker: a fall of maxDrawdownPct from the peak closes everything and stops the bot until the owner reviews it.
    else if (!s.halted && st.bot.maxDrawdownPct > 0 && eq <= s.peak * (1 - st.bot.maxDrawdownPct / 100)) {
      for (const q of Object.keys(s.positions)) closePos(q, d, lastPx[q] ?? s.positions[q].entry, "circuit-breaker", market[q] ? costOf(q) : 0);
      s.pending = {}; eq = equityOf(s, px);
      s.halted = { at: d, reason: `The account fell ${st.bot.maxDrawdownPct}% from its peak of ${s.peak.toFixed(2)}.` }; note(d, `Bot halted: ${s.halted.reason} All positions closed. It stays stopped until you resume it.`);
    }
    s.equityCurve.push({ d: new Date(events[e].end).toISOString().slice(0, 16), equity: +eq.toFixed(2) });
    if (s.equityCurve.length > 3000) s.equityCurve.splice(0, s.equityCurve.length - 3000);
  }
  // The owner's orders from the profile: close positions, then send the profit above the grant to the accountant.
  if (!s.fired && (o.closeKeys?.length || o.payout)) {
    const when = new Date(o.now ?? Date.now()).toISOString().slice(0, 16);
    for (const q of o.closeKeys ?? []) if (s.positions[q]) { closePos(q, when, px(q) ?? s.positions[q].entry, "owner-close", market[q] ? costOf(q) : 0); note(when, `${label(q)}: closed by the owner.`); }
    if (o.payout && s.accountant) { const paid = payOut(s.accountant, when, equityOf(s, px), s.cash); if (paid > 0) { s.cash -= paid; s.peak = Math.max(0, s.peak - paid); note(when, s.accountant.events.at(-1)!.msg); } }
    const eq = equityOf(s, px); if (s.accountant) track(s.accountant, when, eq); s.equityCurve.push({ d: when, equity: +eq.toFixed(2) });
  }
  // Fired by the owner and no new bar came in this check: close at the latest prices and settle now.
  if (o.fire && !s.fired && s.accountant) {
    const when = new Date(o.now ?? Date.now()).toISOString().slice(0, 16);
    for (const q of Object.keys(s.positions)) closePos(q, when, px(q) ?? s.positions[q].entry, "fired", market[q] ? costOf(q) : 0);
    s.pending = {}; const eq = equityOf(s, px); track(s.accountant, when, eq);
    s.cash = settle(s.accountant, when, eq, { kind: "fired", why: "owner" }); const ev = s.accountant.events.at(-1)!; note(when, ev.msg);
    s.fired = { at: when, reason: ev.msg }; s.equityCurve.push({ d: when, equity: +eq.toFixed(2) });
  }
  // The desk's daily loss limit: close everything at the latest prices and cancel every order.
  if (o.flatten && !s.fired) {
    const open = Object.keys(s.positions); const when = new Date(o.now ?? Date.now()).toISOString().slice(0, 16);
    for (const q of open) closePos(q, when, px(q) ?? s.positions[q].entry, o.flatten, market[q] ? costOf(q) : 0);
    if (open.length || Object.keys(s.pending).length) { note(when, o.flatten === "guild-stop" ? `Account at half: ${open.length} position${open.length === 1 ? "" : "s"} closed and orders cancelled.` : o.flatten === "to-desk" ? `Leaving for the desk: ${open.length} position${open.length === 1 ? "" : "s"} closed and orders cancelled.` : o.flatten === "player-stop" ? `Daily stop: ${open.length} position${open.length === 1 ? "" : "s"} closed and orders cancelled (I hit my daily loss limit). Trading starts again tomorrow.` : `Desk stop: ${open.length} position${open.length === 1 ? "" : "s"} closed and orders cancelled (the desk hit its daily loss limit). Trading starts again tomorrow.`); s.pending = {};
      const eq = equityOf(s, px); if (s.accountant) track(s.accountant, when, eq); s.equityCurve.push({ d: when, equity: +eq.toFixed(2) }); }
  }
  // Orders waiting for "the next open" fill as soon as the current (unfinished) bar exists (never during the weekend pause).
  if (!s.fired && !paused(o.now ?? Date.now())) for (const [k, pend] of Object.entries(s.pending)) {
    const m = market[k]; if (!m?.partial || pend.signalDate >= m.partial.d) continue;
    if (pend.type === "entry" && !s.positions[k]) fillEntry(k, m.partial.d, m.partial.o, pend, costOf(k));
    else if (pend.type === "exit" && s.positions[k]) closePos(k, m.partial.d, m.partial.o, pend.reason ?? "rule", costOf(k));
  }
  s.checked = { at: new Date(o.now ?? Date.now()).toISOString(), markets: Object.keys(ctx).length, withStrategy, newBars: events.length };
  return s;
}
