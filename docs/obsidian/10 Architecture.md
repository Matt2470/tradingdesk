---
tags: [tradingdesk, architecture]
---
# Architecture
Back to [[00 TradingDesk - Home]]

One Bun program, no libraries, no database: JSON files on disk. The web page is plain JavaScript.

```mermaid
flowchart LR
  Y[Yahoo / Binance / Lighter<br/>public prices] --> P[src/data/prices.ts<br/>cache: data/cache/bars]
  P --> R[refresh&#40;&#41; in src/pipeline.ts]
  R --> E[tests per chart<br/>src/core/*]
  R --> B[bots step<br/>src/bot/bot.ts]
  R --> X[replays<br/>src/bot/evil.ts]
  B --> A[accountant<br/>src/bot/accountant.ts]
  R --> D[data/derived/*.json]
  D --> S[src/server.ts<br/>127.0.0.1:4780] --> W[web/app.js]
  R <--> G[GitHub bot-data branch<br/>lease]
```

## The parts
| Folder / file | Job |
|---|---|
| `src/config.ts` | Paths, settings, safe JSON read/write. Throws if leverage ≥ 3 or `lighter.live` is on. |
| `src/data/` | Prices (`prices.ts`), Lighter read-only (`lighter.ts`), the GitHub turn-taking (`sync.ts`). |
| `src/core/` | Pure maths: indicators, the 30 strategies, the backtester, stepped exits, selection, ranking. No files, no network, no clock. |
| `src/bot/` | The bots (`bot.ts`), accountant, desk guard, evil/angel engines, genes, guild, fame, voices, office. Pure. |
| `src/pipeline.ts` | The conductor: loads data, runs the checks, steps every bot. |
| `src/desk/` | Split out of the conductor (1 Dec 2026): `roster.ts` (who plays, the bank), `views.ts` (a bot's screen), `scoreboard.ts` (competition, office, duels, the away feed), `board.ts` (the minute tick, Today). |
| `src/server.ts` | The local web server, the owner's buttons, the minute loop. |
| `web/` | The dashboard (`app.js`, `app.css`, `portraits.js`). |

## Two loops
- **tick** (every 60 s): live prices only, then `board.json` for Today.
- **refresh** (every 15 min): due downloads → re-test charts with a new bar → league duties → each world's bots step →
  devils/angels (`lineage`) → hired twins replayed → guild → `competition.json`, `twins.json`, `office.json`.

## PC and GitHub take turns
Both fetch `bot-data`, note its commit, step the bots, and push one commit with `--force-with-lease`. If the other side
pushed first the push is refused and this run's result is thrown away. So a bot is never stepped twice from one state.
`data/bot/runs.json` records who checked and when.

## State files
`data/bot/state-<id>.json` is each player's ledger (append-only trades), `roster.json` (names, fired, hires, guild seats),
`genes.json`, `guild.json`, `league.json`, `desk.json`. Screens read `data/derived/`.

Weak points and the refactor: [[30 Audit 2026-12-01]].
