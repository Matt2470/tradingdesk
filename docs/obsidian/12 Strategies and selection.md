---
tags: [tradingdesk, strategies]
---
# Strategies and selection
Back to [[00 TradingDesk - Home]]

## The 30 rules
Textbook settings, never tuned on the data (tuning is how backtests lie). Each is long or short.

| Family | Long | Short |
|---|---|---|
| Trend | 20-bar breakout, pullback to 20-bar average, 20/50 crossover, Supertrend, MACD cross, squeeze breakout | the mirror of each |
| Mean-reversion | short-term dip (RSI 2), lower Bollinger bounce | short-term spike, upper Bollinger fade |
| ADX versions | trend rules only when ADX 14 > 25; range rules only when ADX < 28 | same |

## The quality gate (`judge`)
At least 10 trades, profit factor ≥ 1.2, a profit in both halves of the history. Not loosened to get more signals.

## Weekly short list (`select.ts`)
For each bot: pick up to 4 strategies on the older 70% of every history, keep only those still profitable on the newer 30%.
Re-picked every 7 days or when the rules change. An empty list means the bot trades nothing (that is allowed).

## Playbook
Each competition bot trades at most 8 charts (+2 when it is the "hungry" last of the month, +2/+4 with gadget genes),
one per symbol, each with the strategy from its own short list that did best on that chart's newer data (≥ 5 trades,
profit factor > 1). A free bot (side "both") chooses after the others and may not copy their pairs.

## Honest limits
On real prices the edge mostly fades out of sample (newer-data profit factors 1.02 to 1.37, most near 1.05). Short
strategies pooled over all symbols lost money. Results are evidence, not proof.

See [[13 How a bot trades]], [[17 Genes]].
