---
tags: [tradingdesk, trading]
---
# How a bot trades
Back to [[00 TradingDesk - Home]]

1. **Clock**: all its charts (`SYMBOL@tf`) are processed in the order their bars closed, so a catch-up after a gap is
   the same as running live. Running twice on the same data changes nothing.
2. **Entry**: its chart's strategy signals on a finished bar → it buys/sells at the next bar's open. Skipped if the open
   is more than 0.5 ATR from the signal close (slippage cap), if it already holds that symbol on another chart, or if the
   desk guard's correlation cap forbids it.
3. **Size**: risk 2% of the account per trade (halved while the desk is in a drawdown), total exposure always under
   3:1 (setting 2).
4. **Stepped exits**: take a third at 1R, 2R and 3R; before TP1 the stop is stepped too (a third at −0.5R, −0.75R, the
   rest at −1R). After TP1 the stop goes to entry and then trails 3 ATR under the best close.
5. **Day-end rule**: at the end of a Madrid day, holding more than 1.02× its account → close winners first, then
   losers, until it holds no more than its account.
6. **Weekend pause**: Friday 22:00 to Monday 00:00 Madrid, everything closed, nothing opens.
7. **Funding**: every full hour a position is open it pays or earns Lighter's funding.
8. **Explanation**: every closed trade says which strategy opened it, why it closed and at what prices.

## The desk guard (all bots together)
Desk down 3% in a Madrid day → everyone closes and waits for the next day. Desk 7% under its best → risk halved until
back within 3.5%. No two bots in the same direction on correlated symbols (> 0.8).

Next: [[14 The accountant and the bank]].
