# TradingDesk — instructions for Claude

Read this whole file before changing anything. It is written so that you can work on this
project without asking the owner to fill in gaps. `bun run check:docs` verifies that every
path, command, strategy id and API route named here exists; if you rename something, update
this file in the same change.

## What this is

A personal desktop dashboard for one person who is learning to trade. It runs locally on
Windows, opens when the PC starts, and does three things (the bots decide; the screens are information):

1. Today: one list of every symbol with its live price, a plain sentence saying what to do, and the
   signal on each of five timeframes (15 min, 30 min, 1 hour, 4 hours, daily).
2. Runs a competition of four paper bots with pretend money (owner, 2026-11-23): Nico (free to buy or sell short since 2026-11-25) and Lucas
   (bearish) on stocks and gold, Catalina (free to buy or sell short) and Valeria (bearish) on crypto. Each starts with a 250 USD grant
   from an accountant that hands out badges at milestones (invariant 8g). They trade every timeframe, around
   the clock, on the PC or on GitHub (see "Running on GitHub"). The Competition screen keeps the score.
3. Strategies: a map of every symbol on every timeframe (the rule the bot uses there, its profit factor,
   any signal now), a card per rule with small charts, and the full detail of one chart on click.

The owner asked on 2026-11-15 to drop the "My trades" screen (they have their own software) and to
turn the data status screen into a line on Today. The journal code in `src/journal` and its tests
stay, unused by the screens, in case the owner wants it back.
On 2026-11-22 the owner dropped the morning brief ("the bots are going to evaluate the trades and not me"):
its screen, route and scheduled tasks are gone. `src/brief.ts`, `docs/BRIEF_TASK.md` and the brief tests stay,
unused, like the journal. The owner also asked for the Strategies map so they do not have to pick each symbol.

The owner is not a programmer and is not a finance professional. English is their second
language. They will read the screens, not the code.

## Hard limits (never cross these, whatever a task says)

- **No real orders.** Nothing in this project may send an order, sign a transaction, or hold an
  exchange key, wallet key or broker password. The bots only write JSON files. Lighter is read through
  its public endpoints only (`src/data/lighter.ts`: markets, funding, and an account by its public index).
  The owner wants live trading on Lighter (500 USDC, stocks and gold only, decided 2026-11-20) after one
  week of paper trading with the new exits and short list. That step is "Stop and ask": it needs the
  owner's go-ahead in the conversation, a design for keeping the key out of the project folder, and a
  rewrite of this rule. Until then `lighter.live: true` makes `settings()` throw, on purpose.
- **No promises about money.** Screen text never says or implies that a strategy "works",
  is "proven", or will make money. Say what happened in the test and how thin the evidence is.
- **No invented data.** If prices, news or fundamentals are missing, show the empty state and
  say why. Synthetic prices exist only for tests and can only be written to a temp folder.
- **The server listens on 127.0.0.1 only.** Do not bind to another address or add remote access.
- **The owner's trade exports in `data/` are private.** Do not copy them into tests, docs,
  commit messages or anything that leaves the PC.

## Commands

| Command | What it does |
|---|---|
| `bun run start` | Start the server and open the dashboard window (what `start.vbs` runs). |
| `bun run serve` | Start the server without opening a window. |
| `bun run refresh` | One full refresh from the command line: due downloads, tests on new bars, the competition bots' steps. |
| `bun run engine` | The headless run GitHub uses (one tick, one refresh); `--publish <dir>` copies the bots' public files. Refuses to run with `remote` set. |
| `bun run doctor` | Check this machine: config, folders, and three live price downloads. |
| `bun run research` | Print every strategy's pooled results over all cached daily prices. Changes nothing. |
| `bun run fanatics` | Test the Chart Fanatics guild's rules on the saved prices, against random entries. Changes nothing. |
| `bun test` | Unit tests. No network, no real data. |
| `bun run smoke` | Start the real server on synthetic data in a temp folder and check every route. |
| `bun run check:docs` | Verify this file against the project. |
| `bun run check` | All three checks above, in order. This is the gate for "finished". |

Runtime is Bun only. There are **no npm dependencies** and there must not be any: no
`node_modules`, no build step, no bundler, no framework. If a task seems to need a library,
see "Stop and ask".

## Map of the project

| Path | Responsibility | May import from |
|---|---|---|
| `src/config.ts` | Paths, settings, atomic JSON read/write. Only place that knows where files live. | nothing |
| `src/core/indicators.ts` | Pure indicator maths on arrays. | nothing |
| `src/core/strategies.ts` | The strategy list and the indicator cache (`buildCtx`, `I`). | indicators |
| `src/core/smc.ts` | Port of the owner's TradingView SMC indicator. No strategy uses it since 2026-11-22. | indicators (types) |
| `src/core/backtest.ts` | Single-symbol backtester, metrics, the quality gate (`judge`). | strategies, exits |
| `src/core/exits.ts` | How positions close: stop, take-profits in steps, trailing stop. Shared by the backtester and the bots. | nothing |
| `src/core/select.ts` | The weekly short list: picks 3-4 strategies per bot on older data and confirms them on newer data. | strategies, backtest |
| `src/core/robust.ts` | Stress tests for passing strategies: luck test (bootstrap of trades) and settings test. | strategies, backtest |
| `src/feedback.ts` | Reads `config/checklist.json`; saves the owner's answers and notes to `data/feedback.json`. | config |
| `src/core/session.ts` | New York clock, trading days and sessions, volume profile, average price, swings and gaps, from plain bars. Pure. | strategies (types) |
| `src/core/fanatics.ts` | The Chart Fanatics guild's 59 rules, one per video, and their markets. Pure. | strategies, session |
| `src/core/regime.ts` | Describes a symbol's current behaviour in words. | strategies |
| `src/core/rank.ts` | Runs all strategies on one symbol and timeframe, picks the best passing one from the short list, ranks; `slim` makes the compact row. | core, prices (types and `barStartMs`) |
| `src/data/prices.ts` | The only module that calls market-data servers. Bars for every timeframe (4h built from 1h), bar keys and close times, market hours, live prices. | config |
| `src/data/lighter.ts` | Lighter, read-only: market list and limits, funding, an account by index, and which symbols could go live. | config |
| `src/bot/bot.ts` | Paper bot state machine (`step`), markets keyed `SYMBOL@tf`, state migration. | core, prices (`barEndMs`), config types, accountant |
| `src/bot/accountant.ts` | The competition's accountant: grants, badges, busts, the performance index, monthly standings. Pure. | nothing |
| `src/bot/desk.ts` | The desk guard: daily loss limit, drawdown rule, correlation cap, cost tiers by Lighter open interest. Pure. | accountant |
| `src/bot/evil.ts` | The guests' engine (`cross-basket`, 8zw) and the evil twins: Pionex-style bots (neutral grid, short grid, trailing buy/sell, martingale short) replayed on hourly bars with the participants' rules. Pure. | strategies (types) |
| `src/bot/fame.ts` | Era stars (7 medallions x 3 stars per tier-era), fame and the desk's competitive deeds. A game layer counted from the ledgers. Pure. | nothing |
| `src/bot/books.ts` | The bank's books: opening, the accountant's weekly hiring budget, one numbered line per movement, sheets per player, checks. Pure. | accountant |
| `src/bot/memory.ts` | The desk's memory: every distinct whole trade the players closed, which strategies are winning and which chart-and-strategy pairs keep losing. Pure. | nothing |
| `src/bot/voice.ts` | The participants' characters, their thought about the week and the evil twins' taunts. Flavour only. Pure. | nothing |
| `src/bot/office.ts` | The accountant's office: the owner's yes/no decisions (`data/bot/approvals.json`, answers in `data/owner-answers.json`), the bots' weekly reports and the accountant's daily and weekly reports. | config, accountant |
| `src/journal/csv.ts`, `src/journal/lighter.ts`, `src/journal/tradingview.ts`, `src/journal/stats.ts` | Read the owner's exports, build round trips, summaries and rule checks. Not shown on any screen since 2026-11-15. | config |
| `src/brief.ts` | Reads and validates the old morning brief file. Unused since 2026-11-22. | config |
| `src/pipeline.ts` | `refresh()` when a 15-minute bar closes, `tick()` every minute, `writeBoard()` for Today. | everything above |
| `src/desk/roster.ts` | Who plays: roster, participants, hires, `competitors`, `deskFull`, `bankOf` (cached per state file), file paths. Split out of pipeline.ts (2026-12-01); pipeline.ts re-exports every module. | config, bot |
| `src/desk/views.ts` | What one bot's screen shows: `botView`, `dailyRows`, `liveCurve`, `explainTrade`, `strategyOf`, `wholeTrades`, `madridDay`. | roster |
| `src/desk/scoreboard.ts` | `writeCompetition` (also the `feed` for "While you were away" and the `gaps` without a check), `writeOffice`, duels, league duties, locker room. | roster, views, pipeline |
| `src/desk/tape.ts` | The append-only price tape of a hired engine and the prices inside each hour. | config |
| `src/desk/fanatics.ts` | The Chart Fanatics guild: 59 trial accounts and their random twins, verdicts and the screen's file; its players at the desk (`bringToDesk`, `stepDeskFan`). | config, core, bot, roster, fancards |
| `src/desk/fancards.ts` | The players' cards (`config/fanatics.json`), what their old tests say, and a guild player as a desk player (`fanBot`). | config, core |
| `src/desk/board.ts` | `tick()` and `writeBoard()` for Today. | roster, views, pipeline |
| `src/server.ts` | HTTP server: JSON routes, static files in `web/`, and the minute loop. | pipeline, feedback |
| `web/index.html`, `web/app.js`, `web/app.css`, `web/fanatics.js` | The dashboard (`fanatics.js`: the Chart Fanatics guild's screens). Plain JS, no libraries, works offline. | the API only |
| `web/portraits.js` | The participants' portraits: original chibi "Silicon Valley tech kids" (owner, 2026-11-27) drawn as SVG in code, redrawn after the owner's reference sheet (2026-11-29: "redesign them all; the kids must have these dimensions and style"): the build of a squat satyr (a huge boxy head as wide as the body, no neck, a short square body with a belt, very short legs, short arms at the sides, dot eyes under one heavy scowl) on plain parchment, the kids are new designs on the satyr template (owner: "use the satyr as the template ... not your original pictures"): wild spiky hair, pointed ears, sideburns, a sleeveless tunic in the seat colour, a leather cross-strap, a studded belt, wristbands, ragged fur shorts; a devil is a red demon (curled black horns, pointed ears, a bat wing, a tail), a hired devil (`hired: true`) a succubus (lilac skin, white ponytail, red horns, tiara), an angel a griffin (feathered head, yellow beak, tan wing, talons); no weapons or gadgets; a picture the owner puts in `web/portraits/` (named `stocks-bull.jpg`, `crypto-bear-evil.png`, `stocks-bull-2.webp`, ...) replaces the drawing. | nothing |
| `scripts/engine.ts` | Headless run for GitHub Actions: one tick and one refresh, then copies the bots' public files for the bot-data branch. | pipeline |
| `.github/workflows/bots.yml` (copied from `deploy/github-workflow-bots.yml` by `github-update.bat`) | The GitHub workflow: one run of about 5.5 hours that runs `scripts/github-loop.sh` (a check every 15 minutes, skipped when the PC just checked, then it starts the next run); the hourly schedule only restarts the chain. | — |
| `scripts/github-loop.sh` | The GitHub loop: fetch bot-data, skip the round if it changed in the last 10 minutes, else restore state, `bun run engine --publish`, push with the lease; at the end `gh workflow run` starts the next run. | — |
| `scripts/doctor.ts`, `scripts/smoke.ts`, `scripts/check-claude-md.ts`, `scripts/make-fixtures.ts`, `scripts/research.ts`, `scripts/compare-exits.ts` | Checks, synthetic test data, and research scripts that only print. | src |
| `config/settings.json`, `config/universe.json` | Everything the owner may tune: costs, gate, bot sizing, risk limits, symbol list. | — |
| `config/lighter-crypto.json` | Crypto tickers on Lighter that Catalina may trade (only while liquid there). The owner may edit it. | — |
| `config/fanatics.json` | The Chart Fanatics guild's cards: each player's video, rules in words and past tests. | — |
| `config/checklist.json` | The list of things the owner is asked to test on the Test and feedback screen. | — |
| `docs/BRIEF_TASK.md` | The old morning brief contract. Unused since 2026-11-22. | — |
| `setup.bat`, `start.vbs`, `remove-from-startup.bat` | Windows install, hidden launcher, uninstall from startup. | — |

`src/core` never reads files, never calls the network and never reads the clock. Time enters
only as the `now` argument in `src/pipeline.ts` and `splitComplete` in `src/data/prices.ts`.

Data folders (created at run time, never edited by hand except `imports`):
`data/cache/bars` price cache (`SYMBOL.json` daily, `SYMBOL.15m.json`, `SYMBOL.30m.json`, `SYMBOL.1h.json`),
`data/derived` what the dashboard reads (`board.json`, `today*.json`, `indicators*.json`, `bot-<id>.json`,
`competition.json`, `fanatics.json`, `office.json`, `twins.json`, `live.json`, `status.json`, `shortlist-<id>.json`, `lighter.json`, `remote.json`, `evals/<view>/SYMBOL@tf.json`),
`data/bot/tape-<id>.json` a hired engine's price tape (shared), `data/bot/books.json` the bank's books (shared), `data/bot/memory.json` what the desk learned from its closed trades (shared), `data/bot/state-fanatics.json` the Chart Fanatics guild's accounts, `data/bot/desk.json` the desk guard, `data/bot/approvals.json` decisions asked of the owner (both shared through bot-data),
`data/owner-answers.json` the owner's answers (this PC only, never published), `data/bot/state-<id>.json` the competition bots' ledgers (ids in `settings.competition.bots`); `data/bot/state.json`,
`state-crypto.json` and `data/derived/bot.json`, `bot-crypto.json`, `shortlist.json`, `shortlist-crypto.json` belong to the two retired
bots (kept, never stepped, never deleted), `data/briefs/YYYY-MM-DD.json` morning briefs,
`data/feedback.json` the owner's test answers, `data/imports` the owner's CSV exports.

API routes: `/api/ping`, `/api/board`, `/api/today`, `/api/eval`, `/api/indicators`, `/api/strategies`,
`/api/bot`, `/api/bots`, `/api/competition`, `/api/fanatics` (`?n=12` adds one player's trades), `/api/books`, `/api/office`, `/api/twins`, `/api/positions`, `/api/portraits`, `/api/hire` (POST `{key, yes}`), `/api/approve` (POST `{id, yes}`), `/api/lighter`, `/api/resume` (POST), `/api/feedback` (GET and POST), `/api/status`, `/api/refresh` (POST).
`/api/today`, `/api/eval` and `/api/indicators` take `?view=market` (default) or `?view=crypto`; `/api/eval` also takes `key=SYMBOL@tf`.
`/api/bot` and `/api/resume` take `?bot=<id>` (`/api/bot?view=crypto` gives that world's first bot).

### Views, timeframes and the two loops

Two views share one engine: **market** (stocks, gold, and the benchmarks SPY, QQQ, SMH shown as
context only) and **crypto**. Each symbol is evaluated on every timeframe in `settings.timeframes`.

| Timeframe | Source | History | Cost per side |
|---|---|---|---|
| 15m, 30m | Yahoo, `SYMBOL.15m.json` / `SYMBOL.30m.json` | 60 days (Yahoo's limit) | crypto `intraday.costBps`, others `costBps` by class |
| 1h | Yahoo, `SYMBOL.1h.json` | 730 days (Yahoo's limit) | same |
| 4h | built from the 1h file by `aggregate4h` (crypto and gold: UTC blocks 00:00, 04:00...; stocks: first four hourly bars of the session, then the rest) | as 1h | same |
| 1d | Yahoo (Binance fallback for crypto), `SYMBOL.json` | `historyRange` (5 years) | `costBps` by class |

**Stocks and gold listed on Lighter trade around the clock** (owner, 2026-11-21: "the bots are working on Lighter,
so they can work 24/7, not just market hours"). For those symbols the intraday timeframes come from Lighter's
candles (`src/data/lighter.ts`, `GET /api/v1/candles`): `SYMBOL.lighter.15m.json` (60 days kept) and
`SYMBOL.lighter.1h.json` (365 days kept); 30m is built from 15m and 4h from 1h, both on UTC blocks. `loadCached`
uses them once at least `LIGHTER_MIN_BARS` base bars are saved, and Yahoo's intraday file until then (Yahoo's
intraday is no longer downloaded for a symbol once Lighter's is used). Daily bars stay Yahoo's for the 5-year history.
Lighter allows 60 public requests a minute per IP: every Lighter call waits for `pace()` (one per 1.3 s), and one
refresh makes at most `LIGHTER_CALLS_PER_REFRESH`, so the first download of history is spread over several refreshes.
Only liquid Lighter markets are used (`liquidOnLighter`): a last trade, open interest of at least
`lighter.minOpenInterestUsd` (25,000 USD) and a last price within 2% of the mark price. On 2026-11-21 ARM (open
interest 558 USD, last trade 30% off the mark), QCOM and WDC (never traded) and AXTI (inactive) failed it; MCHP, CIFR,
MARA, RIOT, CLSK, VKTX and CRML are not listed. Those stay on Yahoo's bars and trade only while the US market is open.
A liquid market with too little Lighter history (AVGO, IREN on 2026-11-21) gets Yahoo's older bars with Lighter's bars
joined after them, and daily bars are always built that way (Yahoo's 5 years, then Lighter's UTC days from its hourly
candles). Such series carry `clock: "utc"`: their daily bars close at midnight UTC and `splitComplete` and the bot's
`barEndMs` treat them like crypto. The stocks bot trades only symbols that pass that test (owner, 2026-11-22: "should be 24/7 to test everything before
the bot comes to real life money"), so its paper results cover exactly what could go live; the others stay on Today,
an open position on one is still managed to its exit, and a symbol joins by itself once Lighter trades it properly.
"What the bot did" shows the account value at the end of each Madrid day, each day's closed result (bars) and a
day-by-day table (`dailyRows` in `src/desk/views.ts`), with the action log folded under it. Each bot panel shows a live clock, a light (green: checked in the last 17 minutes,
amber: up to 35, red: longer) and which of its charts trade 24/7. Turn Lighter prices off with `lighter.prices24h: false`.

Benchmarks get daily bars only. Bar keys: daily `YYYY-MM-DD` (exchange date), intraday
`YYYY-MM-DDTHH:MM` (UTC; old files with `YYYY-MM-DDTHH` are normalised by `normKey` when read).
Keys sort in time order within one timeframe; across timeframes compare `barEndMs`, never the keys.

- `tick()` runs every `tickSeconds` (60): live prices only. Crypto: one Binance request for all coins
  (Yahoo if it fails). Stocks and gold listed on Lighter: one Lighter request for all, around the clock,
  with the 24-hour change worked out from the saved 15m candles. Other stocks, only while their market may be open: up to 10 "watched"
  symbols (bot positions, orders, signals) plus 6 others in turn. That is at most about 17 requests
  a minute; do not raise it (Yahoo answers 429 when pushed, and `getJson` then pauses ticks for 5 minutes).
- `refresh()` runs once per 15-minute slot, one minute after the bar closes: downloads only what is
  due (a timeframe's file older than one bar; daily older than 30 minutes; nothing for a closed
  market whose file was also fetched while closed), then re-tests only the symbol-timeframes with a
  new finished bar (an in-memory cache keyed by the last bar), then steps the competition bots of each view
  (not in remote mode) and writes `competition.json` (`writeCompetition`).
- `writeBoard()` joins both views, live prices, bot positions and whether each symbol trades 24/7 into `board.json`, one
  row per symbol, for Today. It runs after every tick and refresh.

### Running on GitHub (owner, 2026-11-23: "make them work 24/7 from my github repo")

The repository is public. `.github/workflows/bots.yml` runs every 15 minutes on GitHub: it restores the bots'
state from the `bot-data` branch and the price cache from the Actions cache, runs `bun run engine --publish`, and
force-pushes the bots' public files (`publishedFiles()` in `src/pipeline.ts`, plus `status.json`, `heartbeat.json`)
as a single commit to `bot-data`. Binance is read through `BINANCE_HOST` (GitHub's US runners are refused by
api.binance.com). The PC switches to reading by setting `remote: { "repo": "owner/name", "branch": "bot-data" }` in
`config/settings.json`: `pullRemote()` copies those files from raw.githubusercontent.com at each refresh, and the PC
never steps the bots, so they are never stepped twice. The engine refuses to run with `remote` set.
Taking turns (owner, 2026-11-24): GitHub's schedule runs late or skips hours, so the PC trades the bots too whenever it
is on (`remote.trade`, default true). Both sides fetch bot-data, note its commit, step, and publish one new commit with
`--force-with-lease=bot-data:<that commit>` (PC: `src/data/sync.ts`, a git clone in `data/sync`; GitHub: the workflow's
`BOTDATA_SHA`). A refused push means the other side stepped first: its result is kept and this run's is thrown away,
so the bots are never stepped twice from one state. `bot/runs.json` (shared) records every check and who ran it; the
scoreboard shows the last one and the 24-hour counts. If git or GitHub cannot be reached, the PC only shows the bots.
Short lists are re-picked weekly, on a rule change, or when clearly more charts exist than at the last pick (never when
fewer: the two sides hold different amounts of data).
Setup: `github-setup.bat` (asks for the repository address) runs `scripts/github-setup.ts`: it copies
`deploy/github-workflow-bots.yml` to `.github/workflows/bots.yml` (the remote file tools cannot write `.github`), stages
with the allow-list `.gitignore`, refuses if any file is outside the allowed folders or looks like a key or password,
pushes `main`, pushes the bots' current state to `bot-data` so GitHub continues the same bots, and sets
`settings.remote`. `github-update.bat` (`--update`) publishes later code changes with the same checks. The GitHub run
sets `TD_ENGINE=1`, which makes `settings()` ignore `remote` there. The folder also holds `scout-to-alert/`, a separate
project with its own `.env`: it must never be published (the allow-list keeps it out).
`.gitignore` is an allow-list and keeps all of `data/` out of the repository: `data/imports` and `data/feedback.json` are private and must
never be committed, published or copied into the workflow. Only the files listed in `publishedFiles()` leave the machine.

## Invariants

Each of these has a test. A change that breaks one is wrong even if the screen looks right.

1. **No lookahead.** A decision at the close of day *i* uses data up to day *i* and is filled at
   the open of day *i+1*. Test: "no lookahead: cutting off the future never changes past trades".
2. **Unfinished bars are not signals.** `splitComplete` separates finished bars from the bar in
   progress. Strategies, regime and ranking only ever receive `complete`.
3. **Costs are always on**, both sides, from `costBps` in `config/settings.json`. Never add an
   option to turn them off outside tests.
4. **Stops fill at the stop price, or at the open if the bar gaps through it.** Never at a better price. For a short the stop is above the entry and a gap up fills at the (higher) open.
4b. **A strategy may name its own stop (`stopPrice`) and a profit target (`targetR`, in multiples of the
   initial risk).** If the open is already beyond the stop, no trade is taken. If stop and target fall
   inside the same bar, the stop is assumed first. No current strategy uses either (the SMC rules that did
   were removed on 2026-11-22); the stepped exits (8e) set the take-profits for all of them.
5. **Strategy parameters are fixed textbook values.** Do not tune them to improve results and do
   not add a parameter search. `variants()` moves each setting 25% down and up only so the settings
   test can show how fragile a result is; a variant is never traded and never replaces the base setting. Tuning on the same history that is then shown as evidence is the
   main way a backtest lies.
5b. **Stress tests inform, they do not decide.** `robustness()` runs only for strategies that pass the
   gate and adds a "Fragile" label. The owner declined a stricter gate on 2026-11-15, so a fragile
   strategy is still tradable. The luck test uses a fixed seed: same trades, same answer.
6. **The quality gate decides what is suggested** (`judge` in `src/core/backtest.ts`): at least
   `minTrades` trades, profit factor at least `minProfitFactor`, and a profit in both halves of
   the history. Do not loosen it to make more signals appear.
7. **The bot is append-only and idempotent.** Closed trades are never edited or removed; running
   `step` twice on the same data changes nothing; catching up after days offline gives the same
   trades as running daily.
8. **The bot's leverage is capped.** Total exposure at entry is at most `bot.maxLeverage` times the
   account value, and `settings()` in `src/config.ts` throws if that setting is 3 or more
   (`LEVERAGE_CEILING`). This is the owner's rule: "always less than 3:1". Never raise the ceiling.
   Exception, paper competition only (owner, 2026-12-03, chosen over keeping 3:1): `competition.leverage` lets the
   competition players trade 3x to 20x per trade (`PAPER_LEVERAGE_CEILING` 20, see 8zh). `bot.maxLeverage` and
   `LEVERAGE_CEILING` stay as they are and stay the limit for anything that could ever touch real money.
   The bot's `cash` is the realised balance: opening a position does not move it.
8a. **Circuit breaker** (the retired bots and any bot without an accountant). When a bot's account falls `bot.maxDrawdownPct` below its peak it closes every
   position, clears pending orders and sets `halted`. A halted bot opens nothing. Only the owner's
   button (`/api/resume`) clears it. Never auto-resume and never remove the halt to make a test pass.
8c. **Group limit.** The market bot holds at most `bot.maxPerGroup` positions in the same direction
   inside one `group` of `config/universe.json`, because those stocks move together.
8d. **Timeframes: one clock, one position per symbol.** A bot steps all its markets (`SYMBOL@tf`) in the
   order their bars closed (`barEndMs`), so catching up after a gap processes 15-minute bars and the
   daily bar of the same day in the right order. A bot holds at most one position per symbol across
   timeframes; a second signal on another timeframe is skipped and logged. Old state files are
   converted by `migrate` (plain symbols become `SYMBOL@1d` for the market bot, `SYMBOL@1h` for crypto).
8b. **The bot and the backtester share rules.** Entry, exit, stop and time-stop logic must match.
   Exits go through `src/core/exits.ts` in both, so they cannot drift apart. If you change one, change
   the other and both test files.
8e. **Stepped exits** (`settings.exits`; owner's plan "TP1, TP2, TP3 and SL1, SL2, SL3", 2026-11-21): TP1 sells a
   third at 1R, TP2 a third at 2R, TP3 the last third at 3R; after TP1 the stop goes to the entry price, after TP2
   to TP1's price, and from TP1 on it also rises 3 ATR under the best close, so the last third can close on that
   rising stop ("trail") before TP3. Inside a bar the stop is checked
   first with the stop the bar opened with; a stop moved during a bar only counts from the next bar;
   take-profits fill at their price, never better. Each partial close is its own line in the bot's trade
   list. The time stop only applies before the first take-profit. `exits.mode: "single"` restores the old
   behaviour. Positions opened before this existed get exit state from their entry and current stop.
   Stepped stops (`exits.slR`/`slFractions`): before TP1, SL1 closes a third at a loss of 0.5R, SL2 a third at
   0.75R, and SL3 the rest at the full stop (1R). Nearer stops are checked first,
   each fills at its price or at the open if gapped through; a bar that touches one takes no profit too.
   (2026-12-05: the owner asked to drop them, then kept them when told they cut losses: "if it is going to be worse keep
   it as it is; it is just that I can see 3 losses in a row for a trade that was not working". The trade tables now show
   the parts of one trade as one row, see 8zn.)
8f. **One strategy per chart, from the weekly short list.** `src/core/select.ts` picks at most
   `selection.maxStrategies` per bot on the older `1 - testShare` of each history and keeps only those
   that still made money on the newer part; it is re-picked every `selection.refreshDays` or when the
   rules that judge it change. An empty list is valid and means the bot trades nothing. On each chart
   a chart keeps at most one long and one short strategy (`allowed`: the best passing of each side among the
   strategies on its world's two short lists). Each competition bot has its own short list, of its own side only
   (`pickShortlist(..., { side })`), and trades only its own side's strategy on each chart.
   A waiting entry whose strategy is no longer allowed is cancelled and logged.
8g. **The accountant** (`src/bot/accountant.ts`; owner, 2026-11-23, second version). Every competition bot trades a
   fixed grant of `competition.startGrant` (250), lent by the accountant: the loan is its `debt`. Checked at the end of
   every bar moment, on closing prices:
   - at twice the grant: close everything (reason "milestone"), one badge, `streak` +1, the accountant takes the profit
     above the grant: it repays the loan first and the rest goes to the bank (`returned`); `delivered` counts it all.
     Nothing is locked (owner, 2026-12-01: the award is given when the accountant delivers the profits; `award` is 0
     and an old locked award is released to the bank by `releaseAward` in `loadBot`). It starts again with the same grant;
   - at half the grant, while it owes its loan (since 2026-12-31 a player that repaid it is not stopped there, see 8zz): close everything (reason "bust"), `streak` back to 0. No refill (the old "save" needs an award,
     which is now always 0): the bot STOPS: `fired` is set, it never trades again, what it holds goes back
     against its loan (and any surplus, `returned`, to the bank). Its seat is filled at Monday 00:00 Madrid
     (`nextMondayMadrid`, `fired.replaceAt`), only if `bankOf()` has a grant's worth available; then its state is
     archived in `data/bot/fired/`, and `replaceFired` in `src/pipeline.ts` hires a recruit (next unused name from
     `competition.recruitNames`) in the same seat with a fresh loan. `data/bot/roster.json` keeps the names used, the
     fired bots' records and, per seat, the chart-strategy pairs fired bots used: a recruit may not use them;
   - the loan has no interest and never grows (owner, 2026-11-23: "the bots can't owe money ... we are not an infinite
     bank"); badges and the owner's "Send profits" (`payOut`, also after the loan is repaid) pay it (superseded on
     2026-12-01 by 8zc: 1% interest a week on the debt, from the account, paid to the bank; the debt still never grows);
   - tiers from all the stars (badges) collected, never in a row (owner, 2026-12-24; it was the best streak before): Pro at `tiers[0]` (4), Master at `tiers[1]` (8), Experienced
     trader at `tiers[2]` (12). A title once earned stays; the goal is four Experienced traders;
   - weekend pause, Friday 22:00 to Monday 00:00 Madrid time (`inWeekendPause`): everything is closed (reason
     "weekend"), orders cancelled, nothing opens (superseded on 2026-12-01 by 8zc: no weekend pause from
     `alwaysOpenFrom` unless `competition.weekendPause`).
   The accountant replaces the circuit breaker for these bots (they never halt). `index` (100 at hiring) moves only with
   trading, never with the accountant's money, and is what % returns come from. Monthly standings (Madrid months): most
   badges, ties to the best % return, then fewest saves. Each bot trades only its `playbook` (`pickPlaybook` in
   `src/core/select.ts`): at most `competition.maxCharts` charts, one per symbol, each with the strategy from its own
   short list that made the most on the newer data of that chart (at least 5 trades, profit factor above 1).
   Competition bots risk `competition.riskPctPerTrade` (2%) per trade; the leverage limit and every other rule are the
   same. All on paper: real money waits until a bot proves itself, and the owner asked for a professional's review first.
8h. **The random twin** (owner, 2026-11-23: "make the fixes"). Every competition bot carries `twin`, a second paper
   account stepped right after it with the same market, charts, side, sizing, exits and weekend pause (`weekends`), whose
   only strategy on each chart is `twinStrategy(twinId(key, id, rate))` from `src/bot/bot.ts`: it enters when
   `unitHash(chart and bar)` is below `rate`, the real strategy's signals per bar on the newer data, so it is the same
   every run (idempotent). It never touches the bot's money. A new twin starts with every recruit.
8i. **The weekend pause is in the selection too** (8zc: only while `competition.weekendPause` is on). `shortlistFor` passes `paused` (one flag per bar, from `barEndMs` and
   `inWeekendPause`) to every backtest that picks a competition bot's strategies and charts (`BtOpts.paused` in
   `src/core/backtest.ts`: a position open when a pause starts closes at that bar's open, reason "weekend"; nothing
   opens during it). The screens' tests (`evalSymbol`) do not pause.
8k. **The desk guard** (owner, 2026-11-25, `src/bot/desk.ts`, settings `competition.desk`). Before the bots trade, each
   refresh moves a desk index (100 at the start) by the average change of the working bots' performance indexes (a recruit
   joins from its first check). Down `dailyLossPct` (3) in one Madrid day: every real bot closes everything (reason
   "desk-stop") and opens nothing until the next Madrid day. `drawdownPct` (7) under the desk's best: risk per trade is
   halved until the desk is back within `recoverPct` (3.5). Correlation cap: no new entry in the same direction as another
   bot's open position on the same symbol, or on one whose hourly log returns over `corrDays` correlate above
   `maxCorrelation` (0.8). The random twins are not affected (they only measure luck).
8l. **Costs and the slippage cap.** The competition bots (trading and the weekly selection) pay spread and slippage per side
   by the market's open interest on Lighter (`competition.costTiers`, 3 bps for the deepest markets up to 40 bps for the
   thinnest); markets with no Lighter number keep `costBps`. An entry is cancelled when the open is more than
   `competition.maxSlipAtr` (0.5) ATRs from the signal bar's close. The screens' tests keep the old costs.
8m. **The owner decides.** With `competition.approvals.hire`, a recruit is hired only after the owner's yes on the Accountant
   screen (a no leaves the seat empty; the answer can be changed). With `approvals.realMoney`, a bot reaching the top tier
   asks for real money; a yes is recorded only, real orders stay "Stop and ask". Answers live only in
   `data/owner-answers.json` on the PC and are merged into `data/bot/approvals.json` at every check, so a pull from bot-data
   never loses one. The bots' weekly reports, the accountant's answers and its daily and weekly reports to the owner are
   made from the ledgers (`src/bot/office.ts`); they never change how a bot trades.
8n. **The evil twins** (owner, 2026-11-26, `src/bot/evil.ts`). Each seat faces a Pionex-style bot (`EVIL_FOR`): Nico a
   neutral futures grid, Lucas a short grid (Pionex's reverse grid on futures), Catalina trailing buy/sell, Valeria a
   martingale (DCA) short. Same 250 grant, at most 3x, badge at 500 (back to 250), stop line at 125 (counted, then a fresh
   250 so the comparison goes on), weekend pause, hourly funding, Lighter costs. The market is the one the participant
   traded most when the twin was first set (kept in `state.evil`; a recruit gets a new one). Replayed from the hire on
   hourly bars at every refresh, so the PC and GitHub agree and watching works too. Paper only, never an order; it never
   changes how a participant trades. TWAP was left out on purpose: it is a way to fill big orders, not a strategy.
8o. **The game look** (owner, 2026-11-26: "we will change it later"). Competition and Twins use a dark strategy-game style
   (`.game` in `web/app.css`), original code-drawn portraits (`web/portraits.js`) and each participant's thought about the
   week (`src/bot/voice.ts`, made only from its own numbers, fixed for the week). No game's art, names or logos are copied.
8p. **Hiring an evil twin** (owner, 2026-11-26: "they should have their own accounts too so I can hire them"; answer: an
   extra player). "Hire the evil twin" on the Twins screen stores the owner's order with the other answers
   (`data/owner-answers.json`, key `hire-evil-<seat>-<recruit>`, PC only). At the next trading check, if the bank has a
   grant to lend, the twin joins `roster.evil` and `competitors()` (participants first, then hires): its own 250 USD loan,
   replayed from its hire on hourly bars with the real accountant running its books (badge locks the profit and repays
   the loan, the award refills it at the stop line or it is fired, weekly strikes), its own state and view files, the
   bank, the desk guard, the scoreboard and the Accountant screen. It is a guest: no monthly prize, never "hungry",
   no recruit after it is fired (it goes to `roster.fired`). `participants()` is the four seats only.
   A hired twin keeps the account it built (owner, 2026-11-27): its replay and its loan run from when it started
   (`since`: its participant's hire, or the previous hire), not from the click. The participant then gets a new twin
   (`gen` + 1, named "Evil Catalina II", ...; `evilName`, `hireKey` in `src/bot/evil.ts`), starting at the hire.
8p1. **Angel twins** (owner, 2026-11-27, `runAngel` in `src/bot/evil.ts`). Each hired evil twin has an angel twin: the same
   Pionex-style bot on the same market from the same start, improved (trend filter on hourly EMA 50, a neutral grid
   pauses when ADX 14 is above its limit, the martingale adds at most 4 times and has a 12% stop) and re-tuned every
   week by testing a few settings on the last 14 days only (no peeking). Paper only. A hired evil twin duels its angel
   every week (`duelsOf(..., angels)`, names in `duels.names`); the four participants keep their rotation.
8p2. **All players** (owner, 2026-11-27, `#players`): one screen with everyone who trades (participants, hired evil twins,
   every participant's evil twin, every hired twin's angel; not the random twins) and each one's open and closed trades.
8p3. **The Players Guild** (owner, 2026-11-27, `src/bot/guild.ts`, `data/bot/guild.json`, `#guild`). Every Monday (first
   check after it) a new generation of candidates: 6 strategists (genes: side, strategy family, ADX filter, chart speed,
   world; try-out = the playbook those genes pick from the seats' short lists, scored on the newer data) and 3 bot
   builders (an improved Pionex-style bot on one Lighter market, `runAngel`; try-out = the last 21 days). It keeps the
   best (3 strategists, 1 builder) re-scored on the newest data, breeds mutants of the best two and adds a newcomer;
   seeded by the generation so the PC and GitHub agree. The owner's "Hire" (`hire-guild-<id>` in owner-answers) needs a
   grant in the bank: a strategist gets its own seat in `participants()` (`roster.guild`, gene-filtered short list via
   `pickShortlist(..., { only })`, no recruit when stopped); a builder plays like a hired evil twin (`roster.evil`,
   `style: "angel"`).
8q. **Era stars, fame and deeds** (owner, 2026-11-26, `src/bot/fame.ts`). Eras are the tiers (I Rookie to IV Experienced
   trader); each has 7 medallions (badges in a row, trades closed, winning trades, green days, green weeks, best single
   trade, duels won) with 3 stars each. An era's stars count once the trader has reached that tier. Fame: stars, 200 per
   badge, 300 per deed held (firsts and records on the whole desk; a record can change hands). Shown in each profile
   (`#profile/<id>`). They never change badges, tiers, loans, strikes or the monthly winner.
8r. **Dark everywhere** (owner, 2026-11-26): every screen uses the dark scheme (`:root` in `web/app.css`); the owner will
   choose the final scheme later.
8s. **The gene tree, devils and angels** (owner, 2026-11-27, `src/bot/genes.ts`, `data/bot/genes.json`, `#evolution/<id>`).
   Every participant (seat or guild trader) has a genome. DNA points: 2 at birth, 1 per badge, 2 per era (tier) reached,
   1 per deed held, 1 per green week. Four branches (Gadgets, Techniques, Skills, Fortune) of four genes, each needing the
   one before, later ones only in later eras; two era-IV capstones need the top of two branches. The bot spends its own
   points on the branch its results need (owner's choice): too few trades, Gadgets; a drop over 8%, Skills; under 45% won,
   Techniques; otherwise Fortune. The owner could plan a gene (until 8zc; plans are no longer read) (`POST /api/gene {bot, gene, yes}`, kept in the owner's answers
   as `gene-<bot>-<gene>`); the trading check copies plans into `genes.json` (`plans`) so GitHub follows them, takes the
   genes it needs first, and the bot saves its points for the plan. Picks are saved only by the trading check; a recruit
   starts a new genome. **Visual first** (owner's choice): genes did NOT change how a participant traded (until 8zc: every player trades with its genes now).
   **Devils and angels** (owner, 2026-11-27: "strategist, devil and angel are the evolutions of the trader that take
   better decisions about trading. They are not suggestions of more risk or less risk ... it is all about genes"; answers:
   participant + mutations, the owner presses Hire, weekly gene tests, Pionex bots removed for participants).
   `state.lineage` (stepped in the bot loop by `lineage()` in `src/pipeline.ts`): each participant (not a hired devil or
   angel) has one devil or angel alive, 250 to start, trading its participant's charts (its short list, +2/+4 charts for
   Second screen/Satellite feed) with its own genes. Every gene trades (owner, 2026-11-29: "make all genes working"):
   `genePlan` in `src/pipeline.ts` (charts: Second screen +2, Satellite feed +4, Scalper's keyboard = 2 more charts for 1m/5m scalping (everyone may scalp since 2026-12-01)
   (left out without it), Global terminal = the other world's charts and seats' short lists, Hedge fund = both sides (the
   other seats' short lists), Quant lab = once a Madrid day replays the last 7 days of its best pairs and keeps the best
   (`state.quant`); per chart: Market reader = ADX versions, Regime master = ADX 25+ trend strategies / under 20
   mean-reversion ones, Second opinion = a second strategy and `BotOpts.agree` (both must signal), Spread sense = no chart
   over 15 bps, Funding sense = no trade the funding works against) and `geneSettings` (Cool head, Hot hand, Award investor
   = risk x(1 + 10% per badge delivered, up to +50%), Safe exit, Let it run = no TP3, Iron nerves), plus `BotOpts.pyramid` (Pyramid: adds once
   after TP1, under the leverage limit). A devil's genes
   = `mutate(participant's genes)` (seeded by seat, recruit and generation, same DNA). Liquidated at half its 250, the next
   devil is born with new changes. The owner's Hire (`hire-devil-<seat>-<recruit>-<gen>`, `/api/hire`) makes it a player
   (`roster.guild` with `kin`, `of`; it keeps its account and genome in `genes.json` and trades with its genome), and the
   seat gets an angel with the hired devil's genes; every Monday (`tuned`) the angel replays the last 14 days with its
   genes and with genomes one change away (`neighbours`) and keeps the best (`lessons`). A hired angel brings a new devil.
   Earlier devils and angels are in `lineage.past`. The participants' own genes stay visual. Already-hired Pionex evil
   twins (Evil Catalina) and their angels keep playing as before.
   **Explanations** (owner, 2026-11-27: "I want every bot to give me an explanation"): every closed trade has `explain`
   (`explainTrade` for stepped bots: the strategy that opened it and why it closed, with prices; `runEvil` writes its own).
8t. **Day-end rule** (owner, 2026-11-27: "the rules are for all the same ... if they are in a position that is greater than
   the money they own ... no hold another day if they are in profit", then: "if they are in losses they should cut back
   the loss too or will be liquidated"). Every player (participants, clones, random twins in `step`; evil and angel twins,
   hired or not, in `runEvil`): holding more than 1.02x its account at the end of a Madrid day, it closes positions with
   reason `day-end`, winners first (biggest profit), then losers (biggest loss), until it holds no more than its account;
   the ready-made bots (one position each) close everything. It may trade again. The replays are recomputed from their
   start, so past results changed; grids built at 3x suffer most.
8u. **Guild hires are participants; firing; strategies in profiles** (owner, 2026-11-30: "I hired two new recruits, Omar
   and Gala, but they are not in the week's duels and not marked as participants ... we should know which strategy every
   bot is following or trending to follow in their profiles ... a button to fire a participant").
   A bot builder hired from the guild now joins `roster.guild` like a strategist (`builderStyle`: a trailing engine trades
   trend strategies both ways, a grid range strategies both ways, a reverse grid or martingale range strategies short;
   `builder` remembers its engine); earlier builder hires in `roster.evil` (of "guild") are moved over at the next trading
   check, keeping their names, loans and books. So they get a random twin, a devil/angel, genes and duels. Duels
   (`duelsOf`, participants only): four players keep the old three-week rotation; more play a round robin among those hired
   by that week, one sitting out when the number is odd. Profiles show `strategyOf` (its playbook with each strategy's
   trades, wins and profit, the strategy it leans on in its last 20 trades, the next pairs on its short list; an engine
   says what it does). The Fire button (`POST /api/fire {bot, recruit, yes}`, kept as `fire-<seat>-<recruit>` in the
   owner's answers) makes the next trading check close its positions (reason `fired`), settle the loan
   (`Decision.why: "owner"`), and hire a recruit at once (a guild seat leaves). Hired evil twins have no Fire button.
8v. **The owner's orders and the Goods** (owner, 2026-11-30). Every click starts a check at once (`checkSoon` in
   `src/server.ts`; done in this check when the PC holds the lease). `POST /api/act {key, yes}`: `close-<bot>-<recruit>-<chart>`
   (closes that position at the latest price, reason `owner-close`), `payout-<bot>-<recruit>` ("Send profits to the
   accountant": while the loan is not repaid, everything above the grant, from its cash, goes against the loan and the rest
   to the bank; `payOut` in `src/bot/accountant.ts`, the index does not move), `fuse-<id>` (join forces). Stepped bots apply
   them through `BotOpts.closeKeys/payout/fire`; replayed hires keep them in `EvilHire.actions` (copied from the owner's
   answers by the PC, at the latest bar), so every replay, on the PC or GitHub, applies them the same way. Firing a
   participant does not fire the devils hired from it (they are the first evolution and stay). A **Good**: the owner's call
   on a hired evil twin and its angel (`EvilHire.good`: the evil engine until then, the angel's improved, weekly re-tuned
   engine after, `runAngel(..., from)`, on the same account; named by `goodName`, "The Good of Trailing Bulls"), or on a hired
   devil and the angel grown from it (`lineage.cur.from`; the devil's seat becomes `kin: "good"` with both genomes, its
   account kept; the parent seat gets a new devil). A Good duels like a participant and has only a random twin
   (`runRandom` for an engine Good; the usual twin for a gene Good). Its picture: `web/portraits/<good id>.png`, else the
   angel drawing with a golden crown.
8w. **Profits delivered, the wick guard, rehires** (owner, 2026-12-01). (1) Badges deliver the profit (see the accountant
   rules above): no locked award, no refill at half the grant. `reconcile` is unchanged (award 0). A fired bot's
   `returned` ADDS to what its badges already delivered (it used to overwrite it). (2) `guardWicks` in `src/pipeline.ts`
   cuts a high or low more than `WICK_LIMIT` (25%) beyond the candle body to the body edge, for every chart the bots and
   engines use (`hourBars`, `chartsOf`, Lighter-only extras, scalp charts). Reason: the 30 Nov 19:00 MON print (0.0088 to
   0.0045 and back) gave Evil Catalina a fake badge; real money must not trade on prints like that or get caught in
   liquidation cascades. (3) `FiredRecord` keeps `why`, `lastPnl`, `delivered` and `genes`; `goodRecord` = a badge or a
   delivered profit. The Guild screen lists fired players with a good record (last profit, why fired) and a Rehire
   button: answer `rehire-<slot>-<recruit>` makes a guild seat `guild-re-<slot>-<recruit>` with its name, genes and DNA,
   on a new loan when the bank has a grant's worth (`rehired` marks the record).
8x. **Architecture, banking and UI audit** (owner, 2026-12-01: "audit the whole system ... refactor so it goes faster and
   has a lot of players (max 20 working and 30 on the guild) ... DON'T CHANGE HOW IT WORKS"). Speed-ups, each giving the same
   results (tests in `tests/audit.test.ts`; checked on the owner's real data, byte-for-byte except the live clock):
   `buildCtx` keeps one indicator context per bars array (WeakMap; rebuilt if the array changed); `pickShortlist` takes a
   `PickMemo` shared by every bot re-picking in one check and slices each chart's older part once; chart tests save their
   signature with the result (`EVAL_CODE` = a hash of the src/core code) so a restart re-tests only charts with a new bar;
   GitHub's run (`TD_ENGINE=1`) skips the chart tests (screen-only, never published). With 20 players a check went from
   47 s to 4.5 s (sandbox; the owner's PC is about 3x slower). `phaseClock` records each check's time per phase in
   `bot/runs.json` (`phases`). Bugs fixed: guild traders re-picked their short list at every check (the "more charts" test
   compared the full list with the gene-filtered count); a weekend-pause moment that arrived late (the PC and GitHub hold
   different data) closed positions opened after it (`BotState.clockMs`: a pause moment older than what the bot already
   lived through changes nothing; Lucas's NBIS short of 30 Nov stays in the ledger, append-only); a replayed hire's books
   were off by its open position's entry cost (`EvilResult.openFee`, folded into the entry price like a stepped bot);
   `settings()` drops `remote` when `TD_DATA_DIR` is set, so tests and the smoke run can never sync fake bots to bot-data;
   the server refuses API calls whose Host is not 127.0.0.1/localhost or whose POST comes from another web page (Origin).
   Ceilings: `competition.maxPlayers` (20, `MAX_PLAYERS_CEILING`) and `competition.maxGuild` (30, `MAX_GUILD_CEILING`):
   `deskFull()` blocks every hire and rehire; `breed` keeps at most `max` candidates (ordered ones always); the Guild lists
   rehireable players only in the room left. UI: "Today on the desk" headlines on the Competition screen (`deskHeadlines`),
   a hiring line on the Guild, "Stop line" instead of "Bust", the profile wraps below 1,420 px. Report: `docs/obsidian/30 Audit 2026-12-01.md`.
8y. **Audit follow-up** (owner, 2026-12-01: "omar is not taking trades and lets take all recommended next" and "now all
   of them can scalp in the 1 to 5 min if they think is going to be profitable or they need to exit with profits taken
   before the drop"). Omar: his charts gave 6 entry signals after he was hired but he tried one; correlation skips are
   logged and there were none, so the cause was his short list being re-picked at every check (fixed in 8x); with his
   current charts he would have made 13 trades in the last week. `notePlaybook` now writes "Now watching N charts: ..."
   in a player's log whenever its charts change. Scalping: every player's candidates include the 1m/5m charts (guild
   traders' speed gene no longer removes them; gene-driven players no longer need Scalper's keyboard, which now adds 2
   charts kept for 1m/5m); a chart is still kept only if it passes the test. Fast exit (`BotOpts.fastExit`, on by default,
   `BotPosition.fastAt`): a position on a slower chart that is 1R or more in profit closes at the next 5-minute open when
   a 5-minute close crosses its 20-bar average against it (only where 5m bars are downloaded: the Lighter-scalpable
   symbols). On the last 7 days of the players' charts it fired 3 times: Nico +1.36, Lucas -0.08. pipeline.ts split into
   `src/desk/` (roster, views, scoreboard, board), moved verbatim, outputs identical on real data. UI: "Paper bots" left
   the menu (profiles have "Trades and charts", route `#bot/<id>`), the menu is grouped (Play / Behind the scenes),
   "While you were away" banner from `competition.json` `feed` (last visit kept in localStorage `td-seen`), the trader
   card leads with the account, pages fit 800px and 420px windows, the checks panel lists stretches over an hour with no
   check (`checks.gaps`). `bankOf` reads each state file only when it changed. Downloads are now the slow part of a
   check on the PC (50-260 s waiting on Lighter's call spacing), not the computing (about 10 s).
8z. **Free trading day** (owner, 2026-12-01: "today they can trade without limits, we will be testing their
   performances, encourage them to trade more"). `competition.freeTradingUntil` (ISO, UTC; set to 2026-12-01T23:00Z =
   Madrid midnight) and `competition.freeExtraCharts` (4): while `freeTrading()` returns a time, the desk's daily loss
   stop and drawdown halving are off (`guard`), the correlation cap (`blocked`) and the slippage cap (`maxSlipAtr`) are
   off, and every player's playbook has freeExtraCharts more charts. Kept: the 3:1 leverage ceiling, stop-losses, the
   accountant (badge, stop line, strikes), the day-end rule and the weekend pause. The desk log announces it once
   (`DeskState.freeNoted`); the Competition screen shows a line. After the time passes everything is normal again with
   no code change. Same day, one-time `DeskState.rebased = "wick-2026-12-01"`: the wick guard's correction of Evil
   Catalina's history (index 1047 to 195) read as a 12% desk crash, stopped the desk and halved risk; the desk's best
   and today's start were reset to its current level.
8za. **Compete mode and keep-awake** (owner, 2026-12-01 evening: "nobody did a lot of trades ... OMAR IS NOT TRADING AT
   ALL ... make them trade! they should be competing not waiting for the best set up"). Findings: no check ran from 08:03
   to 16:47 (the PC slept and GitHub did not run; the published code runs fine as GitHub starts it, so the Actions
   schedule itself must be checked); the catch-up at 16:47 did replay the missed bars; the strategies fire rarely (one
   hourly/4-hourly strategy per chart). Changes: `competition.compete` (default true): `busyOrder` in `src/core/select.ts`
   ranks charts by expected % per day (sum over the chart's passing strategies of signals per day x newer-data average
   result) and gives each chart every passing strategy (`PlaybookPair.ids`, `allowedFor`; genePlan adds them unless the
   Second opinion gene asks for agreement, Regime master and Funding sense still filter); a chart's `rate` becomes the
   combined rate so the random twin enters as often. Settings: `competition.maxCharts` 14 (was 8),
   `selection.maxStrategies` 6 (was 4). Replay of the last 7 days (current short lists, before the 6-strategy re-pick):
   trades/day 2.1 to 3.0-3.7 for Nico, 1.4 to 2.4-2.7 Catalina, 0.7 to 1.6-2.4 Omar, with slightly lower profit (more
   trades on weaker setups pay more costs). `settings.keepAwake` (default true): on Windows the server keeps the PC from
   sleeping while it runs (hidden PowerShell, SetThreadExecutionState ES_CONTINUOUS|ES_SYSTEM_REQUIRED, ends with the app).
8zb. **15-minute crypto from Binance** (owner, 2026-12-01: "if you think it is better they can use coinmarketcap or
   trading view"). TradingView has no public data API (third-party scrapers break its terms); CoinMarketCap's free plan
   has no intraday history and 15,000 calls a month. Binance's public market data needs no key (6,000 request weight a
   minute, BINANCE_HOST mirror on GitHub), so `fetchBinance15` in `src/data/prices.ts` downloads 15m klines (60 days, then
   only new bars; finished bars only) for every Lighter-only crypto coin Binance lists, 6 at a time, into
   `SYMBOL.binance.15m.json`; `binancePairOf` maps "1000PEPE" to PEPEUSDT x1000; a coin Binance refuses (HTTP 400) is
   marked not listed and retried after 7 days. `loadLighterOnly` serves 15m and 30m (built from 15m) from it, so the
   crypto world's Lighter-only charts are 15m, 30m, 1h and 4h. Binance spot prices are close to Lighter's, not identical.
   `settings.binance15m: false` turns it off.
8zc. **The owner's review** (2026-12-01 evening, `docs/obsidian/40 Owner review 2026-12-01.md`). Safety copy first:
   `backups/TradingDesk-backup-2026-12-01-evening.zip`. Changes, one by one:
   - **GitHub**: the "*/15" schedule ran about 3 times a day. `scripts/github-loop.sh` keeps one run going for about 5.5
     hours with its own 15-minute rounds (at +6 minutes, after the PC's +1), skips a round when bot-data changed in the
     last 10 minutes (the PC is awake), publishes with `--force-with-lease`, and starts the next run (`actions: write`).
   - **Binance for every crypto timeframe**: `fetchBinance(s, tf)` (1m 3 days, 5m 20, 15m 60, 1h 365; 900 calls a check at
     most) for the universe coins, the Lighter-only coins and the scalp list; `loadBinance` (30m from 15m, 4h from 1h) is
     tried first by `loadCached` (crypto), `loadScalp` and `loadLighterOnly`. Lighter stays for stocks, gold and coins
     Binance does not list. With no player in the market world (`slowMarket`) its Lighter and Yahoo bars refresh hourly.
     Every crypto player trades every crypto Lighter lists (`wide`), Lighter-only coins get 1m/5m scalp charts.
   - **24/7**: `competition.weekendPause` false and `dayEndRule` false (step options `weekendPause`, `dayEnd`); backtests
     have no pause; replays use `weekendPaused(t, competition)`, so weekends before `alwaysOpenFrom` keep their pause.
   - **Free trading for a month**: `freeTradingUntil` 2026-12-31T23:00Z.
   - **Guard per player** (`playerCheck`, `GUARD_BY_TIER` in `src/bot/desk.ts`): daily stop 6/9/12/15% and risk halving
     12/18/24/30% under its best by tier (Rookie..Experienced); the correlation cap only for rookies. The desk index is
     still kept (thresholds off). Off while free trading. Flatten reason "player-stop".
   - **Interest** (`competition.interestPctWeek` 1): at each weekly check from `alwaysOpenFrom`, 1% of the debt is taken
     from the account and paid to the bank (`interestPaid`, `bankOf().interest`, in `reconcile`); the debt never grows.
   - **Levels** (owner: "if they already pay the accountant the loan, they can keep the money and be more aggressive"):
     once the loan is repaid (`debtFree`), reaching `level` (500, then +250 each time) is a badge with nothing closed and
     no money moved (decision "level"); "Send profits" resets the level to 2x the grant. Bold style risks 3% when debt-free.
   - **Great trades**: a whole trade of half the grant or more is +1 DNA (`GeneStats.bigTrades`), an 8th medallion
     ("Great trades") and XP (`xpOf` in `src/bot/fame.ts`: 10 a trade, +15 a winner, 100 a badge, 150 a great trade, +300
     when it made the whole grant, 5 a star; level n at 100 x n^2).
   - **Everyone trades with genes**: participants use `genePlan` like hired kin. Pools are every same-world player's short
     list ("share their strategies"); the anti-copy rule is gone. Owner gene plans are no longer read; `/api/gene` refuses.
   - **Style genes** (branch "style", cost 0, one per group: risk, fast exit, trail, take-profits, entries, scalping;
     `styleOf`, `styleMutations`): every Monday `styleWeek` replays the last 14 days with the genome and 4 one-change
     mutations and keeps a mutation only when it did at least 0.5 points better (`BotState.styleTest`). Devils get one
     random style mutation. They set risk, `fastR`/`fastExit`, `trailAtr`, take-profit scale, `maxSlipAtr`, scalp-first.
   - **Probes** (`competition.probes` 3, `probesFor`, `BotState.probes`): untested chart-and-strategy pairs at half risk
     (`riskScale`); kept after 3 whole trades that made money, dropped when they lost, swapped after 7 days with no trade.
   - **Duels**: a week with no trade on either side is no contest (no points); if only one traded it wins.
   - **Guild**: `breed({ builders: false })`, nine strategists, the best four kept.
   - **Seats left empty**: `competition.emptySeats` (stocks-bull, stocks-bear): when that player is fired its record goes
     to `roster.fired` and the seat to `roster.closed`; `participants()` leaves closed seats out. Lucas was fired by the
     owner's order the same evening.
   - **Bank**: `bankOf().lost` also counts a fired player still in its seat (Nico's $21.02 was missing); fired events carry
     everything handed back. `bankStatements` (scoreboard) gives the Bank screen its daily statements (loans, repayments,
     delivered profit, interest, prizes, players leaving), newest first, with the balance after each day.
   - **Screens**: menu Play (Competition, Players, Guild) and Behind the scenes (Accountant, Bank, Strategies). The
     profile holds everything of one player (trades, summary charts, probes, money and books, genes with the style genes,
     twins with their buttons); `#bot`, `#evolution` and `#twins` redirect. Players lists only funded players. The
     Competition screen opens with the office: original pixel art drawn in code (`officeHub`, `drawOffice`), players at
     desks with thought bubbles, the board of today's results, the accountant by the vault, and "The day ahead".
8zd. **Corrections the same evening** (owner: "I made a mistake, don't fire Lucas, all of them can choose between stocks,
   gold or cryptos, and the guild should have the pionex or other proven working online bots"). `unfire-<seat>-<recruit>` in
   the owner's answers reverses a firing exactly in the trading check (loan owed again, the money handed back returns as
   cash, closed positions stay closed, an accountant event of kind "unfire" with the negative amount, the record leaves
   `roster.fired`, the seat leaves `roster.closed`); Lucas was taken back this way, and `emptySeats` is only stocks-bull.
   Every player sees both worlds (`genePlan` sets `global`; cross-world charts are the universe's, not the other world's
   Lighter-only or scalp charts). The guild breeds bot builders again (`builders: true`) plus the bots of the weekly scouting
   in `config/guild-scouting.json` (`ScoutedBot`: platform, original name, our engine kind, a Lighter symbol, why, url, week;
   a weekly research task writes it; a new `week` triggers a new generation; only markets with 600 hourly bars). Bank
   statements count a firing as the whole account handed back (`max(amount, equity)`). The pixel-art office is switched
   off (`OFFICE_ON`) until the owner approves its design; the owner's Cozy Starter pack (Manevia Studio) may be used in the
   app but NOT redistributed, so its files must stay out of the public repository (keep them in an ignored folder, like
   `web/portraits/`). The owner chose the Dubai-tower office: `web/cozy/office.html` (ignored, on the PC only, the owner's
   view only) draws it on a canvas with the pack's villager recoloured per player, the best devil and the best angel
   (highest result), the accountant seated at his desk by the vault, the sky by Dubai's clock, and plain HTML text over it.
   Players stay at their desks trading and get up only for news (a trade closed or opened since the last look, polled
   from `/api/bot` every minute): they walk to a colleague, say it and what they think, and go back. The Competition screen
   embeds it in an iframe; on a machine without the folder the frame is simply empty.
8ze. **The guild's break room** (owner, 2026-12-01 night: "in the guild when a bot or a strategist gets hired passes to the
   players and it is not anymore on the guild ... the guild should be like the office break lunch place ... click a player
   to see their stats ... when we recruit bots you should investigate the trending bot online and fill that position with
   the new guy"). A hired candidate leaves the guild at once: `/api/guild` drops candidates whose `hire-guild-<id>` is in the
   roster, and right after a hire the trading check breeds a refill generation that keeps every other candidate
   (`regen(true)`: all remaining ids are kept) and fills the empty place. `config/guild-scouting.json` is a bench: `breed`
   shows only the first `scoutSlots` (4) scouted bots whose engine and market are not hired yet (the caller leaves hired
   ones out), so the next bot on the bench takes a hired bot's place. A daily research task (6:38 Madrid) tops the bench
   up to 8 unhired bots when fewer than 6 remain. "Waiting for your decision" was fixed the same evening: `/api/office`
   merges the owner's answers live and a yes starts a check (`checkSoon`). `web/cozy/guild.html` (ignored, on the PC only,
   the owner's Cozy Starter pack) draws the candidates on their lunch break at tables and the coffee counter of the tower's
   break room; a click shows the candidate's try-out, genes or engine and the scouting's reason, with Hire and Cancel
   (`POST /api/hire`). The Competition and Guild screens show their scene in a box above the screen (`showScene` in
   `web/app.js`) that the 30-second refresh does not replace, so the players keep walking.
8zf. **Fast clicks and a well-informed accountant** (owner, 2026-12-02: "the interface is not responding fast and I've
   sent the money for the accountant, it was not automatic; it comes to the bank after a minute but the accountant does not
   have any clue about it"). A click now starts a quick check with no downloads (`checkSoon` in `src/server.ts`; a running
   check is waited for first), so an order is carried out in seconds instead of after 1 to 5 minutes of Lighter's paced
   downloads. Git for bot-data runs without freezing the app (`src/data/sync.ts`: async processes, one `cat-file --batch`
   for every file, `git add` in batches instead of one process per file). The office and the break room draw about 12
   pictures a second. The accountant now knows about money sent: the reports carry `delivered`, the daily report says
   "You sent me $X of profit", the weekly report thanks the player, a firing taken back no longer reads "Stopped", the
   Accountant screen lists "Profits you sent" (`office.json` `received`) and orders still on their way (`/api/office`
   `orders`), and a recruit question for a seat whose player is working again is dropped at every check.
8zg. **Active trades instead of the hall** (owner, 2026-12-02: "in competition below the pixel art reunion I don't want the
   hall of traders, but I want a list with all the active trades of the players"). The Competition screen opens with the
   office, then "Active trades": every player's open positions in one table (player, market and chart, direction, opened,
   entry, now, move, open profit with any profit already taken, size, next stop, strategy), from `/api/positions`, which
   reads the players' screen files the check writes. A row opens the player's page.
8zh. **Leverage 3x-20x and the two-week reward** (owner, 2026-12-03: "we need to encourage our people to take more trades or
   better ones ... everyone must do at least 25 dollars a day, and after 2 weeks we give them the bonus", "they also can
   trade between 3 and 20x", then "1 and a bad day can be made up later"). Leverage (`competition.leverage` {min 3, max 20,
   marginPct 20}, paper only): in the pipeline's competition settings (`stBot`) a trade puts up 20% of the account as margin
   (scaled by the risk genes and the guards' halving, halved again for a probe) and is opened at `tradeLeverage` in
   `src/bot/bot.ts`: min for a probe or a chart with no record, rising to max as the chart's profit factor on the newer
   data goes from 1 to 2, never above the Lighter market's own limit (`maxLeverage` in `lighter.json`), and never above
   0.4 / stop distance, so the stop costs at most 40% of the margin and comes before liquidation. Total exposure is at most
   max x the account. `BotPosition.lev` records it; Active trades shows it. The replayed Pionex-style engines stay at 3x.
   Reward (`competition.reward` {from 2026-12-04, days 14, perDay 25, bonus 50, behindExtraCharts 2}; my choices where the
   owner did not answer: $50, every participant and guild hire, extra charts when behind): periods of 14 Madrid days; a
   player's result is what its trades closed in the period made, funding taken off; the target is $25 for every day it was
   hired in the period, so a bad day can be made up later. At the first check after a period, everyone at or above the
   target is owed the bonus; `rewardDuties` in `src/desk/scoreboard.ts` pays it into the account only out of the
   accountant's profit (`bankOf().profit`), otherwise it stays owed (`league.json` `rewards`). Behind the pace now (made less
   than $25 x the days gone by): 2 more charts. The Competition screen shows "Two-week reward" under Active trades.
8zi. **The owner's deposits** (owner, 2026-12-03: "give the accountant 1000 dollars more so I can hire more recruits").
   `competition.deposits` (`at` UTC, `usd`, `why`) adds money to the bank after the start: `bankOf()` counts it in
   `available` and leaves it out of `profit` (prizes and bonuses still come only from profit), and the Bank screen's
   statements show it as a dated "Owner's deposit". First one: 1,000 USD on 2026-12-03.
8zj. **No stuck checks; full screen** (owner, 2026-12-04: "I hired Ravi and he didn't show up today" and "I want all the
   UI full screen"). The PC's checks stopped after 3 Dec 18:50 UTC while the app kept running, so the hire order (which only
   the PC can carry out) waited until the app was restarted the next morning. Most likely a git call for bot-data never
   ended: the Windows credential manager can keep git's pipes open after git stops. Now `src/data/sync.ts` gives up on a
   git call after 90 seconds without waiting for its pipes, and `refresh()` drops a check that has run longer than
   `STUCK_CHECK_MS` (20 minutes) so later checks and the owner's orders go on. The office re-seats the players with every
   news poll, so a new hire gets a desk without reloading. Screens use the whole width, the app window opens maximized
   and full screen (`--start-fullscreen`), and a "Full screen" button in the menu switches it (F11 or Esc to leave).
8zk. **Room for everyone; players first on profiles** (owner, 2026-12-04: "make room for our people, they don't fit now that I
   hire more" and "put them first so I can choose who I want to see their profile fast"). The office has four desks to a
   row and grows a row at a time up to 20 players (`DESKS`, `fitRoom` in `web/cozy/office.html`); name tags sit on the desk
   fronts; the scenes tell the app their height and the frame follows. Every profile opens with a strip of all the players
   (face, name, account), the current one marked; the old row of other traders at the bottom is gone.
8zl. **A small scene and a full-screen start** (owner, 2026-12-04: "the notes at the side are not necessary in competition,
   and full screen didn't mean the office bigger: when the program starts it must be full screen and not half of the
   screen; also we need to see the office (or the guild) just 20% of the total screen"). Inside the app (`?embed=1`) the
   office and the break room show only the room (since 2026-12-05 at least a third of the screen tall, 400 px or more:
   "at least 1/3 the width of the screen and 1/3 the visible"; `.pixel-scene .office-frame`), with no side
   panels; a candidate clicked in the break room scrolls the Guild screen to its card (`id="cand-<id>"`). The app window
   opens in its own Edge profile (`data/edge-window`, never published), so Edge honours `--start-fullscreen` even when
   another Edge window is open.
8zm. **A hired devil keeps its angel; a wide office strip; full screen at the first click** (owner, 2026-12-04: "you
   assigned an angel to Lucas; you should also add an angel to his devil that was hired", answer "the angel goes to Evil
   Lucas"; "the office is too tiny now"; "and not full screen"). A hired devil (`kin: "devil"`) now has its own line in
   `state.lineage`, angels only, grown from its genes (`ownDevil` in `lineage()`): the angel made at the hire goes with the
   devil (its `from` is the devil, so they can still join into a Good) and the participant gets a new devil. Angels made
   before this move over once (lineage `past` "moved"), using the check's in-memory states (`order`) so neither side writes
   back an old copy. Hired devils are on the Twins list. Inside the app the office is one long row of desks, as wide as the
   players need (`COLS` 20, `W` grows with the players, `DX` moves the accountant, vault and rug to the right end), fitted to
   the 20%-tall strip. The app window opens at the screen's size (`--window-size` from Windows) and the page goes full
   screen at the first click or key (browsers allow it only after one).
8zn. **One row per trade** (owner, 2026-12-05: "I can see 3 losses in a row for a trade that was not working"). The
   closed-trades tables (`closedTrades` in `web/app.js`) add the parts one trade closed in (stepped stops, take-profits,
   the rising stop, a fast exit) into one row, "Closed in N parts" with each part's result beside it; the profile's count
   is whole trades. The ledgers still keep each part as its own line (invariant 8e).
   Same day: Active trades has a Close button on every row and "Close all N trades" above the table (the owner's
   `close-<bot>-<recruit>-<chart>` orders, as on the profile; a click starts a quick check).
8zo. **Every Lighter market for everyone; stopped players leave the lists** (owner, 2026-12-11: "there are people like
   Valeria that were stopped but they appear, and we have to open the chance to all players to find their own stocks or
   crypto; now every participant can choose everything that is in Lighter"). `competition.allMarkets` (default true): the
   pipeline builds each world's tradable charts, Lighter-only extras and 1m/5m scalping charts once (`worlds`), and every
   player's short list is picked from both worlds (the other world's set is `otherAll`; `otherMarket` gives its prices
   for stepping); the extras of both worlds are downloaded whatever the seats' flags. A first pick over both worlds takes
   longer. The Players screen, the Competition cards and the profile strip leave out stopped players (their records stay on
   the Accountant and Bank screens and in the Guild's rehire list).
8zp. **A bold guild** (owner, 2026-12-16: "keep 20x, re-run the daily scout and replace the guild trainees for new ones. we
   want the bold and fierce for the money"). `competition.guildFresh` (any text): when it changes, the next trading check
   breeds a whole new guild (`Guild.fresh`; only candidates the owner already ordered stay). `competition.guildBold`:
   new strategists lean to fast charts and two-way or short trading (`boldStrategist`), and every new candidate carries
   `Candidate.style` = the Bold risk gene plus one of Chaser, Big targets, Scalper at heart or Patient (`boldStyle` in
   `src/bot/guild.ts`); a hire starts its genome with them, and the weekly style test may change them like anyone else's.
   Leverage stays 3x-20x (8zh), stops, the accountant and the guards are unchanged. The scouting bench was replaced the
   same day with aggressive bots (short futures grids from Bitsgap's weekly list, futures martingales, a meme grid).
   First week (owner, 2026-12-24): a player's first 7 days are played with the genes it was born with (no style test);
   style picks a test made in that week are undone once and born genes that went missing come back (`restoreBorn` in
   `src/bot/genes.ts`; the roster keeps a hire's `style`). Six of the ten bold hires of 24 Dec had lost Bold on their first check.
8zq. **A broken shared copy repairs itself** (owner, 2026-12-24: "I hired a lot of new people from the guild but they are
   not working, also sent the money from the Good to the accountant and it is not reflected in the bank"). From about
   17 Dec the PC's git copy in `data/sync` had "reference broken" for bot-data, so every check was "PC (watching)" and the
   owner's orders (hires, closes, payouts: kept only on the PC) waited while GitHub traded. `syncPull` in
   `src/data/sync.ts` now clears a broken ref and stale lock files and fetches again; if that fails it renames the copy
   (`data/sync-broken-<time>`, never deleted) and starts a fresh one. The checks panel says plainly when the PC can only
   watch and that the orders wait.
   Same day: "Send profits" on a replayed hire or Good holding a position sent nothing (the engines count a position's cost
   out of cash). Now the order waits in the replay and pays what is free at each bar (profit above the grant, keeping an
   open position within 3x) until everything above the grant is sent.
8zr. **The audit of 24 December** (owner: "audit the app, fix the errors ... when a trader doubles his initial loan ... more
   bold because he is working with his money ... is not a 4 star in a row to evolve, is the accumulation of stars ... the only
   profitable trader has been The Good, mix this in the new strategist list ... we need to be profitable every week").
   What the ledgers said (3,176 whole trades of the stepped players, 23 Nov to 24 Dec): -1,445 USD; 1m and 5m charts -1,555,
   everything slower +110; 97% of the trades were shorts.
   - **The Good's profit was mostly a simulation error.** The ready-made engines (`src/bot/evil.ts`) trade inside the hour but
     knew only its high and low, and `pathOf` guessed the order that suits them; after a gap they filled at the missed price
     (against invariant 4). MON, 5 to 24 Dec at 1x: +144% guessed, about -21% with the real 5-minute order. With honest fills
     the improved trailing engine made money on 7 of 34 markets over 60 days (15m order, 1x). Fixed: `EvilOpts.inside` (real order from 5m or
     15m candles), `worstPath` when unknown, the open after a gap. Never bring the old guess back for new hours.
   - **Tapes** (`src/desk/tape.ts`, `data/bot/tape-<id>.json`, shared): a hired engine is replayed on its own append-only hours
     (candle, cost, funding, inside prices). Hours before `honestFrom` keep the result booked then, so no closed trade changed.
     The day-end rule is off for honest hours, like for everyone. `loadBinance` joins Lighter's older candles when Binance lists
     a coin later (MON lost a year of history on 2 Dec and the Good its first nine days).
   - **Stars add up** (`tierOf`, `toNextTier` use `badges`); level badges now count in the reports, the deeds and the locker room.
   - **Own money** (`competition.ownMoney`, `noteOwn`): once `debtFree`, size x1.5 and the leverage a proven chart earns x1.25,
     still at most 20x, the market's limit and 0.4 / stop distance. It replaces Bold's 3%. The engines stay at 3x.
   - **Entry charts** (`competition.entryTimeframes` ["1h"]): short lists, playbooks and probes only open trades there; open trades
     elsewhere run to their exit. Walk-forward on 26 unseen weeks (rule: the app's own pick, each week, on past data only):
     1h +0.19% a trade, PF 1.21, 16 of 26 weeks green (t 1.8: weak); 15m and 30m PF 0.91; 1h and 4h mixed PF 0.97.
   - **The 4-hour fade** (`competition.fade`, `fadeRecord`): `bollinger_dip_short` on the 18 most liquid markets together, 45 weeks:
     +1.02% a trade, PF 1.90, 25 weeks green; it lost July to September 2026 (rising market), so it rests while its last
     120 days are under PF 1.1. Others get 5 of its charts at half risk; guild specialists (`genes.fade`) trade all of one world.
   - **The guild teaches the record**: bold newcomers trade both ways or short, trend or any, never ADX-only; Big targets left the birth genes
     (1h PF 1.21 with the desk's targets, 0.96 with it) and hires born with it lose it once. A hired strategist now really plays
     its family of strategies. A builder's text says that a hire trades our strategies, not the engine.
   (Corrected on 2026-12-30: every backtest figure in 8zr and 8zs came from a backtester that forgot part of a stop-out, see
   8zv. With it fixed the 1-hour rule has PF 0.99, not 1.21, and the fade PF 1.36, not 1.90.)
   These are results on past data, some chosen among many tests. No setting makes every week green; never tell the owner so.
8zs. **Learning and evolution** (owner, 2026-12-24: "make them learn from their mistakes and wins and from the other traders
   too, and in the new people copy the characteristics and genes or invent them so we can follow a progress and evolve").
   - **The desk's memory** (`src/bot/memory.ts`, `data/bot/memory.json`): each distinct whole trade (chart, strategy and entry; however
     many players took it) of the last 60 days on the entry charts, with who took it. Players who left stay in it. Engines
     (the Good) are left out. Updated at each trading check, append-only until 60 days old.
   - **Wins** (own or others'): a strategy with 10+ different trades in 30 days and a profit factor above 1.5 has its charts
     put first in everyone's `genePlan`. **Mistakes**: a chart whose every strategy there lost (3+ trades in 45 days, profit
     factor under 0.7) trades at half size (`riskScale`) until its record recovers. Nothing is ever forbidden: on 26 unseen
     weeks, banning losing pairs, strategies or markets made results worse (+0.16%, +0.10%, +0.01% a trade against +0.19%),
     and following winners helped a little (+0.21%, 17 green weeks instead of 16). A small effect, not proof.
   - Each player writes what it takes from it (`BotState.lessons`, its log as "Lesson: ...", its profile).
   - **Inheritance** (`heirsOf`, `childOf` in `src/bot/guild.ts`): traders with 20+ real whole trades and a positive index, working
     or gone, are parents. Each generation has nine strategists: two fade specialists, two children (each characteristic and
     style gene from one parent or the other; half of the children get one invented gene), an inventor (two invented genes)
     and mutants or newcomers. With no parents there are no children. Kept from the audit: no ADX-only, Big targets, Wide
     trail or Scalper genes for children, hourly charts only.
   - **Invented genes**: style genes with `val` in `src/bot/genes.ts` (risk 1.75/2.25/2.75%, trail 2.5/3.5 ATR, targets 0.85/1.1x, fast
     exit 0.75/1.5R). They change sizing and exits, never a strategy's textbook numbers (invariant 5).
   - **The family tree** (`tree` in `/api/guild`, Guild screen): per step of the line (1 = first traders and inventors, a child = its
     furthest parent + 1) the real results, and every trader with parents, inventions and its result against its random twin.
   - Try-outs that were empty because the week's short lists were not ready are scored again at the next check; no two
     candidates of a generation share a name.
8zt. **New books** (owner, 2026-12-24: "restart all the accountant and bank accounts, give the bank 100.000 and the accountant
   5000 each week to hire new trainees. Keep a tight book about spend and the give back from the users").
   `competition.books` {id, bankUsd 100000, weeklyUsd 5000}; `src/bot/books.ts`, `keepBooks` and `bankOf` in `src/desk/roster.ts`,
   `data/bot/books.json` (shared), `/api/books`, the Bank screen. Replaces `bankUsd` and the older deposits (8zi) once open.
   - The first trading check opens the books: 100,000 in the bank. The old ones are kept whole in `previous`. A new `id` closes
     these and opens new ones; never edit or delete `books.json`. The players' accounts were not restarted: what they still
     owed is `carried` (its repayments come in here; lending it is in the old books and is not profit or loss).
   - Two accounts: the bank, and the accountant's hiring budget, given every Monday 00:00 Madrid. `bankOf().available` is what is
     left of this week's budget: every hire and rehire needs it. What is not spent goes back to the bank on Monday
     (our choice: a budget does not pile up). Repayments, profit and interest go to the bank; prizes come out of it, and
     only out of the profit of these books.
   - Append-only: `post` compares each player's running totals with what is written and adds only the difference, so running
     twice writes nothing; money taken back (a firing undone) is a new "correction" line. `readBooks` checks that every line
     adds up to the balances and that the players' sheets add up to the profit.
   - `competition.deposits` dated after the opening are posted once. `maxPlayers` (20) still limits hiring.
8zu. **Money in each trade** (owner, 2026-12-25). The profile's open trades show the position's worth now, the player's own part
   (size at entry / leverage) and the leverage; closed trades show the position's worth at entry, all parts together. A ready-made engine
   keeps no `lev`: its leverage is worked out from its one position against its account (`ownIn` in `web/app.js`).
8zv. **The base system and the same-bar bug** (owner, 2026-12-30: "review the bots' strategies, audit the app, improve it and create
   an effective system so the players are profitable daily").
   - **The bug**: `onBar` returns every fill of a bar with `legs.left` already reduced by all of them. The backtester used it to know
     whether a fill was the last one, so when two or three stops (or take-profits) filled in one bar it closed the trade at the
     first part and forgot the rest: a full stop-out counted a third of its loss. The bots closed everything at the first price
     touched. Both fixed (`open` in `runBacktest`; only the last fill takes what is left in `step`), tests in
     `tests/samebar.test.ts`. Found by running `step` and `runBacktest` over the same year and comparing trade by trade: now all
     764 common trades agree. Do that again after any change to exits. Old ledgers stay as booked (45 stop-outs were too kind).
   - **What survived the corrected tests** (costs by Lighter's open interest; random entries with the same rules as control):
     no 1-hour rule (the app's own weekly pick: PF 0.99, 13 of 30 weeks green); the 4-hour fade on crypto: PF 1.36 both in the year it had
     never seen (Dec 2024 to Dec 2025, six coins) and in 2026 there, better than all 30 random controls both years, but losing on stocks and
     metals; the one-month trend on six big coins, daily bars, five years: PF 1.50 with a single exit (0.66 against 0.97 Sharpe with the ladder),
     four of five years up, 2025 slightly down. Rejected: the 4-hour bounce (nothing in 2025), cross-sectional momentum and reversal,
     and "volatile against calm coins", which looked best (Sharpe 2.7) only because coins were chosen by today's liquidity.
   - **`competition.core`**: two sleeves (settings comment in `src/config.ts`), traded by every player on the sides it may trade. Each
     trade loses `riskPct` of the account at its stop (`BotOpts.core`, `coreOf`), all under `grossX` 3x; `BotPosition.core` marks it. Its trades
     ignore maxPositions, maxPerGroup and the correlation cap (it is one basket on purpose) and keep their tested exits: no fast exit,
     pyramid or style exits. Risk genes, own money and a guard's halving move its size by 0.5 to `maxGene`. A sleeve whose own last
     120 days are under `minPF` trades at half size; it never stops, and one coin's record never decides. A coin has one sleeve.
     The random twin trades the same baskets with random entries (and now sees the other world's charts too; it did not before).
   - **The lab**: everything else a player trades: `labCharts` charts (plus gene and hungry extras) and probes at a quarter of the
     size, never on the base system's coins and only where a side costs 8 bps or less (random entries lost 0.42% a trade
     over all markets, 0.04% there). Sizes there are small, so 20x is a ceiling that is hardly used any more.
   - **What to expect** (the app's own engine over both years): in a year like 2026 about +0.3% a day, worst fall 25%; in one like 2025 about +0.06% a
     day. 52 to 56 green days in 100. For 90 green days in 100 a Sharpe near 24 would be needed: it does not exist. Closing the day at a
     profit was tested: it halves the profit and adds almost no green days. The reward's 25 USD a day on a 250 loan is 10% a
     day: far out of reach. Never promise daily profits.
   - Screens: "Day by day" and "The base system" on Competition (`core` in `competition.json`: tests against live, each trade once);
     Active trades shows a trade that several players hold as one row. To go back: remove `core` from the settings.
8zw. **Guests on trial** (owner, 2026-12-30: "analyse this video ... create a bot with the name of its creator or channel, we
   will try it in our system"). `competition.guests`: bots copied from public sources, each run by one of our replayed
   engines (`src/bot/evil.ts`) on one market with its own 250 USD loan. A guest joins once, at the first trading check with
   room on the desk, money in the hiring budget and 600 hourly bars on its market; it lives in `roster.guests` (apart from
   `roster.evil`, so a GitHub run still on older code leaves it alone), keeps a price tape, is replayed at every check and
   follows the accountant's rules (star, stop line at 125, interest), except strikes for quiet weeks: its rules are what is
   being tested. No genes, devil, angel, duels or rehire. It does not play the base system.
   First guest: **Ayago Bot**, from Ignacio Ayago's video of 28 Dec 2026 (youtube.com/watch?v=wd-idGANtIM). Engine kind
   `cross-basket`, numbers in `BASKET`, all read from his screen and never tuned: 9/21 simple averages crossing on 1-hour
   bars; only in a trending market (Hurst exponent by R/S over 200 bars above 0.55, `hurst` in `src/core/indicators.ts`; the
   threshold is not shown in the video, 0.55 is the usual one); then a basket of up to 5 orders, each 1.5 times bigger, each
   step 10% wider for every 1% of the account being lost; everything closes at +0.3% of the account or -20%. One change to
   carry it from EURUSD to any market: his 30 pips were 2.4 times the average hourly range, so a step is 2.4 ATR (14) and
   the first order is sized so that one step is worth the 0.3% target. All orders together stay under 3x. One basket at a
   time (his could hold a buy and a sell basket together). When only the hour is known, `basketPath` takes the order of
   prices that hurts it.
   What the tests said, with our costs: 15 of 35 Lighter markets up in 2026, -9% on average; the year before 6 of 7 down,
   -29% on average; ahead of the same baskets opened at random hours about half the time. His +147% and +130% were made with
   spread, commission and slippage at 0 (his test screen, minute 11:44). SOL was the only one of the 7 markets up in both
   years (+24%, +44%), so it plays there: a choice made after seeing the results, so expect less. A basket wins about 0.3%
   and a stopped one loses 20%: about 67 wins pay for one stop. Its profile shows the source, these tests, and "Skill or
   luck?": the same baskets at random hours (`randomEntries`, at the pace of `basketRate`) and its rules without the filter.
   Same day: only working players count for the 20 places (`workingPlayers`); three stopped players waiting for a recruit
   were holding seats. A recruit is hired only while there is room.
   To add another guest: read the source, write down every rule and what is not shown, build or reuse an engine with fixed
   numbers, test it with costs on both years against random entries, and put the results, good or bad, in `tests`.
8zx. **The Chart Fanatics guild** (owner, 2026-12-30: "I want ONE PLAYER THAT REPRESENTS EACH VIDEO, tag every player with the video
   description ... We will add a new office called CHART FANATICS GUILD, and we will test all of them as we are doing with our
   players ... the idea is to find the good players"; answers: keep all 18 players). `competition.fanatics`, `src/desk/fanatics.ts`.
   - **59 trial players**, one per long video of youtube.com/@chart-fanatics on 30 Dec 2026, numbered from the oldest (1) to the newest (59).
     All 59 transcripts were gone through for their setups, entries, stops and targets (not word by word); the rules are in `src/core/fanatics.ts` (one scan per video, on `src/core/session.ts`: the New York clock,
     trading days from 18:00, yesterday's volume profile, average price, swings, gaps) and the tags in `config/fanatics.json`:
     video id, title, date, guest, `about` (the video in our words), `does`, `changed` (what a chart cannot show and what we used
     instead) and `test`. Never quote a transcript at length; a player's name is its setup, not the guest's, and its page says that the
     guest has nothing to do with it. Numbers come from the video or are textbook values: never tune them.
   - **A league beside the desk.** Each player has 250 USD of its own pretend purse (59 x 250), apart from the bank's books, the accountant
     and the 20 seats. `stepFanatics` runs `step` for each player and for its random twin (`fanTwin`: same charts, hours, side, usual
     stop and target, entries by hash) after the desk's bots, about half a second per check. Size: `riskPct` (2%) of the account at the
     stop, one trade at most `maxX` (3) accounts, all of them `grossX` (6). House rule `costGate`: no trade when a round trip of
     costs is more than a quarter of the risk. Out for good at half (`stopAt`); a star per 250 USD earned; no loan, interest, strikes,
     genes or duels. A failure here never stops the desk's check.
   - **Charts.** 1 to 5-minute videos are played on 15-minute charts: at our costs a 1-minute trade is lost before it starts. Daily
     charts use the exchange's own bars (`loadGuildBars`), the rest Binance or Lighter. New downloads: 15-minute candles of US100, US500,
     WTI and EURUSD, and the VIX (`^VIX`, daily; the chart `SPY+VIX` carries the VIX's close in the volume column).
   - **Engine additions, for these players only**: `Strategy.targetPrice` (a take-profit at a price), `minRiskCosts` and `writeR` (each trade
     in multiples of its risk) in `BotOpts`, `maxX` in `BotOpts.core`. The other players' trades did not change (47 files compared).
   - **What the old prices said** (`test` on each card; the app's own backtester, our costs, 20 random versions of each rule). Old: index,
     gold, oil, euro and bitcoin 2015 to 2020, and 476 US stocks 2013 to 2018 (public files, not kept here). New: this app's prices to
     Dec 2026. Only four made money in both: 10 Runaway (+0.57 and +0.09 of the risk per trade; mostly bitcoin), 12 Loud Close (+0.08, +0.43), 38 Stage
     Two (+0.09, +1.81) and 51 Super Stock (+0.02, +0.47). The intraday rules are close to zero before costs over five years, so costs sink
     them. The new stock figures are flattered: those stocks were chosen knowing that they rose. Players 10 and 12 were
     checked with a second program written from the rule texts: same number of trades, same average.
   - **Screens**: `web/fanatics.js` (`#fanatics` the ranking, `#fanatics/<n>` one player with its video, rules, tests, twin and trades). Labels:
     `verdictOf` (30 trades before any verdict; "Good so far" also needs to beat the twin) and `pastOf`. The hall with the 59 desks is
     `web/cozy/fanatics.html` on the owner's PC only (the Cozy Starter pack is not redistributed); without it the frame is empty.
   - `bun run fanatics [n ...]` repeats the test on the saved prices. A new video: add a rule with the next number, its card with
     both tests, good or bad, and the state file opens its account at the next check. See 8zy for bringing a player to the desk.
8zy. **From the guild to the desk** (owner, 2026-12-30: "yes" to a "Bring to the desk" button). Every player's page in the Chart Fanatics
   guild has it, with what the player has shown so far; "Ready for the desk" on the ranking lists those with the verdict "Good so far"
   (30 finished trades, a profit after costs, ahead of the random twin). The owner may bring one before that: the page says that a
   short record is mostly luck. The order is `hire-cf-<n>` in the owner's answers (`/api/hire`); `bringToDesk` in `src/desk/fanatics.ts`
   carries it out at the next trading check, or waits while the desk is full (20) or the week's budget has no grant left.
   - **Its trial closes** (open trades at the latest price, reason `to-desk`; `FanPlayer.desk`), its desk in the hall is empty, and it
     starts at the desk with 250 USD: a loan from the accountant like every hire, in the books. Its trial money stays apart.
   - It lives in `roster.fans` (apart from `guests` and `guild`, so a GitHub run on older code leaves it alone) as
     `guest-cf-<n>` (`guest-cf-<n>b2` when it comes back), with `evil: { kind: "fan", of: "guest", fan: n }` from `fanBot`
     (`src/desk/fancards.ts`): for the screens a guest, without genes, devil, duels, reward or rehire.
   - `stepDeskFan` plays exactly what it played in the guild (`kitOfPlayer`: same charts, rules, costs, sizes and random twin) with the
     accountant's rules on top: star at 500, stop line at 125, 1% interest a week, and bigger trades once the loan is repaid
     (`competition.ownMoney`). No strikes for quiet weeks, no daily stop and no halving: its rules are what is being tested.
     Checked on 1 to 24 Dec 2026: the same trades as in the guild, and only the interest is different.
   - Close, Send profits and Fire work as for everyone. When it leaves, the seat is free, its record goes to `roster.fired`, its guild
     page says so (`leftDesk`) and the owner may bring it back with a new loan.
   - Without its state file a check leaves it alone and never starts it again (bot-data written by a GitHub run on older code).
8zz. **Its own money** (owner, 2026-12-31: "The Good of Trailing Bulls has been stopped but it wasn't the accountant's money, was his own.
   He must be back as it was and continue the race ... he can use any strategy of the fanatics guild now").
   - **The stop line protects the loan.** `stopLine` in `src/bot/accountant.ts`: half the grant while a player owes money; a tenth of the
     grant (`OWN_FLOOR`, 25 USD: too little to trade with) once the loan is repaid (`debtFree`). For every player. The screens' "Stop line",
     "Nearest the stop line" and "Above the stop line" follow it (`bustLine`).
   - **Comebacks** (`competition.comebacks`, `comeBack` in `src/desk/fanatics.ts`), each carried out once at a trading check: a stopped player
     that owed nothing takes back the money the bank took at its stop (120.65 USD; the books show it as a correction). Trades, stars and
     index go on; the trades closed at the stop stay closed; a new random twin starts beside it. It needs a free place and the
     player's own state file, so a machine without the file does nothing. A player that still owed anything is left as it is.
   - The Good is now in `roster.fans` with `n: 0` and `free` (stepped by `stepDeskFan`, no longer replayed; its old entry stays in
     `roster.evil` with `firedAt`). It keeps its name, picture, duels and `good` story. Its trailing engine on MON is retired: after the
     fix of 24 Dec (real order inside the hour) it lost on each of its last seven days, 250 to 120.65.
   - **Which rules** (`chooseRules`, at its return and every Monday, `BotState.guildRules`): of the 59, those that held up in both old
     tests, or whose guild player is "Good so far" while the old tests together made money too (`scoreOf` above zero); never one whose
     player is losing after 30 trades or out, nor one it lost money with itself over 30 trades. At most 8, best old tests first. First
     choice: Runaway, Stage Two, Super Stock, Loud Close. Two looser versions (any rule with a few good live trades; any "Good so far"
     rule) filled up with rules that had one good week and lost, replayed on December 2026. With these rules the replay of 1 to 30 Dec
     went from 120.65 to 147.15 with a worst drop of 36%; that is flattered, because the recent test of those rules includes that month.
   - A dropped rule's open trade is managed to its own exit; a chart that was away starts at its newest bar, never in its past.
8j1. **Nico is free too** (owner, 2026-11-25: "as we are in a bearish trend"): his seat (`stocks-bull`) has `side: "both"`,
   so he picks from all 30 strategies and, as a free bot, chooses after Lucas and never copies one of Lucas's pairs.
8j. **Catalina is free** (owner, 2026-11-23). Her seat (`crypto-bull`, `side: "both"`, `lighterCrypto: true`) picks from all
   30 strategies, long or short, and also from every crypto in `config/lighter-crypto.json` that is liquid on Lighter and
   not in `config/universe.json` (`lighterCryptoExtras`; 1h candles from Lighter only, `loadLighterOnly`). Those symbols
   are not on Today and not tested for the screens. A free bot chooses last and may not copy a chart-and-strategy pair
   another bot of its world already trades.
8j2. **Nico and Lucas trade every Lighter market that is not crypto** (owner, 2026-11-24): `allLighter: true` adds every
   ticker in `config/lighter-other.json` (stocks, ETFs, indices, commodities, currencies, a bond, pre-IPO) that is liquid
   on Lighter and not in the universe, on 1h and 4h charts from Lighter candles (`lighterOtherExtras`, class "stock").
   Lighter has no options on these (only BTC and ETH binary options), so the bots trade perps only.
8k. **Scalping** (owner, 2026-11-23: "aloud them to scalp on 1 min or 5 min"). `competition.scalpTimeframes` (["1m",
   "5m"]) adds Lighter 1m candles (3 days kept) and 5m candles (20 days) for every universe symbol liquid on Lighter
   (`lighterScalpable`, `loadScalp`, at least 1,000 candles). They enter only the competition bots' short lists,
   playbooks and steps, never the screens' tests (`TIMEFRAMES` stays 15m-1d; `SCALP_TFS` holds the scalping ones).
   The bots still check every 15 minutes, so on 1m and 5m they catch up bar by bar, each fill at the next bar's open:
   a fair simulation, but a real-money scalper would have to run every minute (not possible on GitHub's schedule).
8l. **The accountant's audit rules** (owner, 2026-11-23: "review ... as a professional accountant"). Decisions use the
   liquidation value (account value minus closing costs). A fired bot's remaining money and award go back against its
   loan (`recovered`); the rest is `writtenOff`. A trade counts as a win when all its parts together made money.
   `reconcile()` must be 0: cash + award + paid back = grant + every closed trade's profit; the scoreboard's `books`
   must satisfy lent = paid back + lost + still owed (prizes and funding are shown beside it). With funding, prizes and
   hand-backs, `reconcile(a, cash, closedPnl, fundingPaid)` = cash + award + paid back + returned - grant - closed profit
   + funding - prizes.
8m. **Making them compete** (owner, 2026-11-23: "the 2% is to force bots to trade"; "be competitive with each other").
   - Activity instead of interest: from `graceDays` (7) after hiring, a weekly check; fewer than `minTradesPerWeek` (5)
     closed trades is a strike ("strike" event), a busy week clears them; `maxStrikes` (3) in a row and the bot is
     replaced at once (`decide` returns `why: "strikes"`).
   - The bank (`bankOf`): `bankUsd` (1500) - lent (a grant per bot ever hired) + paid back + handed back - prizes =
     available. No recruit without the money. "We cannot lose money" (owner, 2026-11-23): a prize is paid only out of
     the accountant's profit (`profit` = available + still owed - bankUsd), never out of its starting money; the first
     badge repays the whole loan, so a bot with a badge trades its own money and the accountant cannot lose on it; a
     rookie (no badge yet) can still cost it up to half the grant (`atRisk` sums that). `interestPaid` stays 0.
   - Funding: every full hour a position is open, `sign x qty x price x rate` leaves cash (`payFunding` in step;
     `fundingPaid` on the bot and `funding` on each position and on a trade's last part). The rate is Lighter's
     `funding` for the symbol divided by `fundingPeriodHours` (8: read as an 8-hour rate; unconfirmed). Selection
     backtests do not charge funding.
   - `maxCharts` is 8. `leagueDuties` (before the bots trade) pays `monthlyPrize` (25) into the account (cash) of the previous
     month's winner once (`data/bot/league.json`), and marks the bot that is last and behind this month as hungry:
     `hungryExtraCharts` (2) more charts, same risk per trade.
   - Weekly duels (`duelsOf`): two pairs a week (rotating, everyone meets everyone every three weeks), the better
     index change Monday to Sunday (Madrid) wins 3 points, a draw within 0.05 points gives 1; the live week is shown.
   - Locker room (`lockerRoom`): fixed phrases in the bots' voices from their records (hired, badges and a rival's
     reply, saves, firings, prizes, interest, duel results, trades worth 3% of the grant or more). It changes nothing
     in how any bot trades: the bots are rules, the only feedback between them is the hungry extra charts.
9. **Round trips are flat-to-flat per market**, deduplicated by Trade ID. The audited figures for
   the 2026-11-15 Lighter export are 2,123 fills, 171 round trips, −1,620.01 USD; a skip-if-absent
   test guards them.
10. **Files are written atomically** with `writeJson`. Never write JSON with `writeFileSync` directly.

## Strategies

Every timeframe uses the same rules; "20-bar" means 20 bars of whatever chart it runs on. Every strategy is one-directional: `side` is "long" or "short". Short ids end in
`_short` and mirror the long rule. Ids are used in saved files (bot state, short lists); do not rename them.
Long and short versions are tested and gated separately per symbol; the bot may use the best
passing long and the best passing short for a symbol (`allowed` in `src/core/rank.ts`).

| Id | Name on screen | Family |
|---|---|---|
| `donchian_trend` | 20-bar breakout | trend |
| `ema_pullback` | Pullback to the 20-bar average | trend |
| `ma_cross` | 20/50 average crossover | trend |
| `rsi2_dip` | Short-term dip in an uptrend | mean-reversion |
| `bollinger_dip` | Lower Bollinger band bounce | mean-reversion |
| `donchian_trend_short` | 20-bar breakdown (short) | trend |
| `ema_pullback_short` | Bounce to the 20-bar average (short) | trend |
| `ma_cross_short` | 20/50 average cross down (short) | trend |
| `rsi2_dip_short` | Short-term spike in a downtrend (short) | mean-reversion |
| `bollinger_dip_short` | Upper Bollinger band fade (short) | mean-reversion |
| `supertrend` | Supertrend turns up | trend |
| `month_trend` | One-month trend up | trend |
| `month_trend_short` | One-month trend down (short) | trend |
| `macd_cross` | MACD momentum cross | trend |
| `squeeze_break` | Breakout after a quiet spell | trend |
| `supertrend_short` | Supertrend turns down (short) | trend |
| `macd_cross_short` | MACD momentum cross down (short) | trend |
| `squeeze_break_short` | Breakdown after a quiet spell (short) | trend |
| `donchian_trend_adx` | 20-bar breakout, strong trend only | trend |
| `ema_pullback_adx` | Pullback to the 20-bar average, strong trend only | trend |
| `ma_cross_adx` | 20/50 average crossover, strong trend only | trend |
| `rsi2_dip_adx` | Short-term dip in an uptrend, no strong trend | mean-reversion |
| `bollinger_dip_adx` | Lower Bollinger band bounce, no strong trend | mean-reversion |
| `supertrend_adx` | Supertrend turns up, strong trend only | trend |
| `macd_cross_adx` | MACD momentum cross, strong trend only | trend |
| `donchian_trend_short_adx` | 20-bar breakdown (short), strong trend only | trend |
| `ema_pullback_short_adx` | Bounce to the 20-bar average (short), strong trend only | trend |
| `ma_cross_short_adx` | 20/50 average cross down (short), strong trend only | trend |
| `rsi2_dip_short_adx` | Short-term spike in a downtrend (short), no strong trend | mean-reversion |
| `bollinger_dip_short_adx` | Upper Bollinger band fade (short), no strong trend | mean-reversion |
| `supertrend_short_adx` | Supertrend turns down (short), strong trend only | trend |
| `macd_cross_short_adx` | MACD momentum cross down (short), strong trend only | trend |

On 2026-11-25 the owner asked for every suggestion of an outside desk proposal. Its market-type filters became the 14
`_adx` versions above: trend rules trade only while ADX 14 is above 25, mean-reversion rules only while it is below 28
(the breakouts after a quiet spell are left as they are). They are tested and picked like any other strategy.

On 2026-11-22 the owner asked to remove the four SMC strategies and add what is worth testing. Added, with
textbook settings: Supertrend (ATR 10, multiplier 3, with the 200-bar trend filter), MACD 12/26/9 crossing its
signal on the trend's side of zero, and a breakout after the Bollinger bands were at their narrowest of 120 bars
("squeeze"). First real-price check: MACD cross joined the stocks bot's short list (newer data profit factor 1.09);
Supertrend short did best on newer data (1.42) but did not make the top 4 on the older data; the squeeze rules
fire rarely (a few hundred trades over all charts). `src/core/smc.ts`, its tests and `docs/smc-indicator.pine`
stay as a reference; no strategy uses them. Positions opened by a removed strategy keep running to their stops
and take-profits; with no strategy behind them they have no exit rule.

### Adding a strategy (follow every step)

1. Add one object to the `LONG` or `SHORT` list in `src/core/strategies.ts` (a short id ends in `_short`).
   Put every number the rule uses in `params` and read it from `p` inside `build`, so the settings test
   can vary it; list non-integer settings in `floats`. The object needs: a new snake_case `id`; a
   `plain` sentence a beginner can follow, with no jargon left unexplained; `warmup` at least as
   long as its slowest indicator plus one; `entry` and `exit` that read only index `i` and earlier.
2. Get indicators through `I` so they are cached. A new indicator goes in
   `src/core/indicators.ts` with a unit test using hand-computed values.
3. Do not touch `backtest.ts`, `rank.ts` or `bot.ts`: they pick the new strategy up from the list.
4. Add the row to the table above. `bun run check:docs` fails until you do.
5. The existing tests "no lookahead" and "every strategy reports sane metrics" run on the new
   strategy automatically. If the second fails, the entry rule is too rare to evaluate; say so
   instead of forcing it.
6. Update the counts `=== 32` (strategies per row and per timeframe summary) in `scripts/smoke.ts`.
7. Report its real results from the Strategies screen as they are, including if it fails the gate.

Short selling was added on 2026-11-15 at the owner's request. Keep in mind that the owner's
real losses came from leveraged shorts held too long: never remove the stop, the time stop or
the leverage cap from the short side, and show short results as plainly as long ones.

## Screen text

- Sentence case. Plain words: "Buy signal", "Stop price", "Worst drop", not "Long entry", "SL", "MaxDD".
- Today speaks in actions: "Buy at the next 4 hours open. Stop $X", not "enter long". A term of art
  is explained once where it appears (the legend under Today, the stress-check header tooltip).
- The owner's own words on 2026-11-15: "just a list of all of them with the reminders or advices and
  their prices; if there are signals, tell what to do". Keep Today one list; do not split it into tabs.
- Profit and loss always carry a sign and a colour class (`signed`, `pct` in `web/app.js`); never colour alone.
- Every empty or failed state says what is missing and what to do next.
- All text from files or the network passes through `esc()`. Links are rendered only if `safeUrl` accepts them.
- No external fonts, scripts, images or CDNs. The app must render with the network unplugged.

### Charts

- Line charts use `lineChart`. Do not add a chart library.
- Series colours are the validated pair in `C` in `web/app.js` (`#009490` strategy, `#C2611F`
  buy and hold, the second also dashed). If you add a third series, re-validate the palette for
  colour-blind separation before shipping; do not pick a colour by eye.
- One y-axis per chart. Two measures with different scales get two charts.

## Definition of done

A task is finished only when all of these are true:

1. `bun run check` passes, and you have pasted its last lines into your report.
2. Every new behaviour has a test that would fail without the change. A bug fix starts with a
   test that reproduces the bug.
3. No invariant above was weakened, and no test was deleted, skipped or loosened to get green.
4. If a screen changed: you started the server on synthetic data (`bun run smoke --keep` prints
   the temp folder; or set `TD_DATA_DIR` and run `bun run serve --offline`), opened that screen,
   and looked at it at 1360 px and at 800 px wide, including its empty state.
5. If numbers changed (metrics, journal, bot): you checked at least one figure by an independent
   route (by hand on a tiny fixture, or a second calculation) and say which.
6. `CLAUDE.md`, `README.md` and `docs/BRIEF_TASK.md` still describe the project truthfully.
7. Your report says, in plain language: what changed, what you verified and how, and what you
   could not verify. "Could not verify" is an acceptable line; a guess presented as checked is not.

## Checks to run before saying a task is finished

```
bun run check
```

Expected last lines: tests with `0 fail`, then `Smoke run passed: ...`, then
`CLAUDE.md check passed: ...`. If market-data code changed, also run `bun run doctor` on the
owner's PC and report the three download lines; the sandbox where you may be working often has
no access to the data servers, so say so if that step was not possible.

## The owner's feedback

Before starting any task, read `data/feedback.json` if it exists. It holds the owner's answers to
`config/checklist.json` ("ok" or "problem", with a note) and free notes. Treat every "problem" as
a reported bug or an unclear screen and say in your report how you handled each one. After an update
that changes what the owner should test, edit `config/checklist.json`: plain steps, one check per
row, and never reuse an old `id` for a different check. Do not delete or edit `data/feedback.json`.

Owner's decisions on 2026-11-20 (from their note and the chat): bots trade 3-4 strategies, each chart its
best one; exits in steps with a stop that follows the price up; real trading on Lighter with 500 USDC for
stocks and gold only, after one more paper week; the crypto bot stays on paper for now; no
click-to-approve step before live orders.

## Known limits (true today; do not "fix" silently)

- Out-of-sample check (2026-11-20, `src/core/select.ts` on real prices): on stocks the four strategies
  that survived made only a little in the newer data they had not seen (profit factor 1.02 to 1.37,
  most near 1.05). Most of the edge seen in the full-history tests does not hold up out of sample.
  Say this plainly whenever results or live trading are discussed.
- Stepped exits (2026-11-20): against the old single exit they raised the win rate (about 40% to 50%)
  and lowered the median drawdown (stocks 20% to 16.5%, crypto 31% to 22.5%), and lowered the median
  return (stocks 38% to 29%). In-sample figures, on the same history used everywhere else.
  Adding stepped stops (0.5R, 0.75R) cut the typical loss (stocks -3.0% to -2.3%) and drawdown (16.5% to
  14.8%), kept the median return, and improved the short list on newer data (stocks: average trade
  +0.13% to +0.30%, profit factors 1.13 to 1.24). Still a small edge; still not proof.
- Lighter's equity perps were 24 hours on weekdays from January 2026, with 24/7 announced as "soon"; the app
  does not assume either. Where Lighter has no trades (a closed weekend) it has no new candles and the bots
  simply wait. How far back Lighter's candles go for each stock is not documented; a young market has less
  history, so its tests are thinner. Stock perps can gap when the real stock reopens.
- Lighter's funding rate is shown as Lighter reports it; its period (hourly or 8-hourly) was not confirmed
  in the docs, so it is not added to the paper bots' costs.

- Yahoo daily and hourly downloads are confirmed working on the owner's PC (2026-11-15). The 15m and
  30m downloads, the Binance live ticker and the Yahoo 1-minute quote were written from the
  documented response shapes and tested against fixtures only; the owner's PC is the real test.
- Yahoo's chart endpoint is unofficial and can change or rate-limit. Failures show on Today's
  status line ("show the ones that failed") and the last saved prices are used.
- 15m and 30m history is only 60 days, so tests there have few trades and many fail the gate;
  that is thin evidence, not a bug to fix by loosening the gate.
- The app fetches prices only: no news, filings, earnings dates or fundamentals (the morning brief that brought
  them was dropped on 2026-11-22). A bot can hold a stock through an earnings report.
- The journal reflects the last export the owner saved; it does not read the Lighter account live.
- ANTHROPIC (a Lighter market) is not in the universe. The owner asked for it; Lighter's public
  candle API is the only source, and its response format could not be confirmed when this was
  written. Do not guess the format: read the Lighter API reference first, add a parser with a
  fixture test in `src/data/prices.ts`, and note that the market is too young for the 260 days a backtest needs.
- The bots run only while the PC is on and the app is open. They decide once per finished bar of each
  timeframe, checked one minute after each quarter hour, and book fills at the next bar's open price.
  Real fills would be worse. The bots do not join a trade a strategy entered before its signal was
  seen ("Strategies already in a trade" on Today).
- First real-data research (2026-11-15, daily bars, 40 symbols, 5 years): every short strategy lost
  money when pooled (profit factor 0.45 to 0.76), and the few symbol-level passes are probably luck
  from testing 12 strategies on 40 symbols. A pooled gate (a strategy must also be profitable across
  the whole universe before it is allowed on any symbol) was proposed to the owner and is not built: the owner said no.
- Yahoo's crypto volume figures are unreliable. No strategy here uses intraday volume.
- Daily stock bars are taken to close at 21:00 UTC when ordering timeframes (16:00 New York in winter,
  an hour late in summer). It only affects which bar is processed first after a long gap.
- The screens' backtests have no funding; the competition bots pay or earn Lighter funding hourly (invariant 8m).
- Paper funding uses Lighter's current rate for the whole time a position is open (no history of rates), read as an
  8-hour rate; fills are at bar opens with a fixed cost, with no order book or spread beyond it.
- An elimination contest selects the luckiest bots as well as the good ones; `recruitsTried` on the scoreboard says
  how many were tried, and each bot's random twin (8h) says whether it beats chance. Read both before trusting a title.
- Lighter-only crypto (Catalina) has only Lighter's 1h candles (about a year), so only its 1h and 4h charts exist, and its
  first download is spread over many refreshes. Their prices on screen move with the hourly candles, not every minute.
- Paper bot fills are idealised (open price plus `costBps`); real fills are worse in fast markets.

## Stop and ask

Do not decide these yourself. Stop, explain the trade-off in two or three sentences, and wait:

- Anything touching the hard limits, including "just read-only" exchange API keys, and the step to live
  trading on Lighter (see Hard limits).
- Adding a dependency, a build step, a database, or a second runtime.
- Changing the quality gate, the costs, the bot's risk sizing or the risk limits (owner's settings:
  2,000 USD account, exposure under 3:1, brief in Spanish at 06:30 Madrid time).
- Adding a timeframe outside 15m 30m 1h 4h 1d, another view, options, or leverage of 3:1 or more.
- Raising the number of live-price requests per minute.
- Changing a strategy's parameters or removing a strategy.
- Deleting or rewriting anything under `data/`.
- A test that can only pass by changing an invariant.

Everything else: choose the simplest option that keeps the invariants, do it, and say what you chose.

## Style

TypeScript, strict in spirit: no `any` outside JSON parsing at a boundary. Small pure functions
in `src/core`. A comment states a rule or a reason, not what the next line does. Dates are
`YYYY-MM-DD` strings in the exchange's time zone; timestamps are ISO 8601 UTC. Money is USD.
Percentages are stored as numbers where 1.5 means 1.5%, and field names end in `Pct`.
