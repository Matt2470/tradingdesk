---
tags: [tradingdesk, screens]
---
# Screens guide
Back to [[00 TradingDesk - Home]] · What the buttons do: [[03 Owner controls]]

The menu has two groups: **Play** (Competition, Players, Guild, Chart Fanatics) and **Behind the scenes** (Accountant, Bank, Strategies). Since the review (1 Dec 2026) everything about one player lives on its **profile**: the old Trades-and-charts, Evolution and Twins pages open the profile. The checks panel on Competition also lists any stretch of more than an hour with no check (the PC asleep and GitHub late).

| Screen | Address | What it is for |
|---|---|---|
| Competition | `#competition` | **The office** (pixel art: the players at their desks with thought bubbles, the board of today's results, the accountant by the vault) and **The day ahead**; then **While you were away** (badges, firings, hires, desk stops since your last visit; "Got it" hides it), **Today on the desk** (closest to a badge, nearest the stop line, strike watch, the bank, seats) and the scoreboard: the bank, the ladder (tiers, badges in a row, delivered profit, debt, strikes), this week's duels, the month's table, the risk table (how far each bot is above its stop line), the locker room. |
| Players | `#players` | Everyone trading with money from the accountant (no unhired devils or angels). A card opens the profile. |
| Profile | `#profile/<id>` | One player, all in one place: stars, fame, experience level, thoughts, strategy panel, trades (Close buttons), **Summary** (account line, day by day, its charts, probes), **Money and books** (delivered, owes, interest, funding, the accountant's decisions), **Genes** (DNA, style genes, the tree), **Twins** (random twin, devil or angel, Hire and Join their forces), Fire and Send profits. Buttons at the top jump to each part. |
| Guild | `#guild` | Whether you can hire now (bank and seats), the weekly generation of candidates (strategists and bot builders), hiring, and the fired players with a good record (Rehire). |
| Chart Fanatics | `#fanatics` | The 59 trial players, one per video: the hall with their desks, the ones to watch, and the ranking. A click opens the player's page (`#fanatics/<number>`) with its video, rules, tests, trades and the "Bring to the desk" button. |
| Accountant | `#accountant` | Daily and weekly reports, your yes/no decisions, what the accountant charges (interest, spread, funding), each player's guard. |
| Bank | `#bank` | Your balance, profit, interest earned, loans lost, and the **daily statements**: every loan, repayment, delivered profit, interest, prize and player leaving, with the balance after each day. |
| Strategies | `#strategies` | The map of every symbol x timeframe: which rule the bots would use there and how it tested; click a chart for detail. |
| Today | `#today` | One list of every symbol with live price and what each timeframe says. (Reached from the bot screens.) |

## Reading the numbers
- **Account / equity**: cash plus the value of open positions.
- **Delivered to the bank**: all the profit badges and "Send profits" handed to the accountant.
- **Owes**: what is left of the 250 loan. 0 means it trades its own money.
- **Above the stop line**: how far the account is above half the grant (125), or above 25 for a player that repaid its loan. Near 0 = about to be fired.
- **Index**: 100 at hiring; moves only with trading results (never with loans or payouts). % returns come from it.
- Every profit or loss carries a sign and a colour.

More: [[14 The accountant and the bank]], [[15 The competition]].
