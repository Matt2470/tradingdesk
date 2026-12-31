// Paths, settings and JSON file helpers. Every other module gets paths from here.
import { join, resolve, dirname } from "node:path";
import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync } from "node:fs";
import { DEFAULT_EXITS, type ExitPlan } from "./core/exits";

export const ROOT = resolve(import.meta.dir, "..");
/** Data directory. Tests and the smoke run point TD_DATA_DIR at a temp folder so they never touch real data. */
export const DATA = process.env.TD_DATA_DIR ? resolve(process.env.TD_DATA_DIR) : join(ROOT, "data");
export const P = {
  bars: join(DATA, "cache", "bars"),
  derived: join(DATA, "derived"),
  bot: join(DATA, "bot"),
  briefs: join(DATA, "briefs"),
  imports: join(DATA, "imports"),
};

export type AssetClass = "stock" | "crypto" | "metal" | "index";
export interface Sym { symbol: string; yahoo: string; binance?: string; class: AssetClass; group: string; traded: boolean; /** A crypto listed on Lighter but not in config/universe.json: prices from Lighter only, traded only by a bot with lighterCrypto. */ lighterOnly?: boolean }
export interface Settings {
  port: number; historyRange: string;
  /** Seconds between live price ticks. Strategies are re-checked when a 15-minute bar closes. */
  tickSeconds: number;
  /** Timeframes evaluated and traded, from "15m" "30m" "1h" "4h" "1d". */
  timeframes: string[];
  /** Cost per side for crypto on timeframes shorter than a day. */
  intraday: { costBps: number };
  costBps: Record<AssetClass, number>;
  backtest: { maxLosingBars: number; minTrades: number; minProfitFactor: number };
  bot: { startEquity: number; riskPctPerTrade: number; maxPositionPct: number; maxLeverage: number; maxPositions: number; /** Stop the bot when the account falls this far below its peak. */ maxDrawdownPct: number; /** Most positions in one direction inside one group of related symbols. */ maxPerGroup: number;
    /** Paper competition only, set in memory by the pipeline (never read from the file): leverage per trade. */ lev?: TradeLeverage };
  /** How positions are closed (src/core/exits.ts). Missing = DEFAULT_EXITS. */
  exits: ExitPlan;
  /** The short list of strategies each bot may trade (src/core/select.ts). */
  /** Keep Windows awake while the app runs (default true; the screen may still turn off). */ keepAwake?: boolean;
  /** 15-minute bars of the Lighter-only crypto from Binance's public data (default true). */ binance15m?: boolean;
  selection: { maxStrategies: number; /** Share of each history kept back to confirm the choice. */ testShare: number; /** Re-pick after this many days. */ refreshDays: number };
  /** Lighter, read-only for now (src/data/lighter.ts). accountIndex is public (it is not a key); null = do not read an account. */
  lighter?: { accountIndex: number | null; budgetUsd: number; live: boolean; /** Use Lighter's candles and prices for stocks and gold (they trade there around the clock). Default true. */ prices24h?: boolean; /** A Lighter market needs at least this much open interest (USD) to be used. Default 25000. */ minOpenInterestUsd?: number };
  /** The bot competition (src/bot/accountant.ts): four paper bots, one per world and direction. */
  competition: Competition;
  /** The bots run on GitHub (a public repo, every 15 minutes). When set, this PC reads their state from the repo's
   *  data branch and never steps the bots itself, so two copies never trade the same bots. Null = the bots run here. */
  remote?: { repo: string; branch: string; /** Shared mode (default true): this PC trades the bots too, taking turns with GitHub through bot-data. false = only show them. */ trade?: boolean } | null;
  risk: { accountUsd?: number; maxLeverage?: number; maxHoldHoursLosing: number; maxNotionalUsd: number; maxAddsToLoser: number };
}

export interface CompetitionBot { id: string; name: string; view: "market" | "crypto";
  /** "long" bullish, "short" bearish, "both" free to choose. */ side: "long" | "short" | "both"; motto?: string;
  /** Also trades every liquid crypto on Lighter listed in config/lighter-crypto.json (owner, 2026-11-23, for Catalina). */ lighterCrypto?: boolean;
  /** Also trades every liquid non-crypto perp on Lighter listed in config/lighter-other.json: more stocks, indices, commodities, currencies, pre-IPO (owner, 2026-11-24, for Nico and Lucas). */ allLighter?: boolean ; /** A hired evil twin (src/bot/evil.ts): replayed, not stepped. */ evil?: { kind: string; sym: string; of: string; good?: boolean; /** A guest (Competition.guests): where its rules come from and how they did in our tests. */ guest?: Pick<GuestBot, "id" | "from" | "tests"> | null; /** A Chart Fanatics player brought to the desk (src/desk/fancards.ts): its number, or 0 for a player that may use every rule of the guild. Stepped, not replayed. */ fan?: number }; /** A trader hired from the Players Guild (src/bot/guild.ts): its genes. */ guild?: { side: "long" | "short" | "both"; family: "trend" | "mean-reversion" | "any"; adx: "only" | "never" | "any"; speed: "scalp" | "intraday" | "swing" | "any"; world: "crypto" | "market"; fade?: boolean }; /** A hired devil or angel: trades with its genome (src/bot/genes.ts). */ kin?: "devil" | "angel" | "good"; kinOf?: string }
/** Paper competition leverage (owner, 2026-12-03: "they also can trade between 3 and 20x", answer "1": paper only, the 3:1
 *  ceiling stays for anything real). Each trade gets min..max by how well its chart and strategy did on the newer data,
 *  never more than the Lighter market allows and never so much that the liquidation price comes before the stop. */
export interface TradeLeverage { min: number; max: number; /** The competition's normal risk %, so risk genes and guards scale the margin. */ baseRisk?: number; /** Own money (Competition.ownMoney): the leverage a proven chart earns, times this, still at most max. */ boost?: number; /** Margin a trade puts up, % of the account (scaled by the risk genes and guards). */ marginPct: number; /** Most leverage per symbol on Lighter. */ caps?: Record<string, number | null> }
/** The two-week reward (owner, 2026-12-03: "everyone must do at least 25 dollars a day, and after 2 weeks we give them the
 *  bonus"; "a bad day can be made up later"). */
export interface Reward { from: string; days: number; perDay: number; bonus: number; behindExtraCharts: number }
/** A guest (owner, 2026-12-30: "analyse this video ... create a bot with the name of its creator or channel, we will try it
 *  in our system"): a bot copied from a public source, run by one of our own replayed engines (src/bot/evil.ts) on one
 *  market with its own loan, to see how its idea does under our costs. It joins once, at the first trading check with room
 *  on the desk and money in the hiring budget. `tests`: what we measured before it joined, in plain words. */
export interface GuestBot { id: string; name: string; kind: "cross-basket"; sym: string; view: "market" | "crypto"; from: { who: string; channel: string; title: string; url: string; date: string }; tests: string[] }
export interface Competition {
  startGrant: number; /** Risk per trade for competition bots (% of the account). */ riskPctPerTrade: number;
  /** Days after hiring before the first weekly activity check. */ graceDays: number;
  /** Quiet weeks in a row that get a bot replaced. */ maxStrikes: number;
  /** The accountant's money: it lends grants and pays prizes from it, and gets repayments back. No recruit or prize without the money (owner: "we are not an infinite bank"). */ bankUsd: number;
  /** Stars (badges) collected in all for Pro, Master and Experienced trader. */ tiers: number[];
  /** Most charts (symbol and timeframe) a bot chooses to trade. */ maxCharts: number;
  /** Names given to recruits, in order, when a bot is fired. */ recruitNames: string[];
  /** Most players working at once (participants and hires; owner, 2026-12-01: "max 20 working and 30 on the guild, MAX"). At most 20. */ maxPlayers: number;
  /** Most people listed in the Players Guild (candidates plus fired players that can be rehired). At most 30. */ maxGuild: number;
  /** Scalping timeframes the bots may also choose ("1m", "5m"; [] for none). Lighter candles only. */ scalpTimeframes: ("1m" | "5m")[];
  /** Trades a bot must close in a week to avoid a strike. */ minTradesPerWeek: number;
  /** Lighter's funding rate is read as a rate per this many hours and charged every hour (8 = the usual "8-hour rate"; unconfirmed). */ fundingPeriodHours: number;
  /** Prize the accountant pays into the monthly winner's award. */ monthlyPrize: number;
  /** Extra charts a bot may trade while it is last in the month (more chances to catch up, same risk per trade). */ hungryExtraCharts: number;
  /** The four bots as one desk (owner, 2026-11-25, src/bot/desk.ts). dailyLossPct: a fall this big in one Madrid day closes
   *  every position and stops new trades until the next day. drawdownPct: this far under the desk's best, risk per trade is
   *  halved until the desk is back within recoverPct of it. maxCorrelation: a bot may not open a trade in the same direction as
   *  another bot's open position on the same market or on one that moves with it (hourly returns over corrDays days). */
  desk: { dailyLossPct: number; drawdownPct: number; recoverPct: number; maxCorrelation: number; corrDays: number };
  /** Spread and slippage per side (bps) by the market's open interest on Lighter, biggest first; markets with no Lighter data keep costBps. */
  costTiers: { minOiUsd: number; bps: number }[];
  /** An entry is cancelled when the next open is more than this many ATRs (14) from the signal bar's close: the price ran away (0 = off). */
  maxSlipAtr: number;
  /** Free trading day (owner, 2026-12-01: "today they can trade without limits, we will be testing their performances,
   *  encourage them to trade more"): until this moment (ISO, UTC) the desk's daily loss stop, its drawdown halving, the
   *  correlation cap and the slippage cap are off, and every player watches freeExtraCharts more charts. The 3:1 leverage
   *  ceiling, stop-losses, the accountant (badge, stop line, strikes) and the weekend pause stay. Null or past = normal. */
  freeTradingUntil?: string | null; freeExtraCharts?: number;
  leverage?: TradeLeverage; reward?: Reward | null;
  /** A player that doubled and repaid its loan trades its own money (owner, 2026-12-24: "when a trader doubles his initial
   *  loan pick up and make more bold because he is working with his money and not the accountant's"): its size and leverage
   *  are multiplied by these. Leverage stays under competition.leverage.max and the stop still comes before liquidation. */
  ownMoney?: { size: number; leverage: number } | null;
  /** Charts new trades may open on (audit, 2026-12-24: of 3,176 trades, the 1m and 5m charts lost 1,555 USD and all the
   *  others together made 110). Open trades on other charts are managed to their exit. Missing = every timeframe. */
  entryTimeframes?: string[];
  /** The desk's 4-hour fade (audit, 2026-12-24): one strategy traded on the most liquid markets together, because it held up
   *  over all of them (45 weeks: profit factor 1.90 as measured then, about 1.4 with the backtester corrected on 2026-12-30). Since the base
   *  system (`core`) it is only used for the guild's fade specialists. It rests while its own trades of the last
   *  `days` days have a profit factor under minPF. Every player that may trade its side gets `share` of its charts at half
   *  risk; a fade specialist from the guild trades all of them at full risk. */
  fade?: { id: string; tf: string; charts: number; share: number; days: number; minPF: number } | null;
  /** The base system every player trades (owner, 2026-12-30: "create an effective system so the players are profitable").
   *  `sleeves`: engines that make money on different days. Each trades its strategies on `tf` charts of Lighter crypto that
   *  costs at most `maxCostBps` a side (only `symbols` when given; those are left out of the other sleeves), risks
   *  `riskPct` of the account per trade down to the stop, and closes with the ladder (stepped) or single (one stop and the
   *  rule's own exit). All of them together stay under `grossX` times the account. While a sleeve's own trades of the last
   *  `days` days have a profit factor under minPF it trades at `weakScale` size. A player's risk genes move its size by at
   *  most `maxGene`. Everything else a player trades is its lab: `labCharts` charts at `labScale` size, only where a trade
   *  costs at most `labMaxCostBps`. `from`: when it started (its live record). */
  core?: { sleeves: { name: string; ids: string[]; tf: string; exits: "ladder" | "single"; riskPct: number; maxCostBps: number; symbols?: string[] }[]; grossX: number; maxGene: number; days: number; minPF: number; weakScale: number; labCharts: number; labScale: number; labMaxCostBps: number; from: string } | null;
  /** Every player may pick from every Lighter market, both worlds (owner, 2026-12-11; default true). */ allMarkets?: boolean;
  /** The books open now (src/bot/books.ts; owner, 2026-12-24): a new `id` closes the old books and opens new ones with `bankUsd` in the bank and `weeklyUsd` a week for the accountant to hire with. */ books?: { id: string; bankUsd: number; weeklyUsd: number };
  /** Stopped players the owner brought back with their own money (src/desk/fanatics.ts, comeBack): each one once. From then on
   *  they may use every rule of the Chart Fanatics guild. */ comebacks?: { id: string; at: string; why: string }[];
  /** Money the owner added to the accountant after the start (ISO time in UTC, USD, why). */ deposits?: { at: string; usd: number; why: string }[];
  /** Bold guild candidates (owner, 2026-12-16: "we want the bold and fierce for the money"). */ guildBold?: boolean;
  /** Start the guild over: when this changes (any text, e.g. a date), the next trading check breeds a whole new set of
   *  candidates instead of keeping the best of the last one. Candidates the owner already ordered to hire stay. */ guildFresh?: string;
  /** Compete mode (owner, 2026-12-01): each chart trades every strategy of the short list that made money on it, and charts
   *  are chosen by expected profit per day (busyOrder) instead of quality alone. Default on. */ compete?: boolean;
  /** Owner review 2026-12-01: "the trading hours should be 24/7 365 days, no more stops at night or weekends". false (default):
   *  no weekend pause from alwaysOpenFrom on (older weekends of replayed histories keep the pause they had). true: the old
   *  Friday 22:00 to Monday 00:00 Madrid pause. */ weekendPause?: boolean; alwaysOpenFrom?: string;
  /** The day-end rule (close what is held above the account at a new Madrid day). Off since the review of 2026-12-01. */ dayEndRule?: boolean;
  /** Seats the owner leaves empty once their player is fired (no recruit; owner review 2026-12-01: Nico's and Lucas's seats). */ emptySeats?: string[];
  /** The accountant's interest on what a player still owes, % of the debt charged every week at the activity check, from the
   *  account (owner review 2026-12-01: "loan to the participants and charge them the interest, the spread and the funding").
   *  Paid to the bank; a debt never grows. 0 = no interest. */ interestPctWeek?: number;
  /** Probe charts per player (owner review 2026-12-01: "they should probe strategies and different ticks ... make mistakes
   *  and be fired or get better"): chart-and-strategy pairs not proven yet, traded at half risk; kept when they make money. */ probes?: number;
  /** Decisions that wait for the owner's yes or no on the Accountant screen: hiring a recruit, and a bot asking for real money. */
  approvals: { hire: boolean; realMoney: boolean };
  bots: CompetitionBot[];
  /** Bots copied from public sources, on trial with their own loan. */ guests?: GuestBot[];
  /** The Chart Fanatics guild (src/desk/fanatics.ts): one trial player per video, on its own pretend money, beside the desk. */
  fanatics?: { /** Starting account of each player. */ grant: number; /** Risk per trade at the stop, % of the account. */ riskPct: number; /** Largest single trade and largest total, in accounts. */ maxX: number; grossX: number;
    /** A trade is skipped when its stop is nearer than this many round-trip costs. */ costGate: number; /** A player leaves when its account falls to this share of the grant. */ stopAt: number; /** Trades before a verdict. */ minTrades: number } | null;
}
/** The owner's ceilings (2026-12-01): never more than 20 players working and 30 people in the guild. */
export const MAX_PLAYERS_CEILING = 20, MAX_GUILD_CEILING = 30;
export const DEFAULT_COMPETITION: Competition = { startGrant: 250, riskPctPerTrade: 2, graceDays: 7, maxStrikes: 3, bankUsd: 1500, tiers: [4, 8, 12], maxCharts: 8, scalpTimeframes: ["1m", "5m"], minTradesPerWeek: 5, fundingPeriodHours: 8, monthlyPrize: 25, hungryExtraCharts: 2,
  desk: { dailyLossPct: 3, drawdownPct: 7, recoverPct: 3.5, maxCorrelation: 0.8, corrDays: 30 },
  costTiers: [{ minOiUsd: 100e6, bps: 3 }, { minOiUsd: 10e6, bps: 5 }, { minOiUsd: 2e6, bps: 8 }, { minOiUsd: 500e3, bps: 15 }, { minOiUsd: 100e3, bps: 25 }, { minOiUsd: 0, bps: 40 }],
  maxSlipAtr: 0.5, approvals: { hire: true, realMoney: true }, maxPlayers: 20, maxGuild: 30, weekendPause: false, alwaysOpenFrom: "2026-12-01T19:00", dayEndRule: false, emptySeats: [], interestPctWeek: 1, probes: 3,
  recruitNames: ["Atlas", "Bruno", "Cleo", "Dante", "Echo", "Freya", "Gus", "Hana", "Iris", "Juno", "Kai", "Luna", "Milo", "Nina", "Otto", "Pia", "Quinn", "Rosa", "Sol", "Tara", "Uma", "Vito", "Wren", "Yara", "Zeno"],
  bots: [
  { id: "stocks-bull", name: "Nico", view: "market", side: "both", motto: "Free to buy or sell short, on stocks, gold and every other Lighter market that is not crypto.", allLighter: true },
  { id: "stocks-bear", name: "Lucas", view: "market", side: "short", motto: "Sells weakness in stocks, gold and every other Lighter market that is not crypto.", allLighter: true },
  { id: "crypto-bull", name: "Catalina", view: "crypto", side: "both", motto: "Free to buy or sell short, on any crypto Lighter trades.", lighterCrypto: true },
  { id: "crypto-bear", name: "Valeria", view: "crypto", side: "short", motto: "Sells weakness in crypto." },
] };

/** Hard ceiling on the paper bot's leverage (exposure / account value). Not configurable. */
export const LEVERAGE_CEILING = 3;
/** Ceiling for the paper competition's leverage per trade (owner's choice, 2026-12-03). Real money keeps LEVERAGE_CEILING. */
export const PAPER_LEVERAGE_CEILING = 20;

export function readJson<T>(path: string, fallback: T): T {
  try { return JSON.parse(readFileSync(path, "utf8")) as T; } catch { return fallback; }
}
/** Atomic write: a crash mid-write never leaves a half-written file. */
export function writeJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = path + ".tmp";
  writeFileSync(tmp, JSON.stringify(value, null, 1));
  renameSync(tmp, path);
}
export function settings(): Settings {
  const s = readJson<Settings | null>(join(ROOT, "config", "settings.json"), null);
  if (!s) throw new Error("config/settings.json is missing or not valid JSON");
  // Owner's rule: total exposure must always stay under 3 times the account. The code refuses any setting at or above it.
  if (!(s.bot.maxLeverage > 0 && s.bot.maxLeverage < LEVERAGE_CEILING)) throw new Error(`config/settings.json: bot.maxLeverage must be above 0 and below ${LEVERAGE_CEILING}`);
  s.exits = s.exits ?? DEFAULT_EXITS;
  const e = s.exits; const fsum = e.fractions.reduce((a, b) => a + b, 0);
  if (!(e.mode === "single" || (e.mode === "ladder" && e.tpR.length && e.tpR.length === e.fractions.length && e.tpR.every((r, i) => r > 0 && (i === 0 || r > e.tpR[i - 1])) && e.fractions.every(f => f > 0) && fsum <= 1 + 1e-9)))
    throw new Error("config/settings.json: exits needs mode \"single\", or mode \"ladder\" with rising tpR values and one fraction per take-profit adding up to at most 1");
  if (e.slR?.length && !(e.mode === "ladder" && e.slR.length === (e.slFractions ?? []).length && e.slR.every((r, i) => r > 0 && r < 1 && (i === 0 || r > e.slR![i - 1])) && e.slFractions!.every(f => f > 0) && e.slFractions!.reduce((a, b) => a + b, 0) < 1))
    throw new Error("config/settings.json: exits.slR needs rising values between 0 and 1 (parts of the risk), one slFractions value each, adding up to less than 1");
  s.lighter = { accountIndex: null, budgetUsd: 500, live: false, prices24h: true, minOpenInterestUsd: 25000, ...(s.lighter ?? {}) };
  // Real orders are not built yet. Turning this on must fail loudly rather than look like it works.
  if (s.lighter.live) throw new Error("config/settings.json: lighter.live is true, but sending real orders to Lighter is not built yet. Set it to false.");
  s.selection = { maxStrategies: 4, testShare: 0.3, refreshDays: 7, ...(s.selection ?? {}) };
  if (!(s.selection.maxStrategies >= 1 && s.selection.maxStrategies <= 14)) throw new Error("config/settings.json: selection.maxStrategies must be between 1 and 14");
  // The GitHub run (TD_ENGINE=1) is the copy that trades, whatever the PC's settings.remote says.
  if (process.env.TD_ENGINE === "1") s.remote = null;
  // A run on a temporary data folder (tests, the smoke run, research copies) never talks to the real bots on GitHub
  // (audit 2026-12-01: with remote set, "bun run check" would have synced the smoke run's fake bots to bot-data).
  if (process.env.TD_DATA_DIR) s.remote = null;
  if (s.remote && !(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(s.remote.repo ?? "") && /^[A-Za-z0-9_./-]+$/.test(s.remote.branch ?? ""))) throw new Error("config/settings.json: remote needs repo \"owner/name\" and branch (for example \"bot-data\"), or null");
  s.competition = { ...DEFAULT_COMPETITION, ...(s.competition ?? {}) };
  const c = s.competition;
  if (!(c.startGrant >= 50)) throw new Error("config/settings.json: competition.startGrant must be at least 50");
  if (!(c.graceDays >= 0 && c.maxStrikes >= 1 && c.bankUsd >= c.startGrant * c.bots.length)) throw new Error("config/settings.json: competition needs graceDays >= 0, maxStrikes >= 1 and bankUsd of at least one grant per bot");
  if (!(c.tiers.length === 3 && c.tiers.every((t, i) => t > 0 && (i === 0 || t > c.tiers[i - 1])))) throw new Error("config/settings.json: competition.tiers needs three rising numbers (Pro, Master, Experienced trader)");
  if (!(Array.isArray(c.scalpTimeframes) && c.scalpTimeframes.every(t => t === "1m" || t === "5m"))) throw new Error("config/settings.json: competition.scalpTimeframes may hold \"1m\" and \"5m\" only");
  if (!(c.minTradesPerWeek >= 0 && c.fundingPeriodHours >= 1 && c.monthlyPrize >= 0 && c.hungryExtraCharts >= 0 && c.hungryExtraCharts <= 10)) throw new Error("config/settings.json: competition needs minTradesPerWeek >= 0, fundingPeriodHours >= 1, monthlyPrize >= 0, hungryExtraCharts 0-10");
  if (!(c.maxCharts >= 1 && c.maxCharts <= 30) || !c.recruitNames.length) throw new Error("config/settings.json: competition.maxCharts must be 1-30 and recruitNames not empty");
  c.desk = { ...DEFAULT_COMPETITION.desk, ...(c.desk ?? {}) }; c.approvals = { ...DEFAULT_COMPETITION.approvals, ...(c.approvals ?? {}) };
  const k = c.desk; if (!(k.dailyLossPct > 0 && k.dailyLossPct <= 20 && k.drawdownPct > 0 && k.drawdownPct <= 50 && k.recoverPct >= 0 && k.recoverPct < k.drawdownPct && k.maxCorrelation > 0 && k.maxCorrelation <= 1 && k.corrDays >= 3))
    throw new Error("config/settings.json: competition.desk needs dailyLossPct 0-20, drawdownPct 0-50, recoverPct below drawdownPct, maxCorrelation 0-1, corrDays at least 3");
  if (!(Array.isArray(c.costTiers) && c.costTiers.length && c.costTiers.every((t, i) => t.minOiUsd >= 0 && t.bps >= 0 && t.bps <= 200 && (i === 0 || t.minOiUsd < c.costTiers[i - 1].minOiUsd)) && c.costTiers.at(-1)!.minOiUsd === 0))
    throw new Error("config/settings.json: competition.costTiers needs falling minOiUsd values ending at 0, bps 0-200 each");
  const lv = c.leverage; if (lv && !(lv.min >= 1 && lv.max >= lv.min && lv.max <= PAPER_LEVERAGE_CEILING && lv.marginPct > 0 && lv.marginPct <= 50)) throw new Error(`config/settings.json: competition.leverage needs 1 <= min <= max <= ${PAPER_LEVERAGE_CEILING} and marginPct between 0 and 50`);
  if (c.books && !(c.books.id && c.books.bankUsd > 0 && c.books.weeklyUsd >= 0 && c.books.weeklyUsd <= c.books.bankUsd)) throw new Error("config/settings.json: competition.books needs an id, a positive bankUsd and a weeklyUsd no larger than it");
  if ((c.deposits ?? []).some(x => !(x.usd > 0 && Number.isFinite(Date.parse(x.at + (x.at.length === 16 ? ":00Z" : "")))))) throw new Error("config/settings.json: competition.deposits needs at (YYYY-MM-DDTHH:MM, UTC) and a positive usd for each");
  const rw = c.reward; if (rw && !(Number.isFinite(Date.parse(rw.from + "T00:00:00Z")) && rw.days >= 1 && rw.perDay > 0 && rw.bonus >= 0 && rw.behindExtraCharts >= 0)) throw new Error("config/settings.json: competition.reward needs from (YYYY-MM-DD), days, perDay, bonus and behindExtraCharts");
  if (c.freeTradingUntil != null && !Number.isFinite(Date.parse(c.freeTradingUntil))) throw new Error("config/settings.json: competition.freeTradingUntil must be a date and time (ISO) or null");
  if (c.freeExtraCharts != null && !(Number.isInteger(c.freeExtraCharts) && c.freeExtraCharts >= 0 && c.freeExtraCharts <= 8)) throw new Error("config/settings.json: competition.freeExtraCharts must be 0-8");
  if (c.interestPctWeek != null && !(c.interestPctWeek >= 0 && c.interestPctWeek <= 5)) throw new Error("config/settings.json: competition.interestPctWeek must be 0-5");
  if (c.probes != null && !(Number.isInteger(c.probes) && c.probes >= 0 && c.probes <= 6)) throw new Error("config/settings.json: competition.probes must be 0-6");
  if (c.alwaysOpenFrom != null && !Number.isFinite(Date.parse(c.alwaysOpenFrom.slice(0, 16) + ":00Z"))) throw new Error("config/settings.json: competition.alwaysOpenFrom must be a date and time (UTC)");
  if (c.ownMoney && !(c.ownMoney.size >= 1 && c.ownMoney.size <= 2 && c.ownMoney.leverage >= 1 && c.ownMoney.leverage <= 2)) throw new Error("config/settings.json: competition.ownMoney needs size and leverage between 1 and 2");
  if (c.entryTimeframes && !(c.entryTimeframes.length && c.entryTimeframes.every(t => ["1m", "5m", "15m", "30m", "1h", "4h", "1d"].includes(t)))) throw new Error("config/settings.json: competition.entryTimeframes may hold 1m, 5m, 15m, 30m, 1h, 4h and 1d");
  const fd = c.fade; if (fd && !(typeof fd.id === "string" && ["15m", "30m", "1h", "4h", "1d"].includes(fd.tf) && fd.charts >= 1 && fd.charts <= 30 && fd.share >= 0 && fd.share <= fd.charts && fd.days >= 14 && fd.minPF >= 1)) throw new Error("config/settings.json: competition.fade needs id, tf, charts 1-30, share up to charts, days of at least 14 and minPF of at least 1");
  const co = c.core; if (co && !(co.sleeves.length && co.sleeves.every(q => q.name && q.ids.length && ["1h", "4h", "1d"].includes(q.tf) && ["ladder", "single"].includes(q.exits) && q.riskPct > 0 && q.riskPct <= 3 && q.maxCostBps > 0) && co.grossX > 0 && co.grossX <= 5 && co.maxGene >= 1 && co.maxGene <= 2 && co.days >= 14 && co.minPF >= 0.5 && co.weakScale > 0 && co.weakScale <= 1 && co.labCharts >= 0 && co.labScale > 0 && co.labScale <= 1 && co.labMaxCostBps > 0 && Number.isFinite(Date.parse(co.from + ":00Z")))) throw new Error("config/settings.json: competition.core needs sleeves (name, ids, tf 1h, 4h or 1d, exits ladder or single, riskPct up to 3, maxCostBps), grossX up to 5, maxGene 1-2, days of at least 14, minPF, weakScale and labScale up to 1, labCharts, labMaxCostBps and from (YYYY-MM-DDTHH:MM, UTC)");
  const gs = c.guests ?? []; if (gs.some(g => !(/^[a-z0-9-]{2,30}$/.test(g.id ?? "") && g.name && g.kind === "cross-basket" && g.sym && ["market", "crypto"].includes(g.view) && g.from?.who && /^https:\/\//.test(g.from?.url ?? "") && Array.isArray(g.tests))) || new Set(gs.map(g => g.id)).size !== gs.length)
    throw new Error("config/settings.json: competition.guests needs, for each, its own id (a-z, 0-9, -), name, kind \"cross-basket\", sym, view, from (who, channel, title, url with https, date) and tests");
  const fa = c.fanatics; if (fa && !(fa.grant >= 50 && fa.riskPct > 0 && fa.riskPct <= 5 && fa.maxX > 0 && fa.grossX >= fa.maxX && fa.grossX <= PAPER_LEVERAGE_CEILING && fa.costGate >= 0 && fa.costGate <= 20 && fa.stopAt > 0 && fa.stopAt < 1 && fa.minTrades >= 10))
    throw new Error(`config/settings.json: competition.fanatics needs grant >= 50, riskPct up to 5, 0 < maxX <= grossX <= ${PAPER_LEVERAGE_CEILING}, costGate 0-20, stopAt between 0 and 1 and minTrades of at least 10`);
  if (!(c.maxSlipAtr >= 0 && c.maxSlipAtr <= 10)) throw new Error("config/settings.json: competition.maxSlipAtr must be 0-10 (0 = off)");
  if (!(Number.isInteger(c.maxPlayers) && c.maxPlayers >= c.bots.length && c.maxPlayers <= MAX_PLAYERS_CEILING)) throw new Error(`config/settings.json: competition.maxPlayers must be ${c.bots.length}-${MAX_PLAYERS_CEILING}`);
  if (!(Number.isInteger(c.maxGuild) && c.maxGuild >= 9 && c.maxGuild <= MAX_GUILD_CEILING)) throw new Error(`config/settings.json: competition.maxGuild must be 9-${MAX_GUILD_CEILING}`);
  if (!(c.riskPctPerTrade > 0 && c.riskPctPerTrade <= 5)) throw new Error("config/settings.json: competition.riskPctPerTrade must be above 0 and at most 5");
  if (!c.bots.every(b => /^[a-z0-9-]+$/.test(b.id) && (b.view === "market" || b.view === "crypto") && (b.side === "long" || b.side === "short" || b.side === "both")) || new Set(c.bots.map(b => b.id)).size !== c.bots.length)
    throw new Error("config/settings.json: competition.bots need unique ids (a-z, 0-9, -), view \"market\" or \"crypto\", side \"long\", \"short\" or \"both\"");
  return s;
}
export function universe(): Sym[] {
  const u = readJson<Sym[] | null>(join(ROOT, "config", "universe.json"), null);
  if (!u || !Array.isArray(u)) throw new Error("config/universe.json is missing or not valid JSON");
  return u;
}
export const exists = existsSync;
/** Crypto tickers on Lighter that a bot with lighterCrypto may trade (only while liquid there). The owner may edit the list. */
/** Non-crypto tickers on Lighter (stocks, ETFs, indices, commodities, currencies, bonds, pre-IPO) that a bot with allLighter may trade. */
export function lighterOtherList(): string[] { return readJson<string[]>(join(ROOT, "config", "lighter-other.json"), []).filter(x => typeof x === "string").map(x => x.toUpperCase()); }
export function lighterCryptoList(): string[] { return readJson<string[]>(join(ROOT, "config", "lighter-crypto.json"), []).filter(x => typeof x === "string").map(x => x.toUpperCase()); }
