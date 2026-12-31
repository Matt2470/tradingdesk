// views.ts: split out of src/pipeline.ts (audit 2026-12-01), moved verbatim.
import { type Settings, type CompetitionBot } from "../config";
import { stopLine, reconcile, tierOf, tierName, toNextTier, inWeekendPause, TIER_NAMES } from "../bot/accountant";
import { rankPairs } from "../core/select";
import { loadLive } from "../data/prices";
import { equityOf, exposureOf, underlying, tfOf, type BotState } from "../bot/bot";
import { type Shortlist } from "../core/select";
import { STRATEGIES } from "../core/strategies";
import { DEFAULT_EXITS } from "../core/exits";
import { ENGINE_PLAIN, ENGINE_NAMES, type EngineKind } from "../bot/evil";
import { fanCard, fanRuleName } from "./fancards";
import { rulesOf } from "./roster";
/** Which charts a bot can trade around the clock (Lighter or crypto) and which only while their market is open. */
export interface Hours { allDay: number; total: number; marketHoursOnly: string[]; /** Symbols the bot leaves alone because they cannot trade around the clock on Lighter. */ notTraded?: string[] }
/** Day by day (Madrid time): realized result, trades opened and closed, and the account value at the end of the day. */
export interface DayRow { day: string; equity: number; pnl: number; opened: number; closed: number; wins: number; losses: number }
export const madridDay = (key: string) => key.length === 10 ? key : new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(key.slice(0, 16) + ":00Z"));
export function dailyRows(s: BotState, nowMs: number): DayRow[] {
  const first = madridDay(s.startedAt); const last = madridDay(new Date(nowMs).toISOString().slice(0, 16));
  const by = new Map<string, DayRow>(); const row = (d: string) => by.get(d) ?? (by.set(d, { day: d, equity: NaN, pnl: 0, opened: 0, closed: 0, wins: 0, losses: 0 }), by.get(d)!);
  const opened = new Set<string>();
  for (const t of s.trades) {
    const r = row(madridDay(t.exitDate)); r.pnl += t.pnl;
    // A position closed in parts (TP1, TP2...) counts as one closed trade, on the day its last part closed; each part's money counts on its own day.
    const id = `${t.symbol}|${t.entryDate}`; if (!opened.has(id)) { opened.add(id); row(madridDay(t.entryDate)).opened++; }
  }
  const ends = new Map<string, { day: string; pnl: number }>();
  for (const t of s.trades) { const id = `${t.symbol}|${t.entryDate}`; const e = ends.get(id) ?? { day: "", pnl: 0 }; e.pnl += t.pnl; if (madridDay(t.exitDate) >= e.day) e.day = madridDay(t.exitDate); ends.set(id, e); }
  const stillOpen = new Set(Object.entries(s.positions).map(([k, p]) => `${k}|${p.entryDate}`));
  for (const [id, e] of ends) { if (stillOpen.has(id)) continue; const r = row(e.day); r.closed++; if (e.pnl > 0) r.wins++; else r.losses++; }
  for (const [k, p] of Object.entries(s.positions)) { const id = `${k}|${p.entryDate}`; if (!opened.has(id)) { opened.add(id); row(madridDay(p.entryDate)).opened++; } }
  for (const pt of s.equityCurve) row(madridDay(pt.d)).equity = pt.equity;
  const out: DayRow[] = []; let eq = s.startEquity;
  for (let d = first; d <= last; d = new Date(Date.parse(d + "T12:00:00Z") + 864e5).toISOString().slice(0, 10)) {
    const r = by.get(d) ?? { day: d, equity: NaN, pnl: 0, opened: 0, closed: 0, wins: 0, losses: 0 };
    if (Number.isFinite(r.equity)) eq = r.equity; out.push({ ...r, equity: +eq.toFixed(2), pnl: +r.pnl.toFixed(2) });
    if (out.length > 400) break;
  }
  return out;
}
/** The next strategy check: one minute after the next quarter hour. */
const nextSlot = (ms: number) => { const q = 15 * 60000; return new Date(Math.floor(ms / q) * q + q + 60000).toISOString(); };
/** The account value curve for the screen: in time order, ending with the value right now, so the line ends where the account is. */
function liveCurve(s: BotState, now: number) {
  const c = [...s.equityCurve].sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0)).slice(-600);
  const t = new Date().toISOString().slice(0, 16); if (c.length && c.at(-1)!.d >= t) c.pop();
  c.push({ d: t, equity: +now.toFixed(2) }); return c;
}
/** A closed trade in words: which strategy opened it and why it closed, with the prices (owner, 2026-11-27: "I want every bot to give me an explanation"). */
export function explainTrade(t: { strategyId: string; reason: string; side: string; entry: number; exit: number; retPct?: number; explain?: string }): string {
  if (t.explain) return t.explain;
  const f = (v: number) => v.toFixed(Math.abs(v) < 10 ? 4 : 2); const rid = t.strategyId.startsWith("random|") ? t.strategyId.split("|")[2] : t.strategyId;
  const name = STRATEGIES.find(x => x.id === rid)?.name ?? fanRuleName(rid); const opened = t.strategyId.startsWith("random|") ? `Opened at random (the random twin, on the charts of ${name})` : `Opened by ${name}`;
  const why: Record<string, string> = {
    tp1: "take-profit 1: the price moved one R (the risk it took) its way, so a part was sold and the stop moved to the entry price",
    tp2: "take-profit 2: the price moved two R its way, so another part was sold and the stop moved up to the first take-profit",
    tp3: "take-profit 3: the price moved three R its way, so the rest was sold", target: "the strategy's own target was reached",
    sl1: "stepped stop 1: the loss reached half the risk, so a part was sold to keep the loss small", sl2: "stepped stop 2: the loss reached three quarters of the risk, so another part was sold",
    sl3: "full stop: the price reached the stop-loss set at the entry", stop: "stop: the price reached the stop-loss set at the entry",
    trail: "rising stop: after the first take-profit the stop followed the price, and the price came back to it, keeping the profit",
    rule: "the strategy's own exit signal fired", "time-stop": "too long at a loss: no progress after the maximum number of bars",
    weekend: "weekend pause: everything closes from Friday 22:00 to Monday 00:00 (Madrid)", milestone: "badge: the account doubled, so everything closed and the profit was locked in the award",
    bust: "stop line: the account fell to half the grant, so everything closed for the accountant", "desk-stop": "desk stop: the whole desk hit its daily loss limit", "player-stop": "daily stop: it hit its own daily loss limit (more room at higher tiers)",
    "day-end": "day-end rule: it held more than its own money at the end of the day, so this position was closed", fired: "fired by the owner: everything was closed", "owner-close": "closed by the owner", "circuit-breaker": "safety stop: the account fell too far from its best" };
  return `${opened}. Why it closed: ${why[t.reason.toLowerCase()] ?? t.reason}. ${t.side === "short" ? "Sold short" : "Bought"} at ${f(t.entry)}, closed at ${f(t.exit)}${t.retPct != null ? ` (${t.retPct >= 0 ? "+" : ""}${t.retPct.toFixed(2)}%)` : ""}.`;
}
/** What a bot trades with (owner, 2026-11-30: "we should know which strategy every bot is following or trending to
 *  follow in their profiles"): its playbook now, how each strategy did for it, the strategy it leans on lately (most of
 *  its last 20 trades), and the next pairs in line on its short list. A ready-made engine says what it does. */
export function strategyOf(b: CompetitionBot, s: BotState, sl?: Shortlist) {
  const meta = (id: string) => { const q = STRATEGIES.find(x => x.id === id) ?? STRATEGIES.find(x => x.id === id.replace(/_adx$/, "")) as { name: string; family?: string; side?: string } | undefined; return { name: q?.name ?? id, family: q?.family ?? "", side: q?.side ?? "" }; };
  if (b.evil?.kind === "fan" && !b.evil.fan) { // a player that may use every rule of the guild: this week's choice and its own record with each
    const own = wholeTrades(s.trades), rules = (s.guildRules?.ns ?? []).map(n => { const mine = own.filter(t => new RegExp(`^cf${n}_`).test(t.strategyId ?? "")); return { n, name: fanCard(n)?.name ?? `Video ${n}`, does: fanCard(n)?.does ?? "", trades: mine.length, wins: mine.filter(t => t.pnl > 0).length, pnl: +mine.reduce((t, x) => t + x.pnl, 0).toFixed(2) }; });
    return { engine: { name: "The best rules of the Chart Fanatics guild", sym: b.evil.sym, text: b.motto ?? "", rules, week: s.guildRules?.week ?? null }, following: [], leaning: null, next: [] }; }
  if (b.evil?.fan) return { engine: { name: "The rules of its video", sym: b.evil.sym, text: b.motto ?? "" }, following: [], leaning: null, next: [] };
  if (b.evil) return { engine: { name: `${ENGINE_NAMES[b.evil.kind as EngineKind]}${b.evil.good ? ", improved" : ""}`, sym: b.evil.sym, text: b.evil.good ? (b.motto ?? "") : ENGINE_PLAIN[b.evil.kind as EngineKind] }, following: [], leaning: null, next: [] };
  const whole = wholeTrades(s.trades);
  const following = (s.playbook ?? []).map(p => { const mine = whole.filter(t => t.strategyId === p.id && t.key === p.key); return { key: p.key, ...((p as { core?: boolean }).core ? { core: true } : {}), symbol: underlying(p.key), tf: tfOf(p.key), id: p.id, ...meta(p.id), trades: mine.length, wins: mine.filter(t => t.pnl > 0).length, pnl: +mine.reduce((x, t) => x + t.pnl, 0).toFixed(2) }; });
  const recent = whole.filter(t => t.strategyId).sort((x, y) => (x.exitDate < y.exitDate ? -1 : 1)).slice(-20); const count = new Map<string, { n: number; pnl: number }>();
  for (const t of recent) { const c = count.get(t.strategyId) ?? { n: 0, pnl: 0 }; c.n++; c.pnl += t.pnl; count.set(t.strategyId, c); }
  const top = [...count.entries()].sort((x, y) => y[1].n - x[1].n || y[1].pnl - x[1].pnl)[0];
  const leaning = top ? { id: top[0], ...meta(top[0]), share: +(top[1].n / recent.length * 100).toFixed(0), trades: top[1].n, pnl: +top[1].pnl.toFixed(2), of: recent.length } : null;
  const inBook = new Set((s.playbook ?? []).map(p => `${p.key}|${p.id}`));
  const next = sl ? rankPairs(sl).filter(p => !inBook.has(`${p.key}|${p.id}`) && (b.side === "both" || meta(p.id).side === b.side)).slice(0, 3).map(p => ({ key: p.key, symbol: underlying(p.key), tf: tfOf(p.key), id: p.id, ...meta(p.id) })) : [];
  return { engine: null, following, leaning, next };
}
export function botView(b: CompetitionBot, s: BotState, st: Settings, px: (k: string) => number | undefined, at: string, shortlist?: Shortlist, hours?: Hours | null) {
  const sg = (p: { side: string }) => (p.side === "short" ? -1 : 1); const v = b.view;
  return {
    id: b.id, name: s.persona?.name ?? b.name, recruit: s.persona?.recruit ?? 1, side: b.side, motto: b.motto ?? "", accountant: s.accountant ?? null, evil: b.evil ?? null,
    tier: s.accountant ? { level: tierOf(s.accountant, rulesOf(st)), name: tierName(s.accountant, rulesOf(st)), toNext: toNextTier(s.accountant, rulesOf(st)), tiers: st.competition.tiers, names: TIER_NAMES } : null,
    playbook: s.playbook ?? [], strategy: strategyOf(b, s, shortlist), weekend: !!st.competition.weekendPause && inWeekendPause(Date.parse(at)), lighterCrypto: !!b.lighterCrypto, allLighter: !!b.allLighter,
    twin: s.twin ? { equity: equityOf(s.twin, px), indexPct: (equityOf(s.twin, px) / s.twin.startEquity - 1) * 100, trades: new Set(s.twin.trades.map(t => `${t.symbol}|${t.entryDate}`)).size, wins: s.twin.trades.filter(t => t.pnl > 0).length, positions: Object.keys(s.twin.positions).length } : null,
    kin: s.lineage?.cur ? { kind: s.lineage.cur.kind, name: s.lineage.cur.name, resultPct: +((equityOf(s.lineage.cur.s, px) / s.lineage.cur.s.startEquity - 1) * 100).toFixed(2), trades: wholeTrades(s.lineage.cur.s.trades).length } : null,
    // The bot's books: cash + award + paid to the accountant must equal the grant + every closed trade's profit.
    books: s.accountant ? { difference: +reconcile(s.accountant, s.cash, s.trades.reduce((t, x) => t + x.pnl, 0), s.fundingPaid ?? 0).toFixed(4) } : null,
    fundingPaid: +(s.fundingPaid ?? 0).toFixed(4), hungry: !!s.hungry, fired: s.fired ?? null, strikes: s.accountant?.strikes ?? 0, bustLine: s.accountant ? stopLine(s.accountant) : null,
    // Probes and the weekly style test (owner review 2026-12-01): what it is trying and what its own rules are.
    probes: (s.probes ?? []).slice(-20).reverse(), styleTest: s.styleTest ?? null, lessons: (s.lessons ?? []).slice(-12).reverse(), interestPaid: +(s.accountant?.interestPaid ?? 0).toFixed(2), level: s.accountant?.level ?? null,
    // The trading result now, at live prices (the stored index only moves at bar closes).
    resultPct: s.accountant ? (s.accountant.lastEquity > 0 ? s.accountant.index * equityOf(s, px) / s.accountant.lastEquity : s.accountant.index) - 100 : (equityOf(s, px) / s.startEquity - 1) * 100,
    view: v, at, startedAt: s.startedAt, startEquity: s.startEquity, cash: s.cash, equity: equityOf(s, px), exposure: exposureOf(s, px),
    shortlist: shortlist ? { pickedAt: shortlist.pickedAt, chosen: shortlist.chosen, candidates: shortlist.candidates, charts: shortlist.charts, testShare: shortlist.testShare } : null,
    exits: st.exits ?? DEFAULT_EXITS, hours: hours ?? null, daily: dailyRows(s, Date.parse(at)), nextCheck: nextSlot(Date.parse(at)), pricesAt: loadLive().at ?? null,
    maxLeverage: st.competition.leverage?.max ?? st.bot.maxLeverage, riskPct: st.competition.riskPctPerTrade, maxDrawdownPct: st.bot.maxDrawdownPct, peak: s.peak ?? s.startEquity, halted: s.halted ?? null, checked: s.checked ?? null,
    positions: Object.entries(s.positions).map(([key, p]) => ({ key, symbol: underlying(key), tf: tfOf(key), ...p, price: px(key) ?? p.entry, pnl: sg(p) * p.qty * ((px(key) ?? p.entry) - p.entry) })),
    pending: Object.entries(s.pending).map(([key, p]) => ({ key, symbol: underlying(key), tf: tfOf(key), ...p })),
    trades: s.trades.map(t => ({ ...t, key: t.symbol, symbol: underlying(t.symbol), tf: tfOf(t.symbol), explain: explainTrade(t) })), equityCurve: liveCurve(s, equityOf(s, px)), log: s.log.slice(-80).reverse(),
  };
}
/** Parts of the same trade joined: one line per trade, with its whole result. */
export function wholeTrades(trades: { key?: string; symbol: string; entryDate: string; exitDate: string; pnl: number; side: string; strategyId?: string }[]) {
  const m = new Map<string, { key: string; side: string; entryDate: string; exitDate: string; pnl: number; strategyId: string }>();
  for (const t of trades) { const k = `${t.key ?? t.symbol}|${t.entryDate}`; const x = m.get(k) ?? { key: t.key ?? t.symbol, side: t.side, entryDate: t.entryDate, exitDate: t.exitDate, pnl: 0, strategyId: t.strategyId ?? "" }; x.pnl += t.pnl; if (t.exitDate > x.exitDate) x.exitDate = t.exitDate; m.set(k, x); }
  return [...m.values()];
}
