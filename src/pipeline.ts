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
import { P, ROOT, settings, universe, readJson, writeJson, type Settings, type Sym, type CompetitionBot } from "./config";
import { newAccountant, releaseAward, tierOf, tierName, inWeekendPause, weekendPaused, debtFree, type Accountant } from "./bot/accountant";
import { pickPlaybook, rankPairs, type PlaybookPair } from "./core/select";
import { adx as adxSeries } from "./core/indicators";
import { refreshPrices, loadCached, splitComplete, loadLive, TIMEFRAMES, type FetchStatus, type Timeframe } from "./data/prices";
import { evalSymbol, rankToday, aggregate, slim, type SymbolEval } from "./core/rank";
import { step, newState, equityOf, resume, underlying, tfOf, type BotState, type MarketView, type BotOpts } from "./bot/bot";
import { pickShortlist, busyOrder, type Shortlist, type PickMemo } from "./core/select";
import { STRATEGIES, type Bar } from "./core/strategies";
import { runBacktest } from "./core/backtest";
import { barsPerYear } from "./core/rank";
import { DEFAULT_EXITS, type ExitPlan } from "./core/exits";
import { refreshLighter, aggregateUtc } from "./data/lighter";
import { lighterIds, lighterCryptoExtras, lighterOtherExtras, loadLighterOnly, barEndMs, lighterScalpable, loadScalp, loadBinanceOnly, normKey, loadGuildBars, liquidOnLighter } from "./data/prices";
import { twinStrategy, twinId, unitHash } from "./bot/bot";
import { syncPull, syncPush } from "./data/sync";
import { newDesk, deskCheck, playerCheck, correlation, correlationBlock, tierBps, type DeskState } from "./bot/desk";
import { readApprovals, mergeAnswers, ask, mondayOf, APPROVALS, ANSWERS } from "./bot/office";
import { lighterFile, type LighterSnapshot } from "./data/lighter";
import { runEvil, runAngel, runRandom, basketRate, angelName, evilMarket, hireKey, EVIL_FOR, type EvilKind, type EvilResult, type EvilSpec } from "./bot/evil";
import { DEVIL_TEXT, ANGEL_TEXT, mutate, neighbours, expression, styleOf, styleMutations, restoreBorn, GENES, type GeneStore } from "./bot/genes";
import { remember, winners, mistakes, type Memory } from "./bot/memory";
import { breed, strategistTryout, heirsOf, type Heir, strategyFits, chartFits, type Guild, type StrategistGenes, type BuilderGenes, type Tryout, type ScoutedBot } from "./bot/guild";
import { writeBoard } from "./desk/board";
import { TAPE, extendTape, insideHours, tapeOpts, type Tape } from "./desk/tape";
import { BOOKS, keepBooks, COMPETITION, DESK, FiredRecord, GENOMES, GUILD, LEAGUE, MEMORY, ROSTER, RUNS, STATUS, TWINS, View, activeFans, activeHires, bankOf, botFiles, builderStyle, competitors, deskFull, evalFile, evilBot, files, firedNotes, goodName, goodRecord, nextMondayMadrid, participants, readRoster, rulesOf } from "./desk/roster";
import { leagueDuties, rewardDuties, writeCompetition } from "./desk/scoreboard";
import { fanBot } from "./desk/fancards";
import { bringToDesk, comeBack, leftDesk, stepDeskFan, stepFanatics, fanCharts, withVix, FAN_STATE, FAN_VIEW, type FanEnv } from "./desk/fanatics";
import { Hours, botView, explainTrade, madridDay, wholeTrades } from "./desk/views";
// The parts split out by the audit (2026-12-01) stay importable from here, so nothing else had to change.
export * from "./desk/roster";
export * from "./desk/views";
export * from "./desk/scoreboard";
export * from "./desk/board";
export * from "./desk/tape";
/** Files the GitHub run publishes on its data branch, by path on that branch -> local path. */
export function publishedFiles(st: Settings = settings()): [string, string][] {
  return [...competitors(st).flatMap(b => [[`bot/state-${b.id}.json`, botFiles(b.id).state], [`derived/bot-${b.id}.json`, botFiles(b.id).view], [`derived/shortlist-${b.id}.json`, botFiles(b.id).shortlist]] as [string, string][]),
    ["derived/competition.json", COMPETITION()], ["bot/roster.json", ROSTER()], ["bot/league.json", LEAGUE()], ["bot/runs.json", RUNS()], ["bot/desk.json", DESK()], ["bot/approvals.json", APPROVALS()], ["bot/guild.json", GUILD()], ["bot/genes.json", GENOMES()], ["bot/memory.json", MEMORY()], ["bot/books.json", BOOKS()], ...(st.competition.fanatics ? [["bot/state-fanatics.json", FAN_STATE()], ["derived/fanatics.json", FAN_VIEW()]] as [string, string][] : []), ...activeHires().map(h => [`bot/tape-${h.id}.json`, TAPE(h.id)] as [string, string])];
}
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
/** The mark on genes a bold guild hire was born with (src/bot/guild.ts boldStyle). */
const BORN = "born bold in the Players Guild"; const FAR = "style-tp-far";
export const timeframes = (st: Settings): Timeframe[] => TIMEFRAMES.filter(t => st.timeframes.includes(t));
const inView = (v: View, s: Sym) => (v === "crypto" ? s.class === "crypto" : s.class !== "crypto");
const tradedBy = (v: View, s: Sym) => (v === "crypto" ? s.class === "crypto" : s.class === "stock" || s.class === "metal");
const costFor = (st: Settings, s: Sym, tf: Timeframe) => (s.class === "crypto" && tf !== "1d" ? st.intraday.costBps : st.costBps[s.class]);
/** Open interest on Lighter by symbol (read once per refresh), for the competition bots' spread and slippage tiers. */
let OI: Record<string, number | null> = {}; let LEV_CAPS: Record<string, number | null> = {};
/** The competition bots' cost per side: by the market's open interest on Lighter (competition.costTiers), else costFor. */
const botCost = (st: Settings, s: Sym, tf: Timeframe) => tierBps(OI[s.symbol], st.competition.costTiers) ?? costFor(st, s, tf);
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
/** A check that has not ended after this long is given up (its result, if it ever comes, is not waited for), so one stuck
 *  call can never stop every later check and every order of the owner's (owner, 2026-12-04: "I hired Ravi and he didn't
 *  show up"). A normal check on the PC takes 1 to 5 minutes. */
export const STUCK_CHECK_MS = 20 * 60_000;
export function refresh(opts: { fetch?: boolean; force?: boolean; now?: number } = {}): Promise<RefreshResult> {
  if (running && runningSince && Date.now() - Date.parse(runningSince) > STUCK_CHECK_MS) { console.error(`A check started at ${runningSince} never ended; starting a new one.`); running = null; runningSince = null; }
  if (!running) { runningSince = new Date().toISOString(); const mine = doRefresh(opts).finally(() => { if (running === mine) { running = null; runningSince = null; } }); running = mine; }
  return running;
}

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
function freshBot(b: CompetitionBot, st: Settings, stamp: string, name: string, recruit: number): BotState {
  const g = st.competition.startGrant; const s = { ...newState(g, stamp), accountant: newAccountant(g, stamp, rulesOf(st)), side: b.side, persona: { name, recruit, slot: b.id }, fired: null, playbook: [] };
  s.accountant.events.push({ d: stamp, kind: "hired", badges: 0, msg: `${name} hired with a ${g} USD loan.` });
  s.log.push({ d: stamp, msg: recruit === 1 ? `${name} joins the competition with a ${g} USD grant (a loan from the accountant).` : `${name} is hired to replace the fired bot, with a fresh ${g} USD grant (a loan from the accountant).` });
  return s;
}
/** A line in the player's log whenever its charts change (audit follow-up, 2026-12-01: "Omar is not taking trades"
 *  could not be answered, because nothing showed which charts he watched when a signal came). Log only. */
/** The free trading day's end (ISO) while it lasts, else null (see Competition.freeTradingUntil). */
export const freeTrading = (st: Settings, now: number): string | null => { const u = st.competition.freeTradingUntil; return u && now < Date.parse(u) ? u : null; };
function notePlaybook(s: BotState, d: string) {
  const base = (s.playbook ?? []).filter(p => (p as PlaybookPair).core).length; const list = [...(base ? [`the desk's base system on ${base} coins`] : []), ...(s.playbook ?? []).filter(p => !(p as PlaybookPair).core).map(p => `${p.key.replace("@", " ")} (${STRATEGIES.find(x => x.id === p.id)?.name ?? p.id})`)];
  const sig = list.join("|"); if (sig === s.playbookSig) return; s.playbookSig = sig;
  s.log.push({ d, msg: list.length ? `Now watching ${(s.playbook ?? []).length} chart${(s.playbook ?? []).length === 1 ? "" : "s"}: ${list.join(", ")}.` : "Now watching no charts (its short list found nothing that passed the test)." }); if (s.log.length > 300) s.log.shift();
}
export function loadBot(b: CompetitionBot, st: Settings, now: number): BotState {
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
// Since the owner's review of 2026-12-01 the competition trades 24/7: the backtests have no pause unless weekendPause is on.
const pausedBars = (bars: { d: string }[], tf: Timeframe, cls: Sym["class"], clock?: "utc") => settings().competition.weekendPause ? bars.map(x => inWeekendPause(barEndMs(x.d, tf, clock === "utc" ? "crypto" : cls))) : undefined;
/** The desk's fade over some charts together, in the last `fade.days` days: trades, profit factor, average trade (%). */
export function fadeRecord(st: Settings, charts: { key: string; bars: Bar[]; costBps: number }[], now: number, f: { id: string; days: number } = st.competition.fade!, exits: ExitPlan = st.exits ?? DEFAULT_EXITS): { n: number; pf: number; avg: number; bars: number; won: number; lost: number } {
  const strat = STRATEGIES.find(x => x.id === f.id)!; const from = new Date(now - f.days * 864e5).toISOString().slice(0, 16); let w = 0, l = 0, n = 0, sum = 0, bars = 0;
  for (const c of charts) { bars += c.bars.filter(b => b.d >= from).length; for (const t of runBacktest(c.bars, strat, { costBps: c.costBps, maxLosingBars: st.backtest.maxLosingBars, exits }).trades) { if (t.entryDate < from) continue; n++; sum += t.retPct; if (t.retPct > 0) w += t.retPct; else l -= t.retPct; } }
  return { n, pf: l > 0 ? w / l : w > 0 ? 9 : 0, avg: n ? sum / n : 0, bars, won: w, lost: l };
}
let readOnly = false;
function shortlistFor(b: CompetitionBot, st: Settings, markets: { s: Sym; tf: Timeframe; complete: { d: string }[]; c?: { clock?: "utc" } | null }[], now: number, memo?: PickMemo): Shortlist & { sig?: string } {
  const sig = JSON.stringify([st.exits ?? DEFAULT_EXITS, st.backtest, st.selection, st.costBps, st.intraday, st.timeframes, STRATEGIES.map(x => x.id), b.side, b.lighterCrypto ?? false, b.allLighter ?? false, st.competition.costTiers, b.guild ?? null, "weekend-v3", st.competition.weekendPause ? "paused" : "24/7", st.competition.entryTimeframes ?? "all"]);
  const old = readJson<(Shortlist & { sig?: string }) | null>(botFiles(b.id).shortlist, null);
  if (old && readOnly) return old; // watching only: whoever trades picks it
  // Re-pick weekly, when the rules change, or when clearly more charts exist than at the last pick (new downloads). Not
  // when there are fewer: the PC and GitHub may hold different amounts of data and must not undo each other's pick.
  // A guild trader picks only from the charts and strategies its genes allow. (Filtered before the "more charts" test:
  // comparing the full list with the filtered count made guild traders re-pick at every check; audit, 2026-12-01.)
  // New trades open only on competition.entryTimeframes (audit, 2026-12-24), so the short list is judged on those charts;
  // a guild trader's chart speed still narrows them when it leaves something.
  const et = st.competition.entryTimeframes; if (et) markets = markets.filter(m => et.includes(m.tf));
  if (b.guild) { const mine = markets.filter(m => chartFits(`${m.s.symbol}@${m.tf}`, b.guild!) || m.tf === "1m" || m.tf === "5m"); if (mine.length) markets = mine; }
  if (old && old.sig === sig && now - Date.parse(old.pickedAt) < st.selection.refreshDays * 864e5 && markets.length <= ((old as { seen?: number }).seen ?? 0) * 1.2) return old;
  const picked = { ...pickShortlist(markets.map(m => ({ key: `${m.s.symbol}@${m.tf}`, bars: m.complete as never, opt: { costBps: botCost(st, m.s, m.tf), maxLosingBars: st.backtest.maxLosingBars, barsPerYear: barsPerYear(m.complete as never, m.s.class === "crypto" ? 365 : 252), exits: st.exits ?? DEFAULT_EXITS, paused: pausedBars(m.complete, m.tf, m.s.class, m.c?.clock) } })), st.backtest, { ...st.selection, now, side: b.side === "both" ? undefined : b.side, ...(b.guild ? { only: (id: string) => strategyFits(id, b.guild!) } : {}), memo }), sig };
  (picked as { seen?: number }).seen = markets.length;
  writeJson(botFiles(b.id).shortlist, picked);
  return picked;
}
/** Clear a halted bot after the owner's review (competition bots never halt: the accountant handles losses). */
export function resumeBot(id: string): boolean {
  const f = botFiles(id); const state = readJson<BotState | null>(f.state, null); if (!state?.halted) return false;
  const shown = readJson<{ positions: { key: string; price: number }[] } | null>(f.view, null); const prices = new Map((shown?.positions ?? []).map(p => [p.key, p.price]));
  writeJson(f.state, resume(state, k => prices.get(k), new Date().toISOString().slice(0, 16)));
  const b = readJson<Record<string, unknown> | null>(f.view, null); if (b) writeJson(f.view, { ...b, halted: null, peak: state.peak });
  return true;
}

/** What the Chart Fanatics guild needs that nobody else downloads: 15-minute candles of Lighter-only markets (indexes, oil,
 *  the euro) and the VIX's daily close. */
const VIX: Sym = { symbol: "VIX", yahoo: "^VIX", class: "index", group: "Benchmarks", traded: false };
function fanDownloads(uni: Sym[]): { fifteen: Sym[]; dailyOnly: Sym[] } { const known = new Set(uni.map(s => s.symbol)); const extra = new Map(lighterOtherExtras(uni).map(s => [s.symbol, s])); const need = [...new Set(fanCharts().filter(c => c.tf === "15m" || c.tf === "30m").map(c => c.sym))]; return { fifteen: need.filter(s => !known.has(s) && extra.has(s)).map(s => extra.get(s)!), dailyOnly: [VIX] }; }
async function doRefresh(opts: { fetch?: boolean; force?: boolean; now?: number }): Promise<RefreshResult> {
  const t0 = Date.now(); const clock = phaseClock(); const st = settings(); const uni = universe(); const now = opts.now ?? Date.now(); const at = new Date(now).toISOString(); const tfs = timeframes(st);
  // Lighter's market list first (public data only): it says which stocks and gold get Lighter's around-the-clock candles.
  // A failure there never stops the rest.
  if (opts.fetch !== false) await refreshLighter(st, now).catch(() => undefined);
  const fetchStatus = opts.fetch === false
    ? uni.flatMap(s => tfs.filter(tf => tf === "1d" || s.class !== "index").map(tf => { const c = loadCached(s.symbol, tf, s.class); return { symbol: s.symbol, tf, ok: !!c, cached: true, source: c?.source, bars: c?.bars.length, lastBar: c?.bars.at(-1)?.d, fetchedAt: c?.fetchedAt, error: c ? undefined : "no saved prices" } as FetchStatus; }))
    : await refreshPrices(uni, opts.force, now, [...((st.competition.allMarkets !== false || competitors(st).some(b => b.lighterCrypto)) ? lighterCryptoExtras(uni) : []), ...((st.competition.allMarkets !== false || competitors(st).some(b => b.allLighter)) ? lighterOtherExtras(uni) : [])],
      // Every crypto the bots may scalp, Lighter-only coins included (Binance serves their 1m and 5m since 2026-12-01).
      [...lighterScalpable(uni.filter(x => x.traded)), ...((st.competition.allMarkets !== false || competitors(st).some(b => b.lighterCrypto)) ? lighterCryptoExtras(uni) : [])], st.competition.scalpTimeframes,
      { slowMarket: !participants(st).some(b => b.view === "market"), ...(st.competition.fanatics ? fanDownloads(uni) : {}) });
  // Remote mode: the bots live on GitHub. Bring their latest state here; this PC only shows it (and evaluates charts for the screens).
  // Shared mode (settings.remote): take the newest bot state from GitHub's bot-data branch (commit = lease). If that works
  // and remote.trade is not false, this PC trades the bots too and pushes the result back with the lease (src/data/sync.ts).
  // If git is missing or GitHub cannot be reached, it only shows the bots (read from raw files), as before.
  clock.lap("download"); let lease: string | null = null; let syncError = "";
  if (st.remote?.repo && st.remote.trade !== false) { const r = await syncPull(st.remote.repo, st.remote.branch, publishedFiles(st)); lease = r.sha; syncError = r.error ?? ""; }
  const remote = st.remote?.repo && !lease ? await pullRemote(st).catch(() => null) : null;
  const trading = !st.remote?.repo || !!lease; readOnly = !trading;
  clock.lap("sync"); const live = loadLive(); let retested = 0;
  // The books first: opening them, Monday's hiring budget, and anything not written yet.
  if (trading) keepBooks(st, now, readJson<{ books?: unknown } | null>(COMPETITION(), null)?.books ?? null);
  const hungry = trading ? leagueDuties(st, now) : new Set<string>();
  // Behind the two-week reward's pace: more charts to find trades (owner, 2026-12-03).
  const behind = trading ? rewardDuties(st, now) : new Set<string>(); const behindN = st.competition.reward?.behindExtraCharts ?? 0;
  { const mk0 = Object.entries(readJson<LighterSnapshot | null>(lighterFile(), null)?.markets ?? {}); OI = Object.fromEntries(mk0.map(([k, m]) => [k, m.openInterestUsd])); LEV_CAPS = Object.fromEntries(mk0.map(([k, m]) => [k, m.maxLeverage])); }
  // The desk guard (src/bot/desk.ts): the four bots as one desk, checked before they trade.
  const stamp = new Date(now).toISOString().slice(0, 16);
  const working = competitors(st).map(b => ({ b, s: readJson<BotState | null>(botFiles(b.id).state, null) })).filter(x => x.s?.accountant && !x.s.fired);
  const desk = readJson<DeskState>(DESK(), newDesk()); desk.daily ??= {};
  const free = freeTrading(st, now);
  const compete = st.competition.compete ?? true; // compete mode (owner, 2026-12-01): busy charts, every passing strategy
  // One-time correction (2026-12-01): the wick guard removed a fake badge from Evil Catalina's replayed history (index 1047
  // to 195), which the desk read as a 12% crash: it stopped the desk and halved risk. The desk's best and today's start are
  // reset to where it is now; nothing else changes.
  if (trading && desk.rebased !== "wick-2026-12-01" && desk.index > 0) { desk.rebased = "wick-2026-12-01"; desk.high = desk.index; desk.dayStart = desk.index; desk.halved = false; if (desk.stoppedDay) desk.stoppedDay = null;
    desk.log.push({ d: stamp, msg: "Desk best reset: the 12% \"drop\" this morning came from correcting Evil Catalina's history (the wick guard removed the fake 30 Nov MON badge), not from trading. The daily stop and the risk halving it caused are lifted." }); }
  // Since the owner's review (2026-12-01) the desk index is only kept for the screens: each player has its own guard, with
  // more room the higher its tier (playerCheck, src/bot/desk.ts).
  const guard0 = trading ? deskCheck(desk, working.map(x => ({ who: `${x.b.id}#${x.s!.persona?.recruit ?? 1}`, index: x.s!.accountant!.index })), stamp, { ...st.competition.desk, dailyLossPct: 1e9, drawdownPct: 1e9, recoverPct: 1e8 }) : { stop: false, halve: false, dayPct: 0, fromHighPct: 0 };
  const guards = new Map(working.map(x => [x.b.id, trading ? playerCheck(desk, `${x.b.id}#${x.s!.persona?.recruit ?? 1}`, x.s!.persona?.name ?? x.b.name, x.s!.accountant!.index, tierOf(x.s!.accountant!, rulesOf(st)), stamp, !!free || x.b.evil?.kind === "fan") : { stop: false, halve: false, corr: false, dayPct: 0, fromHighPct: 0 }]));
  const guardOf = (id: string) => guards.get(id) ?? { stop: false, halve: false, corr: true, dayPct: 0, fromHighPct: 0 };
  // Free trading day: no desk stop and no halving until the owner's time (the desk index is still kept).
  if (free && trading && desk.freeNoted !== free) { desk.freeNoted = free; desk.stoppedDay = null; desk.log.push({ d: stamp, msg: `Free trading until ${free.slice(0, 16)} UTC: the players' daily loss stops, the drawdown halving, the correlation cap and the slippage cap are off, and every player watches ${st.competition.freeExtraCharts ?? 4} more charts. The 3:1 leverage ceiling, stop-losses, badges, the stop line and strikes stay.` }); }
  const guard = { ...guard0, stop: false, halve: false };
  if (trading) writeJson(DESK(), { ...desk, last: { ...guard, players: Object.fromEntries(guards) } });
  // The owner's decisions: requests shared through bot-data, answers kept on this PC only (src/bot/office.ts).
  const approvals = readApprovals(); let approvalsChanged = mergeAnswers(approvals);
  // Correlation cap: every bot's open positions (updated as each bot trades), and hourly closes for the correlations.
  const allSyms = Object.fromEntries([...uni, ...lighterCryptoExtras(uni), ...lighterOtherExtras(uni)].map(x => [x.symbol, x]));
  const holdings = new Map<string, { name: string; sym: string; side: "long" | "short" }[]>(competitors(st).map(b => { const s = readJson<BotState | null>(botFiles(b.id).state, null);
    return [b.id, s && !s.fired ? Object.entries(s.positions).map(([k, p]) => ({ name: s.persona?.name ?? b.name, sym: underlying(k), side: p.side })) : []]; }));
  const hours = new Map<string, Bar[]>();
  const hourBars = (sym: string): Bar[] => { let b = hours.get(sym); if (b) return b; const x = allSyms[sym]; const c = x ? (x.lighterOnly ? loadLighterOnly(sym, "1h") : loadCached(sym, "1h", x.class) ?? loadLighterOnly(sym, "1h")) : null;
    b = guardWicks((c?.bars ?? []).map(bar => ({ ...bar, d: normKey(bar.d) }))); hours.set(sym, b); return b; };
  // The prices inside each hour in their real order, from 5-minute (last 20 days) and 15-minute candles (60 days): the
  // ready-made engines trade inside the hour, and a guessed order flattered them (audit, 2026-12-24; src/bot/evil.ts).
  const insides = new Map<string, (d: string) => number[] | null>();
  const insideOf = (sym: string) => { let f = insides.get(sym); if (f) return f; const x = allSyms[sym]; const g = (c: { bars: Bar[] } | null) => guardWicks((c?.bars ?? []).map(b => ({ ...b, d: normKey(b.d) })));
    f = insideHours([{ bars: x ? g(loadScalp(sym, "5m")) : [], perHour: 12 }, { bars: x ? g(x.lighterOnly ? loadLighterOnly(sym, "15m") : loadCached(sym, "15m", x.class)) : [], perHour: 4 }]); insides.set(sym, f); return f; };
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
    fundingPerHour: () => (fundingRates[sym] ?? 0) / st.competition.fundingPeriodHours, paused: (end: number) => weekendPaused(end - 1, st.competition) }; };
  // The Players Guild (src/bot/guild.ts): a new generation of candidates every week, and the owner's hires from it.
  if (trading) {
    let guild = readJson<Guild | null>(GUILD(), null); const roster0 = readRoster(); const answers0 = readJson<Record<string, { answer: string }>>(ANSWERS(), {});
    const hiredKeys = new Set([...(roster0.guild ?? []), ...(roster0.evil ?? [])].map(h => h.key));
    const ordered = Object.entries(answers0).filter(([k, x]) => k.startsWith("hire-guild-") && x.answer === "yes" && !hiredKeys.has(k)).map(([k]) => k.replace("hire-guild-", ""));
    // A new generation every Monday, or when the weekly scouting brought new bots (its "week" changed).
    const scoutWeek = readJson<{ week?: string } | null>(join(ROOT, "config", "guild-scouting.json"), null)?.week ?? null; const KIND_OK = ["trailing", "neutral-grid", "short-grid", "dca-short"];
    const fresh = st.competition.guildFresh ?? null; const isFresh = !!fresh && guild?.fresh !== fresh;
    const fadeTryout = (world: View): Tryout => { const syms = Object.keys(OI).filter(s => allSyms[s] && (allSyms[s].class === "crypto") === (world === "crypto") && (OI[s] ?? 0) > 0 && hourBars(s).length >= 1300).sort((a, b) => (OI[b] ?? 0) - (OI[a] ?? 0)).slice(0, st.competition.fade!.charts);
      const r = fadeRecord(st, syms.map(s => ({ key: `${s}@${st.competition.fade!.tf}`, bars: aggregateUtc(hourBars(s), 240) as Bar[], costBps: botCost(st, allSyms[s], "4h") })), now);
      return { fitness: +(r.n * r.avg * Math.min(r.pf, 3) / 2).toFixed(3), trades: r.n, avgPct: +r.avg.toFixed(3), pf: +r.pf.toFixed(2), charts: syms.length }; };
    // The traders whose children may be bred: everyone of our strategists who really played, working or gone, with the
    // result of its own trading (its index) and the style genes it ended with.
    const realTraders = (): Heir[] => { const gs = readJson<GeneStore>(GENOMES(), { genomes: {} }); const styleIds = (id: string) => (gs.genomes[id]?.picks ?? []).map(p => p.id).filter(x => GENES.find(g => g.id === x)?.branch === "style");
      const lineOf = (slot: string) => (roster0.guild ?? []).find(h => h.id === slot)?.line ?? 1;
      const now1 = participants(st).map(b => { const s = readJson<BotState | null>(botFiles(b.id).state, null); return s?.accountant && !s.fired ? { name: s.persona?.name ?? b.name, genes: (b.guild ?? { side: b.side, family: "any", adx: "any", speed: "any", world: b.view }) as StrategistGenes, style: styleIds(b.id), line: lineOf(b.id), returnPct: s.accountant.index - 100, trades: wholeTrades(s.trades).length } : null; }).filter((x): x is Heir => !!x);
      const gone = roster0.fired.filter(f => f.genes && !/^(evil|guest)-/.test(f.slot)).map(f => ({ name: f.name, genes: f.genes as StrategistGenes, style: styleIds(f.slot), line: lineOf(f.slot), returnPct: f.returnPct, trades: f.trades }));
      return heirsOf([...now1, ...gone].filter(h => !h.genes.fade)); };
    const sls = (w: View) => participants(st).filter(b => b.view === w).map(b => readJson<Shortlist | null>(botFiles(b.id).shortlist, null)).filter((x): x is Shortlist => !!x);
    const regen = (refill = false) => {
      const hiredNow = new Set([...(roster0.guild ?? []), ...(roster0.evil ?? [])].map(h => h.key)); const hiredBots = (roster0.guild ?? []).map(h => h.builder).filter(Boolean) as { kind: string; sym: string }[];
      // Starting over (competition.guildFresh changed): nobody from the last set stays, except candidates the owner ordered.
      const prev = guild ? { ...guild, ...(isFresh ? { fresh: fresh! } : {}), candidates: guild.candidates.filter(c => !hiredNow.has(`hire-guild-${c.id}`) && (!isFresh || ordered.includes(c.id))) } : guild;
      const markets = Object.entries(OI).filter(([sym, oi]) => (oi ?? 0) > 0 && hourBars(sym).length >= 600).sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0)).slice(0, 12).map(([sym]) => sym);
      const builderTryout = (g: BuilderGenes): Tryout => { const r = runAngel(hourBars(g.sym), { kind: g.kind, sym: g.sym, since: new Date(now - 21 * 864e5).toISOString().slice(0, 16), recruit: 1 }, { ...replayOpts(g.sym), inside: insideOf(g.sym), dayEnd: !!st.competition.dayEndRule }, "the evil twin");
        return { fitness: +(r.resultPct + 0.5 * r.worstDropPct - 20 * r.stops).toFixed(3), trades: r.trades, avgPct: r.trades ? +(r.pnl / r.trades / st.competition.startGrant * 100).toFixed(3) : 0, pf: 0, charts: 1, resultPct: r.resultPct, worstDropPct: r.worstDropPct, stops: r.stops }; };
      guild = breed({ gen: (guild?.gen ?? 0) + 1, at: stamp, shortlists: { crypto: sls("crypto"), market: sls("market") }, markets, builderTryout, usedNames: roster0.used, prev, keep: (refill ? (prev?.candidates ?? []).map(c => c.id) : ordered).filter(id => !hiredNow.has(`hire-guild-${id}`)), max: st.competition.maxGuild, builders: true, bold: !!st.competition.guildBold, entry: st.competition.entryTimeframes, ...(st.competition.fade ? { fade: fadeTryout } : {}), heirs: realTraders(),
        // The weekly scouting (a research task writes config/guild-scouting.json): only bots on a market with enough history.
        scouted: (readJson<{ bots?: ScoutedBot[] } | null>(join(ROOT, "config", "guild-scouting.json"), null)?.bots ?? []).filter(sb => KIND_OK.includes(sb.kind) && hourBars(sb.sym).length >= 600 && !hiredBots.some(h => h.kind === sb.kind && h.sym === sb.sym)) });
      (guild as { scoutWeek?: string | null }).scoutWeek = scoutWeek; if (fresh) guild.fresh = fresh; writeJson(GUILD(), guild);
    };
    if (!guild || isFresh || now >= Date.parse(nextMondayMadrid(guild.at) + ":00Z") || (scoutWeek && (guild as { scoutWeek?: string }).scoutWeek !== scoutWeek)) regen();
    if (!guild) return Promise.reject(new Error("the guild could not be bred"));
    // A generation bred before this week's short lists were ready has empty try-outs: score those again when there is data.
    if (guild.at !== stamp && guild.candidates.some(c => c.type === "strategist" && c.tryout.trades === 0 && !(c.genes as StrategistGenes).fade)) { const lists = { crypto: sls("crypto"), market: sls("market") }; let ch = false;
      for (const c of guild.candidates) { const g = c.genes as StrategistGenes; if (c.type !== "strategist" || c.tryout.trades > 0 || g.fade) continue; const t = strategistTryout(g, lists[g.world] ?? [], 8, st.competition.entryTimeframes); if (t.trades > 0) { c.tryout = t; ch = true; } }
      if (ch) writeJson(GUILD(), guild); }
    // Hires: a strategist gets its own seat; a bot builder plays with its own loan like a hired evil twin.
    let rch = false;
    for (const c of guild.candidates) { const key = `hire-guild-${c.id}`;
      if (!ordered.includes(c.id) || (roster0.guild ?? []).some(h => h.key === key) || (roster0.evil ?? []).some(h => h.key === key) || bankOf(st).available < st.competition.startGrant || deskFull(st)) continue;
      if (c.type === "strategist") (roster0.guild ??= []).push({ id: `guild-${c.id}`, key, cand: c.id, name: c.name, genes: c.genes as StrategistGenes, hiredAt: stamp, ...(c.style ? { style: c.style } : {}), line: c.line ?? 1, ...(c.parents ? { parents: c.parents } : {}), ...(c.invented ? { invented: c.invented } : {}) });
      else { const g = c.genes as BuilderGenes; (roster0.guild ??= []).push({ id: `guild-${c.id}`, key, cand: c.id, name: c.name, genes: builderStyle(g, allSyms[g.sym]?.class === "crypto" ? "crypto" : "market"), hiredAt: stamp, builder: { kind: g.kind, sym: g.sym }, ...(c.style ? { style: c.style } : {}) }); }
      // A bold candidate brings its style genes (src/bot/guild.ts): its genome starts with them.
      if (c.style?.length) { const gs = readJson<GeneStore>(GENOMES(), { genomes: {} }); const gid = `guild-${c.id}`;
        if (!gs.genomes[gid]) { gs.genomes[gid] = { who: `${gid}|1`, picks: c.style.map(sid => ({ id: sid, at: stamp, why: BORN, by: "bot" as const })) }; writeJson(GENOMES(), gs); } }
      if (!roster0.used.includes(c.name)) roster0.used.push(c.name); rch = true; writeJson(ROSTER(), roster0);
    }
    // Someone was hired: the guild fills the place at once (a new generation, with the next scouted bot from the online
    // scouting for a bot builder; owner, 2026-12-01: "fill that position with the new guy in the guild").
    // Everyone else stays as they were: only the empty place is filled.
    if (rch) regen(true);
    // Rehires (owner 2026-12-01): a fired player with a good record comes back as a guild trader, with a new loan, its
    // name, its side and strategy genes and its DNA. Only when the bank has a grant's worth of money.
    for (const [k, x] of Object.entries(answers0)) { const m = /^rehire-(.+)-(\d+)$/.exec(k); if (!m || x.answer !== "yes") continue;
      const f = roster0.fired.find(y => y.slot === m[1] && y.recruit === +m[2]); if (!f || f.rehired || !goodRecord(f) || (roster0.guild ?? []).some(h => h.key === k) || bankOf(st).available < st.competition.startGrant || deskFull(st)) continue;
      const id = `guild-re-${f.slot}-${f.recruit}`; const genes = f.genes ?? { world: participants(st).find(p => p.id === f.slot)?.view ?? "crypto", side: participants(st).find(p => p.id === f.slot)?.side ?? "both", family: "any", adx: "any", speed: "any" } as StrategistGenes;
      (roster0.guild ??= []).push({ id, key: k, cand: `re-${f.slot}-${f.recruit}`, name: f.name, genes, hiredAt: stamp }); f.rehired = stamp;
      const gs = readJson<GeneStore>(GENOMES(), { genomes: {} }); if (gs.genomes[f.slot] && !gs.genomes[id]) { gs.genomes[id] = JSON.parse(JSON.stringify(gs.genomes[f.slot])); writeJson(GENOMES(), gs); }
      rch = true; writeJson(ROSTER(), roster0);
    }
    // Taking a firing back (owner, 2026-12-01: "I made a mistake, don't fire Lucas"): unfire-<seat>-<recruit> in the owner's
    // answers. The accountant's settlement is reversed exactly (the loan is owed again, the money handed back returns to the
    // account as cash; the positions closed by the firing stay closed), the record leaves the fired list and the seat opens.
    for (const [k, x] of Object.entries(answers0)) { const m = /^unfire-(.+)-(\d+)$/.exec(k); if (!m || x.answer !== "yes") continue;
      const seat = st.competition.bots.find(b => b.id === m[1]); const sf = botFiles(m[1]).state; const s0 = seat ? readJson<BotState | null>(sf, null) : null;
      const done = () => { const an = readJson<Record<string, { answer: string; at: string }>>(ANSWERS(), {}); delete an[k]; delete an[`fire-${m[1]}-${m[2]}`]; writeJson(ANSWERS(), an); };
      if (!s0?.fired || !s0.accountant || (s0.persona?.recruit ?? 1) !== +m[2]) { done(); continue; }
      const a = s0.accountant; const ev = [...a.events].reverse().find(e => e.kind === "fired"); const pool = ev?.equity ?? 0; const back = a.recovered ?? 0; const extra = Math.max(0, pool - back);
      a.repaid -= back; const mo = a.months[madridDay(s0.fired.at).slice(0, 7)]; if (mo) mo.repaid -= back; a.debt = back + (a.writtenOff ?? 0); a.returned = Math.max(0, (a.returned ?? 0) - extra);
      a.recovered = 0; a.writtenOff = 0; s0.cash = pool; a.lastEquity = pool; s0.peak = pool;
      a.events.push({ d: stamp, kind: "unfire", amount: -+(back + extra).toFixed(2), badges: a.badges, msg: `Back at work: the owner took back the firing of ${s0.fired.at.replace("T", " ")}. The loan of ${a.debt.toFixed(2)} USD is owed again and the ${pool.toFixed(2)} USD handed back is in the account; the positions closed then stay closed.` });
      s0.log.push({ d: stamp, msg: a.events.at(-1)!.msg }); s0.fired = null; writeJson(sf, s0);
      { const ap = readApprovals(); const left = ap.filter(x => x.id !== `hire-${m[1]}-${+m[2] + 1}`); if (left.length !== ap.length) writeJson(APPROVALS(), left); } // its recruit question is moot
      roster0.fired = roster0.fired.filter(f => !(f.slot === m[1] && f.recruit === +m[2])); roster0.closed = (roster0.closed ?? []).filter(id => id !== m[1]); rch = true; writeJson(ROSTER(), roster0); done();
    }
    // A recruit question for a seat whose player is working again is moot (owner, 2026-12-02: Lucas came back but the
    // Accountant still asked to replace him; bot-data had brought the old question back).
    { const ap = readApprovals(); const left = ap.filter(x => x.kind !== "hire" || !!readJson<BotState | null>(botFiles(x.slot).state, null)?.fired); if (left.length !== ap.length) writeJson(APPROVALS(), left); }
    // Bot builders hired before 30 Nov played as engines; they become participants, keeping their names, loans and books.
    for (const h of (roster0.evil ?? []).filter(x => x.of === "guild" && !x.firedAt)) {
      const sf = botFiles(h.id).state; const old = readJson<(BotState & { evil?: unknown }) | null>(sf, null); const genes = builderStyle(h, h.view ?? "crypto");
      if (old) { delete old.evil; old.side = genes.side; old.playbook = []; old.log.push({ d: stamp, msg: `${h.name} now trades like the other participants (${genes.family === "trend" ? "trend" : "range"} strategies, ${genes.side === "both" ? "both directions" : genes.side}), instead of its ${h.kind} engine on ${h.sym}.` }); writeJson(sf, old); }
      (roster0.guild ??= []).push({ id: h.id, key: h.key, cand: h.id.replace(/^guild-/, ""), name: h.name, genes, hiredAt: h.hiredAt, builder: { kind: h.kind, sym: h.sym } });
      roster0.evil = (roster0.evil ?? []).filter(x => x !== h); rch = true;
    }
    if (rch) writeJson(ROSTER(), roster0);
  }
  // What the desk learned from its closed trades (src/bot/memory.ts): only charts new trades may open on.
  const learnt = (key: string) => { const tf = tfOf(key); const et = st.competition.entryTimeframes; return !et || et.includes(tf) || tf === st.competition.fade?.tf; };
  let memory = readJson<Memory>(MEMORY(), { trades: [] });
  if (trading) { const ids = new Map<string, string>(competitors(st).filter(b => !b.evil).map(b => [b.id, b.name])); if (!memory.trades.length) for (const h of readRoster().guild ?? []) ids.set(h.id, h.name); // the first time, the players who left teach too
    memory = remember(memory, [...ids].map(([id, name]) => { const s = readJson<BotState | null>(botFiles(id).state, null); return s ? { name: s.persona?.name ?? name, trades: s.trades, open: Object.entries(s.positions).map(([k, p]) => `${k}|${p.entryDate}`) } : null; }).filter((x): x is NonNullable<typeof x> => !!x), learnt, now); writeJson(MEMORY(), memory); }
  const desksWins = winners(memory, now), desksMistakes = new Map(mistakes(memory, now).map(m => [m.what, m]));
  clock.lap("league, desk, guild");
  // The charts of both worlds, loaded once (the Global terminal gene lets a player trade the other world's charts too).
  const chartsOf = (v: View) => uni.filter(x => inView(v, x)).flatMap(s => tfs.filter(tf => s.class !== "index" || tf === "1d").map(tf => {
      const c0 = loadCached(s.symbol, tf, s.class); const c = c0 ? { ...c0, bars: guardWicks(c0.bars) } : c0;
      return { s, tf, c, ...(c ? splitComplete(c.bars, c.clock === "utc" ? "crypto" : s.class, c.meta, now, tf) : { complete: [], partial: null }) };
    }));
  const allCharts = { market: chartsOf("market"), crypto: chartsOf("crypto") } as Record<View, ReturnType<typeof chartsOf>>;
  const lighterTradable = st.lighter?.prices24h === false ? null : lighterIds(uni);
  const tradesIn = (v: View, x: Sym) => tradedBy(v, x) && (v === "crypto" || !lighterTradable || lighterTradable[x.symbol] != null);
  // Everything on Lighter for everyone (owner, 2026-12-11: "we have to open the chance to all players to find their own
  // stocks or crypto; now every participant can choose everything that is in Lighter"): each world's tradable charts, its
  // Lighter-only extras (crypto: every Lighter coin; market: every other Lighter market) and its 1m/5m scalping charts are
  // built once here, and every player's short list is picked from both worlds.
  const allMarkets = st.competition.allMarkets !== false;
  const wide = (b: CompetitionBot) => allMarkets || !!(b.lighterCrypto || b.allLighter || b.view === "crypto");
  const worldOf = (v: View) => {
    const extras = !participants(st).some(b => (allMarkets || b.view === v) && wide(b)) ? [] : v === "crypto" ? lighterCryptoExtras(uni) : lighterOtherExtras(uni);
    const extraCharts = extras.flatMap(s => ((v === "crypto" ? ["15m", "30m", "1h", "4h"] : ["1h", "4h"]) as Timeframe[]).filter(tf => tfs.includes(tf)).map(tf => { const c0 = loadLighterOnly(s.symbol, tf); const c = c0 ? { ...c0, bars: guardWicks(c0.bars) } : null; return c ? { s, tf, c, ...splitComplete(c.bars, "crypto", c.meta, now, tf) } : null; }).filter(<T,>(x: T | null): x is T => !!x));
    const scalpCharts = [...lighterScalpable(uni.filter(x => inView(v, x) && tradesIn(v, x))), ...(v === "crypto" ? extras : [])].flatMap(s => st.competition.scalpTimeframes.map(tf => { const c0 = loadScalp(s.symbol, tf); const c = c0 ? { ...c0, bars: guardWicks(c0.bars) } : null; return c ? { s, tf: tf as Timeframe, c, ...splitComplete(c.bars, "crypto", c.meta, now, tf) } : null; }).filter(<T,>(x: T | null): x is T => !!x));
    return { extras, extraCharts, scalpCharts, tradable: allCharts[v].filter(m => tradesIn(v, m.s)) };
  };
  const worlds = { market: worldOf("market"), crypto: worldOf("crypto") } as Record<View, ReturnType<typeof worldOf>>;
  const otherMarket = (v: View): Record<string, MarketView> => { const o = worlds[v === "crypto" ? "market" : "crypto"];
    return Object.fromEntries([...o.tradable, ...o.scalpCharts, ...(allMarkets ? o.extraCharts : [])].filter(m => m.complete.length)
      .map(m => [`${m.s.symbol}@${m.tf}`, { cls: m.s.class, group: m.s.group, tf: m.tf, complete: m.complete, partial: m.partial, ...(m.c?.clock ? { clock: m.c.clock } : {}) }])); };
  // The desk's 4-hour fade (competition.fade): judged on the most liquid markets together, by its own trades of the last
  // months. Computed once per check; every number comes from bars that had closed.
  const fade = (() => { const f = st.competition.fade; const none = { pairs: [] as PlaybookPair[], pf: 0, trades: 0 }; const strat = f ? STRATEGIES.find(x => x.id === f.id) : undefined; if (!f || !strat) return none;
    const seenSym = new Set<string>(); const charts = [...worlds.market.tradable, ...worlds.crypto.tradable, ...worlds.market.extraCharts, ...worlds.crypto.extraCharts].filter(m => m.tf === f.tf && m.complete.length >= 300 && !seenSym.has(m.s.symbol) && seenSym.add(m.s.symbol))
      .sort((a, b) => (OI[b.s.symbol] ?? 0) - (OI[a.s.symbol] ?? 0) || (a.s.symbol < b.s.symbol ? -1 : 1)).slice(0, f.charts);
    const { n, pf, avg, bars } = fadeRecord(st, charts.map(m => ({ key: m.s.symbol, bars: m.complete as Bar[], costBps: botCost(st, m.s, m.tf) })), now); if (n < 20 || pf < f.minPF) return { ...none, pf, trades: n };
    const rate = bars ? n / bars : 0; return { pf, trades: n, pairs: charts.map(m => ({ key: `${m.s.symbol}@${f.tf}`, id: f.id, name: strat.name, testTrades: n, testPF: +pf.toFixed(3), testAvgPct: avg, score: 0, rate, ids: [f.id], perDay: +(rate * 6).toFixed(2) })) }; })();
  // The desk's base system (competition.core): each sleeve on every Lighter crypto that is cheap enough to trade, and its own
  // record there over the last months, which decides its size (never whether one chart may trade: that is mostly luck).
  const core = (() => { const c = st.competition.core; const all = [...worlds.crypto.tradable, ...worlds.crypto.extraCharts]; const own = new Set((c?.sleeves ?? []).flatMap(q => q.symbols ?? []));
    const sleeves = (c?.sleeves ?? []).map(q => { const seenSym = new Set<string>(); const exits: ExitPlan = q.exits === "single" ? { mode: "single", tpR: [], fractions: [], trailAtr: 0 } : st.exits ?? DEFAULT_EXITS;
      const charts = all.filter(m => m.tf === q.tf && m.s.class === "crypto" && m.complete.length >= 300 && (q.symbols ? q.symbols.includes(m.s.symbol) : !own.has(m.s.symbol)) && botCost(st, m.s, m.tf) <= q.maxCostBps && !seenSym.has(m.s.symbol) && seenSym.add(m.s.symbol)).sort((a, b) => (a.s.symbol < b.s.symbol ? -1 : 1));
      const input = charts.map(m => ({ key: m.s.symbol, bars: m.complete as Bar[], costBps: botCost(st, m.s, m.tf) })); const rec = q.ids.map(id => ({ id, r: fadeRecord(st, input, now, { id, days: c!.days }, exits) }));
      const n = rec.reduce((t, x) => t + x.r.n, 0), won = rec.reduce((t, x) => t + x.r.won, 0), lost = rec.reduce((t, x) => t + x.r.lost, 0); const pf = lost > 0 ? won / lost : won > 0 ? 9 : 0; const rates = Object.fromEntries(rec.map(x => [x.id, x.r.bars ? x.r.n / x.r.bars : 0]));
      return { q, exits, pf, trades: n, scale: n >= 20 && pf < c!.minPF ? c!.weakScale : 1, pairs: charts.map(m => ({ key: `${m.s.symbol}@${q.tf}`, id: q.ids[0], name: STRATEGIES.find(x => x.id === q.ids[0])?.name ?? q.ids[0], testTrades: n, testPF: +pf.toFixed(3), testAvgPct: n ? (won - lost) / n : 0, score: 0, rate: rates[q.ids[0]], rates, ids: q.ids, core: true })) }; });
    return { sleeves, on: sleeves.some(x => x.pairs.length) }; })();
  const coreSyms = new Set(core.sleeves.flatMap(x => x.pairs.map(p => underlying(p.key))));
  if (core.on && trading) { const d = readJson<DeskState | null>(DESK(), null); if (d) { d.core = { at: stamp, sleeves: core.sleeves.map(x => ({ name: x.q.name, charts: x.pairs.length, trades: x.trades, pf: +x.pf.toFixed(2), scale: x.scale })) }; writeJson(DESK(), d); } }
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
    // Since the review of 2026-12-01 every crypto player trades every crypto Lighter lists ("they should all be the same").
    // Since 2026-12-11 the extras and scalping charts come from `worlds` (built once, both worlds); every player may pick from both.
    const { extras, extraCharts, scalpCharts } = worlds[v]; const ow = worlds[v === "crypto" ? "market" : "crypto"];
    const otherAll = allMarkets ? [...ow.tradable, ...ow.scalpCharts, ...ow.extraCharts] : [];
    const bots = participants(st).filter(b => b.view === v).map(b => ({ b, state: loadBot(b, st, now), shortlist: shortlistFor(b, st, [...charts.filter(m => botTrades(m.s)), ...scalpCharts, ...(wide(b) ? extraCharts : []), ...otherAll], now, pickMemo) }));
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
    // Paper competition leverage (owner, 2026-12-03, invariant 8 note): up to competition.leverage.max per trade and in total.
    const lvs = st.competition.leverage; const stBot: Settings = { ...st, bot: { ...st.bot, riskPctPerTrade: st.competition.riskPctPerTrade, maxDrawdownPct: 0,
      ...(lvs ? { maxLeverage: lvs.max, lev: { ...lvs, baseRisk: st.competition.riskPctPerTrade, caps: LEV_CAPS } } : {}) } };
    const side = (id: string) => STRATEGIES.find(x => x.id === id)?.side;
    const scalpMarket: Record<string, MarketView> = Object.fromEntries(scalpCharts.map(m => [`${m.s.symbol}@${m.tf}`, { cls: m.s.class, group: m.s.group, tf: m.tf, complete: m.complete, partial: m.partial, clock: "utc" as const }]));
    const extraMarket: Record<string, MarketView> = Object.fromEntries(extraCharts.map(m => [`${m.s.symbol}@${m.tf}`, { cls: m.s.class, group: m.s.group, tf: m.tf, complete: m.complete, partial: m.partial, clock: "utc" as const }]));
    for (const s of extras) byKey[s.symbol] = s;
    for (const s of allMarkets ? ow.extras : []) byKey[s.symbol] ??= s; // the other world's Lighter markets: their costs
    const fullMarket = { ...market, ...scalpMarket, ...extraMarket }; const baseMarket = { ...market, ...scalpMarket };
    const always = { weekendPause: !!st.competition.weekendPause, dayEnd: !!st.competition.dayEndRule }; // 24/7, no day-end rule (review 2026-12-01)
    const run = (st2: Settings, s: BotState, mk: Record<string, MarketView>, allowed: Record<string, string[]>, desk?: { id: string }, extra: Partial<BotOpts> = {}) => step(s, mk, allowed, st2, { now, costBps: k => botCost(st, byKey[underlying(k)], tfOf(k)), lookup: twinStrategy, funding: fundingOf, maxSlipAtr: free ? 0 : st.competition.maxSlipAtr, ...always, ...extra,
      // The guard's rules apply to the real players, not to their random twins (a twin only measures luck): its own daily
      // stop, and the correlation cap for rookies only.
      ...(desk ? { flatten: guardOf(desk.id).stop ? "player-stop" : undefined, blocked: free || !guardOf(desk.id).corr ? undefined : (k: string, side: "long" | "short") => correlationBlock(underlying(k), side, [...holdings].filter(([id]) => id !== desk.id).flatMap(([, h]) => h), corrOf, st.competition.desk.maxCorrelation) } : {}) });
    // Drawdown rule: half the risk per trade while this player is too far under its best (the room grows with its tier).
    const stDeskOf = (id: string): Settings => guardOf(id).halve ? { ...stBot, bot: { ...stBot.bot, riskPctPerTrade: stBot.bot.riskPctPerTrade / 2 } } : stBot;
    // Bots with a fixed side choose first; a free bot (side "both") may not copy a chart-and-strategy pair another bot of
    // its world already trades, so every bot plays its own game.
    const order = [...bots].sort((p, q) => Number(p.b.side === "both") - Number(q.b.side === "both")); const taken = new Set<string>();
    // ---- Genes that trade (devils, angels, and the players hired from them) ----
    const geneStore = readJson<GeneStore>(GENOMES(), { genomes: {} }); let genesChanged = false; const answersNow = readJson<Record<string, { answer: string }>>(ANSWERS(), {});
const genomeOf = (id: string) => (geneStore.genomes[id]?.picks ?? []).map(p => p.id);
    const today = madridDay(stamp); const famOf = (id: string) => (STRATEGIES.find(x => x.id === id) as { family?: string } | undefined)?.family;
    const adxMemo = new Map<string, number>(); const adxNow = (k: string, m: MarketView) => { if (!adxMemo.has(k)) { const b = m.complete.slice(-120); const a = adxSeries(b.map(x => x.h), b.map(x => x.l), b.map(x => x.c), 14); adxMemo.set(k, a[a.length - 1] ?? NaN); } return adxMemo.get(k)!; };
    const mayEnter = (k: string) => !st.competition.entryTimeframes || st.competition.entryTimeframes.includes(tfOf(k));
    const slOf = (id: string) => readJson<Shortlist | null>(botFiles(id).shortlist, null);
    /** Replay some charts from `from` to now on a fresh 250 account: the result in % (the angel's lessons, the Quant lab). */
    const replayPct = (settings2: Settings, allowed: Record<string, string[]>, mk: Record<string, MarketView>, from: number, extra: Partial<BotOpts> = {}) => {
      const t: BotState = { ...newState(st.competition.startGrant, new Date(from).toISOString().slice(0, 16)), weekends: true };
      for (const k of Object.keys(allowed)) { const m = mk[k]; if (!m) continue; const prior = m.complete.filter(x => barEndMs(x.d, tfOf(k), m.clock === "utc" ? "crypto" : m.cls) <= from).at(-1); if (prior) t.last[k] = prior.d; }
      run(settings2, t, mk, allowed, undefined, extra); const e = equityOf(t, k => mk[k]?.partial?.c ?? mk[k]?.complete.at(-1)?.c); return (e / st.competition.startGrant - 1) * 100 - (e <= st.competition.startGrant / 2 ? 50 : 0); };
    /** Sizing and exits with the genes: Hot hand, Cool head, Award investor, Safe exit, Let it run, Iron nerves. Leverage never changes. */
    const geneSettings = (ids: string[], base: Settings, s: BotState): Settings => { const x = expression(ids); const last = wholeTrades(s.trades).sort((p, q) => (p.exitDate < q.exitDate ? -1 : 1)); const sty = styleOf(ids, !!s.accountant && debtFree(s.accountant) && !st.competition.ownMoney);
      const plan0 = base.exits ?? DEFAULT_EXITS; const plan = { ...plan0, ...(sty.trailAtr ? { trailAtr: sty.trailAtr } : {}), ...(sty.tpScale !== 1 && plan0.mode === "ladder" ? { tpR: plan0.tpR.map(t => +(t * sty.tpScale).toFixed(3)) } : {}) };
      // The style genes set the base risk (Careful 1.5%, Bold 2.5% or 3% with the loan repaid); a desk halving still halves it.
      const own = !!s.accountant && debtFree(s.accountant) ? st.competition.ownMoney ?? null : null;
      let r = sty.riskPct != null ? sty.riskPct * base.bot.riskPctPerTrade / st.competition.riskPctPerTrade : base.bot.riskPctPerTrade; if (x.hotHand && last.length >= 2 && last.slice(-2).every(t => t.pnl > 0)) r *= 1.25; if (x.coolHead && last.length >= 3 && last.slice(-3).every(t => t.pnl <= 0)) r /= 2;
      if (x.award && s.accountant?.badges) r *= 1 + Math.min(0.5, 0.1 * s.accountant.badges);
      // Its own money (owner, 2026-12-24): the loan is repaid, so every trade is bigger and may use more leverage.
      if (own) r *= own.size; const botSet = { ...base.bot, riskPctPerTrade: Math.min(5, r), ...(own && base.bot.lev ? { lev: { ...base.bot.lev, boost: own.leverage } } : {}) };
      if (plan.mode !== "ladder") return { ...base, bot: botSet, exits: plan };
      const fr = x.safeExit ? [1 / 2, 1 / 4, 1 / 4] : plan.fractions; const exits = { ...plan, fractions: x.letRun ? fr.slice(0, 2) : fr, tpR: x.letRun ? plan.tpR.slice(0, 2) : plan.tpR, slR: x.ironNerves ? [0.35, 0.6] : plan.slR };
      return { ...base, bot: botSet, exits }; };
    /** Probe charts (owner review 2026-12-01: "they should probe strategies and different ticks ... make mistakes and be
     *  fired or get better"). Each player keeps up to competition.probes pairs under test: a chart it does not trade with a
     *  strategy of its side, chosen by chance (the same on the PC and GitHub). A probe trades at half risk; after 3 whole
     *  trades it is kept when they made money (it becomes one of the player's own pairs, at full risk) and dropped when
     *  they lost; a probe with no trade in 7 days is swapped. Kept pairs: the 8 newest. */
    const probesFor = (b: CompetitionBot, s: BotState, mk: Record<string, MarketView>, playbook: PlaybookPair[], sides: string[]) => {
      const want = st.competition.probes ?? 3; const list = (s.probes ??= []); const week = mondayOf(now);
      const note = (msg: string) => { s.log.push({ d: stamp, msg }); if (s.log.length > 300) s.log.shift(); };
      for (const pz of list.filter(q => q.status === "testing" && !mayEnter(q.key))) { pz.status = "expired"; pz.ended = stamp; } // no new trades on this chart speed any more
      for (const pz of list.filter(q => q.status === "testing")) {
        const w = wholeTrades(s.trades.filter(t => t.symbol === pz.key && t.strategyId === pz.id && t.entryDate >= pz.since)); pz.trades = w.length; pz.pnl = +w.reduce((t, x) => t + x.pnl, 0).toFixed(2);
        const name = STRATEGIES.find(q => q.id === pz.id)?.name ?? pz.id; const label = pz.key.replace("@", " ");
        if (w.length >= 3) { pz.status = pz.pnl > 0 ? "kept" : "dropped"; pz.ended = stamp; note(pz.pnl > 0 ? `Probe kept: ${name} on ${label} made ${pz.pnl.toFixed(2)} in ${w.length} trades; it is one of my pairs now.` : `Probe dropped: ${name} on ${label} lost ${(-pz.pnl).toFixed(2)} in ${w.length} trades. A mistake I won't repeat.`); }
        else if (!w.length && now - Date.parse(pz.since + ":00Z") > 7 * 864e5 && !Object.keys(s.positions).includes(pz.key)) { pz.status = "expired"; pz.ended = stamp; note(`Probe swapped: ${name} on ${label} gave no trade in 7 days.`); }
      }
      const kept = list.filter(q => q.status === "kept").slice(-8); const tried = new Set(list.map(q => `${q.key}|${q.id}`));
      const busy = new Set([...playbook.map(p => underlying(p.key)), ...kept.map(q => underlying(q.key))]);
      const charts = Object.keys(mk).filter(k => !busy.has(underlying(k)) && mk[k].complete.length >= 300 && !/@1d$/.test(k) && mayEnter(k)).sort();
      const strats = STRATEGIES.filter(q => sides.includes(q.side));
      let testing = list.filter(q => q.status === "testing");
      for (let i = 0; testing.length < want && charts.length && strats.length && i < 40; i++) {
        const k = charts[Math.floor(unitHash(`${b.id}|${week}|chart|${i}`) * charts.length)]; const q = strats[Math.floor(unitHash(`${b.id}|${week}|strat|${i}`) * strats.length)];
        if (tried.has(`${k}|${q.id}`) || testing.some(t => underlying(t.key) === underlying(k))) continue;
        list.push({ key: k, id: q.id, since: stamp, status: "testing", trades: 0, pnl: 0 }); tried.add(`${k}|${q.id}`); testing = list.filter(z => z.status === "testing");
        note(`Probe started: ${q.name} on ${k.replace("@", " ")} (not proven yet, so half the usual risk).`);
      }
      if (list.length > 60) s.probes = [...list.filter(q => q.status === "testing" || q.status === "kept"), ...list.filter(q => q.status !== "testing" && q.status !== "kept").slice(-30)];
      const add: Record<string, string[]> = {}; const half = new Set<string>();
      for (const q of [...kept, ...testing]) { if (!mk[q.key] || !mayEnter(q.key)) continue; (add[q.key] ??= []).push(q.id); if (q.status === "testing") half.add(q.key); }
      return { add, half };
    };
    /** Everything a set of genes changes for one player: its charts (Second screen, Satellite feed, Scalper's keyboard,
     *  Global terminal, Hedge fund, Quant lab), its strategies on each chart (Market reader, Regime master, Second opinion,
     *  Spread sense, Funding sense), its sizing and exits (geneSettings), and Pyramid. */
    const genePlan = (b: CompetitionBot, ids: string[], s: BotState, mkBase: Record<string, MarketView>, base: Settings) => {
      // Owner, 2026-12-01: "all of them can choose between stocks, gold or cryptos": every player sees both worlds (what the Global terminal gene gave).
      const x = { ...expression(ids), global: true }; const ov: View = v === "crypto" ? "market" : "crypto"; const mk = x.global ? { ...mkBase, ...otherMarket(v) } : mkBase;
      const sides = x.hedge || b.side === "both" ? ["long", "short"] : [b.side];
      const seats = (w: View) => participants(st).filter(o => o.view === w && !o.kin && o.id !== b.id).map(o => o.id);
      // Shared strategies (owner review 2026-12-01: "they should all be the same and share their strategies"): every player
      // draws on the short lists of every player of its world (its own first), and of the other world with Global terminal.
      const pools = [b.id, ...seats(v), ...(x.global ? seats(ov) : [])].map(slOf).filter((q): q is Shortlist => !!q);
      const seen = new Set<string>(); const pairs = pools.flatMap(sl => rankPairs(sl)).filter(p => { const k = `${p.key}|${p.id}`; if (seen.has(k)) return false; seen.add(k); return true; })
        .filter(p => sides.includes(side(p.id) ?? "") && mayEnter(p.key) && !!mk[p.key] && !!byKey[underlying(p.key)]).sort((p, q) => q.score - p.score);
      // With the base system on, these are the player's lab: not on its coins, and only where a trade is cheap (audit 2026-12-30:
      // entering at random lost 0.32% a trade over all markets and nothing where a side costs 8 bps or less).
      const C = core.on ? st.competition.core! : null;
      if (C) pairs.splice(0, pairs.length, ...pairs.filter(p => !coreSyms.has(underlying(p.key)) && botCost(st, byKey[underlying(p.key)], tfOf(p.key)) <= C.labMaxCostBps));
      // A guild trader plays the family of strategies it was hired for (audit, 2026-12-24: every hire drew the same shared
      // list, so they all held the same trades and lost together), as long as that leaves it six markets.
      if (b.guild && !b.kin) { const own = pairs.filter(p => strategyFits(p.id, { ...b.guild!, adx: b.guild!.adx === "only" ? "any" : b.guild!.adx })); if (new Set(own.map(p => underlying(p.key))).size >= 6) pairs.splice(0, pairs.length, ...own); }
      if (compete) pairs.splice(0, pairs.length, ...busyOrder(pairs));
      // Learning from wins, its own and the other traders': charts whose strategy is winning on the desk come first.
      if (desksWins.length) { const w = (p: PlaybookPair) => (p.ids ?? [p.id]).some(id => desksWins.some(x => x.what === id)); pairs.splice(0, pairs.length, ...pairs.filter(w), ...pairs.filter(p => !w(p))); }
      const sty = styleOf(ids, !!s.accountant && debtFree(s.accountant));
      if (sty.scalpFirst) pairs.splice(0, pairs.length, ...pairs.filter(p => /@(1m|5m)$/.test(p.key)), ...pairs.filter(p => !/@(1m|5m)$/.test(p.key)));
      const n = (C ? C.labCharts : st.competition.maxCharts + (free ? st.competition.freeExtraCharts ?? 4 : 0)) + x.extraCharts + (hungry.has(b.id) ? st.competition.hungryExtraCharts : 0) + (behind.has(b.id) ? behindN : 0); const unique = (list: PlaybookPair[], k: number) => { const out: PlaybookPair[] = []; const syms = new Set<string>(); for (const p of list) { const u = underlying(p.key); if (syms.has(u)) continue; syms.add(u); out.push(p); if (out.length >= k) break; } return out; };
      let playbook = unique(pairs, n);
      // Scalper's keyboard: two more charts, for 1- and 5-minute scalping only (everyone may scalp since 2026-12-01).
      if (x.scalp) { const held = new Set(playbook.map(p => underlying(p.key))); for (const p of pairs) { if (playbook.length >= n + 2) break; if (/@(1m|5m)$/.test(p.key) && !held.has(underlying(p.key))) { playbook.push(p); held.add(underlying(p.key)); } } }
      if (x.quant) { // Quant lab: once a day, replay the last 7 days of its best pairs one by one and keep what works now
        if (s.quant?.day !== today || !s.quant.picks.some(q => mayEnter(q.key))) { const from = now - 7 * 864e5; const tried = unique(pairs, 3 * n).map(p => ({ p, pct: replayPct(base, { [p.key]: [p.id] }, mk, from) })).sort((a, b2) => b2.pct - a.pct);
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
        // Compete mode: every passing strategy on this chart may enter (Regime master and Funding sense still filter them).
        const others = compete && !x.agree ? pairs.filter(q => q.key === p.key && q.id !== id && sides.includes(side(q.id) ?? "")).map(q => q.id)
          .filter(q => !x.regime || !famOf(q) || famOf(q) === famOf(id)).filter(q => !(x.fundingSense && f && (side(q) === "long" ? f > 0 : f < 0))) : [];
        const list = [withAdx(id), ...others.map(withAdx)];
        if (x.agree) { const second = pairs.find(q => q.key === p.key && q.id !== id && side(q.id) === side(id)); if (second) list.push(withAdx(second.id)); }
        allowed[p.key] = [...new Set(list)]; }
      // The desk's 4-hour fade: a specialist trades it on every liquid market of its world and nothing else while it works;
      // everyone else who may trade its side gets a few of its charts at half risk (a different few for each player).
      const fadeHalf = new Set<string>();
      if (!C && fade.pairs.length && sides.includes(side(fade.pairs[0].id) ?? "")) {
        const here = fade.pairs.filter(p => mk[p.key] && byKey[underlying(p.key)]);
        const mine = b.guild?.fade ? here.filter(p => (byKey[underlying(p.key)].class === "crypto") === (b.guild!.world === "crypto"))
          : [...here].sort((p, q) => unitHash(`${b.id}|fade|${p.key}`) - unitHash(`${b.id}|fade|${q.key}`)).slice(0, st.competition.fade!.share);
        if (b.guild?.fade && mine.length) { for (const k of Object.keys(allowed)) delete allowed[k]; playbook = []; }
        for (const p of mine) { if (playbook.some(q => underlying(q.key) === underlying(p.key))) continue; playbook = [...playbook, p]; allowed[p.key] = [p.id]; if (!b.guild?.fade) fadeHalf.add(p.key); }
      }
      // The desk's base system: every player trades every sleeve, on the sides it may trade. A fade specialist trades nothing else.
      const gset = geneSettings(ids, base, s); const coreCharts: NonNullable<BotOpts["core"]>["charts"] = {};
      if (C) { if (b.guild?.fade) { for (const k of Object.keys(allowed)) delete allowed[k]; playbook = []; }
        // Its risk genes, own money and a guard's halving move the size of the base system too, within maxGene.
        const gene = Math.max(0.5, Math.min(C.maxGene, gset.bot.riskPctPerTrade / st.competition.riskPctPerTrade));
        for (const sl of core.sleeves) { const mineIds = sl.q.ids.filter(id => sides.includes(side(id) ?? "")); if (!mineIds.length) continue;
          const add = sl.pairs.filter(p => mk[p.key] && byKey[underlying(p.key)]).map(p => ({ ...p, id: mineIds[0], ids: mineIds, name: STRATEGIES.find(q => q.id === mineIds[0])?.name ?? mineIds[0], rate: p.rates[mineIds[0]] })); playbook = [...add, ...playbook];
          for (const p of add) { allowed[p.key] = mineIds; coreCharts[p.key] = { ids: mineIds, riskPct: sl.q.riskPct * sl.scale * gene, exits: sl.exits }; } } }
      // Probes (owner review 2026-12-01): untested chart-and-strategy pairs at half risk; the ones that made money are kept.
      const pr = s.accountant ? probesFor(b, s, mk, playbook, sides) : { add: {}, half: new Set<string>() };
      for (const [k, list] of Object.entries(pr.add)) if (!C || !coreSyms.has(underlying(k))) allowed[k] = [...new Set([...(allowed[k] ?? []), ...list])];
      // Learning from mistakes: a chart whose every strategy here has been losing on the desk trades at half size until it recovers.
      const careful = new Set(Object.keys(allowed).filter(k => !coreCharts[k] && allowed[k].length > 0 && allowed[k].every(id => desksMistakes.has(`${k}|${id}`))));
      const labScale = C?.labScale ?? 1;
      return { mk, allowed, playbook, careful, settings: gset, opts: { ...(C && Object.keys(coreCharts).length ? { core: { charts: coreCharts, grossX: C.grossX } } : {}), agree: x.agree, pyramid: x.pyramid, fastR: sty.fastR, fastExit: sty.fastExit, ...(sty.slipAtr != null && !free ? { maxSlipAtr: sty.slipAtr } : {}), ...(C || pr.half.size || fadeHalf.size || careful.size ? { riskScale: (k: string) => (coreCharts[k] ? 1 : labScale * (pr.half.has(k) || fadeHalf.has(k) || careful.has(k) ? 0.5 : 1)) } : {}) } as Partial<BotOpts> };
    };
    const freshLife = () => ({ ...newState(st.competition.startGrant, stamp), weekends: true });
    const ROM = ["", "", " II", " III", " IV", " V", " VI", " VII", " VIII", " IX", " X"];
    const kinName = (kind: "devil" | "angel", who: string, gen: number) => `${kind === "devil" ? "Evil" : "Angel"} ${who}${ROM[gen] ?? ` ${gen}`}`;
    /** One devil or angel check: step it with its genes on its participant's charts; liquidated at half its 250, the next one is born. */
    const lineage = (b: CompetitionBot, state: BotState, mk: Record<string, MarketView>) => {
      delete state.clones; const who = state.persona?.name ?? b.name; const recruit = state.persona?.recruit ?? 1; const g0 = geneStore.genomes[b.id];
      const base = genomeOf(b.id), era = g0?.era ?? 0; const total = Math.max(g0?.total ?? 2, base.reduce((t, id) => t + (GENES.find(x => x.id === id)?.cost ?? 0), 0)); const grant = st.competition.startGrant;
      const L = (state.lineage && state.lineage.recruit === recruit ? state.lineage : (state.lineage = { recruit, gen: 0, past: [] }));
      // A hired devil has its own angel, grown from its genes (owner, 2026-12-04: "when you put Evil Lucas to work you assigned
      // an angel to Lucas; you should also add an angel to his devil that was hired", then "the angel goes to Evil Lucas").
      // Its line only has angels; the participant it came from gets a new devil.
      const ownDevil = b.kin === "devil"; const kinOf = ownDevil ? (readRoster().guild ?? []).find(h => h.id === b.id)?.of : undefined;
      const kinWho = ownDevil ? (readJson<BotState | null>(kinOf ? botFiles(kinOf).state : "", null)?.persona?.name ?? participants(st).find(x => x.id === kinOf)?.name ?? who.replace(/^Evil /, "")) : who;
      const taken = new Set([...(readRoster().evil ?? []).map(h => h.name), ...(readRoster().guild ?? []).map(h => h.name), ...L.past.map(p => p.name)]);
      const freeName = (kind: "devil" | "angel", n: number) => { while (taken.has(kinName(kind, kinWho, n))) n++; return kinName(kind, kinWho, n); };
      const born = (kind: "devil" | "angel", genes: string[], why: string) => { L.gen++; L.cur = { kind, gen: L.gen, name: freeName(kind, L.past.filter(p => p.kind === kind).length + 1), genes, born: stamp, why, s: freshLife(), lessons: [] }; };
      const newAngel = (why: string) => { born("angel", base, why); L.cur!.from = b.id; };
      // The participant's angel that was grown from a devil it had hired moves to that devil (once, for angels made before).
      if (!ownDevil && L.cur?.kind === "angel" && L.cur.from) {
        // This check holds every player's state in memory (order): change that copy too, or its own turn would write back
        // the old one.
        const hk = (readRoster().guild ?? []).find(h => h.id === L.cur!.from && h.kin === "devil" && !h.firedAt); const ds = hk ? (order.find(x => x.b.id === hk.id)?.state ?? readJson<BotState | null>(botFiles(hk.id).state, null)) : null;
        if (hk && ds && !ds.fired) {
          if (!ds.lineage?.cur) { ds.lineage = { recruit: ds.persona?.recruit ?? 1, gen: 1, past: [], cur: L.cur }; ds.log.push({ d: stamp, msg: `${L.cur.name}, grown from ${hk.name}'s genes, is now ${hk.name}'s own angel.` }); writeJson(botFiles(hk.id).state, ds); }
          const moved = L.cur; L.past.unshift({ kind: moved.kind, gen: moved.gen, name: moved.name, genes: moved.genes, born: moved.born, ended: stamp, how: "moved", resultPct: +((equityOf(moved.s, k => mk[k]?.complete.at(-1)?.c) / grant - 1) * 100).toFixed(2), trades: wholeTrades(moved.s.trades).length, id: hk.id });
          L.cur = undefined; born("devil", mutate(base, total, era, `${b.id}|${recruit}|${L.gen + 1}`), `${moved.name} went to ${hk.name}; a new devil grown from ${who}'s genes`);
        }
      }
      // The same move seen from the devil's side, when the devil's turn comes first in a check.
      if (ownDevil && !L.cur && kinOf) {
        const ps = order.find(x => x.b.id === kinOf)?.state ?? readJson<BotState | null>(botFiles(kinOf).state, null); const pc = ps?.lineage?.cur;
        if (ps && pc?.kind === "angel" && pc.from === b.id) {
          L.cur = pc; L.gen = Math.max(L.gen, 1); state.log.push({ d: stamp, msg: `${pc.name}, grown from ${who}'s genes, is now ${who}'s own angel.` });
          ps.lineage!.past.unshift({ kind: pc.kind, gen: pc.gen, name: pc.name, genes: pc.genes, born: pc.born, ended: stamp, how: "moved", resultPct: +((equityOf(pc.s, k => mk[k]?.complete.at(-1)?.c) / grant - 1) * 100).toFixed(2), trades: wholeTrades(pc.s.trades).length, id: b.id });
          ps.lineage!.cur = undefined; writeJson(botFiles(kinOf).state, ps); // its own turn grows it a new devil
        }
      }
      if (!L.cur) { if (ownDevil) newAngel(`grown from ${who}'s genes`); else born("devil", mutate(base, total, era, `${b.id}|${recruit}|${L.gen + 1}`), "grown from " + who + "'s genes with a few changes"); }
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
      const gp = genePlan(b, c.genes, c.s, mk, stBot); c.s.playbook = gp.playbook; notePlaybook(c.s, stamp); run(gp.settings, c.s, gp.mk, gp.allowed, undefined, gp.opts);
      const eq = equityOf(c.s, k => live.prices[underlying(k)]?.price ?? mk[k]?.partial?.c ?? mk[k]?.complete.at(-1)?.c);
      if (eq <= grant / 2) { // liquidated: the next devil is born with new changes
        L.past.unshift({ kind: c.kind, gen: c.gen, name: c.name, genes: c.genes, born: c.born, ended: stamp, how: "liquidated", resultPct: +((eq / grant - 1) * 100).toFixed(2), trades: wholeTrades(c.s.trades).length });
        L.past = L.past.slice(0, 20); if (ownDevil) newAngel(`${c.name} was liquidated; a new angel grown from ${who}'s genes`); else born("devil", mutate(base, total, era, `${b.id}|${recruit}|${L.gen + 1}`), `${c.name} was liquidated; a new devil grown from ${who}'s genes with new changes`); return;
      }
      // Join their forces (owner, 2026-11-30): the hired devil and this angel, grown from it, become one Good: the devil's
      // account, both genomes together, a Good's name. The angel leaves this seat and a new devil is born.
      if (c.kind === "angel" && c.from && answersNow[`fuse-${c.from}`]?.answer === "yes") {
        const r = readRoster(); const hk = (r.guild ?? []).find(h => h.id === c.from && !h.firedAt && h.kin === "devil");
        if (hk) {
          const ds = hk.id === b.id ? state : readJson<BotState | null>(botFiles(hk.id).state, null); const fams = (ds?.playbook ?? []).map(p => (STRATEGIES.find(x => x.id === p.id) as { family?: string } | undefined)?.family);
          const word = fams.filter(f => f === "trend").length >= fams.filter(f => f === "mean-reversion").length ? (fams.length ? "Trends" : "Genes") : "Ranges";
          const devilName = hk.name; hk.good = { at: stamp, from: devilName, angel: c.name }; hk.kin = "good"; hk.name = `The Good of ${who}'s ${word}`;
          const g = geneStore.genomes[hk.id] ?? { who: `${hk.id}|1`, picks: [] }; for (const gid of c.genes) if (!g.picks.some(p => p.id === gid)) g.picks.push({ id: gid, at: stamp, why: `brought by ${c.name} when they joined their forces`, by: "bot" });
          geneStore.genomes[hk.id] = g; genesChanged = true;
          if (ds) { ds.persona = { ...(ds.persona ?? { recruit: 1, slot: hk.id }), name: hk.name }; ds.log.push({ d: stamp, msg: `${devilName} and ${c.name} joined their forces: ${hk.name} keeps ${devilName}'s account and trades with both their genes.` }); writeJson(botFiles(hk.id).state, ds); }
          writeJson(ROSTER(), r); delete answersNow[`fuse-${c.from}`]; writeJson(ANSWERS(), answersNow);
          L.past.unshift({ kind: c.kind, gen: c.gen, name: c.name, genes: c.genes, born: c.born, ended: stamp, how: "joined", resultPct: +((equityOf(c.s, k => mk[k]?.complete.at(-1)?.c) / grant - 1) * 100).toFixed(2), trades: wholeTrades(c.s.trades).length, id: hk.id });
          if (ownDevil) { L.cur = undefined; return; } // the devil is a Good now: no more line of its own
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
        if (ownDevil) newAngel(`${c.name} was hired; a new angel grown from ${who}'s genes`);
        else if (c.kind === "devil") { // its angel goes with it; this participant gets a new devil
          const ns = readJson<BotState>(botFiles(id).state, null as never); L.gen++;
          ns.lineage = { recruit: 1, gen: 1, past: [], cur: { kind: "angel", gen: 1, name: freeName("angel", L.past.filter(p => p.kind === "angel").length + 1), genes: c.genes, born: stamp, why: `grown from the genes of ${c.name}, hired on ${stamp.replace("T", " ")}`, s: freshLife(), lessons: [], from: id } };
          writeJson(botFiles(id).state, ns);
          born("devil", mutate(base, total, era, `${b.id}|${recruit}|${L.gen + 1}`), `${c.name} was hired; a new devil grown from ${who}'s genes`);
        }
        else born("devil", mutate(base, total, era, `${b.id}|${recruit}|${L.gen + 1}`), `${c.name} was hired; a new devil grown from ${who}'s genes`);
      }
    };
    /** The weekly style test (owner review 2026-12-01: the rules are the players' own; "if someone finds a new idea, make a
     *  mutation and add the gene to his dna"): on Mondays each player replays the last 14 days with its genes and with 4
     *  one-change mutations of its style genes, and keeps a mutation only when it did at least 0.5 points better. */
    const isStyleId = (id: string) => GENES.find(g => g.id === id)?.branch === "style";
    // The style a bold guild hire was born with (Candidate.style, kept in the roster at the hire; "style-risk-bold" when
    // only the born mark is left, which is how every bold candidate started).
    const bornStyleOf = (id: string): string[] | null => { const h = (readRoster().guild ?? []).find(x => x.id === id);
      if (h?.style?.length) return h.style.filter(x => x !== FAR); const g0 = geneStore.genomes[id]; return g0?.picks.some(p => p.why === BORN) ? ["style-risk-bold"] : null; };
    /** A line in the log the moment a player starts trading its own money. */
    const noteOwn = (s: BotState) => { const o = st.competition.ownMoney; if (!o || !s.accountant || !debtFree(s.accountant) || s.ownNoted) return; s.ownNoted = true;
      s.log.push({ d: stamp, msg: `My loan is repaid: from now on I trade my own money. ${o.size}x bigger trades and up to ${o.leverage}x the leverage on charts that proved themselves (20x at most).` }); };
    /** What this player takes from the desk's memory, in its own words, whenever that changes. */
    const learn = (s: BotState, gp: { playbook: PlaybookPair[]; careful: Set<string> }) => { const me = s.persona?.name ?? ""; const nm = (id: string) => STRATEGIES.find(x => x.id === id)?.name ?? id; const say = (id: string, kind: "win" | "copy" | "mistake", text: string) => {
        const L = (s.lessons ??= []); if (L.some(l => l.id === id && now - Date.parse(l.d + ":00Z") < 14 * 864e5)) return; L.push({ d: stamp, id, kind, text }); if (L.length > 40) L.shift(); s.log.push({ d: stamp, msg: `Lesson: ${text}` }); if (s.log.length > 300) s.log.shift(); };
      for (const w of desksWins.slice(0, 3)) { if (!gp.playbook.some(p => (p.ids ?? [p.id]).includes(w.what))) continue; const mine = w.by.includes(me), from = w.by.filter(n => n !== me).slice(0, 2).join(" and ");
        say(`win|${w.what}`, mine || !from ? "win" : "copy", `${mine || !from ? "my wins with" : `learned from ${from}:`} ${nm(w.what)} (${w.won} of ${w.n} trades won in 30 days, ${w.avg >= 0 ? "+" : ""}${w.avg.toFixed(2)}% on average). Its charts go first.`); }
      for (const k of [...gp.careful].slice(0, 5)) { const ms = [...desksMistakes.values()].filter(m => m.what.startsWith(k + "|")); const m = ms[0]; if (!m) continue;
        say(`mistake|${m.what}`, "mistake", `${m.by.includes(me) ? "my mistake" : `${m.by[0]}'s mistake`} with ${nm(m.what.split("|")[1])} on ${k.replace("@", " ")} (${m.won} of ${m.n} won, ${m.avg.toFixed(2)}% on average). Half size there until it recovers.`); } };
    const styleWeek = (b: CompetitionBot, s: BotState, mk: Record<string, MarketView>) => {
      const week = mondayOf(now); if (!s.accountant) return;
      const who = `${b.id}|${s.persona?.recruit ?? 1}`;
      // A player's first week is played with the genes it was born with (owner, 2026-12-24: the bold class lost Bold to a
      // test of the 14 days before it was hired). A test already made in that week is undone once: born genes come back.
      const hired = s.startedAt ? Date.parse(s.startedAt + ":00Z") : NaN; const young = Number.isFinite(hired) && now - hired < 7 * 864e5;
      // Big targets is no longer a birth gene (audit, 2026-12-24: over 26 unseen weeks the hourly charts made +0.19% a trade
      // with the desk's take-profits and lost 0.04% with Big targets): players born with it lose it, once.
      if (young) { const g0 = geneStore.genomes[b.id]; if (g0?.who === who && g0.picks.some(p => p.id === FAR && p.why === BORN)) { g0.picks = g0.picks.filter(p => p.id !== FAR); genesChanged = true;
          s.log.push({ d: stamp, msg: "I gave up my Big targets gene: over the last 26 weeks it turned the desk's hourly trades from a small profit into a loss. I take profits at 1R, 2R and 3R now." }); }
        if (g0?.who === who) { const r = restoreBorn(g0.picks, hired, BORN, bornStyleOf(b.id), isStyleId);
          if (r) { g0.picks = r; genesChanged = true; s.log.push({ d: stamp, msg: `My first week is played with the genes I was born with: ${r.filter(p => p.why === BORN).map(p => GENES.find(x => x.id === p.id)?.name ?? p.id).join(", ")}.` }); } }
        return; }
      if (s.styleTest?.week === week) return;
      const g = geneStore.genomes[b.id]?.who === who ? geneStore.genomes[b.id] : (geneStore.genomes[b.id] = { who, picks: [] });
      const ids = g.picks.map(p => p.id); const plain = ids.filter(id => !isStyleId(id)); const from = now - 14 * 864e5;
      const score = (gids: string[]) => { const gp = genePlan(b, gids, freshLife(), mk, stBot); return +replayPct(gp.settings, gp.allowed, gp.mk, from, gp.opts).toFixed(2); };
      const muts = styleMutations(ids.filter(isStyleId)).map(m => ({ change: m.change, ids: [...plain, ...m.ids] })).sort((p, q) => unitHash(`${b.id}|${week}|${p.change}`) - unitHash(`${b.id}|${week}|${q.change}`)).slice(0, 4);
      const base = score(ids); const tried = muts.map(m => ({ ...m, pct: score(m.ids) })); const best = tried.reduce<typeof tried[number] | null>((p, q) => (q.pct > (p?.pct ?? base + 0.5) ? q : p), null);
      let note = `Style test on the last 14 days: my rules made ${base.toFixed(1)}%; ${tried.map(t => `${t.change} ${t.pct.toFixed(1)}%`).join(", ")}.`;
      if (best) { const styleNow = best.ids.filter(isStyleId); g.picks = [...g.picks.filter(p => !isStyleId(p.id)), ...styleNow.map(id => g.picks.find(p => p.id === id) ?? { id, at: stamp, why: `a mutation found in my weekly test: ${best.change} (${best.pct.toFixed(1)}% against ${base.toFixed(1)}% on the last 14 days)`, by: "bot" as const })];
        genesChanged = true; note += ` I keep the mutation: ${best.change}.`; } else note += " I keep my rules.";
      s.styleTest = { week, note, tried: tried.map(t => ({ change: t.change, pct: t.pct })) }; s.log.push({ d: stamp, msg: note }); if (s.log.length > 300) s.log.shift();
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
      const pick = (s: BotState) => { s.hungry = hungry.has(b.id); s.playbook = pickPlaybook(shortlist, st.competition.maxCharts + (hungry.has(b.id) ? st.competition.hungryExtraCharts : 0) + (behind.has(b.id) ? behindN : 0) + (free ? st.competition.freeExtraCharts ?? 4 : 0), new Set([...(readRoster().banned[b.id] ?? []), ...(b.side === "both" ? taken : [])]), 5, compete).filter(p => (b.side === "both" || side(p.id) === b.side) && tradable(p.key)).map(p => p.ids ? { ...p, ids: p.ids.filter(id => b.side === "both" || side(id) === b.side) } : p); notePlaybook(s, stamp); };
      const allowedFor = (s: BotState) => Object.fromEntries((s.playbook ?? []).map(p => [p.key, p.ids?.length ? p.ids : [p.id]]));
      // The random twin trades the same charts with the same rules, entering at random as often as the real strategy did.
      const twinAllowed = (s: BotState) => Object.fromEntries((s.playbook ?? []).map(q => q as PlaybookPair).map(p => [p.key, p.core ? (p.ids ?? [p.id]).map(id => twinId(p.key, id, p.rates?.[id] ?? 0)) : [twinId(p.key, p.id, p.rate ?? 0)]]));
      const newTwin = (s: BotState) => ({ ...newState(st.competition.startGrant, s.startedAt), weekends: true });
      // Every player trades with its genes since the owner's review (2026-12-01): "I'd like the participants' genes to really trade too".
      let twinOpts: Partial<BotOpts> = {}; // the twin sizes the base system's and the lab's charts like its player
      const playGenes = (s: BotState, o: Partial<BotOpts> = {}) => { if (!s.fired) { styleWeek(b, s, mk); noteOwn(s); } const gp = genePlan(b, genomeOf(b.id), s, mk, stDeskOf(b.id)); s.hungry = hungry.has(b.id); s.playbook = gp.playbook; notePlaybook(s, stamp); if (!s.fired) learn(s, gp); twinOpts = { ...(gp.opts.core ? { core: gp.opts.core } : {}), ...(gp.opts.riskScale ? { riskScale: gp.opts.riskScale } : {}) }; run(gp.settings, s, gp.mk, gp.allowed, b, { ...gp.opts, ...o }); };
      playGenes(state, orders);
      used();
      // A stopped bot (bust line, no award to rescue it) waits for the end of the week; one replaced for quiet weeks goes at
      // once. Either way a recruit is hired only if the accountant has a grant's worth of money left.
      if (state.fired && b.guild) { // a guild trader has no recruit: it leaves the desk, its record stays
        const r = readRoster(); const h = (r.guild ?? []).find(x => x.id === b.id);
        if (h && !h.firedAt) { const a = state.accountant!; h.firedAt = state.fired.at; writeJson(join(P.bot, "fired", `${b.id}-${h.name}.json`.replace(/[^A-Za-z0-9.@_-]/g, "_")), state);
          r.fired.push({ slot: b.id, name: h.name, recruit: 1, hiredAt: state.startedAt, firedAt: state.fired.at, badges: a.badges, bestStreak: a.bestStreak, tier: tierName(a, rulesOf(st)), trades: new Set(state.trades.map(t => `${t.symbol}|${t.entryDate}`)).size, returnPct: +(a.index - 100).toFixed(2), repaid: +a.repaid.toFixed(2), debtLeft: +(a.writtenOff ?? a.debt).toFixed(2), recovered: +(a.recovered ?? 0).toFixed(2), interestCharged: +a.interestPaid.toFixed(2), prizes: +(a.bonuses ?? 0).toFixed(2), returned: +(a.returned ?? 0).toFixed(2), ...firedNotes(b, state.trades, state.fired.reason, a) } as FiredRecord);
          writeJson(ROSTER(), r); }
      } else if (state.fired && (st.competition.emptySeats ?? []).includes(b.id)) {
        // The owner leaves this seat empty (review 2026-12-01): the record goes to the fired list and the seat closes; no recruit.
        const r = readRoster(); if (!(r.closed ?? []).includes(b.id)) { const a = state.accountant!; const who = state.persona ?? { name: b.name, recruit: 1, slot: b.id };
          const file = join(P.bot, "fired", `${b.id}-${who.recruit}-${who.name}.json`.replace(/[^A-Za-z0-9.@_-]/g, "_")); writeJson(file, state);
          r.fired.push({ slot: b.id, name: who.name, recruit: who.recruit, hiredAt: state.startedAt, firedAt: state.fired.at, badges: a.badges, bestStreak: a.bestStreak, tier: tierName(a, rulesOf(st)), trades: new Set(state.trades.map(t => `${t.symbol}|${t.entryDate}`)).size, returnPct: +(a.index - 100).toFixed(2), repaid: +a.repaid.toFixed(2), debtLeft: +(a.writtenOff ?? a.debt).toFixed(2), recovered: +(a.recovered ?? 0).toFixed(2), interestCharged: +a.interestPaid.toFixed(2), prizes: +(a.bonuses ?? 0).toFixed(2), returned: +(a.returned ?? 0).toFixed(2), ...firedNotes(b, state.trades, state.fired.reason, a), file: file.split(/[\\/]/).slice(-2).join("/") });
          (r.closed ??= []).push(b.id); writeJson(ROSTER(), r); }
      } else if (state.fired) {
        state.fired.replaceAt ??= /quiet weeks|Fired by the owner/.test(state.fired.reason) ? new Date(now).toISOString().slice(0, 16) : nextMondayMadrid(state.fired.at);
        // Hiring waits for the owner's yes on the Accountant screen (competition.approvals.hire).
        const who = state.persona ?? { name: b.name, recruit: 1, slot: b.id }; const hireId = `hire-${b.id}-${who.recruit + 1}`;
        const due = now >= Date.parse(state.fired.replaceAt + ":00Z") && bankOf(st).available >= st.competition.startGrant;
        if (due && st.competition.approvals.hire && !approvals.some(a => a.id === hireId)) {
          ask(approvals, { id: hireId, kind: "hire", slot: b.id, at: stamp, title: `Hire a recruit for ${who.name}'s seat?`, detail: `${who.name} was stopped on ${state.fired.at.replace("T", " ")} UTC: ${state.fired.reason} A recruit gets a new ${st.competition.startGrant} USD loan from the accountant's hiring budget (${bankOf(st).available.toFixed(2)} USD left this week). Say no to leave the seat empty.` });
          approvalsChanged = true;
        }
        const ok = !st.competition.approvals.hire || approvals.find(a => a.id === hireId)?.status === "yes";
        if (due && ok && !deskFull(st)) { state = replaceFired(b, state, st, now); playGenes(state); x.state = state; }
      }
      // A bot that reaches the top tier asks for real money. A yes is recorded only: real orders are not built (and will be asked again).
      if (!state.fired && st.competition.approvals.realMoney && state.accountant && tierOf(state.accountant, rulesOf(st)) >= 3) {
        const who = state.persona ?? { name: b.name, recruit: 1, slot: b.id }; const id = `real-${b.id}-${who.recruit}`;
        if (!approvals.some(a => a.id === id)) { ask(approvals, { id, kind: "real-money", slot: b.id, at: stamp, title: `${who.name} is an Experienced trader: move to real money?`, detail: `${who.name} has ${state.accountant.badges} stars. A yes is recorded only: real orders on Lighter are not built yet, and before any real money the stops and take-profits must sit on Lighter as real orders. You will be asked again before anything real happens.` }); approvalsChanged = true; }
      }
      if (!state.fired) { state.twin ??= newTwin(state); delete state.twin.twin; run(stBot, state.twin, allMarkets ? { ...mk, ...otherMarket(v) } : mk, twinAllowed(state), undefined, twinOpts);
        // The devil or the angel (src/bot/genes.ts): grown from this participant's genes, trading its charts with its own genes.
        if (!b.kin || b.kin === "devil") lineage(b, state, mk);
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
    const roster = readRoster(); roster.evil ??= []; roster.guests ??= [];
    // Guests (owner, 2026-12-30: a bot copied from a YouTube video, "we will try it in our system"; competition.guests): each
    // joins once, with its own loan, when there is room on the desk, money in the budget and enough history on its market.
    for (const q of st.competition.guests ?? []) {
      if (roster.guests.some(h => h.guest === q.id) || deskFull(st) || bankOf(st).available < st.competition.startGrant || hourBars(q.sym).length < 600) continue;
      roster.guests.push({ id: `guest-${q.id}`, key: `guest-${q.id}`, of: "guest", guest: q.id, kind: q.kind, sym: q.sym, name: q.name, view: q.view, hiredAt: stamp, since: stamp });
      if (!roster.used.includes(q.name)) roster.used.push(q.name); writeJson(ROSTER(), roster);
    }
    // A twin hired before 27 Nov started again from 250; it keeps the account it had built since its participant's hire.
    for (const h of roster.evil) if (!h.since) { const ps = readJson<BotState | null>(botFiles(h.of).state, null); h.since = ps?.accountant?.hiredAt.slice(0, 16) ?? h.hiredAt; writeJson(ROSTER(), roster); } const answers = readJson<Record<string, { answer: string; at: string }>>(ANSWERS(), {}); let changed = false; let answersUsed = false;
    // (Participants' Pionex-style evil twins were replaced by devils grown from genes on 27 Nov; earlier hires keep playing.)
    // Each hired twin: replayed from its hire with the accountant running its books; fired twins leave like fired recruits.
    for (const h of [...roster.evil, ...roster.guests].filter(x => !x.firedAt)) {
      // The owner's orders from this PC (close, send profits, fire, join forces) are kept with the hire, so every replay
      // (on this PC or on GitHub) applies them at the same moment.
      // Its price tape (src/desk/tape.ts): new hours are added, old ones never change. A tape started today takes the
      // history the engine has been replayed on until now (Binance's bars alone, when Binance has the coin).
      const syT = allSyms[h.sym]; const oldTape = readJson<Tape | null>(TAPE(h.id), null); const only = !oldTape ? loadBinanceOnly(h.sym, "1h") : null;
      const tape = extendTape(oldTape, { sym: h.sym, hours: only ? guardWicks(only.bars) : hourBars(h.sym), inside: insideOf(h.sym), costBps: syT ? botCost(st, syT, "1h") : 5, funding: (fundingRates[h.sym] ?? 0) / st.competition.fundingPeriodHours, now });
      if (tape.bars.length !== oldTape?.bars.length) writeJson(TAPE(h.id), tape); const bars = tape.bars as Bar[];
      if (trading) { const at = bars.at(-1)?.d.slice(0, 16) ?? stamp; // from the latest bar, so it is done in this check
        for (const [k, x] of Object.entries(answers)) { if (x.answer !== "yes") continue; let kind: "close" | "payout" | "fire" | null = null;
          if (k.startsWith(`close-${h.id}-1-`)) kind = "close"; else if (k === `payout-${h.id}-1`) kind = "payout"; else if (k === `fire-${h.id}-1`) kind = "fire";
          else if (k === `fuse-${h.id}` && !h.good && !h.guest) { h.good = { at, from: h.name, angel: angelName(h.name) }; h.name = goodName(h.kind as EvilKind, h.of); delete answers[k]; answersUsed = true; changed = true; continue; }
          if (kind) { (h.actions ??= []).push({ at, kind }); delete answers[k]; answersUsed = true; changed = true; } } }
      // The account runs from when the twin started (it keeps what it built before the hire), on a 250 loan from the bank.
      const since = h.since ?? h.hiredAt; const b = evilBot(h, st); const g = st.competition.startGrant;
      // A guest plays the rules it came with: a quiet week is part of what is being tested, so it gets no strikes for it.
      const rules = h.guest ? { ...rulesOf(st), minTradesPerWeek: 0 } : rulesOf(st); const a = newAccountant(g, since, rules);
      a.events.push({ d: since, kind: "hired", badges: 0, msg: since === h.hiredAt ? `${h.name} hired with a ${g} USD loan.` : `${h.name}'s account, started on ${since.replace("T", " ")} with a ${g} USD loan; hired by the owner on ${h.hiredAt.replace("T", " ")}.` });
      const eo = { grant: g, leverage: Math.min(st.bot.maxLeverage ?? 3, 3), costBps: syT ? botCost(st, syT, "1h") : 5, ...tapeOpts(tape), dayEnd: !!st.competition.dayEndRule, paused: (end: number) => weekendPaused(end - 1, st.competition), accountant: { a, rules }, actions: h.actions };
      const spec = { kind: h.kind, sym: h.sym, since, recruit: 1 };
      const r = h.good ? runAngel(bars, spec, eo, h.good.from, h.good.at) : h.style === "angel" ? runAngel(bars, spec, eo) : runEvil(bars, spec, eo);
      if (h.good) a.events.push({ d: h.good.at, kind: "active", badges: a.badges, msg: `${h.good.from} and ${h.good.angel} joined their forces: ${h.name} keeps ${h.good.from}'s account and trades ${h.good.angel}'s improved engine.` });
      // The open position's costs, already paid in the replay, go into its entry price (as for a stepped bot), so the books
      // balance to the cent (audit 2026-12-01: Evil Catalina's books were off by the open position's entry cost).
      const fee = Math.abs(r.position) > 1e-12 ? (r.openFee ?? 0) : 0; const entryEff = Math.abs(r.position) > 1e-12 ? r.avgEntry + Math.sign(r.position) * fee / Math.abs(r.position) : r.avgEntry;
      const key = `${h.sym}@1h`; const s: BotState = { ...newState(g, since), cash: r.cash + r.position * r.avgEntry + fee, accountant: a, side: b.side, persona: { name: h.name, recruit: 1, slot: h.id }, playbook: [],
        positions: Math.abs(r.position) > 1e-12 ? { [key]: { side: r.position > 0 ? "long" : "short", qty: Math.abs(r.position), entry: entryEff, entryDate: r.basket?.since ?? r.closed.at(-1)?.exitDate ?? h.hiredAt, stop: r.basket?.stop ?? 0, ...(r.basket ? { target: r.basket.target } : {}), strategyId: h.kind, held: 0 } } : {},
        trades: r.closed.map(t => ({ ...t, strategyId: h.kind, retPct: t.entry > 0 ? ((t.exit / t.entry - 1) * 100 * (t.side === "short" ? -1 : 1)) : 0 })), equityCurve: r.curve, log: r.notes.map(n => ({ d: n.d, msg: n.msg })).reverse(),
        fundingPaid: r.fundingPaid, fired: r.fired, checked: { at: stamp, markets: 1, withStrategy: 1, newBars: 0, by: process.env.TD_ENGINE === "1" ? "GitHub" : "PC" }, evil: { kind: h.kind, sym: h.sym, since, recruit: 1 } };
      writeJson(botFiles(h.id).state, s);
      const px = (k: string) => live.prices[underlying(k)]?.price ?? hourBars(h.sym).at(-1)?.c;
      writeJson(botFiles(h.id).view, botView(b, s, st, px, new Date(now).toISOString()));
      if (r.fired) { h.firedAt = r.fired.at; changed = true;
        roster.fired.push({ slot: h.id, name: h.name, recruit: 1, hiredAt: h.hiredAt, firedAt: r.fired.at, badges: a.badges, bestStreak: a.bestStreak, tier: tierName(a, rulesOf(st)), trades: r.closed.length, returnPct: +(a.index - 100).toFixed(2), repaid: +a.repaid.toFixed(2), debtLeft: +(a.writtenOff ?? a.debt).toFixed(2), recovered: +(a.recovered ?? 0).toFixed(2), interestCharged: +(a.interestPaid ?? 0).toFixed(2), prizes: 0, returned: +(a.returned ?? 0).toFixed(2), ...firedNotes(b, r.closed.map(t => ({ ...t, symbol: h.sym })), r.fired.reason, a) } as FiredRecord); }
    }
    if (changed) writeJson(ROSTER(), roster);
    if (answersUsed) writeJson(ANSWERS(), answers);
  }
  clock.lap("hired twins");
  // The Chart Fanatics guild (src/desk/fanatics.ts): 59 trial players, one per video, on their own pretend money. It reads the
  // same prices and costs as the desk and changes nothing in it.
  if (trading && st.competition.fanatics) {
    const snap = readJson<LighterSnapshot | null>(lighterFile(), null)?.markets ?? {}; const views = new Map<string, MarketView | null>();
    const cls = (sym: string) => allSyms[sym]?.class ?? (sym === "VIX" ? "index" as const : "stock" as const);
    const view: FanEnv["view"] = (sym, tf) => { const key = `${sym}@${tf}`; if (views.has(key)) return views.get(key)!; const [main, extra] = sym.split("+"); const c = loadGuildBars(main, tf, cls(main)); let v: MarketView | null = null;
      if (c) { let bars = tf === "1d" ? c.bars : guardWicks(c.bars); if (extra) { const x = loadGuildBars(extra, "1d", "index"); bars = x ? withVix(bars, x.bars) : []; }
        if (bars.length) { const { complete, partial } = splitComplete(bars, c.clock === "utc" ? "crypto" : cls(main), c.meta, now, tf); v = { cls: cls(main), group: allSyms[main]?.group, tf, complete, partial, ...(c.clock ? { clock: c.clock } : {}) }; } }
      views.set(key, v); return v; };
    const env: FanEnv = { view, cls, cost: sym => tierBps(OI[sym], st.competition.costTiers) ?? st.costBps[cls(sym)], funding: sym => (fundingRates[sym] ?? 0) / st.competition.fundingPeriodHours, liquid: sym => liquidOnLighter(snap[sym]), live: sym => live.prices[sym]?.price, by: process.env.TD_ENGINE === "1" ? "GitHub" : "PC" };
    // The owner's "Bring to the desk" first (its trial closes and it gets a loan), then the guild, then its players at the desk.
    try { const answers = readJson<Record<string, { answer: string; at: string }>>(ANSWERS(), {}); comeBack(st, now); const done = bringToDesk(st, now, env, answers); for (const k of done) delete answers[k];
      stepFanatics(st, now, env); let used = done.length > 0;
      for (const h of activeFans()) { const pre = `close-${h.id}-1-`; const yes = (k: string) => answers[k]?.answer === "yes"; const closeKeys = Object.keys(answers).filter(k => k.startsWith(pre) && yes(k)).map(k => k.slice(pre.length)); const payout = yes(`payout-${h.id}-1`), fire = yes(`fire-${h.id}-1`);
        const s = stepDeskFan(h, st, now, env, { ...(fire ? { fire } : {}), ...(closeKeys.length ? { closeKeys } : {}), ...(payout ? { payout } : {}) }); if (!s?.accountant) continue;
        for (const k of [...closeKeys.map(q => pre + q), ...(payout ? [`payout-${h.id}-1`] : []), ...(fire ? [`fire-${h.id}-1`] : [])]) { delete answers[k]; used = true; }
        const b = fanBot(h), a = s.accountant; writeJson(botFiles(h.id).view, botView(b, s, st, k => live.prices[underlying(k).split("+")[0]]?.price ?? view(underlying(k).split("+")[0], "1h")?.complete.at(-1)?.c ?? view(underlying(k), tfOf(k) as never)?.complete.at(-1)?.c, new Date(now).toISOString()));
        if (s.fired) { const r = readRoster(); const x = (r.fans ?? []).find(q => q.id === h.id); if (x && !x.firedAt) { x.firedAt = s.fired.at; const n = wholeTrades(s.trades).length;
          r.fired.push({ slot: h.id, name: h.name, recruit: 1, hiredAt: h.hiredAt, firedAt: s.fired.at, badges: a.badges, bestStreak: a.bestStreak, tier: tierName(a, rulesOf(st)), trades: n, returnPct: +(a.index - 100).toFixed(2), repaid: +a.repaid.toFixed(2), debtLeft: +(a.writtenOff ?? a.debt).toFixed(2), recovered: +(a.recovered ?? 0).toFixed(2), interestCharged: +(a.interestPaid ?? 0).toFixed(2), prizes: +(a.bonuses ?? 0).toFixed(2), returned: +(a.returned ?? 0).toFixed(2), ...firedNotes(b, s.trades, s.fired.reason, a) } as FiredRecord);
          writeJson(ROSTER(), r); leftDesk(st, env, x, s.fired.reason, a.index - 100); } } }
      if (used) writeJson(ANSWERS(), answers); }
    catch (e) { console.error("Chart Fanatics guild:", (e as Error).message); } // the desk's check goes on without it
    clock.lap("chart fanatics guild");
  }
  writeJson(TWINS(), { at: new Date(now).toISOString(), bots: participants(st).filter(b => !b.kin || b.kin === "devil").map(b => {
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
      const rnd = runRandom(hourBars(h.sym), h.good!.at, { grant: st.competition.startGrant, leverage: Math.min(st.bot.maxLeverage ?? 3, 3), costBps: sy ? botCost(st, sy, "1h") : 5, paused: (end: number) => weekendPaused(end - 1, st.competition) }, h.id);
      const mine = (v.equityCurve ?? []).filter((p: { d: string }) => p.d >= h.good!.at);
      return { id: h.id, name: h.name, from: h.good!.from, angel: h.good!.angel, at: h.good!.at, of: h.of, kind: h.kind, sym: h.sym, equity: +v.equity.toFixed(2), resultPct: +v.resultPct.toFixed(2), curve: mine.slice(-600), random: rnd }; })
      .concat((readRoster().guild ?? []).filter(h => h.kin === "good" && h.good && !h.firedAt).map(h => { const v = readJson<any>(botFiles(h.id).view, null); const s = readJson<BotState | null>(botFiles(h.id).state, null); if (!v || !s) return null;
        const tw = s.twin; return { id: h.id, name: h.name, from: h.good!.from, angel: h.good!.angel, at: h.good!.at, of: h.of ?? "", kind: "genes", sym: `${(s.playbook ?? []).length} charts`, equity: +v.equity.toFixed(2), resultPct: +v.resultPct.toFixed(2), curve: (v.equityCurve ?? []).slice(-600),
          random: tw ? { equity: +v.twin.equity.toFixed(2), resultPct: +v.twin.indexPct.toFixed(2), trades: v.twin.trades, wins: wholeTrades(tw.trades).filter(t => t.pnl > 0).length, curve: tw.equityCurve.slice(-600) } : { equity: 250, resultPct: 0, trades: 0, wins: 0, curve: [] } }; }) as never[]).filter(Boolean),
    // Each guest against the same baskets opened at random hours (is its signal better than luck?) and against its rules
    // without their trend filter, on the same price tape and costs.
    guests: activeHires().filter(h => h.guest).map(h => { const v = readJson<any>(botFiles(h.id).view, null), tape = readJson<Tape | null>(TAPE(h.id), null); if (!v || !tape) return null; const bars = tape.bars as Bar[], since = h.since ?? h.hiredAt; const sy = allSyms[h.sym];
      const o = { grant: st.competition.startGrant, leverage: Math.min(st.bot.maxLeverage ?? 3, 3), costBps: sy ? botCost(st, sy, "1h") : 5, ...tapeOpts(tape), dayEnd: !!st.competition.dayEndRule, paused: (end: number) => weekendPaused(end - 1, st.competition) }; const spec = { kind: h.kind, sym: h.sym, since, recruit: 1 };
      const slim = (r: EvilResult) => ({ equity: r.equity, resultPct: r.resultPct, trades: r.trades, wins: r.wins, stops: r.stops, badges: r.badges, worstDropPct: r.worstDropPct, curve: r.curve.slice(-600) });
      return { id: h.id, name: h.name, sym: h.sym, since, equity: +v.equity.toFixed(2), resultPct: +v.resultPct.toFixed(2), ...((w: { pnl: number }[]) => ({ trades: w.length, wins: w.filter(t => t.pnl > 0).length }))(wholeTrades(v.trades ?? [])), curve: (v.equityCurve ?? []).slice(-600),
        random: slim(runEvil(bars, spec, { ...o, randomEntries: { seed: h.id, rate: basketRate(bars, since) } })), noFilter: slim(runEvil(bars, spec, { ...o, noFilter: true })) }; }).filter(Boolean),
    // Each player from the Chart Fanatics guild against its random twin: the same charts, hours, stops and size, entries at random.
    fans: activeFans().map(h => { const v = readJson<any>(botFiles(h.id).view, null), s = readJson<BotState | null>(botFiles(h.id).state, null); if (!v || !s?.twin) return null; const tw = s.twin;
      // A player that came back is compared from its return: its earlier trades had another twin.
      const from = h.free?.at ?? "", w = wholeTrades(s.trades.filter(t => t.entryDate >= from.slice(0, 13)));
      return { id: h.id, n: h.n, name: h.name, since: h.free?.at ?? h.hiredAt, /** The account when this comparison began. */ start: h.free?.equity ?? st.competition.startGrant, equity: +v.equity.toFixed(2), resultPct: h.free ? +((s.accountant!.index / h.free.index - 1) * 100).toFixed(2) : +v.resultPct.toFixed(2), trades: w.length, wins: w.filter(t => t.pnl > 0).length, curve: (v.equityCurve ?? []).filter((p: { d: string }) => p.d >= from).slice(-600), random: { equity: +v.twin.equity.toFixed(2), resultPct: +v.twin.indexPct.toFixed(2), trades: v.twin.trades, wins: wholeTrades(tw.trades).filter(t => t.pnl > 0).length, curve: tw.equityCurve.slice(-600) } }; }).filter(Boolean),
    hires: activeHires().filter(h => h.style !== "angel" && !h.good && !h.guest).map(h => {
      const s = readJson<BotState | null>(botFiles(h.id).state, null); const v = readJson<any>(botFiles(h.id).view, null); if (!s || !v) return null;
      const sy = allSyms[h.sym]; const since = h.since ?? h.hiredAt;
      const angel = runAngel(hourBars(h.sym), { kind: h.kind, sym: h.sym, since, recruit: 1 }, { grant: st.competition.startGrant, leverage: Math.min(st.bot.maxLeverage ?? 3, 3), costBps: sy ? botCost(st, sy, "1h") : 5,
        fundingPerHour: () => (fundingRates[h.sym] ?? 0) / st.competition.fundingPeriodHours, paused: (end: number) => weekendPaused(end - 1, st.competition) }, h.name);
      const drop = (c: { equity: number }[]) => { let pk = -Infinity, w = 0; for (const p of c) { pk = Math.max(pk, p.equity); if (pk > 0) w = Math.min(w, (p.equity / pk - 1) * 100); } return +w.toFixed(2); };
      return { id: h.id, of: h.of, name: h.name, angelId: `angel-${h.id.replace(/^evil-/, "")}`, angelName: angelName(h.name), kind: h.kind, sym: h.sym, since, hiredAt: h.hiredAt,
        evil: { equity: +v.equity.toFixed(2), resultPct: +v.resultPct.toFixed(2), trades: s.trades.length, wins: s.trades.filter(t => t.pnl > 0).length, badges: s.accountant?.badges ?? 0, stops: s.accountant?.saves ?? 0, worstDropPct: drop(s.equityCurve), curve: s.equityCurve.slice(-600), index: s.accountant?.index ?? 100, daily: s.accountant?.daily ?? {} },
        angel };
    }).filter(Boolean) });
  clock.lap("twins screen");
  const res: RefreshResult = { at: new Date().toISOString(), tookMs: Date.now() - t0, phases: clock.out, fetch: fetchStatus, symbolsWithData: new Set(fetchStatus.filter(f => f.bars).map(f => f.symbol)).size, retested, ...(remote ? { remote: { ok: remote.ok, failed: remote.failed.length, at: remote.at } } : {}) };
  writeJson(STATUS(), res);
  if (trading) keepBooks(st, now);
  writeCompetition(now, trading); clock.lap("scoreboard");
  logRun(process.env.TD_ENGINE === "1" ? "GitHub" : st.remote?.repo ? (trading ? "PC" : "PC (watching)") : "PC (alone)", Date.now() - t0, res.symbolsWithData, fetchStatus.filter(f => !f.ok && !f.skipped).length, clock.out);
  if (lease && st.remote) {
    const pushed = await syncPush(st.remote.repo, st.remote.branch, lease, publishedFiles(st), { "heartbeat.json": JSON.stringify({ at: new Date().toISOString(), by: "PC", tookMs: Date.now() - t0 }, null, 1), "README.md": "# TradingDesk bot data\n\nThe four paper bots' state and the competition scoreboard, written by whoever checked the bots last (GitHub's workflow or the owner's PC). Pretend money only.\n" });
    writeJson(join(P.derived, "remote.json"), { mode: "shared", trading: true, lease, pushed: pushed.pushed, note: pushed.error ?? "", at: new Date().toISOString(), repo: st.remote.repo, branch: st.remote.branch });
  } else if (st.remote?.repo && syncError) { const r = readJson<Record<string, unknown>>(join(P.derived, "remote.json"), {}); writeJson(join(P.derived, "remote.json"), { ...r, mode: "watching", trading: false, note: syncError }); }
  writeBoard(now);
  return res;
}
