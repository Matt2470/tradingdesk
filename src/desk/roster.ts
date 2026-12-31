// roster.ts: split out of src/pipeline.ts (audit 2026-12-01), moved verbatim.
import { join } from "node:path";
import { statSync } from "node:fs";
import { P, settings, readJson, writeJson, type Settings, type CompetitionBot } from "../config";
import { type Accountant, type AccountantRules } from "../bot/accountant";
import { type BotState } from "../bot/bot";
import { openBooks, post, postDeposits, readBooks, rollWeek, type Books, type PlayerMoney } from "../bot/books";
import { ENGINE_PLAIN, EVIL_NAMES, type EngineKind, type EvilKind } from "../bot/evil";
import { fanBot, type FanHire } from "./fancards";
import { describeStrategist, type Guild, type StrategistGenes } from "../bot/guild";
import { wholeTrades } from "./views";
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
  /** Hired as a bot builder: the ready-made engine it was bred with (it trades strategies like everyone now). */ builder?: { kind: EvilKind; sym: string };
  /** Its place in the family tree (src/bot/guild.ts): the real traders it was bred from, its step in the line, what was new in it. */ parents?: string[]; line?: number; invented?: string[];
  /** The style genes a bold candidate was born with (its first week is played with them). */ style?: string[] }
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
export const participants = (st: Settings = settings()) => { const r = readRoster(); return [...st.competition.bots.filter(b => !(r.closed ?? []).includes(b.id)), ...(r.guild ?? []).filter(h => !h.firedAt).map(guildBot)]; };
/** What the whole desk learned from its closed trades (src/bot/memory.ts), shared through bot-data. */
export const MEMORY = () => join(P.bot, "memory.json");
export const GUILD = () => join(P.bot, "guild.json");
/** Every player's genome (src/bot/genes.ts): the genes it chose, when and why. Shared through bot-data. */
export const GENOMES = () => join(P.bot, "genes.json");
/** Evil twins the owner hired (owner, 2026-11-26): extra players with their own loan, kept in data/bot/roster.json. */
/** Every player whose account is replayed by one of our engines: hired evil twins and Goods, then the guests. */
export const activeHires = () => { const r = readRoster(); return [...(r.evil ?? []), ...(r.guests ?? [])].filter(h => !h.firedAt); };
export const evilBot = (h: EvilHire, st: Settings): CompetitionBot => { const of = st.competition.bots.find(b => b.id === h.of); const g = h.guest ? (st.competition.guests ?? []).find(x => x.id === h.guest) : null;
  return { id: h.id, name: h.name, view: h.view ?? of?.view ?? "crypto", side: h.kind === "short-grid" || h.kind === "dca-short" ? "short" : "both", motto: h.good ? `The Good of ${h.good.from} and ${h.good.angel}: the angel's improved ${EVIL_NAMES[h.kind as EvilKind].toLowerCase()} engine, re-tuned every week, on ${h.sym}.` : ENGINE_PLAIN[h.kind], evil: { kind: h.kind, sym: h.sym, of: h.of, good: !!h.good, ...(g ? { guest: { id: g.id, from: g.from, tests: g.tests } } : {}) } }; };
/** Chart Fanatics players the owner brought to the desk (src/desk/fanatics.ts). */
export const activeFans = () => (readRoster().fans ?? []).filter(h => !h.firedAt);
/** Everyone with a loan: the participants, the hired evil twins and guests, then the players brought from the Chart Fanatics guild. */
export const competitors = (st: Settings = settings()) => [...participants(st), ...activeHires().map(h => evilBot(h, st)), ...activeFans().map(fanBot)];
/** Players working now. A stopped one waiting for a recruit does not count: on 2026-12-30 three empty chairs (Lucas, Catalina
 *  and Valeria, stopped) were holding 3 of the 20 places. */
export const workingPlayers = (st: Settings = settings()) => competitors(st).filter(b => !acctOf(botFiles(b.id).state)?.fired).length;
/** The desk is full (owner, 2026-12-01: at most competition.maxPlayers working, never more than 20): no hire, rehire or recruit. */
export const deskFull = (st: Settings = settings()) => workingPlayers(st) >= st.competition.maxPlayers;
export const botById = (id: string | null, st: Settings = settings()) => competitors(st).find(b => b.id === id) ?? competitors(st)[0];
/** Who checked the bots, when: the newest 200 checks (GitHub's runs and the PC's), shared through bot-data. */
export const RUNS = () => join(P.bot, "runs.json");
export const evalFile = (v: View, key: string) => join(files(v).evalDir, key.replace(/[^A-Za-z0-9@_-]/g, "_") + ".json");
export const BOARD = () => join(P.derived, "board.json"), STATUS = () => join(P.derived, "status.json");
/** The desk guard's state (src/bot/desk.ts), shared through bot-data. */
export const DESK = () => join(P.bot, "desk.json");
export const OFFICE = () => join(P.derived, "office.json");
export const TWINS = () => join(P.derived, "twins.json");

export const rulesOf = (st: Settings): AccountantRules => ({ graceDays: st.competition.graceDays, tiers: st.competition.tiers, minTradesPerWeek: st.competition.minTradesPerWeek, maxStrikes: st.competition.maxStrikes, interestPctWeek: st.competition.interestPctWeek ?? 0, interestFrom: st.competition.alwaysOpenFrom?.slice(0, 16) });
/** League records: which month's prize went to whom (never paid twice). */
export const LEAGUE = () => join(P.bot, "league.json");
/** Everyone who has worked in the competition: names used, bots fired, and chart-strategy pairs each seat has already tried. */
export interface EvilHire { id: string; key: string; of: string; kind: EngineKind; /** A guest: its id in competition.guests. */ guest?: string; sym: string; name: string; hiredAt: string; firedAt?: string; /** "angel": a guild bot builder (the improved, weekly re-tuned bot). */ style?: "angel"; view?: View; /** When its account started (with its participant, or after the previous twin was hired): a hired twin keeps its account. */ since?: string; gen?: number;
  /** The owner's orders (close, payout, fire), applied by every replay at their time. */ actions?: { at: string; kind: "close" | "payout" | "fire" }[];
  /** A Good: this hired evil twin and its angel joined their forces (owner, 2026-11-30); from `at` it trades the angel's improved engine. */ good?: { at: string; from: string; angel: string } }
export interface Roster { used: string[]; fired: FiredRecord[]; banned: Record<string, string[]>; /** Seats left empty by the owner after their player was fired (settings competition.emptySeats). */ closed?: string[]; /** Hired evil twins and guild bot builders. */ evil?: EvilHire[];
  /** Guests on trial (competition.guests). Kept apart from `evil`: a GitHub run still on older code leaves them alone. */ guests?: EvilHire[]; /** Players brought from the Chart Fanatics guild, apart for the same reason. */ fans?: FanHire[]; /** Traders hired from the guild with their own seat. */ guild?: GuildHire[] }
export interface FiredRecord { slot: string; name: string; recruit: number; hiredAt: string; firedAt: string; badges: number; bestStreak: number; tier: string; trades: number; returnPct: number;
  /** Paid back over its whole time (including what was recovered when it was fired). */ repaid: number; /** Loan the accountant lost. */ debtLeft: number; recovered?: number; interestCharged?: number; prizes?: number; /** Money above the loan handed back when replaced. */ returned?: number; /** Why it was fired, its last trade's result, the profit it delivered to the bank, the genes it traded with (for a rehire). */ why?: string; lastPnl?: number; delivered?: number; genes?: StrategistGenes; /** Rehired from the guild (owner, 2026-12-01). */ rehired?: string; file: string }
/** What the Guild shows of a fired player (owner 2026-12-01: "only fired with good record ... last profit and why it was fired"). */
export function firedNotes(b: CompetitionBot, trades: { key?: string; symbol: string; entryDate: string; exitDate: string; pnl: number; side: string; strategyId?: string }[], reason: string | undefined, a: Accountant) {
  const last = wholeTrades(trades).sort((p, q) => (p.exitDate < q.exitDate ? -1 : 1)).at(-1);
  return { why: reason ?? "", lastPnl: +(last?.pnl ?? 0).toFixed(2), delivered: +(a.delivered ?? 0).toFixed(2), genes: b.guild ?? { world: b.view, side: b.side, family: "any", adx: "any", speed: "any" } as StrategistGenes };
}
/** A fired player with a good record: it delivered a profit to the bank at least once. */
export const goodRecord = (f: FiredRecord) => !f.slot?.startsWith("guest-") && (f.badges > 0 || (f.delivered ?? 0) > 0.005);
export const ROSTER = () => join(P.bot, "roster.json");
export const readRoster = (): Roster => ({ used: [], fired: [], banned: {}, ...readJson<Partial<Roster>>(ROSTER(), {}) });
/** Monday 00:00 Madrid after a moment (UTC "YYYY-MM-DDTHH:MM"). */
export function nextMondayMadrid(d: string): string {
  const f = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Madrid", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  let t = Math.floor(Date.parse(d.slice(0, 16) + ":00Z") / 3600e3) * 3600e3 + 3600e3;
  for (let k = 0; k < 8 * 24; k++, t += 3600e3) { const p = Object.fromEntries(f.formatToParts(new Date(t)).map(x => [x.type, x.value])); if (p.weekday === "Mon" && p.hour === "00") break; }
  return new Date(t).toISOString().slice(0, 16);
}
/** The accountant's money (owner: "we are not an infinite bank"): it starts with bankUsd, lends a grant to every bot
 *  ever hired and pays the prizes, and gets back what the bots repay (including what is recovered from a stopped bot). */
/** The accountant's figures of one state file, re-read only when the file changed (audit 2026-12-01: bankOf read every
 *  player's whole file at each call, several times a check; the cost grew with the square of the number of players). */
const acctCache = new Map<string, { key: string; s: Pick<BotState, "accountant" | "fired" | "persona"> | null }>();
function acctOf(file: string): Pick<BotState, "accountant" | "fired" | "persona"> | null {
  let key = ""; try { const f = statSync(file); key = `${f.mtimeMs}|${f.size}`; } catch { return null; }
  const hit = acctCache.get(file); if (hit && hit.key === key) return hit.s;
  const full = readJson<BotState | null>(file, null); const s = full ? { accountant: full.accountant, fired: full.fired, persona: full.persona } : null;
  acctCache.set(file, { key, s }); return s;
}
/** The open books, shared through bot-data; null until the first trading check opens them. */
export const BOOKS = () => join(P.bot, "books.json");
let booksCache: { key: string; b: Books } | null = null;
export function readBooksFile(st: Settings = settings()): Books | null {
  if (!st.competition.books) return null; let key = ""; try { const f = statSync(BOOKS()); key = `${BOOKS()}|${f.mtimeMs}|${f.size}`; } catch { return null; }
  if (booksCache?.key !== key) { const b = readJson<Books | null>(BOOKS(), null); if (!b?.lines) return null; booksCache = { key, b }; }
  return booksCache.b.id === st.competition.books.id ? booksCache.b : null;
}
/** Every player ever hired with its money totals: the working ones, the stopped ones still in a seat, and the records. */
export function playersMoney(st: Settings): (PlayerMoney & { /** It has played at least one check. */ known: boolean })[] { const roster = readRoster(); const g = st.competition.startGrant; const c2 = (x?: number) => +(x ?? 0).toFixed(2);
  const now = competitors(st).map(b => { const s = acctOf(botFiles(b.id).state), a = s?.accountant; return { key: `${b.id}|${b.guild || b.evil ? 1 : s?.persona?.recruit ?? 1}`, name: s?.persona?.name ?? b.name, known: !!s, working: !s?.fired, owed: a ? a.debt : g, lent: g, repaid: c2(a?.repaid), returned: c2(a?.returned), interest: c2(a?.interestPaid), prizes: c2(a?.bonuses), lost: s?.fired ? c2(a?.writtenOff) : 0 }; });
  return [...now, ...roster.fired.map(f => ({ key: `${f.slot}|${f.recruit}`, name: f.name, known: true, working: false, owed: 0, lent: g, repaid: f.repaid, returned: f.returned ?? 0, interest: f.interestCharged ?? 0, prizes: f.prizes ?? 0, lost: f.debtLeft }))];
}
/** Bring the books up to date (trading checks only): open them, Monday's budget, the owner's deposits, what the players moved. */
export function keepBooks(st: Settings, now: number, closing: unknown = null) {
  if (!st.competition.books) return; const d = new Date(now).toISOString().slice(0, 16); const players = playersMoney(st); const old = readJson<Books | null>(BOOKS(), null);
  let b = readBooksFile(st); if (b) b = structuredClone(b); else { const { previous, ...rest } = old ?? { previous: [] as unknown[] }; b = openBooks(st.competition.books, d, players.filter(p => p.known), [...(previous ?? []), ...(old ? [{ closedAt: d, books: rest }] : closing ? [{ closedAt: d, first: closing }] : [])]); }
  const n = b.lines.length; post(b, d, players); rollWeek(b, d); postDeposits(b, d, st.competition.deposits ?? []); if (b.lines.length !== n || !readBooksFile(st)) writeJson(BOOKS(), b);
}
export function bankOf(st: Settings = settings()) {
  const books = readBooksFile(st); const players = playersMoney(st); const sum = (f: "lent" | "repaid" | "returned" | "interest" | "prizes" | "lost" | "owed") => players.reduce((t, p) => t + p[f], 0); const r2 = (x: number) => +x.toFixed(2);
  // The most the accountant can still lose: on each player, what it is still owed, up to half the grant (the stop line).
  const atRisk = players.reduce((t, p) => t + (p.working ? Math.min(p.owed, st.competition.startGrant / 2) : 0), 0);
  if (books) { // the open books, plus what moved in this check and is not written yet
    const seen = Object.values(books.seen); const m = (f: "lent" | "repaid" | "returned" | "interest" | "prizes") => sum(f) - seen.reduce((t, s) => t + s[f], 0);
    const v = readBooks(books, players); const lentNow = Math.max(0, m("lent")), inNow = m("repaid") + m("returned") + m("interest") - m("prizes"); const bank = books.bank + inNow, budget = books.budget - lentNow;
    return { start: books.start, deposits: v.deposits, lent: r2(v.lent + lentNow), repaid: r2(v.repaid + m("repaid")), returned: r2(v.returned + m("returned")), prizes: r2(v.prizes + m("prizes")), interest: r2(v.interest + m("interest")), owed: r2(sum("owed")), lost: v.lost, carried: v.carried,
      /** Free for hiring: what is left of this week's budget. */ available: r2(budget), bank: r2(bank), budget: r2(budget), weekly: books.weekly, week: books.week, atRisk: r2(atRisk), profit: r2(bank + budget + sum("owed") - books.start - v.deposits - v.carried) };
  }
  const lent = sum("lent"), deposits = (st.competition.deposits ?? []).reduce((t, x) => t + x.usd, 0);
  const available = st.competition.bankUsd + deposits - lent + sum("repaid") + sum("returned") + sum("interest") - sum("prizes");
  // Profit: what the bank has plus what it is owed, above what it started with. Prizes are paid only out of this.
  return { start: st.competition.bankUsd, deposits: r2(deposits), lent, repaid: r2(sum("repaid")), returned: r2(sum("returned")), prizes: r2(sum("prizes")), interest: r2(sum("interest")), owed: r2(sum("owed")), lost: r2(sum("lost")), carried: 0, available: r2(available), bank: r2(available), budget: r2(available), weekly: 0, week: "", atRisk: r2(atRisk), profit: r2(available + sum("owed") - st.competition.bankUsd - deposits) };
}
