---
tags: [tradingdesk, genes]
---
# Genes
Back to [[00 TradingDesk - Home]]

## DNA points
2 at birth, +1 per badge (level badges too), +2 per era reached, +1 per deed held, +1 per green week, +1 per great trade.
The bot spends them on the branch its results need: too few trades → Gadgets; a drop over 8% → Skills; under 45% won
→ Techniques; otherwise Fortune. The players choose their own genes (planning by the owner was removed on 1 Dec 2026).

## The tree
Each gene needs the one before it in its branch. Era = the earliest era it can be taken (0 = Rookie). Cost in DNA points.

| Branch | Gene (era, cost) | What it does |
|---|---|---|
| Gadgets | Second screen (I, 1) | 2 more charts a week (10 instead of 8) |
| | Scalper's keyboard (I, 1) | 2 more charts, kept for 1- and 5-minute scalping (everyone may scalp; this adds room) |
| | Global terminal (II, 2) | also trades the other world's charts |
| | Satellite feed (III, 3) | 4 more charts (14) |
| Techniques | Market reader (I, 1) | trades the ADX-filtered version of its strategies |
| | Safe exit (I, 1) | takes half at the first take-profit |
| | Second opinion (II, 2) | enters only when its two best strategies on a chart agree |
| | Regime master (III, 3) | trend strategies in strong trends, range strategies in quiet markets |
| Skills | Cool head (I, 1) | half size after 3 losses in a row, until a winner |
| | Spread sense (I, 1) | skips markets costing more than 0.15% a side |
| | Funding sense (II, 2) | skips trades the funding works against |
| | Iron nerves (III, 3) | tighter stepped stops |
| Fortune | Let it run (I, 1) | the last third has no take-profit, it rides the stop |
| | Hot hand (I, 1) | risks 2.5% while on a winning streak |
| | Pyramid (II, 2) | adds once to a winner after its first take-profit |
| | Award investor (III, 3) | +10% size per badge delivered, up to +50% |
| Capstone | Quant lab (IV, 4; needs Satellite feed + Regime master) | daily replay of its best pairs, trades the best |
| | Hedge fund (IV, 4; needs Iron nerves + Award investor) | trades both directions at once |

Leverage never changes with genes (always under 3:1).

Since 1 Dec 2026 **every player trades with its genes**.

## Style genes: the players' own rules (1 Dec 2026)
No DNA needed, one per group. Every Monday each player replays the last 14 days with its rules and with four one-change
mutations, and keeps a mutation only when it would have done at least 0.5 points better. Devils get one random style
mutation, so new ideas keep appearing.

| Group | Choices (the desk's default otherwise) |
|---|---|
| Risk | Careful 1.5% · Bold 2.5% (3% once the loan is repaid) |
| Fast exit | Early exit at 0.5R · Patient (no fast exit) |
| Trailing stop | Tight 2 ATR · Wide 4 ATR |
| Take-profits | Quick profits 0.75/1.5/2.25R · Big targets 1.5/3/4.5R |
| Entries | Strict (0.25 ATR) · Chaser (no limit) |
| Scalping | Scalper at heart (1m and 5m charts first) |
Source: `src/bot/genes.ts`. See [[16 Twins, devils, angels and Goods]].

**Invented genes (24 December 2026):** risk 1.75%, 2.25% or 2.75% · fast exit from 0.75R or 1.5R · trail 2.5 or 3.5 ATR · targets 0.85x or 1.1x. Children and inventors of the guild bring them, and the weekly style test may choose them.
