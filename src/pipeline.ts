// The app's two loops.
//   refresh(): when a 15-minute bar closes. Download the bars that are due, test every strategy on every symbol and
//              timeframe that has a new bar, step the four competition bots, and write what the screens read into data/derived.
//   tick():    every settings.tickSeconds. Update live prices, then the board and the bots' open profit. No testing.
// Two views share one engine:
//   "market": stocks, gold and the benchmarks, traded by the stocks bots (stocks and gold only, bullish and bearish)
//   "crypto": crypto, traded by the crypto bots (bullish and bearish), around the clock
// The bot competition (owner, 2026-11-23): four paper bots, $250 grant each, with an accountant (src/bot/accountant.ts).
// The first two bots (state.json, state-crypto.json) are retired; their files are kept and no longer stepped.
// Each view is evaluated on every timeframe in settings.timeframes ("15m" "30m" "1h" "4h" "1d").
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { P, settings, universe, readJson, writeJson, type Settings, type Sym, type CompetitionBot } from "./config";
import { newAccountant, standings, madridMonth, madridDay, monthReturnPct, reconcile, addBonus, releaseAward, tierOf, tierName, toNextTier, inWeekendPause, TIER_NAMES, type Accountant, type AccountantRules } from "./bot/accountant";
import { pickPlaybook, rankPairs, type PlaybookPair } from "./core/select";
import { adx as adxSeries } from "./core/indicators";
import { refreshPrices, loadCached, splitComplete, tickPrices, loadLive, TIMEFRAMES, type FetchStatus, type Timeframe } from "./data/prices";
import { evalSymbol, rankToday, aggregate, slim, type SymbolEval, type SlimRow } from "./core/rank";
import { step, newState, equityOf, exposureOf, resume, migrate, underlying, tfOf, type BotState, type MarketView, type BotOpts } from "./bot/bot";
import { pickShortlist, type Shortlist, type PickMemo } from "./core/select";
import { STRATEGIES, type Bar } from "./core/strategies";
import { barsPerYear } from "./core/rank";
import { DEFAULT_EXITS } from "./core/exits";
import { refreshLighter } from "./data/lighter";
import { lighterIds, lighterCryptoExtras, lighterOtherExtras, loadLighterOnly, barEndMs, lighterScalpable, loadScalp, normKey } from "./data/prices";
import { twinStrategy, twinId, unitHash } from "./bot/bot";
import { syncPull, syncPush } from "./data/sync";
import { newDesk, deskCheck, correlation, correlationBlock, tierBps, type DeskState } from "./bot/desk";
import { readApprovals, mergeAnswers, ask, weeklyReports, dailyReports, mondayOf, APPROVALS, ANSWERS, type Approval, type ReportBot } from "./bot/office";
import { lighterFile, type LighterSnapshot } from "./data/lighter";
import { runEvil, runAngel, runRandom, angelName, evilMarket, evilName, hireKey, EVIL_FOR, EVIL_PLAIN, EVIL_NAMES, type EvilSpec, type EvilResult, type EvilKind } from "./bot/evil";
import { thoughtOf, tauntOf, characterOf, CHARACTER_TEXT } from "./bot/voice";
import { erasOf, deedsOf, DEED_FAME } from "./bot/fame";
import { DEVIL_TEXT, ANGEL_TEXT, BRANCHES, builtGene, mutate, neighbours, expression, evolve, pointsOf, spentOf, preference, canTake, GENES, type Genome, type GeneStats, type GeneStore } from "./bot/genes";
import { breed, strategyFits, chartFits, describeStrategist, type Guild, type StrategistGenes, type BuilderGenes, type Tryout } from "./bot/guild";

export type View = "market" | "crypto";
export const viewOf = (v: string | null): View => (v === "crypto" ? "crypto" : "market");
export const files = (v: View) => ({
  today: join(P.derived, v === "crypto" ? "today-crypto.json" : "today.json"),
  indicators: join(P.derived, v === "crypto" ? "indicators-crypto.json" : "indicators.json"),
  bot: join(P.derived, v === "crypto" ? "bot-crypto.json" : "bot.json"),
  state: join(P.bot, v === "crypto" ? "state-crypto.json" : "state.json"),
  evalDir: join(P.derived, "evals", v),
  shortlist: join(P.derived, v === "crypto" ? "shortlist-crypto.json" : "shortlist.json"),
});
/** Files of one competition bot. */
export const botFiles = (id: string) => ({ state: join(P.bot, `state-${id}.json`), view: join(P.derived, `bot-${id}.json`), shortlist: join(P.derived, `shortlist-${id}.json`) });
export const COMPETITION = () => join(P.derived, "competition.json");
/** Traders hired from the Players Guild with their own seat (owner, 2026-11-27), kept in data/bot/roster.json. */
export interface GuildHire { id: string; key: string; cand: string; name: string; genes: StrategistGenes; hiredAt: string; firedAt?: string; /** A hired devil or angel (src/bot/genes.ts): it trades with its genome; `of` is its participant. */ kin?: "devil" | "angel" | "good"; of?: string;
  /** A Good: a hired devil and its angel joined their forces (their genes together, the devil's account). */ good?: { at: string; from: string; angel: string };
  /** Hired as a bot builder: the ready-made engine it was bred with (it trades strategies like everyone now). */ builder?: { kind: EvilKind; sym: string } }
const GOOD_WORD: Record<EvilKind, string> = { trailing: "Trailing", "neutral-grid": "Grids", "short-grid": "Reverse Grids", "dca-short": "Martingales" };
const animalOf = (seat: string) => (/bear/.test(seat) ? "Bears" : /bull/.test(seat) ? "Bulls" : "Traders");
/** A Good's name: "The Good of Trailing Bulls" (a hired evil twin's engine and its participant's animal). */
export const goodName = (kind: EvilKind, seat: string) => `The Good of ${GOOD_WORD[kind]} ${animalOf(seat)}`;
/** A bot builder hired from the guild joins as a participant (owner, 2026-11-30: "Omar and Gala ... are not in the duels
 *  and not marked as participants"): its trading style comes from its engine (a trailing bot follows trends; a grid trades
 *  ranges, both ways; a reverse grid or a martingale short trades ranges short). */
export const builderStyle = (g: { kind: EvilKind }, world: StrategistGenes["world"]): StrategistGenes => g.kind === "trailing" ? { side: "both", family: "trend", adx: "any", speed: "intraday", world }
  : g.kind === "neutral-grid" ? { side: "both", family: "mean-reversion", adx: "any", speed: "intraday", world } : { side: "short", family: "mean-reversion", adx: "any", speed: "intraday", world };
const guildBot = (h: GuildHire): CompetitionBot => ({ id: h.id, name: h.name, view: h.genes.world, side: h.genes.side, motto: h.good ? `The Good of ${h.good.from} and ${h.good.angel}: their genes together, on ${h.good.from}'s account.` : h.kin ? `A ${h.kin} grown from a participant's genes, hired by the owner: it trades with its own genes.` : describeStrategist(h.genes), ...(h.genes.world === "crypto" ? { lighterCrypto: true } : { allLighter: true }), guild: h.genes, ...(h.kin ? { kin: h.kin, kinOf: h.of } : {}) });
/** The seats that trade with our strategy library: the four from config/settings.json (each with its recruits), then the guild's. */
export const participants = (st: Settings = settings()) => [...st.competition.bots, ...(readRoster().guild ?? []).filter(h => !h.firedAt).map(guildBot)];
export const GUILD = () => join(P.bot, "guild.json");
/** Every player's genome (src/bot/genes.ts): the genes it chose, when and why. Shared through bot-data. */
export const GENOMES = () => join(P.bot, "genes.json");
/** Evil twins the owner hired (owner, 2026-11-26): extra players with their own loan, kept in data/bot/roster.json. */
export const activeHires = () => (readRoster().evil ?? []).filter(h => !h.firedAt);
const evilBot = (h: EvilHire, st: Settings): CompetitionBot => { const of = st.competition.bots.find(b => b.id === h.of);
  return { id: h.id, name: h.name, view: h.view ?? of?.view ?? "crypto", side: h.kind === "short-grid" || h.kind === "dca-short" ? "short" : "both", motto: h.good ? `The Good of ${h.good.from} and ${h.good.angel}: the angel's improved ${EVIL_NAMES[h.kind].toLowerCase()} engine, re-tuned every week, on ${h.sym}.` : EVIL_PLAIN[h.kind], evil: { kind: h.kind, sym: h.sym, of: h.of, good: !!h.good } }; };
/** Everyone with a loan: the participants, then the hired evil twins. */
export const competitors = (st: Settings = settings()) => [...participants(st), ...activeHires().map(h => evilBot(h, st))];
/** The desk is full (owner, 2026-12-01: at most competition.maxPlayers working, never more than 20): no hire or rehire. */
export const deskFull = (st: Settings = settings()) => competitors(st).length >= st.competition.maxPlayers;
export const botById = (id: string | null, st: Settings = settings()) => competitors(st).find(b => b.id === id) ?? competitors(st)[0];
/** Files the GitHub run publishes on its data branch, by path on that branch -> local path. */
export function publishedFiles(st: Settings = settings()): [string, string][] {
  return [...competitors(st).flatMap(b => [[`bot/state-${b.id}.json`, botFiles(b.id).state], [`derived/bot-${b.id}.json`, botFiles(b.id).view], [`derived/shortlist-${b.id}.json`, botFiles(b.id).shortlist]] as [string, string][]),
    ["derived/competition.json", COMPETITION()], ["bot/roster.json", ROSTER()], ["bot/league.json", LEAGUE()], ["bot/runs.json", RUNS()], ["bot/desk.json", DESK()], ["bot/approvals.json", APPROVALS()], ["bot/guild.json", GUILD()], ["bot/genes.json", GENOMES()]];
}
/** Who checked the bots, when: the newest 200 checks (GitHub's runs and the PC's), shared through bot-data. */
export const RUNS = () => join(P.bot, "runs.json");
export function logRun(by: string, tookMs: number, symbols: number, failed: number, phases?: Record<string, number>) {
  const runs = readJson<{ at: string; by: string; tookMs: number; symbols: number; failed: number; phases?: Record<string, number> }[]>(RUNS(), []);
  runs.push({ at: new Date().toISOString(), by, tookMs, symbols, failed, ...(phases ? { phases } : {}) }); writeJson(RUNS(), runs.slice(-200));
}
/** Where a check spends its time (seconds per phase, kept in bot/runs.json): the audit's measuring tape. Never changes a result. */
function phaseClock() { const out: Record<string, number> = {}; let t = Date.now();
  return { lap(name: string) { const n = Date.now(); out[name] = +(((out[name] ?? 0) + (n - t) / 1000)).toFixed(2); t = n; }, out }; }
/** Remote mode: copy the bots' state from the public repo's data branch. A file that fails to download keeps its last copy. */
export async function pullRemote(st: Settings): Promise<{ ok: number; failed: string[]; at: string | null }> {
  const r = st.remote!; const base = `https://raw.githubusercontent.com/${r.repo}/${r.branch}/`; let ok = 0; const failed: string[] = [];
  for (const [path, local] of publishedFiles(st)) {
    try { const res = await fetch(base + path + "?t=" + Date.now(), { signal: AbortSignal.timeout(20000) }); if (!res.ok) throw new Error(`HTTP ${res.status}`); const v = await res.json(); writeJson(local, v); ok++; }
    catch (e) { failed.push(`${path}: ${(e as Error).message}`); }
  }
  const hb = await fetch(base + "heartbeat.json?t=" + Date.now(), { signal: AbortSignal.timeout(20000) }).then(x => (x.ok ? x.json() : null)).catch(() => null) as { at?: string } | null;
  const out = { ok, failed, at: hb?.at ?? null, repo: r.repo, branch: r.branch, pulledAt: new Date().toISOString() };
  writeJson(join(P.derived, "remote.json"), out);
  return out;
}
export const evalFile = (v: View, key: string) => join(files(v).evalDir, key.replace(/[^A-Za-z0-9@_-]/g, "_") + ".json");
const BOARD = () => join(P.derived, "board.json"), STATUS = () => join(P.derived, "status.json");
export const timeframes = (st: Settings): Timeframe[] => TIMEFRAMES.filter(t => st.timeframes.includes(t));
const inView = (v: View, s: Sym) => (v === "crypto" ? s.class === "crypto" : s.class !== "crypto");
const tradedBy = (v: View, s: Sym) => (v === "crypto" ? s.class === "crypto" : s.class === "stock" || s.class === "metal");
const costFor = (st: Settings, s: Sym, tf: Timeframe) => (s.class === "crypto" && tf !== "1d" ? st.intraday.costBps : st.costBps[s.class]);
/** Open interest on Lighter by symbol (read once per refresh), for the competition bots' spread and slippage tiers. */
let OI: Record<string, number | null> = {};
/** The competition bots' cost per side: by the market's open interest on Lighter (competition.costTiers), else costFor. */
const botCost = (st: Settings, s: Sym, tf: Timeframe) => tierBps(OI[s.symbol], st.competition.costTiers) ?? costFor(st, s, tf);
/** The desk guard's state (src/bot/desk.ts), shared through bot-data. */
export const DESK = () => join(P.bot, "desk.json");
export const OFFICE = () => join(P.derived, "office.json");
export const TWINS = () => join(P.derived, "twins.json");

// Evaluations are re-run only when a new bar has closed (or the settings changed): the full set takes seconds.
const cache = new Map<string, { sig: string; summary: SymbolEval }>();
/** The code that makes a chart test: a test saved on disk counts only if it came from this exact code (audit 2026-12-01:
 *  after a restart, or on a PC that slept, every chart used to be tested again; now only those with a new bar are). */
const EVAL_CODE = (() => { try { let h = 2166136261;
  for (const f of ["core/strategies.ts", "core/backtest.ts", "core/exits.ts", "core/rank.ts", "core/robust.ts", "core/regime.ts", "core/indicators.ts"]) for (const ch of readFileSync(join(import.meta.dir, f), "utf8")) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h.toString(36); } catch { return String(Date.now()); } })();

let running: Promise<RefreshResult> | null = null;
export interface RefreshResult { at: string; tookMs: number; phases?: Record<string, number>; fetch: FetchStatus[]; symbolsWithData: number; retested: number; error?: string; remote?: { ok: number; failed: number; at: string | null } }
/** When the check now running started (null when none is running): the screens say "checking now" instead of "late". */
let runningSince: string | null = null;
export const checkingSince = () => runningSince;
export function refresh(opts: { fetch?: boolean; force?: boolean; now?: number } = {}): Promise<RefreshResult> {
  if (!running) { runningSince = new Date().toISOString(); running = doRefresh(opts).finally(() => { running = null; runningSince = null; }); }
  return running;
}

const rulesOf = (st: Settings): AccountantRules => ({ graceDays: st.competition.graceDays, tiers: st.competition.tiers, minTradesPerWeek: st.competition.minTradesPerWeek, maxStrikes: st.competition.maxStrikes });
/** League records: which month's prize went to whom (never paid twice). */
export const LEAGUE = () => join(P.bot, "league.json");
/** Month standings from the bots' own ledgers (badges, then % return, then fewest saves). */
function monthTable(states: { b: CompetitionBot; s: BotState }[], month: string) {
  return standings(states.map(({ b, s }) => ({ id: b.id, row: s.accountant?.months[month] })));
}
/** Before the bots trade: pay any finished month's prize, and find who is last this month (hungry: more charts to catch up). */
function leagueDuties(st: Settings, now: number): Set<string> {
  const states = participants(st).map(b => ({ b, s: loadBot(b, st, now) })); // monthly prizes and "hungry": the participants (hired evil twins are guests)
  const league = readJson<{ prizes: Record<string, string | null> }>(LEAGUE(), { prizes: {} }); const month = madridMonth(new Date(now).toISOString().slice(0, 16)); let changed = false;
  const past = [...new Set(states.flatMap(x => Object.keys(x.s.accountant?.months ?? {})))].filter(m => m < month && !(m in league.prizes)).sort();
  for (const m of past) {
    const top = monthTable(states, m)[0]; const row = states.find(x => x.b.id === top?.id);
    const earned = top && (top.trades > 0 || top.badges > 0) && row?.s.accountant && !row.s.fired;
    league.prizes[m] = earned ? top.id : null; changed = true;
    // "We cannot lose money": a prize is paid only out of the accountant's own profit, never out of the money it started with.
    if (earned && st.competition.monthlyPrize > 0 && bankOf(st).profit >= st.competition.monthlyPrize) { addBonus(row!.s.accountant!, new Date(now).toISOString().slice(0, 16), st.competition.monthlyPrize, `for winning ${m}`); row!.s.cash += st.competition.monthlyPrize; row!.s.log.push({ d: new Date(now).toISOString().slice(0, 16), msg: `Won ${m}: the accountant paid a ${st.competition.monthlyPrize} USD prize into its account.` }); writeJson(botFiles(row!.b.id).state, row!.s); }
  }
  if (changed) writeJson(LEAGUE(), league);
  // Hungry: last this month and clearly behind the leader (a badge fewer, or half a point of % return).
  const table = monthTable(states, month); const lead = table[0]; const last = table.at(-1);
  const hungry = new Set<string>();
  if (lead && last && lead.id !== last.id && (lead.badges > last.badges || lead.returnPct - last.returnPct >= 0.5)) hungry.add(last.id);
  return hungry;
}
/** Everyone who has worked in the competition: names used, bots fired, and chart-strategy pairs each seat has already tried. */
export interface EvilHire { id: string; key: string; of: string; kind: EvilKind; sym: string; name: string; hiredAt: string; firedAt?: string; /** "angel": a guild bot builder (the improved, weekly re-tuned bot). */ style?: "angel"; view?: View; /** When its account started (with its participant, or after the previous twin was hired): a hired twin keeps its account. */ since?: string; gen?: number;
  /** The owner's orders (close, payout, fire), applied by every replay at their time. */ actions?: { at: string; kind: "close" | "payout" | "fire" }[];
  /** A Good: this hired evil twin and its angel joined their forces (owner, 2026-11-30); from `at` it trades the angel's improved engine. */ good?: { at: string; from: string; angel: string } }
export interface Roster { used: string[]; fired: FiredRecord[]; banned: Record<string, string[]>; /** Hired evil twins and guild bot builders. */ evil?: EvilHire[]; /** Traders hired from the guild with their own seat. */ guild?: GuildHire[] }
export interface FiredRecord { slot: string; name: string; recruit: number; hiredAt: string; firedAt: string; badges: number; bestStreak: number; tier: string; trades: number; returnPct: number;
  /** Paid back over its whole time (including what was recovered when it was fired). */ repaid: number; /** Loan the accountant lost. */ debtLeft: number; recovered?: number; interestCharged?: number; prizes?: number; /** Money above the loan handed back when replaced. */ returned?: number; /** Why it was fired, its last trade's result, the profit it delivered to the bank, the genes it traded with (for a rehire). */ why?: string; lastPnl?: number; delivered?: number; genes?: StrategistGenes; /** Rehired from the guild (owner, 2026-12-01). */ rehired?: string; file: string }
/** The wick guard (owner 2026-12-01: "so when evil catalina have real money we dont lose and dont get caught in the
 *  liquidations"). A wick reaching more than 25% beyond the candle's body (the 30 Nov MON print: 0.0088 to 0.0045 and
 *  back in one hour) is a bad print or a liquidation cascade nobody could trade at: the bots see the high and low at the
 *  body's edge instead, so no stop, take-profit or entry fills there. Open and close are kept. */
export const WICK_LIMIT = 0.25;
export function guardWicks<T extends { o: number; h: number; l: number; c: number }>(bars: T[]): T[] {
  return bars.map(b => { const top = Math.max(b.o, b.c), bot = Math.min(b.o, b.c); if (!(top > 0)) return b;
    const h = b.h > top * (1 + WICK_LIMIT) ? top : b.h, l = b.l < bot * (1 - WICK_LIMIT) ? bot : b.l;
    return h === b.h && l === b.l ? b : { ...b, h, l }; });
}
/** What the Guild shows of a fired player (owner 2026-12-01: "only fired with good record ... last profit and why it was fired"). */
function firedNotes(b: CompetitionBot, trades: { key?: string; symbol: string; entryDate: string; exitDate: string; pnl: number; side: string; strategyId?: string }[], reason: string | undefined, a: Accountant) {
  const last = wholeTrades(trades).sort((p, q) => (p.exitDate < q.exitDate ? -1 : 1)).at(-1);
  return { why: reason ?? "", lastPnl: +(last?.pnl ?? 0).toFixed(2), delivered: +(a.delivered ?? 0).toFixed(2), genes: b.guild ?? { world: b.view, side: b.side, family: "any", adx: "any", speed: "any" } as StrategistGenes };
}
/** A fired player with a good record: it delivered a profit to the bank at least once. */
export const goodRecord = (f: FiredRecord) => f.badges > 0 || (f.delivered ?? 0) > 0.005;
export const ROSTER = () => join(P.bot, "roster.json");
export const readRoster = (): Roster => ({ used: [], fired: [], banned: {}, ...readJson<Partial<Roster>>(ROSTER(), {}) });
function freshBot(b: CompetitionBot, st: Settings, stamp: string, name: string, recruit: number): BotState {
  const g = st.competition.startGrant; const s = { ...newState(g, stamp), accountant: newAccountant(g, stamp, rulesOf(st)), side: b.side, persona: { name, recruit, slot: b.id }, fired: null, playbook: [] };
  s.accountant.events.push({ d: stamp, kind: "hired", badges: 0, msg: `${name} hired with a ${g} USD loan.` });
  s.log.push({ d: stamp, msg: recruit === 1 ? `${name} joins the competition with a ${g} USD grant (a loan from the accountant).` : `${name} is hired to replace the fired bot, with a fresh ${g} USD grant (a loan from the accountant).` });
  return s;
}
function loadBot(b: CompetitionBot, st: Settings, now: number): BotState {
  const stamp = new Date(now).toISOString().slice(0, 16); const g = st.competition.startGrant;
  let s = readJson<BotState | null>(botFiles(b.id).state, null);
  // A bot that has never traded restarts cleanly when the starting grant or the rules' shape changed. A bot with history is converted, never reset.
  const old = s?.accountant && !("debt" in s.accountant);
  if (!s || (!s.trades.length && !Object.keys(s.positions).length && (s.startEquity !== g || old))) {
    const r = readRoster(); if (!r.used.includes(b.name)) { r.used.push(b.name); writeJson(ROSTER(), r); }
    return freshBot(b, st, stamp, b.name, 1);
  }
  if (old) { const a0 = s.accountant as unknown as { index: number; daily?: Record<string, number> }; s.accountant = { ...newAccountant(g, s.startedAt, rulesOf(st)), index: a0.index, daily: a0.daily ?? {}, lastEquity: equityOf(s, () => undefined) }; }
  s.accountant ??= newAccountant(g, s.startedAt, rulesOf(st)); s.side = b.side;
  // Owner 2026-12-01: "the award should not lock the money": an award kept from before goes to the bank (loan first).
  if ((s.accountant.award ?? 0) > 0.005) { releaseAward(s.accountant, stamp); s.log.push({ d: stamp, msg: "The locked award went to the bank: awards are now paid when the accountant delivers the profits." }); writeJson(botFiles(b.id).state, s); } s.persona ??= { name: b.name, recruit: 1, slot: b.id };
  // The first bot of each seat carries the name in settings (the owner renamed them on 2026-11-25); recruits keep theirs.
  if (s.persona.recruit === 1 && s.persona.name !== b.name) {
    const old = s.persona.name; s.persona.name = b.name; s.log.push({ d: stamp, msg: `${old} is now called ${b.name}.` });
    const r = readRoster(); if (!r.used.includes(b.name)) { r.used.push(b.name); writeJson(ROSTER(), r); }
  }
  return s;
}
/** Monday 00:00 Madrid after a moment (UTC "YYYY-MM-DDTHH:MM"). */
export function nextMondayMadrid(d: string): string {
  const f = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Madrid", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  let t = Math.floor(Date.parse(d.slice(0, 16) + ":00Z") / 3600e3) * 3600e3 + 3600e3;
  for (let k = 0; k < 8 * 24; k++, t += 3600e3) { const p = Object.fromEntries(f.formatToParts(new Date(t)).map(x => [x.type, x.value])); if (p.weekday === "Mon" && p.hour === "00") break; }
  return new Date(t).toISOString().slice(0, 16);
}
/** The accountant's money (owner: "we are not an infinite bank"): it starts with bankUsd, lends a grant to every bot
 *  ever hired and pays the prizes, and gets back what the bots repay (including what is recovered from a stopped bot). */
export function bankOf(st: Settings = settings()) {
  const roster = readRoster(); const states = competitors(st).map(b => readJson<BotState | null>(botFiles(b.id).state, null));
  const hires = competitors(st).length + roster.fired.length; const lent = st.competition.startGrant * hires;
  const repaid = states.reduce((t, s) => t + (s?.accountant?.repaid ?? 0), 0) + roster.fired.reduce((t, f) => t + f.repaid, 0);
  const prizes = states.reduce((t, s) => t + (s?.accountant?.bonuses ?? 0), 0) + roster.fired.reduce((t, f) => t + (f.prizes ?? 0), 0);
  const owed = states.reduce((t, s) => t + (s?.accountant?.debt ?? 0), 0); const lost = roster.fired.reduce((t, f) => t + f.debtLeft, 0);
  const returned = states.reduce((t, s) => t + (s?.accountant?.returned ?? 0), 0) + roster.fired.reduce((t, f) => t + (f.returned ?? 0), 0);
  const available = st.competition.bankUsd - lent + repaid + returned - prizes;
  // The most the accountant can still lose: on each bot, what it is still owed, up to half the grant (the stop line).
  const atRisk = states.reduce((t, s) => t + (s?.fired ? 0 : Math.min(s?.accountant?.debt ?? 0, st.competition.startGrant / 2)), 0);
  // Profit: what the bank has plus what it is owed, above what it started with. Prizes are paid only out of this.
  const profit = available + owed - st.competition.bankUsd;
  return { start: st.competition.bankUsd, lent, repaid: +repaid.toFixed(2), returned: +returned.toFixed(2), prizes: +prizes.toFixed(2), owed: +owed.toFixed(2), lost: +lost.toFixed(2), available: +available.toFixed(2), atRisk: +atRisk.toFixed(2), profit: +profit.toFixed(2) };
}
/** The accountant fired this bot: keep its record (never traded again), and hire a recruit with a new name. */
function replaceFired(b: CompetitionBot, s: BotState, st: Settings, now: number): BotState {
  const r = readRoster(); const a = s.accountant!; const who = s.persona ?? { name: b.name, recruit: 1, slot: b.id };
  const file = join(P.bot, "fired", `${b.id}-${who.recruit}-${who.name}.json`.replace(/[^A-Za-z0-9.@_-]/g, "_"));
  writeJson(file, s);
  const tried = new Set([...(r.banned[b.id] ?? []), ...(s.playbook ?? []).map(p => `${p.key}|${p.id}`), ...s.trades.map(t => `${t.symbol}|${t.strategyId}`)]);
  r.banned[b.id] = [...tried];
  r.fired.push({ slot: b.id, name: who.name, recruit: who.recruit, hiredAt: s.startedAt, firedAt: s.fired!.at, badges: a.badges, bestStreak: a.bestStreak, tier: tierName(a, rulesOf(st)), trades: new Set(s.trades.map(t => `${t.symbol}|${t.entryDate}`)).size, returnPct: +(a.index - 100).toFixed(2), repaid: +a.repaid.toFixed(2), debtLeft: +(a.writtenOff ?? a.debt).toFixed(2), recovered: +(a.recovered ?? 0).toFixed(2), interestCharged: +a.interestPaid.toFixed(2), prizes: +(a.bonuses ?? 0).toFixed(2), returned: +(a.returned ?? 0).toFixed(2), ...firedNotes(b, s.trades, s.fired?.reason, a), file: file.split(/[\\/]/).slice(-2).join("/") });
  const name = st.competition.recruitNames.find(n => !r.used.includes(n)) ?? `Recruit ${r.fired.length + 4}`; r.used.push(name);
  writeJson(ROSTER(), r);
  const fresh = freshBot(b, st, new Date(now).toISOString().slice(0, 16), name, who.recruit + 1);
  fresh.log.unshift({ d: s.fired!.at, msg: `${who.name} was fired: ${s.fired!.reason}` });
  return fresh;
}
/** The bot's short list, re-picked when it is older than selection.refreshDays or the rules that judge it changed. */
/** The competition's weekend pause, bar by bar, for the backtests that choose the bots' strategies and charts. */
const pausedBars = (bars: { d: string }[], tf: Timeframe, cls: Sym["class"], clock?: "utc") => bars.map(x => inWeekendPause(barEndMs(x.d, tf, clock === "utc" ? "crypto" : cls)));
let readOnly = false;
function shortlistFor(b: CompetitionBot, st: Settings, markets: { s: Sym; tf: Timeframe; complete: { d: string }[]; c?: { clock?: "utc" } | null }[], now: number, memo?: PickMemo): Shortlist & { sig?: string } {
  const sig = JSON.stringify([st.exits ?? DEFAULT_EXITS, st.backtest, st.selection, st.costBps, st.intraday, st.timeframes, STRATEGIES.map(x => x.id), b.side, b.lighterCrypto ?? false, b.allLighter ?? false, st.competition.costTiers, b.guild ?? null, "weekend-v3"]);
  const old = readJson<(Shortlist & { sig?: string }) | null>(botFiles(b.id).shortlist, null);
  if (old && readOnly) return old; // watching only: whoever trades picks it
  // Re-pick weekly, when the rules change, or when clearly more charts exist than at the last pick (new downloads). Not
  // when there are fewer: the PC and GitHub may hold different amounts of data and must not undo each other's pick.
  // A guild trader picks only from the charts and strategies its genes allow. (Filtered before the "more charts" test:
  // comparing the full list with the filtered count made guild traders re-pick at every check; audit, 2026-12-01.)
  if (b.guild) markets = markets.filter(m => chartFits(`${m.s.symbol}@${m.tf}`, b.guild!));
  if (old && old.sig === sig && now - Date.parse(old.pickedAt) < st.selection.refreshDays * 864e5 && markets.length <= ((old as { seen?: number }).seen ?? 0) * 1.2) return old;
  const picked = { ...pickShortlist(markets.map(m => ({ key: `${m.s.symbol}@${m.tf}`, bars: m.complete as never, opt: { costBps: botCost(st, m.s, m.tf), maxLosingBars: st.backtest.maxLosingBars, barsPerYear: barsPerYear(m.complete as never, m.s.class === "crypto" ? 365 : 252), exits: st.exits ?? DEFAULT_EXITS, paused: pausedBars(m.complete, m.tf, m.s.class, m.c?.clock) } })), st.backtest, { ...st.selection, now, side: b.side === "both" ? undefined : b.side, ...(b.guild ? { only: (id: string) => strategyFits(id, b.guild!) } : {}), memo }), sig };
  (picked as { seen?: number }).seen = markets.length;
  writeJson(botFiles(b.id).shortlist, picked);
  return picked;
}
/** Which charts a bot can trade around the clock (Lighter or crypto) and which only while their market is open. */
export interface Hours { allDay: number; total: number; marketHoursOnly: string[]; /** Symbols the bot leaves alone because they cannot trade around the clock on Lighter. */ notTraded?: string[] }
/** Day by day (Madrid time): realized result, trades opened and closed, and the account value at the end of the day. */
export interface DayRow { day: string; equity: number; pnl: number; opened: number; closed: number; wins: number; losses: number }
const madridDay = (key: string) => key.length === 10 ? key : new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(key.slice(0, 16) + ":00Z"));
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
  const name = STRATEGIES.find(x => x.id === rid)?.name ?? rid; const opened = t.strategyId.startsWith("random|") ? `Opened at random (the random twin, on the charts of ${name})` : `Opened by ${name}`;
  const why: Record<string, string> = {
    tp1: "take-profit 1: the price moved one R (the risk it took) its way, so a part was sold and the stop moved to the entry price",
    tp2: "take-profit 2: the price moved two R its way, so another part was sold and the stop moved up to the first take-profit",
    tp3: "take-profit 3: the price moved three R its way, so the rest was sold", target: "the strategy's own target was reached",
    sl1: "stepped stop 1: the loss reached half the risk, so a part was sold to keep the loss small", sl2: "stepped stop 2: the loss reached three quarters of the risk, so another part was sold",
    sl3: "full stop: the price reached the stop-loss set at the entry", stop: "stop: the price reached the stop-loss set at the entry",
    trail: "rising stop: after the first take-profit the stop followed the price, and the price came back to it, keeping the profit",
    rule: "the strategy's own exit signal fired", "time-stop": "too long at a loss: no progress after the maximum number of bars",
    weekend: "weekend pause: everything closes from Friday 22:00 to Monday 00:00 (Madrid)", milestone: "badge: the account doubled, so everything closed and the profit was locked in the award",
    bust: "stop line: the account fell to half the grant, so everything closed for the accountant", "desk-stop": "desk stop: the whole desk hit its daily loss limit",
    "day-end": "day-end rule: it held more than its own money at the end of the day, so this position was closed", fired: "fired by the owner: everything was closed", "owner-close": "closed by the owner", "circuit-breaker": "safety stop: the account fell too far from its best" };
  return `${opened}. Why it closed: ${why[t.reason.toLowerCase()] ?? t.reason}. ${t.side === "short" ? "Sold short" : "Bought"} at ${f(t.entry)}, closed at ${f(t.exit)}${t.retPct != null ? ` (${t.retPct >= 0 ? "+" : ""}${t.retPct.toFixed(2)}%)` : ""}.`;
}
/** What a bot trades with (owner, 2026-11-30: "we should know which strategy every bot is following or trending to
 *  follow in their profiles"): its playbook now, how each strategy did for it, the strategy it leans on lately (most of
 *  its last 20 trades), and the next pairs in line on its short list. A ready-made engine says what it does. */
export function strategyOf(b: CompetitionBot, s: BotState, sl?: Shortlist) {
  const meta = (id: string) => { const q = STRATEGIES.find(x => x.id === id) ?? STRATEGIES.find(x => x.id === id.replace(/_adx$/, "")) as { name: string; family?: string; side?: string } | undefined; return { name: q?.name ?? id, family: q?.family ?? "", side: q?.side ?? "" }; };
  if (b.evil) return { engine: { name: `${EVIL_NAMES[b.evil.kind as EvilKind]}${b.evil.good ? ", improved" : ""}`, sym: b.evil.sym, text: b.evil.good ? (b.motto ?? "") : EVIL_PLAIN[b.evil.kind as EvilKind] }, following: [], leaning: null, next: [] };
  const whole = wholeTrades(s.trades);
  const following = (s.playbook ?? []).map(p => { const mine = whole.filter(t => t.strategyId === p.id && t.key === p.key); return { key: p.key, symbol: underlying(p.key), tf: tfOf(p.key), id: p.id, ...meta(p.id), trades: mine.length, wins: mine.filter(t => t.pnl > 0).length, pnl: +mine.reduce((x, t) => x + t.pnl, 0).toFixed(2) }; });
  const recent = whole.filter(t => t.strategyId).sort((x, y) => (x.exitDate < y.exitDate ? -1 : 1)).slice(-20); const count = new Map<string, { n: number; pnl: number }>();
  for (const t of recent) { const c = count.get(t.strategyId) ?? { n: 0, pnl: 0 }; c.n++; c.pnl += t.pnl; count.set(t.strategyId, c); }
  const top = [...count.entries()].sort((x, y) => y[1].n - x[1].n || y[1].pnl - x[1].pnl)[0];
  const leaning = top ? { id: top[0], ...meta(top[0]), share: +(top[1].n / recent.length * 100).toFixed(0), trades: top[1].n, pnl: +top[1].pnl.toFixed(2), of: recent.length } : null;
  const inBook = new Set((s.playbook ?? []).map(p => `${p.key}|${p.id}`));
  const next = sl ? rankPairs(sl).filter(p => !inBook.has(`${p.key}|${p.id}`) && (b.side === "both" || meta(p.id).side === b.side)).slice(0, 3).map(p => ({ key: p.key, symbol: underlying(p.key), tf: tfOf(p.key), id: p.id, ...meta(p.id) })) : [];
  return { engine: null, following, leaning, next };
}
function botView(b: CompetitionBot, s: BotState, st: Settings, px: (k: string) => number | undefined, at: string, shortlist?: Shortlist, hours?: Hours | null) {
  const sg = (p: { side: string }) => (p.side === "short" ? -1 : 1); const v = b.view;
  return {
    id: b.id, name: s.persona?.name ?? b.name, recruit: s.persona?.recruit ?? 1, side: b.side, motto: b.motto ?? "", accountant: s.accountant ?? null, evil: b.evil ?? null,
    tier: s.accountant ? { level: tierOf(s.accountant, rulesOf(st)), name: tierName(s.accountant, rulesOf(st)), toNext: toNextTier(s.accountant, rulesOf(st)), tiers: st.competition.tiers, names: TIER_NAMES } : null,
    playbook: s.playbook ?? [], strategy: strategyOf(b, s, shortlist), weekend: inWeekendPause(Date.parse(at)), lighterCrypto: !!b.lighterCrypto, allLighter: !!b.allLighter,
    twin: s.twin ? { equity: equityOf(s.twin, px), indexPct: (equityOf(s.twin, px) / s.twin.startEquity - 1) * 100, trades: new Set(s.twin.trades.map(t => `${t.symbol}|${t.entryDate}`)).size, wins: s.twin.trades.filter(t => t.pnl > 0).length, positions: Object.keys(s.twin.positions).length } : null,
    kin: s.lineage?.cur ? { kind: s.lineage.cur.kind, name: s.lineage.cur.name, resultPct: +((equityOf(s.lineage.cur.s, px) / s.lineage.cur.s.startEquity - 1) * 100).toFixed(2), trades: wholeTrades(s.lineage.cur.s.trades).length } : null,
    // The bot's books: cash + award + paid to the accountant must equal the grant + every closed trade's profit.
    books: s.accountant ? { difference: +reconcile(s.accountant, s.cash, s.trades.reduce((t, x) => t + x.pnl, 0), s.fundingPaid ?? 0).toFixed(4) } : null,
    fundingPaid: +(s.fundingPaid ?? 0).toFixed(4), hungry: !!s.hungry, fired: s.fired ?? null, strikes: s.accountant?.strikes ?? 0,
    // The trading result now, at live prices (the stored index only moves at bar closes).
    resultPct: s.accountant ? (s.accountant.lastEquity > 0 ? s.accountant.index * equityOf(s, px) / s.accountant.lastEquity : s.accountant.index) - 100 : (equityOf(s, px) / s.startEquity - 1) * 100,
    view: v, at, startedAt: s.startedAt, startEquity: s.startEquity, cash: s.cash, equity: equityOf(s, px), exposure: exposureOf(s, px),
    shortlist: shortlist ? { pickedAt: shortlist.pickedAt, chosen: shortlist.chosen, candidates: shortlist.candidates, charts: shortlist.charts, testShare: shortlist.testShare } : null,
    exits: st.exits ?? DEFAULT_EXITS, hours: hours ?? null, daily: dailyRows(s, Date.parse(at)), nextCheck: nextSlot(Date.parse(at)), pricesAt: loadLive().at ?? null,
    maxLeverage: st.bot.maxLeverage, riskPct: st.competition.riskPctPerTrade, maxDrawdownPct: st.bot.maxDrawdownPct, peak: s.peak ?? s.startEquity, halted: s.halted ?? null, checked: s.checked ?? null,
    positions: Object.entries(s.positions).map(([key, p]) => ({ key, symbol: underlying(key), tf: tfOf(key), ...p, price: px(key) ?? p.entry, pnl: sg(p) * p.qty * ((px(key) ?? p.entry) - p.entry) })),
    pending: Object.entries(s.pending).map(([key, p]) => ({ key, symbol: underlying(key), tf: tfOf(key), ...p })),
    trades: s.trades.map(t => ({ ...t, key: t.symbol, symbol: underlying(t.symbol), tf: tfOf(t.symbol), explain: explainTrade(t) })), equityCurve: liveCurve(s, equityOf(s, px)), log: s.log.slice(-80).reverse(),
  };
}
/** Clear a halted bot after the owner's review (competition bots never halt: the accountant handles losses). */
export function resumeBot(id: string): boolean {
  const f = botFiles(id); const state = readJson<BotState | null>(f.state, null); if (!state?.halted) return false;
  const shown = readJson<{ positions: { key: string; price: number }[] } | null>(f.view, null); const prices = new Map((shown?.positions ?? []).map(p => [p.key, p.price]));
  writeJson(f.state, resume(state, k => prices.get(k), new Date().toISOString().slice(0, 16)));
  const b = readJson<Record<string, unknown> | null>(f.view, null); if (b) writeJson(f.view, { ...b, halted: null, peak: state.peak });
  return true;
}

async function doRefresh(opts: { fetch?: boolean; force?: boolean; now?: number }): Promise<RefreshResult> {
  const t0 = Date.now(); const clock = phaseClock(); const st = settings(); const uni = universe(); const now = opts.now ?? Date.now(); const at = new Date(now).toISOString(); const tfs = timeframes(st);
  // Lighter's market list first (public data only): it says which stocks and gold get Lighter's around-the-clock candles.
  // A failure there never stops the rest.
  if (opts.fetch !== false) await refreshLighter(st, now).catch(() => undefined);
  const fetchStatus = opts.fetch === false
    ? uni.flatMap(s => tfs.filter(tf => tf === "1d" || s.class !== "index").map(tf => { const c = loadCached(s.symbol, tf, s.class); return { symbol: s.symbol, tf, ok: !!c, cached: true, source: c?.source, bars: c?.bars.length, lastBar: c?.bars.at(-1)?.d, fetchedAt: c?.fetchedAt, error: c ? undefined : "no saved prices" } as FetchStatus; }))
    : await refreshPrices(uni, opts.force, now, [...(competitors(st).some(b => b.lighterCrypto) ? lighterCryptoExtras(uni) : []), ...(competitors(st).some(b => b.allLighter) ? lighterOtherExtras(uni) : [])], lighterScalpable(uni.filter(x => x.traded)), st.competition.scalpTimeframes);
  // Remote mode: the bots live on GitHub. Bring their latest state here; this PC only shows it (and evaluates charts for the screens).
  // Shared mode (settings.remote): take the newest bot state from GitHub's bot-data branch (commit = lease). If that works
  // and remote.trade is not false, this PC trades the bots too and pushes the result back with the lease (src/data/sync.ts).
  // If git is missing or GitHub cannot be reached, it only shows the bots (read from raw files), as before.
  clock.lap("download"); let lease: string | null = null; let syncError = "";
  if (st.remote?.repo && st.remote.trade !== false) { const r = syncPull(st.remote.repo, st.remote.branch, publishedFiles(st)); lease = r.sha; syncError = r.error ?? ""; }
  const remote = st.remote?.repo && !lease ? await pullRemote(st).catch(() => null) : null;
  const trading = !st.remote?.repo || !!lease; readOnly = !trading;
  clock.lap("sync"); const live = loadLive(); let retested = 0;
  const hungry = trading ? leagueDuties(st, now) : new Set<string>();
  OI = Object.fromEntries(Object.entries(readJson<LighterSnapshot | null>(lighterFile(), null)?.markets ?? {}).map(([k, m]) => [k, m.openInterestUsd]));
  // The desk guard (src/bot/desk.ts): the four bots as one desk, checked before they trade.
  const stamp = new Date(now).toISOString().slice(0, 16);
  const working = competitors(st).map(b => ({ b, s: readJson<BotState | null>(botFiles(b.id).state, null) })).filter(x => x.s?.accountant && !x.s.fired);
  const desk = readJson<DeskState>(DESK(), newDesk()); desk.daily ??= {};
  const guard = trading ? deskCheck(desk, working.map(x => ({ who: `${x.b.id}#${x.s!.persona?.recruit ?? 1}`, index: x.s!.accountant!.index })), stamp, st.competition.desk) : { stop: false, halve: !!desk.halved, dayPct: 0, fromHighPct: 0 };
  if (trading) writeJson(DESK(), { ...desk, last: guard });
  // The owner's decisions: requests shared through bot-data, answers kept on this PC only (src/bot/office.ts).
  const approvals = readApprovals(); let approvalsChanged = mergeAnswers(approvals);
  // Correlation cap: every bot's open positions (updated as each bot trades), and hourly closes for the correlations.
  const allSyms = Object.fromEntries([...uni, ...lighterCryptoExtras(uni), ...lighterOtherExtras(uni)].map(x => [x.symbol, x]));
  const holdings = new Map<string, { name: string; sym: string; side: "long" | "short" }[]>(competitors(st).map(b => { const s = readJson<BotState | null>(botFiles(b.id).state, null);
    return [b.id, s && !s.fired ? Object.entries(s.positions).map(([k, p]) => ({ name: s.persona?.name ?? b.name, sym: underlying(k), side: p.side })) : []]; }));
  const hours = new Map<string, Bar[]>();
  const hourBars = (sym: string): Bar[] => { let b = hours.get(sym); if (b) return b; const x = allSyms[sym]; const c = x ? (x.lighterOnly ? loadLighterOnly(sym, "1h") : loadCached(sym, "1h", x.class) ?? loadLighterOnly(sym, "1h")) : null;
    b = guardWicks((c?.bars ?? []).map(bar => ({ ...bar, d: normKey(bar.d) }))); hours.set(sym, b); return b; };
  const closes = new Map<string, Map<string, number>>();
  const closesOf = (sym: string) => { let m = closes.get(sym); if (m) return m; m = new Map(hourBars(sym).slice(-st.competition.desk.corrDays * 24).map(bar => [bar.d, bar.c] as [string, number])); closes.set(sym, m); return m; };
  // The evil twin's market and start (fixed once chosen; a recruit gets a new one).
  // When a participant's twin is hired it leaves to play, and the participant gets a new twin (gen + 1, a new name) from the hire.
  const hires = () => readRoster().evil ?? [];
  const evilSpec = (b: CompetitionBot, s: BotState): EvilSpec | null => {
    const kind = EVIL_FOR[b.id]; if (!kind || !s.accountant) return null; const recruit = s.persona?.recruit ?? 1;
    if (s.evil && s.evil.recruit === recruit && s.evil.kind === kind) {
      const gone = hires().find(h => h.key === hireKey(b.id, s.evil!));
      return gone ? { kind, sym: s.evil.sym, since: gone.hiredAt, recruit, gen: (s.evil.gen ?? 1) + 1 } : s.evil;
    }
    let sym = evilMarket(s.trades, (s.playbook ?? []).map(p => p.key), b.view === "crypto" ? "BTC" : "NVDA"); if (hourBars(sym).length < 48) sym = b.view === "crypto" ? "BTC" : "NVDA";
    return { kind, sym, since: s.accountant.hiredAt.slice(0, 16), recruit };
  };
  const corrs = new Map<string, number | null>();
  const corrOf = (a: string, b: string) => { const k = a < b ? `${a}|${b}` : `${b}|${a}`; if (!corrs.has(k)) corrs.set(k, correlation(closesOf(a), closesOf(b))); return corrs.get(k)!; };
  // Lighter funding, charged every hour on open positions (rate read as per fundingPeriodHours).
  const fundingRates = readJson<{ funding?: Record<string, number> } | null>(join(P.derived, "lighter.json"), null)?.funding ?? {};
  const fundingOf = (key: string) => (fundingRates[underlying(key)] ?? 0) / st.competition.fundingPeriodHours;
  const replayOpts = (sym: string) => { const sy = allSyms[sym]; return { grant: st.competition.startGrant, leverage: Math.min(st.bot.maxLeverage ?? 3, 3), costBps: sy ? botCost(st, sy, "1h") : 5,
    fundingPerHour: () => (fundingRates[sym] ?? 0) / st.competition.fundingPeriodHours, paused: (end: number) => inWeekendPause(end - 1) }; };
  // The Players Guild (src/bot/guild.ts): a new generation of candidates every week, and the owner's hires from it.
  if (trading) {
    let guild = readJson<Guild | null>(GUILD(), null); const roster0 = readRoster(); const answers0 = readJson<Record<string, { answer: string }>>(ANSWERS(), {});
    const ordered = Object.entries(answers0).filter(([k, x]) => k.startsWith("hire-guild-") && x.answer === "yes").map(([k]) => k.replace("hire-guild-", ""));
    if (!guild || now >= Date.parse(nextMondayMadrid(guild.at) + ":00Z")) {
      const sls = (w: View) => participants(st).filter(b => b.view === w).map(b => readJson<Shortlist | null>(botFiles(b.id).shortlist, null)).filter((x): x is Shortlist => !!x);
      const markets = Object.entries(OI).filter(([sym, oi]) => (oi ?? 0) > 0 && hourBars(sym).length >= 600).sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0)).slice(0, 12).map(([sym]) => sym);
      const builderTryout = (g: BuilderGenes): Tryout => { const r = runAngel(hourBars(g.sym), { kind: g.kind, sym: g.sym, since: new Date(now - 21 * 864e5).toISOString().slice(0, 16), recruit: 1 }, replayOpts(g.sym), "the evil twin");
        return { fitness: +(r.resultPct + 0.5 * r.worstDropPct - 20 * r.stops).toFixed(3), trades: r.trades, avgPct: r.trades ? +(r.pnl / r.trades / st.competition.startGrant * 100).toFixed(3) : 0, pf: 0, charts: 1, resultPct: r.resultPct, worstDropPct: r.worstDropPct, stops: r.stops }; };
      guild = breed({ gen: (guild?.gen ?? 0) + 1, at: stamp, shortlists: { crypto: sls("crypto"), market: sls("market") }, markets, builderTryout, usedNames: roster0.used, prev: guild, keep: ordered, max: st.competition.maxGuild });
      writeJson(GUILD(), guild);
    }
    // Hires: a strategist gets its own seat; a bot builder plays with its own loan like a hired evil twin.
    let rch = false;
    for (const c of guild.candidates) { const key = `hire-guild-${c.id}`;
      if (!ordered.includes(c.id) || (roster0.guild ?? []).some(h => h.key === key) || (roster0.evil ?? []).some(h => h.key === key) || bankOf(st).available < st.competition.startGrant || deskFull(st)) continue;
      if (c.type === "strategist") (roster0.guild ??= []).push({ id: `guild-${c.id}`, key, cand: c.id, name: c.name, genes: c.genes as StrategistGenes, hiredAt: stamp });
      else { const g = c.genes as BuilderGenes; (roster0.guild ??= []).push({ id: `guild-${c.id}`, key, cand: c.id, name: c.name, genes: builderStyle(g, allSyms[g.sym]?.class === "crypto" ? "crypto" : "market"), hiredAt: stamp, builder: { kind: g.kind, sym: g.sym } }); }
      if (!roster0.used.includes(c.name)) roster0.used.push(c.name); rch = true; writeJson(ROSTER(), roster0);
    }
    // Rehires (owner 2026-12-01): a fired player with a good record comes back as a guild trader, with a new loan, its
    // name, its side and strategy genes and its DNA. Only when the bank has a grant's worth of money.
    for (const [k, x] of Object.entries(answers0)) { const m = /^rehire-(.+)-(\d+)$/.exec(k); if (!m || x.answer !== "yes") continue;
      const f = roster0.fired.find(y => y.slot === m[1] && y.recruit === +m[2]); if (!f || f.rehired || !goodRecord(f) || (roster0.guild ?? []).some(h => h.key === k) || bankOf(st).available < st.competition.startGrant || deskFull(st)) continue;
      const id = `guild-re-${f.slot}-${f.recruit}`; const genes = f.genes ?? { world: participants(st).find(p => p.id === f.slot)?.view ?? "crypto", side: participants(st).find(p => p.id === f.slot)?.side ?? "both", family: "any", adx: "any", speed: "any" } as StrategistGenes;
      (roster0.guild ??= []).push({ id, key: k, cand: `re-${f.slot}-${f.recruit}`, name: f.name, genes, hiredAt: stamp }); f.rehired = stamp;
      const gs = readJson<GeneStore>(GENOMES(), { genomes: {} }); if (gs.genomes[f.slot] && !gs.genomes[id]) { gs.genomes[id] = JSON.parse(JSON.stringify(gs.genomes[f.slot])); writeJson(GENOMES(), gs); }
      rch = true; writeJson(ROSTER(), roster0);
    }
    // Bot builders hired before 30 Nov played as engines; they become participants, keeping their names, loans and books.
    for (const h of (roster0.evil ?? []).filter(x => x.of === "guild" && !x.firedAt)) {
      const sf = botFiles(h.id).state; const old = readJson<(BotState & { evil?: unknown }) | null>(sf, null); const genes = builderStyle(h, h.view ?? "crypto");
      if (old) { delete old.evil; old.side = genes.side; old.playbook = []; old.log.push({ d: stamp, msg: `${h.name} now trades like the other participants (${genes.family === "trend" ? "trend" : "range"} strategies, ${genes.side === "both" ? "both directions" : genes.side}), instead of its ${h.kind} engine on ${h.sym}.` }); writeJson(sf, old); }
      (roster0.guild ??= []).push({ id: h.id, key: h.key, cand: h.id.replace(/^guild-/, ""), name: h.name, genes, hiredAt: h.hiredAt, builder: { kind: h.kind, sym: h.sym } });
      roster0.evil = (roster0.evil ?? []).filter(x => x !== h); rch = true;
    }
    if (rch) writeJson(ROSTER(), roster0);
  }
  clock.lap("league, desk, guild");
  // The charts of both worlds, loaded once (the Global terminal gene lets a player trade the other world's charts too).
  const chartsOf = (v: View) => uni.filter(x => inView(v, x)).flatMap(s => tfs.filter(tf => s.class !== "index" || tf === "1d").map(tf => {
      const c0 = loadCached(s.symbol, tf, s.class); const c = c0 ? { ...c0, bars: guardWicks(c0.bars) } : c0;
      return { s, tf, c, ...(c ? splitComplete(c.bars, c.clock === "utc" ? "crypto" : s.class, c.meta, now, tf) : { complete: [], partial: null }) };
    }));
  const allCharts = { market: chartsOf("market"), crypto: chartsOf("crypto") } as Record<View, ReturnType<typeof chartsOf>>;
  const lighterTradable = st.lighter?.prices24h === false ? null : lighterIds(uni);
  const tradesIn = (v: View, x: Sym) => tradedBy(v, x) && (v === "crypto" || !lighterTradable || lighterTradable[x.symbol] != null);
  const otherMarket = (v: View): Record<string, MarketView> => Object.fromEntries(allCharts[v === "crypto" ? "market" : "crypto"].filter(m => tradesIn(v === "crypto" ? "market" : "crypto", m.s) && m.complete.length)
    .map(m => [`${m.s.symbol}@${m.tf}`, { cls: m.s.class, group: m.s.group, tf: m.tf, complete: m.complete, partial: m.partial, ...(m.c?.clock ? { clock: m.c.clock } : {}) }]));
  clock.lap("load charts");
  const pickMemo: PickMemo = new Map(); // backtests shared by every bot that re-picks its short list in this check
  for (const v of ["market", "crypto"] as View[]) {
    const rows: SymbolEval[] = []; const market: Record<string, MarketView> = {};
    const charts = allCharts[v];
    // The stocks bot trades only what can trade around the clock on Lighter (owner, 2026-11-22: test everything 24/7
    // before real money). Other stocks stay on Today for watching; an open position on one is still managed to its exit.
    const tradable = st.lighter?.prices24h === false ? null : lighterIds(uni);
    const botTrades = (x: Sym) => tradedBy(v, x) && (v === "crypto" || !tradable || tradable[x.symbol] != null);
    // Lighter-only crypto (1h and 4h): only for a bot with lighterCrypto (Catalina). Not on Today and not tested for the screens.
    const wide = (b: CompetitionBot) => !!(b.lighterCrypto || b.allLighter);
    const extras = !participants(st).some(b => b.view === v && wide(b)) ? [] : v === "crypto" ? lighterCryptoExtras(uni) : lighterOtherExtras(uni);
    const extraCharts = extras.flatMap(s => (["1h", "4h"] as Timeframe[]).filter(tf => tfs.includes(tf)).map(tf => { const c0 = loadLighterOnly(s.symbol, tf); const c = c0 ? { ...c0, bars: guardWicks(c0.bars) } : null; return c ? { s, tf, c, ...splitComplete(c.bars, "crypto", c.meta, now, tf) } : null; }).filter(<T,>(x: T | null): x is T => !!x));
    // Scalping charts (1m, 5m from Lighter): for the competition bots only, never on the screens.
    const scalpCharts = lighterScalpable(uni.filter(x => inView(v, x) && botTrades(x))).flatMap(s => st.competition.scalpTimeframes.map(tf => { const c0 = loadScalp(s.symbol, tf); const c = c0 ? { ...c0, bars: guardWicks(c0.bars) } : null; return c ? { s, tf: tf as Timeframe, c, ...splitComplete(c.bars, "crypto", c.meta, now, tf) } : null; }).filter(<T,>(x: T | null): x is T => !!x));
    const bots = participants(st).filter(b => b.view === v).map(b => ({ b, state: loadBot(b, st, now), shortlist: shortlistFor(b, st, [...charts.filter(m => botTrades(m.s)), ...scalpCharts, ...(wide(b) ? extraCharts : [])], now, pickMemo) }));
    clock.lap(`${v}: short lists`);
    const held = new Set(bots.flatMap(({ state }) => [...Object.keys(state.positions), ...Object.keys(state.pending)].map(underlying)));
    // Charts are judged once for both bots of this world: only strategies on one of their short lists can make a signal.
    const chosen = [...new Set(bots.flatMap(x => x.shortlist.chosen))];
    const sigSettings = JSON.stringify([st.costBps, st.intraday, st.backtest, st.exits, chosen]);
    // The chart tests feed only the Today and Strategies screens on the PC. GitHub's run (TD_ENGINE=1) publishes none of
    // them, so it skips them (audit 2026-12-01: they were most of its 5-minute runs); the bots never read them.
    const screens = process.env.TD_ENGINE !== "1";
    for (const { s, tf, c, complete, partial } of charts) {
      const key = `${s.symbol}@${tf}`;
      if (!screens) { if (botTrades(s) || (tradedBy(v, s) && held.has(s.symbol))) market[key] = { cls: s.class, group: s.group, tf, complete, partial, ...(c?.clock ? { clock: c.clock } : {}) }; continue; }
      const sig = `${complete.at(-1)?.d}|${complete.length}|${sigSettings}|${EVAL_CODE}`; let hit = cache.get(`${v}:${key}`);
      if (!hit || hit.sig !== sig) { const disk = readJson<{ sig?: string; summary?: SymbolEval } | null>(evalFile(v, key), null); if (disk?.sig === sig && disk.summary) { hit = { sig, summary: disk.summary }; cache.set(`${v}:${key}`, hit); } }
      if (!hit || hit.sig !== sig) {
        const { summary, curves } = evalSymbol(s, complete, null, st, { tf, costBps: costFor(st, s, tf), shortlist: chosen });
        writeJson(evalFile(v, key), { sig, summary, curves }); hit = { sig, summary }; cache.set(`${v}:${key}`, hit); retested++;
      }
      rows.push({ ...hit.summary, livePrice: live.prices[s.symbol]?.price ?? partial?.c ?? c?.meta.price ?? null });
      if (botTrades(s) || (tradedBy(v, s) && held.has(s.symbol))) market[key] = { cls: s.class, group: s.group, tf, complete, partial, ...(c?.clock ? { clock: c.clock } : {}) };
    }
    clock.lap(`${v}: chart tests`);
    if (screens) writeJson(files(v).today, { view: v, at, timeframes: tfs, rows: rankToday(rows.map(slim)) });
    // Rule summaries cover the charts this bot trades (the Strategies screen's cards).
    const symOf = Object.fromEntries(uni.map(x => [x.symbol, x]));
    if (screens) writeJson(files(v).indicators, { at, byTf: Object.fromEntries(tfs.map(tf => [tf, aggregate(rows.filter(r => r.tf === tf && r.evals.length && botTrades(symOf[r.symbol])))])) });
    // The competition bots of this world: each takes only strategies of its own side from its own short list.
    // Their own risk per trade; no circuit breaker (the accountant's bust line replaces it). Leverage stays under the ceiling.
    const byKey = Object.fromEntries(uni.map(s => [s.symbol, s]));
    const stBot: Settings = { ...st, bot: { ...st.bot, riskPctPerTrade: st.competition.riskPctPerTrade, maxDrawdownPct: 0 } };
    const side = (id: string) => STRATEGIES.find(x => x.id === id)?.side;
    const scalpMarket: Record<string, MarketView> = Object.fromEntries(scalpCharts.map(m => [`${m.s.symbol}@${m.tf}`, { cls: m.s.class, group: m.s.group, tf: m.tf, complete: m.complete, partial: m.partial, clock: "utc" as const }]));
    const extraMarket: Record<string, MarketView> = Object.fromEntries(extraCharts.map(m => [`${m.s.symbol}@${m.tf}`, { cls: m.s.class, group: m.s.group, tf: m.tf, complete: m.complete, partial: m.partial, clock: "utc" as const }]));
    for (const s of extras) byKey[s.symbol] = s;
    const fullMarket = { ...market, ...scalpMarket, ...extraMarket }; const baseMarket = { ...market, ...scalpMarket };
    const run = (st2: Settings, s: BotState, mk: Record<string, MarketView>, allowed: Record<string, string[]>, desk?: { id: string }, extra: Partial<BotOpts> = {}) => step(s, mk, allowed, st2, { now, costBps: k => botCost(st, byKey[underlying(k)], tfOf(k)), lookup: twinStrategy, funding: fundingOf, maxSlipAtr: st.competition.maxSlipAtr, ...extra,
      // The desk's rules apply to the real bots, not to their random twins (a twin only measures luck).
      ...(desk ? { flatten: guard.stop ? "desk-stop" : undefined, blocked: (k: string, side: "long" | "short") => correlationBlock(underlying(k), side, [...holdings].filter(([id]) => id !== desk.id).flatMap(([, h]) => h), corrOf, st.competition.desk.maxCorrelation) } : {}) });
    // Drawdown rule: half the risk per trade while the desk is too far under its best.
    const stDesk: Settings = guard.halve ? { ...stBot, bot: { ...stBot.bot, riskPctPerTrade: stBot.bot.riskPctPerTrade / 2 } } : stBot;
    // Bots with a fixed side choose first; a free bot (side "both") may not copy a chart-and-strategy pair another bot of
    // its world already trades, so every bot plays its own game.
    const order = [...bots].sort((p, q) => Number(p.b.side === "both") - Number(q.b.side === "both")); const taken = new Set<string>();
    // ---- Genes that trade (devils, angels, and the players hired from them) ----
    const geneStore = readJson<GeneStore>(GENOMES(), { genomes: {} }); let genesChanged = false; const answersNow = readJson<Record<string, { answer: string }>>(ANSWERS(), {});
    const genomeOf = (id: string) => (geneStore.genomes[id]?.picks ?? []).map(p => p.id);
    const today = madridDay(stamp); const famOf = (id: string) => (STRATEGIES.find(x => x.id === id) as { family?: string } | undefined)?.family;
    const adxMemo = new Map<string, number>(); const adxNow = (k: string, m: MarketView) => { if (!adxMemo.has(k)) { const b = m.complete.slice(-120); const a = adxSeries(b.map(x => x.h), b.map(x => x.l), b.map(x => x.c), 14); adxMemo.set(k, a[a.length - 1] ?? NaN); } return adxMemo.get(k)!; };
    const slOf = (id: string) => readJson<Shortlist | null>(botFiles(id).shortlist, null);
    /** Replay some charts from `from` to now on a fresh 250 account: the result in % (the angel's lessons, the Quant lab). */
    const replayPct = (settings2: Settings, allowed: Record<string, string[]>, mk: Record<string, MarketView>, from: number, extra: Partial<BotOpts> = {}) => {
      const t: BotState = { ...newState(st.competition.startGrant, new Date(from).toISOString().slice(0, 16)), weekends: true };
      for (const k of Object.keys(allowed)) { const m = mk[k]; if (!m) continue; const prior = m.complete.filter(x => barEndMs(x.d, tfOf(k), m.clock === "utc" ? "crypto" : m.cls) <= from).at(-1); if (prior) t.last[k] = prior.d; }
      run(settings2, t, mk, allowed, undefined, extra); const e = equityOf(t, k => mk[k]?.partial?.c ?? mk[k]?.complete.at(-1)?.c); return (e / st.competition.startGrant - 1) * 100 - (e <= st.competition.startGrant / 2 ? 50 : 0); };
    /** Sizing and exits with the genes: Hot hand, Cool head, Award investor, Safe exit, Let it run, Iron nerves. Leverage never changes. */
    const geneSettings = (ids: string[], base: Settings, s: BotState): Settings => { const x = expression(ids); const last = wholeTrades(s.trades).sort((p, q) => (p.exitDate < q.exitDate ? -1 : 1)); const plan = base.exits ?? DEFAULT_EXITS;
      let r = base.bot.riskPctPerTrade; if (x.hotHand && last.length >= 2 && last.slice(-2).every(t => t.pnl > 0)) r *= 1.25; if (x.coolHead && last.length >= 3 && last.slice(-3).every(t => t.pnl <= 0)) r /= 2;
      if (x.award && s.accountant?.badges) r *= 1 + Math.min(0.5, 0.1 * s.accountant.badges);
      if (plan.mode !== "ladder") return { ...base, bot: { ...base.bot, riskPctPerTrade: Math.min(5, r) } };
      const fr = x.safeExit ? [1 / 2, 1 / 4, 1 / 4] : plan.fractions; const exits = { ...plan, fractions: x.letRun ? fr.slice(0, 2) : fr, tpR: x.letRun ? plan.tpR.slice(0, 2) : plan.tpR, slR: x.ironNerves ? [0.35, 0.6] : plan.slR };
      return { ...base, bot: { ...base.bot, riskPctPerTrade: Math.min(5, r) }, exits }; };
    /** Everything a set of genes changes for one player: its charts (Second screen, Satellite feed, Scalper's keyboard,
     *  Global terminal, Hedge fund, Quant lab), its strategies on each chart (Market reader, Regime master, Second opinion,
     *  Spread sense, Funding sense), its sizing and exits (geneSettings), and Pyramid. */
    const genePlan = (b: CompetitionBot, ids: string[], s: BotState, mkBase: Record<string, MarketView>, base: Settings) => {
      const x = expression(ids); const ov: View = v === "crypto" ? "market" : "crypto"; const mk = x.global ? { ...mkBase, ...otherMarket(v) } : mkBase;
      const sides = x.hedge || b.side === "both" ? ["long", "short"] : [b.side];
      const seats = (w: View) => participants(st).filter(o => o.view === w && !o.kin && o.id !== b.id).map(o => o.id);
      const pools = [b.id, ...(x.hedge ? seats(v) : []), ...(x.global ? seats(ov) : [])].map(slOf).filter((q): q is Shortlist => !!q);
      const seen = new Set<string>(); const pairs = pools.flatMap(sl => rankPairs(sl)).filter(p => { const k = `${p.key}|${p.id}`; if (seen.has(k)) return false; seen.add(k); return true; })
        .filter(p => sides.includes(side(p.id) ?? "") && !!mk[p.key] && !!byKey[underlying(p.key)] && (x.scalp || !/@(1m|5m)$/.test(p.key))).sort((p, q) => q.score - p.score);
      const n = st.competition.maxCharts + x.extraCharts; const unique = (list: PlaybookPair[], k: number) => { const out: PlaybookPair[] = []; const syms = new Set<string>(); for (const p of list) { const u = underlying(p.key); if (syms.has(u)) continue; syms.add(u); out.push(p); if (out.length >= k) break; } return out; };
      let playbook = unique(pairs, n);
      if (x.quant) { // Quant lab: once a day, replay the last 7 days of its best pairs one by one and keep what works now
        if (s.quant?.day !== today) { const from = now - 7 * 864e5; const tried = unique(pairs, 3 * n).map(p => ({ p, pct: replayPct(base, { [p.key]: [p.id] }, mk, from) })).sort((a, b2) => b2.pct - a.pct);
          const picks = unique(tried.map(t => t.p), n); s.quant = { day: today, picks: picks.map(p => ({ key: p.key, id: p.id })), note: `Replayed ${tried.length} pairs over the last 7 days; kept the best ${picks.length} (from ${tried[0]?.pct.toFixed(1) ?? 0}% down to ${tried.find(t => t.p === picks.at(-1))?.pct.toFixed(1) ?? 0}%).` }; }
        playbook = s.quant.picks.map(q => pairs.find(p => p.key === q.key && p.id === q.id)).filter((p): p is PlaybookPair => !!p);
      }
      const allowed: Record<string, string[]> = {};
      for (const p of playbook) { const sy = byKey[underlying(p.key)]; if (x.spreadSense && sy && botCost(st, sy, tfOf(p.key)) > 15) continue;
        let id = p.id;
        if (x.regime) { const a = adxNow(p.key, mk[p.key]); const want = a >= 25 ? "trend" : a < 20 ? "mean-reversion" : null;
          if (want && famOf(id) && famOf(id) !== want) { const alt = pairs.find(q => q.key === p.key && famOf(q.id) === want && side(q.id) === side(id)); if (!alt) continue; id = alt.id; } }
        const withAdx = (sid: string) => x.adx && !/_adx$/.test(sid) && STRATEGIES.some(q => q.id === sid + "_adx") ? sid + "_adx" : sid;
        const f = fundingOf(p.key); if (x.fundingSense && f && (side(id) === "long" ? f > 0 : f < 0)) continue;
        const list = [withAdx(id)];
        if (x.agree) { const second = pairs.find(q => q.key === p.key && q.id !== id && side(q.id) === side(id)); if (second) list.push(withAdx(second.id)); }
        allowed[p.key] = [...new Set(list)]; }
      return { mk, allowed, playbook, settings: geneSettings(ids, base, s), opts: { agree: x.agree, pyramid: x.pyramid } as Partial<BotOpts> };
    };
    const freshLife = () => ({ ...newState(st.competition.startGrant, stamp), weekends: true });
    const ROM = ["", "", " II", " III", " IV", " V", " VI", " VII", " VIII", " IX", " X"];
    const kinName = (kind: "devil" | "angel", who: string, gen: number) => `${kind === "devil" ? "Evil" : "Angel"} ${who}${ROM[gen] ?? ` ${gen}`}`;
    /** One devil or angel check: step it with its genes on its participant's charts; liquidated at half its 250, the next one is born. */
    const lineage = (b: CompetitionBot, state: BotState, mk: Record<string, MarketView>) => {
      delete state.clones; const who = state.persona?.name ?? b.name; const recruit = state.persona?.recruit ?? 1; const g0 = geneStore.genomes[b.id];
      const base = genomeOf(b.id), era = g0?.era ?? 0; const total = Math.max(g0?.total ?? 2, base.reduce((t, id) => t + (GENES.find(x => x.id === id)?.cost ?? 0), 0)); const grant = st.competition.startGrant;
      const L = (state.lineage && state.lineage.recruit === recruit ? state.lineage : (state.lineage = { recruit, gen: 0, past: [] }));
      const taken = new Set([...(readRoster().evil ?? []).map(h => h.name), ...(readRoster().guild ?? []).map(h => h.name), ...L.past.map(p => p.name)]);
      const freeName = (kind: "devil" | "angel", n: number) => { while (taken.has(kinName(kind, who, n))) n++; return kinName(kind, who, n); };
      const born = (kind: "devil" | "angel", genes: string[], why: string) => { L.gen++; L.cur = { kind, gen: L.gen, name: freeName(kind, L.past.filter(p => p.kind === kind).length + 1), genes, born: stamp, why, s: freshLife(), lessons: [] }; };
      if (!L.cur) born("devil", mutate(base, total, era, `${b.id}|${recruit}|${L.gen + 1}`), "grown from " + who + "'s genes with a few changes");
      const c = L.cur!;
      // The angel's weekly lesson: replay the last 14 days with its genes and with genomes one change away; keep the best.
      if (c.kind === "angel" && c.tuned !== mondayOf(now)) {
        const from = now - 14 * 864e5;
        const score = (ids: string[]) => { const tmp = { ...freshLife() }; const gp = genePlan(b, ids, tmp, mk, stBot); return replayPct(gp.settings, gp.allowed, gp.mk, from, gp.opts); };
        const tries = neighbours(c.genes, total, era, `${b.id}|${c.gen}|${mondayOf(now)}`).map(ids => ({ ids, pct: score(ids) })); const best = tries.reduce((p, q) => (q.pct > p.pct + 0.25 ? q : p), tries[0]);
        const nm = (ids: string[]) => ids.map(id => GENES.find(x => x.id === id)?.name ?? id);
        const added = nm(best.ids.filter(id => !c.genes.includes(id))), dropped = nm(c.genes.filter(id => !best.ids.includes(id)));
        c.lessons.unshift({ d: stamp, text: added.length || dropped.length ? `Tested ${tries.length} gene sets on the last 14 days: ${added.length ? `took ${added.join(" and ")}` : ""}${added.length && dropped.length ? ", " : ""}${dropped.length ? `dropped ${dropped.join(" and ")}` : ""} (${best.pct.toFixed(1)}% against ${tries[0].pct.toFixed(1)}% with my genes).` : `Tested ${tries.length} gene sets on the last 14 days: my genes were still the best (${tries[0].pct.toFixed(1)}%).` });
        c.lessons = c.lessons.slice(0, 12); c.genes = best.ids; c.tuned = mondayOf(now);
      }
      const gp = genePlan(b, c.genes, c.s, mk, stBot); c.s.playbook = gp.playbook; run(gp.settings, c.s, gp.mk, gp.allowed, undefined, gp.opts);
      const eq = equityOf(c.s, k => live.prices[underlying(k)]?.price ?? mk[k]?.partial?.c ?? mk[k]?.complete.at(-1)?.c);
      if (eq <= grant / 2) { // liquidated: the next devil is born with new changes
        L.past.unshift({ kind: c.kind, gen: c.gen, name: c.name, genes: c.genes, born: c.born, ended: stamp, how: "liquidated", resultPct: +((eq / grant - 1) * 100).toFixed(2), trades: wholeTrades(c.s.trades).length });
        L.past = L.past.slice(0, 20); born("devil", mutate(base, total, era, `${b.id}|${recruit}|${L.gen + 1}`), `${c.name} was liquidated; a new devil grown from ${who}'s genes with new changes`); return;
      }
      // Join their forces (owner, 2026-11-30): the hired devil and this angel, grown from it, become one Good: the devil's
      // account, both genomes together, a Good's name. The angel leaves this seat and a new devil is born.
      if (c.kind === "angel" && c.from && answersNow[`fuse-${c.from}`]?.answer === "yes") {
        const r = readRoster(); const hk = (r.guild ?? []).find(h => h.id === c.from && !h.firedAt && h.kin === "devil");
        if (hk) {
          const ds = readJson<BotState | null>(botFiles(hk.id).state, null); const fams = (ds?.playbook ?? []).map(p => (STRATEGIES.find(x => x.id === p.id) as { family?: string } | undefined)?.family);
          const word = fams.filter(f => f === "trend").length >= fams.filter(f => f === "mean-reversion").length ? (fams.length ? "Trends" : "Genes") : "Ranges";
          const devilName = hk.name; hk.good = { at: stamp, from: devilName, angel: c.name }; hk.kin = "good"; hk.name = `The Good of ${who}'s ${word}`;
          const g = geneStore.genomes[hk.id] ?? { who: `${hk.id}|1`, picks: [] }; for (const gid of c.genes) if (!g.picks.some(p => p.id === gid)) g.picks.push({ id: gid, at: stamp, why: `brought by ${c.name} when they joined their forces`, by: "bot" });
          geneStore.genomes[hk.id] = g; genesChanged = true;
          if (ds) { ds.persona = { ...(ds.persona ?? { recruit: 1, slot: hk.id }), name: hk.name }; ds.log.push({ d: stamp, msg: `${devilName} and ${c.name} joined their forces: ${hk.name} keeps ${devilName}'s account and trades with both their genes.` }); writeJson(botFiles(hk.id).state, ds); }
          writeJson(ROSTER(), r); delete answersNow[`fuse-${c.from}`]; writeJson(ANSWERS(), answersNow);
          L.past.unshift({ kind: c.kind, gen: c.gen, name: c.name, genes: c.genes, born: c.born, ended: stamp, how: "joined", resultPct: +((equityOf(c.s, k => mk[k]?.complete.at(-1)?.c) / grant - 1) * 100).toFixed(2), trades: wholeTrades(c.s.trades).length, id: hk.id });
          born("devil", mutate(base, total, era, `${b.id}|${recruit}|${L.gen + 1}`), `${c.name} joined ${devilName} as ${hk.name}; a new devil grown from ${who}'s genes`); return;
        }
      }
      // The owner hired it: it becomes a player with its account and genes; the participant gets an angel (or, after an angel, a new devil).
      const key = `hire-${c.kind}-${b.id}-${recruit}-${c.gen}`; const r = readRoster(); r.guild ??= [];
      if (answersNow[key]?.answer === "yes" && !r.guild.some(h => h.key === key) && bankOf(st).available >= grant && !deskFull(st)) {
        const id = `${c.kind}-${b.id}-${recruit}-${c.gen}`;
        r.guild.push({ id, key, cand: "", name: c.name, genes: { side: b.side, family: "any", adx: "any", speed: "any", world: b.view }, hiredAt: stamp, kin: c.kind, of: b.id }); writeJson(ROSTER(), r);
        writeJson(botFiles(id).state, { ...c.s, accountant: newAccountant(grant, stamp, rulesOf(st)), side: b.side, persona: { name: c.name, recruit: 1, slot: id } } as BotState);
        geneStore.genomes[id] = { who: `${id}|1`, picks: c.genes.map(gid => ({ id: gid, at: c.born, why: `born with it (${c.why})`, by: "bot" as const })), total, era }; genesChanged = true;
        L.past.unshift({ kind: c.kind, gen: c.gen, name: c.name, genes: c.genes, born: c.born, ended: stamp, how: "hired", resultPct: +((eq / grant - 1) * 100).toFixed(2), trades: wholeTrades(c.s.trades).length, id });
        if (c.kind === "devil") { born("angel", c.genes, `grown from the genes of ${c.name}, hired on ${stamp.replace("T", " ")}`); L.cur!.from = id; }
        else born("devil", mutate(base, total, era, `${b.id}|${recruit}|${L.gen + 1}`), `${c.name} was hired; a new devil grown from ${who}'s genes`);
      }
    };
    for (const x of order) {
      if (!trading) continue; // watching only
      const { b, shortlist } = x; let state = x.state; const mk = wide(b) ? fullMarket : baseMarket;
      // The owner fired this bot (the Fire button, kept as fire-<seat>-<recruit> in the owner's answers): it closes
      // everything at its next bar, the accountant settles the loan, and the seat gets a recruit (a guild trader leaves).
      const fireNow = !state.fired && answersNow[`fire-${b.id}-${state.persona?.recruit ?? 1}`]?.answer === "yes";
      // The owner's other orders from the profile: close positions, send the profit above the grant to the accountant.
      const rec = state.persona?.recruit ?? 1; const pre = `close-${b.id}-${rec}-`; const closeKeys = Object.keys(answersNow).filter(k => k.startsWith(pre) && answersNow[k].answer === "yes").map(k => k.slice(pre.length));
      const payoutNow = answersNow[`payout-${b.id}-${rec}`]?.answer === "yes";
      const orders: Partial<BotOpts> = { ...(fireNow ? { fire: true } : {}), ...(closeKeys.length ? { closeKeys } : {}), ...(payoutNow ? { payout: true } : {}) };
      const used = () => { if (!closeKeys.length && !payoutNow) return; for (const k of closeKeys) delete answersNow[pre + k]; delete answersNow[`payout-${b.id}-${rec}`]; writeJson(ANSWERS(), answersNow); };
      const tradable = (key: string) => { const sy = byKey[underlying(key)]; return !!sy && (sy.lighterOnly ? wide(b) : botTrades(sy)); };
      // The bot's own choice: up to maxCharts charts, each with the strategy that did best there on data it had not seen.
      const pick = (s: BotState) => { s.hungry = hungry.has(b.id); s.playbook = pickPlaybook(shortlist, st.competition.maxCharts + (hungry.has(b.id) ? st.competition.hungryExtraCharts : 0) + 0, new Set([...(readRoster().banned[b.id] ?? []), ...(b.side === "both" ? taken : [])])).filter(p => (b.side === "both" || side(p.id) === b.side) && tradable(p.key)); };
      const allowedFor = (s: BotState) => Object.fromEntries((s.playbook ?? []).map(p => [p.key, [p.id]]));
      // The random twin trades the same charts with the same rules, entering at random as often as the real strategy did.
      const twinAllowed = (s: BotState) => Object.fromEntries((s.playbook ?? []).map(p => [p.key, [twinId(p.key, p.id, (p as PlaybookPair).rate ?? 0)]]));
      const newTwin = (s: BotState) => ({ ...newState(st.competition.startGrant, s.startedAt), weekends: true });
      if (b.kin) { const gp = genePlan(b, genomeOf(b.id), state, mk, stDesk); state.playbook = gp.playbook; run(gp.settings, state, gp.mk, gp.allowed, b, { ...gp.opts, ...orders }); } // a hired devil or angel trades with its genes
      else { pick(state); run(stDesk, state, mk, allowedFor(state), b, orders); }
      used();
      // A stopped bot (bust line, no award to rescue it) waits for the end of the week; one replaced for quiet weeks goes at
      // once. Either way a recruit is hired only if the accountant has a grant's worth of money left.
      if (state.fired && b.guild) { // a guild trader has no recruit: it leaves the desk, its record stays
        const r = readRoster(); const h = (r.guild ?? []).find(x => x.id === b.id);
        if (h && !h.firedAt) { const a = state.accountant!; h.firedAt = state.fired.at; writeJson(join(P.bot, "fired", `${b.id}-${h.name}.json`.replace(/[^A-Za-z0-9.@_-]/g, "_")), state);
          r.fired.push({ slot: b.id, name: h.name, recruit: 1, hiredAt: state.startedAt, firedAt: state.fired.at, badges: a.badges, bestStreak: a.bestStreak, tier: tierName(a, rulesOf(st)), trades: new Set(state.trades.map(t => `${t.symbol}|${t.entryDate}`)).size, returnPct: +(a.index - 100).toFixed(2), repaid: +a.repaid.toFixed(2), debtLeft: +(a.writtenOff ?? a.debt).toFixed(2), recovered: +(a.recovered ?? 0).toFixed(2), interestCharged: +a.interestPaid.toFixed(2), prizes: +(a.bonuses ?? 0).toFixed(2), returned: +(a.returned ?? 0).toFixed(2), ...firedNotes(b, state.trades, state.fired.reason, a) } as FiredRecord);
          writeJson(ROSTER(), r); }
      } else if (state.fired) {
        state.fired.replaceAt ??= /quiet weeks|Fired by the owner/.test(state.fired.reason) ? new Date(now).toISOString().slice(0, 16) : nextMondayMadrid(state.fired.at);
        // Hiring waits for the owner's yes on the Accountant screen (competition.approvals.hire).
        const who = state.persona ?? { name: b.name, recruit: 1, slot: b.id }; const hireId = `hire-${b.id}-${who.recruit + 1}`;
        const due = now >= Date.parse(state.fired.replaceAt + ":00Z") && bankOf(st).available >= st.competition.startGrant;
        if (due && st.competition.approvals.hire && !approvals.some(a => a.id === hireId)) {
          ask(approvals, { id: hireId, kind: "hire", slot: b.id, at: stamp, title: `Hire a recruit for ${who.name}'s seat?`, detail: `${who.name} was stopped on ${state.fired.at.replace("T", " ")} UTC: ${state.fired.reason} A recruit gets a new ${st.competition.startGrant} USD loan from the bank (${bankOf(st).available.toFixed(2)} USD available). Say no to leave the seat empty.` });
          approvalsChanged = true;
        }
        const ok = !st.competition.approvals.hire || approvals.find(a => a.id === hireId)?.status === "yes";
        if (due && ok) { state = replaceFired(b, state, st, now); pick(state); run(stDesk, state, mk, allowedFor(state), b); x.state = state; }
      }
      // A bot that reaches the top tier asks for real money. A yes is recorded only: real orders are not built (and will be asked again).
      if (!state.fired && st.competition.approvals.realMoney && state.accountant && tierOf(state.accountant, rulesOf(st)) >= 3) {
        const who = state.persona ?? { name: b.name, recruit: 1, slot: b.id }; const id = `real-${b.id}-${who.recruit}`;
        if (!approvals.some(a => a.id === id)) { ask(approvals, { id, kind: "real-money", slot: b.id, at: stamp, title: `${who.name} is an Experienced trader: move to real money?`, detail: `${who.name} has ${state.accountant.streak} badges in a row. A yes is recorded only: real orders on Lighter are not built yet, and before any real money the stops and take-profits must sit on Lighter as real orders. You will be asked again before anything real happens.` }); approvalsChanged = true; }
      }
      if (!state.fired) { state.twin ??= newTwin(state); delete state.twin.twin; run(stBot, state.twin, mk, twinAllowed(state));
        // The devil or the angel (src/bot/genes.ts): grown from this participant's genes, trading its charts with its own genes.
        if (!b.kin) lineage(b, state, mk);
      }
      for (const p of state.playbook ?? []) taken.add(`${p.key}|${p.id}`);
      holdings.set(b.id, state.fired ? [] : Object.entries(state.positions).map(([k, p]) => ({ name: state.persona?.name ?? b.name, sym: underlying(k), side: p.side })));
      if (state.checked) state.checked.by = process.env.TD_ENGINE === "1" ? "GitHub" : "PC";
      const es = evilSpec(b, state); if (es) state.evil = es;
      writeJson(botFiles(b.id).state, state);
    }
    clock.lap(`${v}: bots`);
    if (genesChanged) writeJson(GENOMES(), geneStore);
    const px = (k: string) => live.prices[underlying(k)]?.price ?? fullMarket[k]?.partial?.c ?? fullMarket[k]?.complete.at(-1)?.c;
    const traded = Object.entries(market).filter(([k]) => botTrades(byKey[underlying(k)])); const hours: Hours = { total: traded.length, allDay: traded.filter(([, m]) => m.cls === "crypto" || m.clock === "utc").length,
      marketHoursOnly: [...new Set(traded.filter(([, m]) => m.cls !== "crypto" && m.clock !== "utc").map(([k]) => k.split("@")[0]))].sort(),
      notTraded: uni.filter(x => tradedBy(v, x) && !botTrades(x)).map(x => x.symbol).sort() };
    for (const { b, state, shortlist } of bots) writeJson(botFiles(b.id).view, botView(b, state, st, px, at, shortlist, hours));
    clock.lap(`${v}: screens`);
  }
  if (approvalsChanged && trading) writeJson(APPROVALS(), approvals);
  // The Twins screen: every participant against its random twin and its evil twin (replayed, so watching works too).
  // Hiring an evil twin: the owner's "Hire" (kept on this PC with the other answers) becomes an extra player with its own loan.
  if (trading) {
    const roster = readRoster(); roster.evil ??= [];
    // A twin hired before 27 Nov started again from 250; it keeps the account it had built since its participant's hire.
    for (const h of roster.evil) if (!h.since) { const ps = readJson<BotState | null>(botFiles(h.of).state, null); h.since = ps?.accountant?.hiredAt.slice(0, 16) ?? h.hiredAt; writeJson(ROSTER(), roster); } const answers = readJson<Record<string, { answer: string; at: string }>>(ANSWERS(), {}); let changed = false; let answersUsed = false;
    // (Participants' Pionex-style evil twins were replaced by devils grown from genes on 27 Nov; earlier hires keep playing.)
    // Each hired twin: replayed from its hire with the accountant running its books; fired twins leave like fired recruits.
    for (const h of roster.evil.filter(x => !x.firedAt)) {
      // The owner's orders from this PC (close, send profits, fire, join forces) are kept with the hire, so every replay
      // (on this PC or on GitHub) applies them at the same moment.
      if (trading) { const at = hourBars(h.sym).at(-1)?.d.slice(0, 16) ?? stamp; // from the latest bar, so it is done in this check
        for (const [k, x] of Object.entries(answers)) { if (x.answer !== "yes") continue; let kind: "close" | "payout" | "fire" | null = null;
          if (k.startsWith(`close-${h.id}-1-`)) kind = "close"; else if (k === `payout-${h.id}-1`) kind = "payout"; else if (k === `fire-${h.id}-1`) kind = "fire";
          else if (k === `fuse-${h.id}` && !h.good) { h.good = { at, from: h.name, angel: angelName(h.name) }; h.name = goodName(h.kind, h.of); delete answers[k]; answersUsed = true; changed = true; continue; }
          if (kind) { (h.actions ??= []).push({ at, kind }); delete answers[k]; answersUsed = true; changed = true; } } }
      // The account runs from when the twin started (it keeps what it built before the hire), on a 250 loan from the bank.
      const since = h.since ?? h.hiredAt; const b = evilBot(h, st); const g = st.competition.startGrant; const a = newAccountant(g, since, rulesOf(st));
      a.events.push({ d: since, kind: "hired", badges: 0, msg: since === h.hiredAt ? `${h.name} hired with a ${g} USD loan.` : `${h.name}'s account, started on ${since.replace("T", " ")} with a ${g} USD loan; hired by the owner on ${h.hiredAt.replace("T", " ")}.` });
      const sy = allSyms[h.sym]; const eo = { grant: g, leverage: Math.min(st.bot.maxLeverage ?? 3, 3), costBps: sy ? botCost(st, sy, "1h") : 5,
        fundingPerHour: () => (fundingRates[h.sym] ?? 0) / st.competition.fundingPeriodHours, paused: (end: number) => inWeekendPause(end - 1), accountant: { a, rules: rulesOf(st) }, actions: h.actions };
      const spec = { kind: h.kind, sym: h.sym, since, recruit: 1 };
      const r = h.good ? runAngel(hourBars(h.sym), spec, eo, h.good.from, h.good.at) : h.style === "angel" ? runAngel(hourBars(h.sym), spec, eo) : runEvil(hourBars(h.sym), spec, eo);
      if (h.good) a.events.push({ d: h.good.at, kind: "active", badges: a.badges, msg: `${h.good.from} and ${h.good.angel} joined their forces: ${h.name} keeps ${h.good.from}'s account and trades ${h.good.angel}'s improved engine.` });
      // The open position's costs, already paid in the replay, go into its entry price (as for a stepped bot), so the books
      // balance to the cent (audit 2026-12-01: Evil Catalina's books were off by the open position's entry cost).
      const fee = Math.abs(r.position) > 1e-12 ? (r.openFee ?? 0) : 0; const entryEff = Math.abs(r.position) > 1e-12 ? r.avgEntry + Math.sign(r.position) * fee / Math.abs(r.position) : r.avgEntry;
      const key = `${h.sym}@1h`; const s: BotState = { ...newState(g, since), cash: r.cash + r.position * r.avgEntry + fee, accountant: a, side: b.side, persona: { name: h.name, recruit: 1, slot: h.id }, playbook: [],
        positions: Math.abs(r.position) > 1e-12 ? { [key]: { side: r.position > 0 ? "long" : "short", qty: Math.abs(r.position), entry: entryEff, entryDate: r.closed.at(-1)?.exitDate ?? h.hiredAt, stop: 0, strategyId: h.kind, held: 0 } } : {},
        trades: r.closed.map(t => ({ ...t, strategyId: h.kind, retPct: t.entry > 0 ? ((t.exit / t.entry - 1) * 100 * (t.side === "short" ? -1 : 1)) : 0 })), equityCurve: r.curve, log: r.notes.map(n => ({ d: n.d, msg: n.msg })).reverse(),
        fundingPaid: r.fundingPaid, fired: r.fired, checked: { at: stamp, markets: 1, withStrategy: 1, newBars: 0, by: process.env.TD_ENGINE === "1" ? "GitHub" : "PC" }, evil: { kind: h.kind, sym: h.sym, since, recruit: 1 } };
      writeJson(botFiles(h.id).state, s);
      const px = (k: string) => live.prices[underlying(k)]?.price ?? hourBars(h.sym).at(-1)?.c;
      writeJson(botFiles(h.id).view, botView(b, s, st, px, new Date(now).toISOString()));
      if (r.fired) { h.firedAt = r.fired.at; changed = true;
        roster.fired.push({ slot: h.id, name: h.name, recruit: 1, hiredAt: h.hiredAt, firedAt: r.fired.at, badges: a.badges, bestStreak: a.bestStreak, tier: tierName(a, rulesOf(st)), trades: r.closed.length, returnPct: +(a.index - 100).toFixed(2), repaid: +a.repaid.toFixed(2), debtLeft: +(a.writtenOff ?? a.debt).toFixed(2), recovered: +(a.recovered ?? 0).toFixed(2), prizes: 0, returned: +(a.returned ?? 0).toFixed(2), ...firedNotes(b, r.closed.map(t => ({ ...t, symbol: h.sym })), r.fired.reason, a) } as FiredRecord); }
    }
    if (changed) writeJson(ROSTER(), roster);
    if (answersUsed) writeJson(ANSWERS(), answers);
  }
  clock.lap("hired twins");
  writeJson(TWINS(), { at: new Date(now).toISOString(), bots: participants(st).filter(b => !b.kin).map(b => {
    const s = readJson<BotState | null>(botFiles(b.id).state, null); const v = readJson<any>(botFiles(b.id).view, null); if (!s || !v) return null;
    const drop = (c: { equity: number }[]) => { let pk = -Infinity, w = 0; for (const p of c) { pk = Math.max(pk, p.equity); if (pk > 0) w = Math.min(w, (p.equity / pk - 1) * 100); } return +w.toFixed(2); };
    const tw = s.twin; const twCurve = (tw?.equityCurve ?? []).slice(-600); const L = s.lineage; const c = L?.cur; const ans = readJson<Record<string, { answer: string }>>(ANSWERS(), {});
    const kin = c ? (() => { const cpx = (key: string) => live.prices[underlying(key)]?.price; const eq = equityOf(c.s, cpx); const w = wholeTrades(c.s.trades); const curve = c.s.equityCurve.slice(-600); const key = `hire-${c.kind}-${b.id}-${L!.recruit}-${c.gen}`;
      return { kind: c.kind, gen: c.gen, name: c.name, plain: c.kind === "devil" ? DEVIL_TEXT : ANGEL_TEXT, why: c.why, genes: c.genes, since: c.born, equity: +eq.toFixed(2), resultPct: +((eq / c.s.startEquity - 1) * 100).toFixed(2), trades: w.length, wins: w.filter(t => t.pnl > 0).length, badges: 0, stops: 0, worstDropPct: drop(curve), curve,
        lessons: c.lessons, log: c.s.log.slice(-15).reverse(), from: c.from ?? null, fuseOrdered: c.from ? ans[`fuse-${c.from}`]?.answer === "yes" : false,
        closedList: c.s.trades.slice(-150).map(t => ({ ...t, key: t.symbol, symbol: underlying(t.symbol), tf: tfOf(t.symbol), explain: explainTrade(t) })), open: Object.entries(c.s.positions).map(([k, p]) => ({ symbol: underlying(k), tf: tfOf(k), side: p.side, entry: p.entry, entryDate: p.entryDate, stop: p.stop, qty: p.qty, now: cpx(k) ?? null })),
        hire: { key, ordered: ans[key]?.answer === "yes", bank: bankOf(st).available, grant: st.competition.startGrant, full: deskFull(st) } }; })() : null;
    return { id: b.id, name: v.name, recruit: v.recruit, side: b.side, view: b.view, fired: v.fired ?? null,
      participant: { equity: +v.equity.toFixed(2), resultPct: +v.resultPct.toFixed(2), trades: new Set(s.trades.map(t => `${t.symbol}|${t.entryDate}`)).size, wins: wholeTrades(v.trades).filter((t: { pnl: number }) => t.pnl > 0).length, badges: s.accountant?.badges ?? 0, stops: s.fired ? 1 : 0, worstDropPct: drop(v.equityCurve ?? []), curve: (v.equityCurve ?? []).slice(-600) },
      random: tw ? { equity: +v.twin.equity.toFixed(2), resultPct: +v.twin.indexPct.toFixed(2), trades: v.twin.trades, wins: wholeTrades(tw.trades).filter(t => t.pnl > 0).length, worstDropPct: drop(twCurve), curve: twCurve } : null,
      kin, past: L?.past ?? [] };
  }).filter(Boolean),
    // Each hired evil twin against its angel twin: the same bot on the same market, improved and re-tuned every week.
    // Each Good against its random twin (luck check), from when the forces joined.
    goods: activeHires().filter(h => h.good).map(h => { const v = readJson<any>(botFiles(h.id).view, null); if (!v) return null; const sy = allSyms[h.sym];
      const rnd = runRandom(hourBars(h.sym), h.good!.at, { grant: st.competition.startGrant, leverage: Math.min(st.bot.maxLeverage ?? 3, 3), costBps: sy ? botCost(st, sy, "1h") : 5, paused: (end: number) => inWeekendPause(end - 1) }, h.id);
      const mine = (v.equityCurve ?? []).filter((p: { d: string }) => p.d >= h.good!.at);
      return { id: h.id, name: h.name, from: h.good!.from, angel: h.good!.angel, at: h.good!.at, of: h.of, kind: h.kind, sym: h.sym, equity: +v.equity.toFixed(2), resultPct: +v.resultPct.toFixed(2), curve: mine.slice(-600), random: rnd }; })
      .concat((readRoster().guild ?? []).filter(h => h.kin === "good" && h.good && !h.firedAt).map(h => { const v = readJson<any>(botFiles(h.id).view, null); const s = readJson<BotState | null>(botFiles(h.id).state, null); if (!v || !s) return null;
        const tw = s.twin; return { id: h.id, name: h.name, from: h.good!.from, angel: h.good!.angel, at: h.good!.at, of: h.of ?? "", kind: "genes", sym: `${(s.playbook ?? []).length} charts`, equity: +v.equity.toFixed(2), resultPct: +v.resultPct.toFixed(2), curve: (v.equityCurve ?? []).slice(-600),
          random: tw ? { equity: +v.twin.equity.toFixed(2), resultPct: +v.twin.indexPct.toFixed(2), trades: v.twin.trades, wins: wholeTrades(tw.trades).filter(t => t.pnl > 0).length, curve: tw.equityCurve.slice(-600) } : { equity: 250, resultPct: 0, trades: 0, wins: 0, curve: [] } }; }) as never[]).filter(Boolean),
    hires: activeHires().filter(h => h.style !== "angel" && !h.good).map(h => {
      const s = readJson<BotState | null>(botFiles(h.id).state, null); const v = readJson<any>(botFiles(h.id).view, null); if (!s || !v) return null;
      const sy = allSyms[h.sym]; const since = h.since ?? h.hiredAt;
      const angel = runAngel(hourBars(h.sym), { kind: h.kind, sym: h.sym, since, recruit: 1 }, { grant: st.competition.startGrant, leverage: Math.min(st.bot.maxLeverage ?? 3, 3), costBps: sy ? botCost(st, sy, "1h") : 5,
        fundingPerHour: () => (fundingRates[h.sym] ?? 0) / st.competition.fundingPeriodHours, paused: (end: number) => inWeekendPause(end - 1) }, h.name);
      const drop = (c: { equity: number }[]) => { let pk = -Infinity, w = 0; for (const p of c) { pk = Math.max(pk, p.equity); if (pk > 0) w = Math.min(w, (p.equity / pk - 1) * 100); } return +w.toFixed(2); };
      return { id: h.id, of: h.of, name: h.name, angelId: `angel-${h.id.replace(/^evil-/, "")}`, angelName: angelName(h.name), kind: h.kind, sym: h.sym, since, hiredAt: h.hiredAt,
        evil: { equity: +v.equity.toFixed(2), resultPct: +v.resultPct.toFixed(2), trades: s.trades.length, wins: s.trades.filter(t => t.pnl > 0).length, badges: s.accountant?.badges ?? 0, stops: s.accountant?.saves ?? 0, worstDropPct: drop(s.equityCurve), curve: s.equityCurve.slice(-600), index: s.accountant?.index ?? 100, daily: s.accountant?.daily ?? {} },
        angel };
    }).filter(Boolean) });
  clock.lap("twins screen");
  const res: RefreshResult = { at: new Date().toISOString(), tookMs: Date.now() - t0, phases: clock.out, fetch: fetchStatus, symbolsWithData: new Set(fetchStatus.filter(f => f.bars).map(f => f.symbol)).size, retested, ...(remote ? { remote: { ok: remote.ok, failed: remote.failed.length, at: remote.at } } : {}) };
  writeJson(STATUS(), res);
  writeCompetition(now, trading); clock.lap("scoreboard");
  logRun(process.env.TD_ENGINE === "1" ? "GitHub" : st.remote?.repo ? (trading ? "PC" : "PC (watching)") : "PC (alone)", Date.now() - t0, res.symbolsWithData, fetchStatus.filter(f => !f.ok && !f.skipped).length, clock.out);
  if (lease && st.remote) {
    const pushed = syncPush(st.remote.repo, st.remote.branch, lease, publishedFiles(st), { "heartbeat.json": JSON.stringify({ at: new Date().toISOString(), by: "PC", tookMs: Date.now() - t0 }, null, 1), "README.md": "# TradingDesk bot data\n\nThe four paper bots' state and the competition scoreboard, written by whoever checked the bots last (GitHub's workflow or the owner's PC). Pretend money only.\n" });
    writeJson(join(P.derived, "remote.json"), { mode: "shared", trading: true, lease, pushed: pushed.pushed, note: pushed.error ?? "", at: new Date().toISOString(), repo: st.remote.repo, branch: st.remote.branch });
  } else if (st.remote?.repo && syncError) { const r = readJson<Record<string, unknown>>(join(P.derived, "remote.json"), {}); writeJson(join(P.derived, "remote.json"), { ...r, mode: "watching", trading: false, note: syncError }); }
  writeBoard(now);
  return res;
}

/** Every tick: new live prices, then the board and the bots' open profit. */
export async function tick(now = Date.now()): Promise<{ updated: number; errors: string[] }> {
  const uni = universe(); const watch = new Set<string>();
  for (const c of competitors()) {
    const b = readJson<{ positions: { symbol: string }[]; pending: { symbol: string }[] } | null>(botFiles(c.id).view, null);
    b?.positions.forEach(p => watch.add(p.symbol)); b?.pending.forEach(p => watch.add(p.symbol));
  }
  for (const v of ["market", "crypto"] as View[]) {
    readJson<{ rows: SlimRow[] }>(files(v).today, { rows: [] }).rows.filter(r => r.action === "enter" || r.action === "hold").forEach(r => watch.add(r.symbol));
  }
  const r = await tickPrices(uni, [...watch], now); const live = loadLive();
  const st = settings();
  for (const c of competitors(st)) {
    const f = botFiles(c.id); const s = readJson<BotState | null>(f.state, null); const b = readJson<{ positions: { key: string; price: number }[]; at: string; hours?: Hours | null } | null>(f.view, null);
    if (!s || !b) continue; const old = new Map(b.positions.map(p => [p.key, p.price]));
    writeJson(f.view, botView(c, s, st, k => live.prices[underlying(k)]?.price ?? old.get(k), b.at, readJson<Shortlist | undefined>(f.shortlist, undefined), b.hours));
  }
  writeJson(join(P.derived, "tick.json"), { at: new Date(now).toISOString(), ...r });
  writeCompetition(now);
  writeBoard(now);
  return r;
}

const ORDER = { enter: 0, exit: 1, hold: 2, wait: 3, "no-strategy": 4, "no-data": 5 } as const;
/** One row per symbol for the Today screen: price, what to do, every timeframe, the bot's position, whether it trades 24/7. */
export function writeBoard(now = Date.now()) {
  const uni = universe(); const live = loadLive(); const st = settings(); const tfs = timeframes(st); const allDay = lighterIds(uni);
  const rows = (["market", "crypto"] as View[]).flatMap(v => readJson<{ rows: SlimRow[] }>(files(v).today, { rows: [] }).rows);
  const bots = competitors(st).map(c => ({ v: c.view, c, b: readJson<ReturnType<typeof botView> | null>(botFiles(c.id).view, null) }));
  const symbols = uni.filter(s => s.class !== "index").map(s => {
    const mine = rows.filter(r => r.symbol === s.symbol); const daily = mine.find(r => r.tf === "1d"); const lp = live.prices[s.symbol];
    const top = [...mine].sort((a, b) => ORDER[a.action] - ORDER[b.action] || b.score - a.score || TIMEFRAMES.indexOf(b.tf) - TIMEFRAMES.indexOf(a.tf))[0] ?? null;
    const pos = bots.flatMap(({ v, c, b }) => (b?.positions ?? []).filter(p => p.symbol === s.symbol).map(p => ({ view: v, bot: c.id, botName: b?.name ?? c.name, ...p })))[0] ?? null;
    const order = bots.flatMap(({ v, c, b }) => (b?.pending ?? []).filter(p => p.symbol === s.symbol).map(p => ({ view: v, bot: c.id, botName: b?.name ?? c.name, ...p })))[0] ?? null;
    const fast = mine.find(r => r.tf === tfs[0]); const lastBarPrice = fast?.livePrice ?? fast?.lastClose ?? daily?.livePrice ?? daily?.lastClose ?? null;
    return {
      symbol: s.symbol, group: s.group, class: s.class, traded: s.traded,
      price: lp?.price ?? lastBarPrice, priceAt: lp?.at ?? null, changePct: lp?.changePct ?? daily?.dayChangePct ?? null, changeLabel: lp?.changeLabel ?? (s.class === "crypto" ? "24 h" : "today"),
      tfs: Object.fromEntries(mine.map(r => [r.tf, { action: r.action, side: r.side, best: r.best, bestName: r.bestName, why: r.why, plan: r.plan, record: r.record, lastDate: r.lastDate, passing: r.passing }])),
      top: top && { tf: top.tf, action: top.action, side: top.side, best: top.best, bestName: top.bestName, why: top.why, plan: top.plan, record: top.record, regime: top.regime },
      bot: pos, order,
      /** Trades around the clock (crypto, or a liquid Lighter market), so the bot trades it; otherwise only watched. */
      allDay: s.class === "crypto" || allDay[s.symbol] != null,
    };
  }).sort((a, b) => (a.bot || a.order ? -1 : 0) - (b.bot || b.order ? -1 : 0) || ORDER[a.top?.action ?? "no-data"] - ORDER[b.top?.action ?? "no-data"] || a.symbol.localeCompare(b.symbol));
  const context = uni.filter(s => s.class === "index").map(s => { const lp = live.prices[s.symbol]; const r = rows.find(x => x.symbol === s.symbol && x.tf === "1d"); return { symbol: s.symbol, price: lp?.price ?? r?.livePrice ?? r?.lastClose ?? null, changePct: lp?.changePct ?? r?.dayChangePct ?? null }; });
  const status = readJson<RefreshResult | null>(STATUS(), null); const t = readJson<{ at: string; errors: string[] } | null>(join(P.derived, "tick.json"), null);
  const slot = 15 * 60000; const next = new Date(Math.floor(now / slot) * slot + slot + 60000).toISOString();
  writeJson(BOARD(), {
    at: new Date(now).toISOString(), timeframes: tfs, symbols, context,
    status: { checkedAt: status?.at ?? null, tookMs: status?.tookMs ?? null, nextCheck: next, pricesAt: live.at, tickErrors: t?.errors ?? [], downloads: status ? { ok: status.fetch.filter(f => f.ok).length, total: status.fetch.length, failed: status.fetch.filter(f => !f.ok).map(f => ({ symbol: f.symbol, tf: f.tf, error: f.error, cached: f.cached })) } : null },
    bots: bots.map(({ v, c, b }) => b && { id: c.id, name: b.name ?? c.name, side: c.side, view: v, grant: b.accountant?.grant ?? null, badges: b.accountant?.badges ?? 0, equity: b.equity, startEquity: b.startEquity, positions: b.positions.length, pending: b.pending.length, trades: b.trades.length, halted: !!b.halted, checked: b.checked }),
  });
}

/** Parts of the same trade joined: one line per trade, with its whole result. */
function wholeTrades(trades: { key?: string; symbol: string; entryDate: string; exitDate: string; pnl: number; side: string; strategyId?: string }[]) {
  const m = new Map<string, { key: string; side: string; entryDate: string; exitDate: string; pnl: number; strategyId: string }>();
  for (const t of trades) { const k = `${t.key ?? t.symbol}|${t.entryDate}`; const x = m.get(k) ?? { key: t.key ?? t.symbol, side: t.side, entryDate: t.entryDate, exitDate: t.exitDate, pnl: 0, strategyId: t.strategyId ?? "" }; x.pnl += t.pnl; if (t.exitDate > x.exitDate) x.exitDate = t.exitDate; m.set(k, x); }
  return [...m.values()];
}
const MADRID_DOW = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Madrid", weekday: "short" });
/** Monday (Madrid date) of the week a moment falls in. */
function weekOf(ms: number): string { const back = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(MADRID_DOW.format(new Date(ms))); return madridDay(new Date(ms - back * 864e5).toISOString().slice(0, 16)); }
/** Weekly duels (owner, 2026-11-23: make the bots compete): every week two pairs, rotating so everyone meets everyone
 *  every three weeks. The better trading result of the week (index, money moves left out) wins 3 points; a draw (within
 *  0.05 points of %) gives 1 each. The current week is shown live and counts once it is over. */
export function duelsOf(bots: { id: string; name: string; index: number; daily: Record<string, number>; hiredAt: string }[], now: number,
  /** A hired evil twin duels its angel twin every week (owner, 2026-11-27: "Evil Catalina has no duel pair"). */
  angels: { evil: string; id: string; name: string; index: number; daily: Record<string, number>; hiredAt: string }[] = []) {
  const ROUNDS = [[[0, 1], [2, 3]], [[0, 2], [1, 3]], [[0, 3], [1, 2]]];
  // More than four (guild hires): a round robin among those hired by that week; with an odd number one sits the week out.
  const pairsFor = (list: typeof bots, n: number) => { if (list.length === 4) return ROUNDS[n % 3].map(([i, j]) => [list[i], list[j]] as const);
    const arr: ((typeof bots)[number] | null)[] = list.length % 2 ? [...list, null] : [...list]; const m = arr.length; const r = n % (m - 1);
    const rot = [arr[0], ...arr.slice(1).map((_, i) => arr[1 + ((i + r) % (m - 1))])];
    return Array.from({ length: m / 2 }, (_, i) => [rot[i], rot[m - 1 - i]] as const).filter((p): p is readonly [(typeof bots)[number], (typeof bots)[number]] => !!p[0] && !!p[1]); };
  const first = weekOf(Math.min(...bots.map(b => Date.parse(b.hiredAt + ":00Z") || now))); const current = weekOf(now);
  const startIdx = (b: (typeof bots)[number], mon: string) => { const before = Object.keys(b.daily).filter(d => d < mon).sort().at(-1); return before ? b.daily[before] : 100; };
  const endIdx = (b: (typeof bots)[number], mon: string, live: boolean) => { if (live) return b.index; const sun = madridDay(new Date(Date.parse(mon + "T12:00:00Z") + 6 * 864e5).toISOString().slice(0, 16)); const last = Object.keys(b.daily).filter(d => d <= sun).sort().at(-1); return last ? b.daily[last] : 100; };
  const weeks: { week: string; live: boolean; pairs: { a: string; b: string; aPct: number; bPct: number; winner: string | null }[] }[] = [];
  for (let t = Date.parse(first + "T12:00:00Z"), n = 0; t <= Date.parse(current + "T12:00:00Z") && bots.length >= 2; t += 7 * 864e5, n++) {
    const mon = madridDay(new Date(t).toISOString().slice(0, 16)); const live = mon === current;
    const active = bots.filter(b => weekOf(Date.parse(b.hiredAt + ":00Z") || now) <= mon);
    const pairs = [...pairsFor(active, n),
      ...angels.flatMap(g => { const A = bots.find(b => b.id === g.evil); return A && weekOf(Date.parse(g.hiredAt + ":00Z") || now) <= mon ? [[A, g] as const] : []; })].map(([A, B]) => { const aPct = (endIdx(A, mon, live) / startIdx(A, mon) - 1) * 100, bPct = (endIdx(B, mon, live) / startIdx(B, mon) - 1) * 100;
      return { a: A.id, b: B.id, aPct: +aPct.toFixed(2), bPct: +bPct.toFixed(2), winner: Math.abs(aPct - bPct) < 0.05 ? null : aPct > bPct ? A.id : B.id }; });
    weeks.push({ week: mon, live, pairs });
  }
  const table = bots.map(b => { let w = 0, d = 0, l = 0; for (const wk of weeks.filter(x => !x.live)) for (const p of wk.pairs) if (p.a === b.id || p.b === b.id) { if (!p.winner) d++; else if (p.winner === b.id) w++; else l++; } return { id: b.id, points: 3 * w + d, won: w, drawn: d, lost: l }; })
    .sort((x, y) => y.points - x.points || y.won - x.won);
  return { current: weeks.at(-1) ?? null, past: weeks.filter(x => !x.live).reverse(), table, names: Object.fromEntries(angels.map(g => [g.id, g.name])) };
}
/** The locker room: the bots' own voices on what happened (badges, saves, firings, prizes, duels, big trades). Made from the
 *  records with fixed phrases; nothing here changes how any bot trades. */
function lockerRoom(bots: { id: string; name: string; allEvents: { d: string; kind: string; amount?: number; badges: number }[]; bigTrades: { key: string; side: string; exitDate: string; pnl: number }[] }[],
  duels: ReturnType<typeof duelsOf>, roster: Roster) {
  const pick = (seed: string, xs: string[]) => xs[Math.floor(unitHash(seed) * xs.length)];
  const nameOf = (id: string) => bots.find(b => b.id === id)?.name ?? id; const out: { d: string; id: string; text: string }[] = [];
  for (const b of bots) {
    const rival = (d: string) => bots.filter(x => x.id !== b.id)[Math.floor(unitHash(b.id + d) * (bots.length - 1))];
    for (const e of b.allEvents) {
      const seed = b.id + e.d + e.kind;
      if (e.kind === "milestone") { out.push({ d: e.d, id: b.id, text: pick(seed, [`Badge number ${e.badges}. Who's next?`, `Another $500 day. Badge ${e.badges} locked in.`, `That's ${e.badges}. The accountant knows my name now.`]) });
        const r = rival(e.d); if (r) out.push({ d: e.d, id: r.id, text: pick(seed + "r", [`${b.name} got lucky. My turn is coming.`, `Fine, ${b.name}. Enjoy it while it lasts.`, `Noted, ${b.name}. I'm hunting the next one.`]) }); }
      else if (e.kind === "save") out.push({ d: e.d, id: b.id, text: pick(seed, ["Ouch. The award saved me this time. Streak back to zero.", "Bad run. Back to $250 and back to work.", "Bruised, not fired. Starting the streak again."]) });
      else if (e.kind === "fired") out.push({ d: e.d, id: b.id, text: pick(seed, ["That's it for me. Good luck, team.", "Clearing my desk. Beat them for me, recruit.", "Stopped. The market won this one."]) });
      else if (e.kind === "hired") out.push({ d: e.d, id: b.id, text: "New on the desk. Watch me." });
      else if (e.kind === "bonus") out.push({ d: e.d, id: b.id, text: `Monthly title and a $${(e.amount ?? 0).toFixed(0)} prize. Thank you, accountant.` });
      else if (e.kind === "strike") out.push({ d: e.d, id: b.id, text: pick(seed, ["Quiet week. A strike from the accountant. I need to trade more.", "Strike. Waiting for the perfect trade doesn't pay here."]) });
    }
    for (const t of b.bigTrades) out.push({ d: t.exitDate, id: b.id, text: t.pnl > 0 ? `${t.key.replace("@", " ")} ${t.side} closed for +$${t.pnl.toFixed(2)}.` : `${t.key.replace("@", " ")} ${t.side} cost me $${(-t.pnl).toFixed(2)}. Moving on.` });
  }
  for (const wk of duels.past) for (const p of wk.pairs) {
    const d = madridDay(new Date(Date.parse(wk.week + "T12:00:00Z") + 6 * 864e5).toISOString().slice(0, 16)) + "T21:00";
    out.push({ d, id: p.winner ?? p.a, text: p.winner ? `Won the week against ${nameOf(p.winner === p.a ? p.b : p.a)}: ${p.winner === p.a ? p.aPct : p.bPct}% against ${p.winner === p.a ? p.bPct : p.aPct}%.` : `A draw with ${nameOf(p.b)} this week.` });
  }
  for (const f of roster.fired) out.push({ d: f.firedAt, id: f.slot, text: `${f.name} has left the desk.` });
  return out.sort((x, y) => (x.d < y.d ? 1 : -1)).slice(0, 40);
}
/** The scoreboard: every bot's tier, streak, badges, award and loan, this month's standings, the fired bots, the index chart. */
export function writeCompetition(now = Date.now(), evolveGenes = false) {
  const st = settings(); const rules = rulesOf(st); const month = madridMonth(new Date(now).toISOString().slice(0, 16)); const roster = readRoster();
  const bots = competitors(st).map(c => {
    const v = readJson<ReturnType<typeof botView> | null>(botFiles(c.id).view, null);
    const a: Accountant = v?.accountant && "debt" in v.accountant ? v.accountant : newAccountant(st.competition.startGrant, new Date(now).toISOString().slice(0, 16), rules);
    const equity = v?.equity ?? a.grant; const live = a.lastEquity > 0 ? a.index * equity / a.lastEquity : a.index; const m = a.months[month];
    return { id: c.id, name: v?.name ?? c.name, recruit: v?.recruit ?? 1, view: c.view, side: c.side, motto: c.motto ?? "", started: !!v, evilHire: c.evil ?? null, fireOrdered: readJson<Record<string, { answer: string }>>(ANSWERS(), {})[`fire-${c.id}-${v?.recruit ?? 1}`]?.answer === "yes",
      orders: (() => { const an = readJson<Record<string, { answer: string }>>(ANSWERS(), {}); const pre = `close-${c.id}-${v?.recruit ?? 1}-`; return { close: Object.keys(an).filter(k => k.startsWith(pre) && an[k].answer === "yes").map(k => k.slice(pre.length)), payout: an[`payout-${c.id}-${v?.recruit ?? 1}`]?.answer === "yes", fuse: an[`fuse-${c.id}`]?.answer === "yes" }; })(),
      good: c.evil?.good ? true : c.kin === "good", builder: readRoster().guild?.find(h => h.id === c.id)?.builder ?? null, kin: c.kin ?? null, kinOf: c.kinOf ?? null, hiredAt: a.hiredAt, checkedAt: v?.checked?.at ?? null,
      tier: tierOf(a, rules), tierName: tierName(a, rules), streak: a.streak, bestStreak: a.bestStreak, toNext: toNextTier(a, rules),
      grant: a.grant, badges: a.badges, saves: a.saves, weekTrades: a.weekTrades ?? 0, weekCheckAt: a.nextInterestAt ?? null, award: +a.award.toFixed(2), delivered: +(a.delivered ?? 0).toFixed(2), debt: +a.debt.toFixed(2), repaid: +a.repaid.toFixed(2), interestPaid: +a.interestPaid.toFixed(2), nextInterestAt: a.nextInterestAt,
      equity, bustLine: a.grant / 2, target: 2 * a.grant, index: +live.toFixed(3), totalReturnPct: +(live - 100).toFixed(2),
      twin: v?.twin ? { returnPct: +v.twin.indexPct.toFixed(2), trades: v.twin.trades } : null, lighterCrypto: !!c.lighterCrypto,
      positions: v?.positions.length ?? 0, pending: v?.pending.length ?? 0, playbook: (v?.playbook ?? []).map((p: PlaybookPair) => ({ key: p.key, id: p.id, name: p.name })),
      month: m ? { badges: m.badges, saves: m.saves, interest: +m.interest.toFixed(2), returnPct: +((live / m.indexStart - 1) * 100).toFixed(2), trades: m.trades, wins: m.wins, pnl: +m.pnl.toFixed(2) } : null,
      events: a.events.filter(e => e.kind !== "weekend" && e.kind !== "active").slice(-12).reverse(), allEvents: a.events, daily: a.daily ?? {}, months: a.months,
      fundingPaid: v?.fundingPaid ?? 0, hungry: !!v?.hungry, strikes: a.strikes ?? 0, stopped: v?.fired ?? null, ownMoney: a.debt <= 0.005, bonuses: +(a.bonuses ?? 0).toFixed(2),
      bigTrades: wholeTrades(v?.trades ?? []).filter(t => Math.abs(t.pnl) >= st.competition.startGrant * 0.03),
      report: { id: c.id, name: v?.name ?? c.name, hiredAt: a.hiredAt, index: live, daily: a.daily ?? {}, trades: wholeTrades(v?.trades ?? []), events: a.events, equity, grant: a.grant, award: a.award, debt: a.debt, strikes: a.strikes ?? 0, tierName: tierName(a, rules), streak: a.streak, badges: a.badges, stopped: v?.fired ?? null } as ReportBot };
  });
  const allMonths = [...new Set([month, ...bots.flatMap(b => Object.keys(b.months))])].sort().reverse();
  const table = (mo: string) => standings(bots.map(b => ({ id: b.id, row: mo === month && b.months[mo] ? { ...b.months[mo], indexEnd: b.index } : b.months[mo] })));
  const months = allMonths.map(mo => ({ month: mo, finished: mo < month, standings: table(mo), fired: roster.fired.filter(f => madridMonth(f.firedAt) === mo).map(f => f.name) }));
  // The ladder: highest tier first, then the longest streak, then badges, then the trading result.
  const ladder = [...bots].sort((a, b) => b.tier - a.tier || b.streak - a.streak || b.badges - a.badges || b.index - a.index).map((b, i) => ({ id: b.id, rank: i + 1 }));
  const tw0 = readJson<{ hires?: { id: string; angelId: string; angelName: string; since: string; angel: { index: number; daily: Record<string, number>; resultPct: number; name: string; lessons: { d: string; text: string }[] } }[] } | null>(TWINS(), null);
  const duels = duelsOf(bots.filter(b => !b.evilHire || b.evilHire.good), now, (tw0?.hires ?? []).map(h => ({ evil: h.id, id: h.angelId, name: h.angelName, index: h.angel.index, daily: h.angel.daily, hiredAt: h.since })));
  const locker = lockerRoom(bots, duels, roster);
  // Each participant's thought about this week, and its evil twin's taunt (flavour, src/bot/voice.ts).
  const twins = readJson<{ bots: { id: string; kin: { kind: string; name: string; resultPct: number; trades: number; stops: number; badges: number; genes: string[] } | null }[] } | null>(TWINS(), null);
  const weeks = bots.map(b => weeklyReports(b.report, now, st.competition.minTradesPerWeek, 1)[0]);
  const order = bots.map((b, i) => ({ b, w: weeks[i] })).filter(x => !x.b.stopped).sort((x, y) => (y.w?.returnPct ?? 0) - (x.w?.returnPct ?? 0));
  const mon = mondayOf(now);
  // Era stars, fame and the desk's deeds (src/bot/fame.ts): a game layer counted from the ledgers.
  const allWeeks = bots.map(b => weeklyReports(b.report, now, st.competition.minTradesPerWeek, 104));
  const deeds = deedsOf(bots.map((b, i) => ({ id: b.id, name: b.name, trades: b.report.trades, events: b.allEvents, bestStreak: b.bestStreak, tiers: rules.tiers, weeks: allWeeks[i].filter(w => !w.live).map(w => ({ week: w.week, pct: w.returnPct })) })));
  const fameOf = Object.fromEntries(bots.map((b, i) => { const e = erasOf({ id: b.id, name: b.name, badges: b.badges, streak: b.streak, bestStreak: b.bestStreak, tiers: rules.tiers, trades: b.report.trades, daily: b.daily,
    duelsWon: duels.table.find((r: { id: string; won: number }) => r.id === b.id)?.won ?? 0, weekly: allWeeks[i].filter(w => !w.live).map(w => w.returnPct) });
    const mine = deeds.filter(d => d.holder === b.id); return [b.id, { fame: e.fame + mine.length * DEED_FAME, stars: e.stars, eras: e.eras, deeds: mine.map(d => d.id) }]; }));
  const voices = Object.fromEntries(bots.map((b, i) => {
    const w = weeks[i]; const ev = twins?.bots.find(x => x.id === b.id)?.kin ?? null;
    const wk = b.report.trades.filter(t => madridDay(t.exitDate.length === 10 ? t.exitDate + "T12:00" : t.exitDate.slice(0, 16)) >= mon).sort((x, y) => y.pnl - x.pnl);
    const thought = thoughtOf({ id: b.id, name: b.name, week: mon, trades: w?.trades ?? 0, wins: w?.wins ?? 0, pnl: w?.pnl ?? 0, returnPct: w?.returnPct ?? 0,
      rank: order.findIndex(x => x.b.id === b.id) + 1, of: order.length, leader: order[0]?.b.name, equity: b.equity, grant: b.grant, minTrades: st.competition.minTradesPerWeek, badges: b.badges, streak: b.streak,
      best: wk[0] ? { sym: underlying(wk[0].key), pnl: wk[0].pnl } : null, worst: wk.at(-1) ? { sym: underlying(wk.at(-1)!.key), pnl: wk.at(-1)!.pnl } : null,
      evil: ev ? { name: ev.name, resultPct: ev.resultPct, kind: ev.kind } : (() => { const h = tw0?.hires?.find(x => x.id === b.id); return h ? { name: h.angelName, resultPct: h.angel.resultPct, kind: "angel" } : null; })(), resultPct: b.totalReturnPct, stopped: !!b.stopped, weekend: inWeekendPause(now), graced: now - Date.parse(b.hiredAt + ":00Z") < st.competition.graceDays * 864e5 });
    const isGood = !!(b.evilHire?.good || b.kin === "good");
    return [b.id, { thought, character: characterOf(b.id), characterText: isGood ? "Two bots that proved themselves, joined into one: the account of the evil, the better habits of the angel. Unique on the desk; its only twin is a random one, to check luck." : CHARACTER_TEXT[characterOf(b.id)],
      evil: ev ? { name: ev.name, kind: ev.kind, genes: ev.genes.length, resultPct: ev.resultPct, taunt: tauntOf(ev, { name: b.name, resultPct: b.totalReturnPct }, `${b.id}|${mon}`) } : null,
      angel: (() => { const h = tw0?.hires?.find(x => x.id === b.id); return h ? { name: h.angelName, resultPct: h.angel.resultPct, lesson: h.angel.lessons[0]?.text ?? null } : null; })() }];
  }));
  // The gene tree (src/bot/genes.ts): DNA points from the record; the bot spends them on what its results need, or on the
  // genes the owner planned for it (kept with the owner's answers as gene-<bot>-<gene>). Saved only by the trading check.
  const store = readJson<GeneStore>(GENOMES(), { genomes: {} }); const answers = readJson<Record<string, { answer: string; at: string }> | null>(ANSWERS(), null);
  if (answers) { store.plans = {}; for (const [k, a] of Object.entries(answers)) { if (!k.startsWith("gene-") || a.answer !== "yes") continue; const gene = GENES.find(x => k.endsWith(`-${x.id}`)); if (!gene) continue;
    const bot = k.slice(5, k.length - gene.id.length - 1); if (bot) (store.plans[bot] ??= []).push(gene.id); } }
  const genes = Object.fromEntries(bots.filter(b => !b.evilHire).map(b => { const i = bots.indexOf(b); const done = allWeeks[i].filter(w => !w.live); const recent = done.slice(0, 4);
    const whole = b.report.trades; let pk = 100, worst = 0; for (const d of Object.keys(b.daily).sort()) { const x = b.daily[d]; pk = Math.max(pk, x); worst = Math.min(worst, (x / pk - 1) * 100); }
    const stats: GeneStats = { badges: b.badges, tiersReached: b.tier, deeds: fameOf[b.id].deeds.length, greenWeeks: done.filter(w => w.returnPct > 0).length,
      tradesPerWeek: recent.length ? recent.reduce((t, w) => t + w.trades, 0) / recent.length : allWeeks[i][0]?.trades ?? 0, winRate: whole.length ? whole.filter(t => t.pnl > 0).length / whole.length : 0.5, worstDropPct: worst, minTrades: st.competition.minTradesPerWeek };
    const era = Math.max(0, fameOf[b.id].eras.filter((e: { unlocked: boolean }) => e.unlocked).length - 1);
    // A recruit in the seat starts with a new genome; the old one stays in the file under its own name.
    const who = `${b.id}|${b.recruit}`; const old = store.genomes[b.id]?.who === who ? store.genomes[b.id] : { who, picks: [] };
    const planned = store.plans?.[b.id] ?? [];
    const g = { ...evolve(old, stats, era, new Date(now).toISOString().slice(0, 16), planned), total: pointsOf(stats).total, era }; if (evolveGenes) store.genomes[b.id] = g;
    const pts = pointsOf(stats); const spare = pts.total - spentOf(g);
    return [b.id, { points: pts, spent: spentOf(g), spare, era, picks: g.picks, wants: preference(stats).why, planned: planned.filter(id => !g.picks.some(p => p.id === id)),
      state: Object.fromEntries(GENES.map(x => [x.id, g.picks.some(p => p.id === x.id) ? "owned" : canTake(x.id, g, era, Infinity).ok ? "open" : "locked"])),
      why: Object.fromEntries(GENES.map(x => [x.id, canTake(x.id, g, era, spare).why])) }]; }));
  if (evolveGenes) writeJson(GENOMES(), { ...store, at: new Date(now).toISOString() });
  const runs = readJson<{ at: string; by: string; tookMs: number; failed: number }[]>(RUNS(), []);
  const day = runs.filter(r => now - Date.parse(r.at) < 864e5); const remoteNote = readJson<Record<string, unknown> | null>(join(P.derived, "remote.json"), null);
  const checks = { last: runs.slice(-12).reverse(), last24h: Object.fromEntries([...new Set(day.map(r => r.by))].map(b => [b, day.filter(r => r.by === b).length])), shared: !!st.remote?.repo, sync: remoteNote };
  writeJson(COMPETITION(), { at: new Date(now).toISOString(), month, duels, locker, checks, weekend: inWeekendPause(now), startGrant: st.competition.startGrant, riskPct: st.competition.riskPctPerTrade,
    rules: { ...rules, maxCharts: st.competition.maxCharts, tierNames: TIER_NAMES }, bots: bots.map(({ months: _m, allEvents: _e, bigTrades: _t, report: _r, ...b }) => ({ ...b, ...voices[b.id], ...fameOf[b.id], evilHire: b.evilHire })), months, ladder, deeds, genes, geneTree: { branches: BRANCHES, genes: GENES, devil: DEVIL_TEXT, angel: ANGEL_TEXT },
    // The accountant's own books: loans (lent = repaid + lost + still owed) and the bank (start - lent + repaid - prizes = available).
    books: (() => { const k = bankOf(st); return { ...k, funding: +bots.reduce((t, b) => t + b.fundingPaid, 0).toFixed(2),
      difference: +(k.lent - k.repaid - k.lost - k.owed).toFixed(2) }; })(),
    experienced: bots.filter(b => b.tier >= 3).length, recruitsTried: competitors(st).length + roster.fired.length, seats: { players: competitors(st).length, maxPlayers: st.competition.maxPlayers, maxGuild: st.competition.maxGuild, full: deskFull(st) }, fired: [...roster.fired].reverse() });
  writeOffice(st, bots.map(b => b.report), months, now);
}
/** The Accountant screen: decisions waiting for the owner, the accountant's daily and weekly reports, every bot's weekly report. */
function writeOffice(st: Settings, bots: ReportBot[], months: unknown, now: number) {
  const desk = readJson<(DeskState & { last?: ReturnType<typeof deskCheck> }) | null>(DESK(), null); const bank = bankOf(st);
  const days = dailyReports(bots, desk?.daily ?? {}, now, 14);
  const weeks = Object.fromEntries(bots.map(b => [b.id, weeklyReports(b, now, st.competition.minTradesPerWeek, 8)]));
  // The accountant's weekly report to the owner: the four bots' weeks added up.
  const weekly = (weeks[bots[0]?.id] ?? []).map((w, i) => { const all = bots.map(b => weeks[b.id][i]).filter(Boolean);
    return { week: w.week, live: w.live, trades: all.reduce((t, x) => t + x.trades, 0), pnl: +all.reduce((t, x) => t + x.pnl, 0).toFixed(2), badges: all.reduce((t, x) => t + x.badges, 0), saves: all.reduce((t, x) => t + x.saves, 0), strikes: all.filter(x => x.strike).length,
      best: all.some(x => x.trades || x.returnPct) ? [...all].sort((x, y) => y.returnPct - x.returnPct).map(x => bots.find(b => weeks[b.id].includes(x))?.name)[0] ?? null : null }; });
  const risk = bots.map(b => ({ id: b.id, name: b.name, equity: +b.equity.toFixed(2), bustLine: b.grant / 2, cushion: +(b.equity - b.grant / 2).toFixed(2), award: +b.award.toFixed(2), delivered: +(b.delivered ?? 0).toFixed(2), debt: +b.debt.toFixed(2), strikes: b.strikes, tier: b.tierName, streak: b.streak, stopped: !!b.stopped,
    // What the accountant itself can still lose on this bot: what it is owed, up to the money above the stop line (half the grant).
    accountantAtRisk: b.stopped ? 0 : +Math.min(b.debt, b.grant / 2).toFixed(2) }));
  const pending = readApprovals();
  writeJson(OFFICE(), { at: new Date(now).toISOString(), bank, desk: desk ? { index: +desk.index.toFixed(3), high: +desk.high.toFixed(3), stoppedDay: desk.stoppedDay ?? null, halved: !!desk.halved, last: desk.last ?? null, log: desk.log.slice(-20).reverse() } : null,
    rules: { ...st.competition.desk, costTiers: st.competition.costTiers, maxSlipAtr: st.competition.maxSlipAtr, approvals: st.competition.approvals, minTradesPerWeek: st.competition.minTradesPerWeek },
    approvals: [...pending].sort((a, b) => Number(b.status === "pending") - Number(a.status === "pending") || (a.at < b.at ? 1 : -1)), days, weekly, weeks, risk, months });
}

if (import.meta.main) {
  const r = await refresh({ force: process.argv.includes("--force"), fetch: !process.argv.includes("--offline") });
  const bad = r.fetch.filter(f => !f.ok);
  console.log(`Refreshed ${r.symbolsWithData} symbols (${r.retested} symbol-timeframes re-tested) in ${(r.tookMs / 1000).toFixed(1)}s.` + (bad.length ? ` Failed: ${bad.map(b => `${b.symbol} ${b.tf} (${b.error})`).join("; ")}` : ""));
}
