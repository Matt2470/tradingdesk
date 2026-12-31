---
tags: [tradingdesk, accountant, money]
---
# The accountant and the bank
Back to [[00 TradingDesk - Home]]

## The loan
Every player trades a **250 USD grant lent by the accountant** (its `debt`). The loan never grows. Since 1 Dec 2026 the accountant charges **interest of 1% a week** on what is still owed (from the second week, taken from the account, paid to the bank), plus the spread on every fill and Lighter's funding.

## Checked at every bar close (on liquidation value)
| Event | Rule |
|---|---|
| **Badge** at 500 (2× the grant) | Close everything. The profit above 250 goes to the accountant: **loan first, the rest to the bank**. Counted in `delivered`. Streak +1. Back to 250. Nothing is locked. |
| **Level badge** (loan repaid, since 1 Dec 2026) | At 500, then 750, 1,000 … a badge, +1 DNA and stars, and **nothing closes: the money stays** so the player can be bolder. You can still send its profits to the bank from the profile. |
| **Stop line** at 125 (half), only while it owes its loan | Close everything. **Fired, no refill.** What it holds goes back against the loan; any loss of the loan is `writtenOff`. A seat gets a recruit on Monday 00:00 Madrid if the bank has 250. A fired player that delivered profit can be **rehired** from the [[18 The Players Guild|Guild]]. |
| **Its own money** (since 31 Dec 2026) | A player that repaid its loan is not stopped at 125: it is its own money. It stops only at 25, when too little is left to trade with. |
| **Strikes** | From day 7, a week with fewer than 5 closed trades is a strike; a busy week clears them; 3 in a row → replaced. |
| **Send profits** (owner) | Everything above 250 from cash → loan first, then bank. The index does not move. |
| **Monthly prize** | 25 USD into the winner's account, only out of the bank's own profit. |

The first badge repays the whole loan, so a bot with a badge trades its own money and **the bank cannot lose on it**.
A rookie can cost the bank at most 125 (`atRisk`).

## The bank (`bankOf`, the Bank screen)
The Bank screen shows your balance and the **daily statements**: every loan, repayment, delivered profit, interest, prize and player leaving, with the balance after each day.
`available = 1500 − 250 × every player ever hired + repaid + returned + interest − prizes`. `lost` counts the loans fired players could not repay (including one still in its seat, fixed on 1 Dec 2026).
`profit = available + still owed − 1500`. No hire, recruit or rehire without 250 available.

## The books must balance
For every player: `cash + repaid + returned − 250 − closed profit + funding − prizes = 0` (`reconcile`). The scoreboard
shows "balance" or the difference. Across the bank: lent = repaid + lost + still owed.

## Change of 1 Dec 2026
Before, profit was locked in an "award" that refilled the account at the stop line. Now the award is given by
delivering the profit to the bank. Old locked awards were moved to the bank at the next check.

See [[15 The competition]], [[30 Audit 2026-12-01]].

## New books (24 December 2026)
- The bank opened again with **100,000**. Every Monday it gives the accountant a **hiring budget of 5,000**; what is not spent goes back.
- Each hire (250) comes out of the budget. Loans paid back, profit and interest go to the bank. Prizes come only out of profit.
- The Bank screen shows every movement as a numbered line, one row per week, and what each player got and gave back.
- The older rules above about 1,500 and the deposits belong to the old books, which are kept at the bottom of the Bank screen.
Source: `src/bot/books.ts`.
