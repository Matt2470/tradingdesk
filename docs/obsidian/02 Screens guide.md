---
tags: [tradingdesk, screens]
---
# Screens guide
Back to [[00 TradingDesk - Home]] · What the buttons do: [[03 Owner controls]]

The menu has two groups: **Play** (Competition, All players, Twins, Evolution, Guild) and **Behind the scenes** (Accountant, Strategies). The checks panel on Competition also lists any stretch of more than an hour with no check (the PC asleep and GitHub late).

| Screen | Address | What it is for |
|---|---|---|
| Competition | `#competition` | **While you were away** (badges, firings, hires, desk stops since your last visit; "Got it" hides it), **Today on the desk** (closest to a badge, nearest the stop line, strike watch, the bank, seats) and the scoreboard: the bank, the ladder (tiers, badges in a row, delivered profit, debt, strikes), this week's duels, the month's table, the risk table (how far each bot is above its stop line), the locker room. |
| All players | `#players` | Everyone who trades (participants, hired twins, devils and angels) with open and closed trades. |
| Profile | `#profile/<id>` | One player ("Trades and charts" opens its full trading page): account, progress to the next badge, era stars and fame, its strategy panel (what it trades and leans on), trades with explanations, the Fire, Close and Send profits buttons. |
| Twins | `#twins` | Each participant against its evil twin (a Pionex-style engine) and its random twin (luck). Hire an evil twin here. |
| Guild | `#guild` | Whether you can hire now (bank and seats), the weekly generation of candidates (strategists and bot builders), hiring, and the fired players with a good record (Rehire). |
| Evolution | `#evolution/<id>` | The gene tree of a player, its devil or angel, the DNA points; plan a gene. |
| Accountant | `#accountant` | The office: daily and weekly reports, the owner's yes/no decisions, the books. |
| Trades and charts | `#bot/<id>` (from a profile; no longer in the menu) | The technical view of one bot: positions, orders, the day-by-day account, the action log. |
| Strategies | `#strategies` | The map of every symbol x timeframe: which rule the bots would use there and how it tested; click a chart for detail. |
| Today | `#today` | One list of every symbol with live price and what each timeframe says. (Reached from the bot screens.) |

## Reading the numbers
- **Account / equity**: cash plus the value of open positions.
- **Delivered to the bank**: all the profit badges and "Send profits" handed to the accountant.
- **Owes**: what is left of the 250 loan. 0 means it trades its own money.
- **Above the stop line**: how far the account is above half the grant (125). Near 0 = about to be fired.
- **Index**: 100 at hiring; moves only with trading results (never with loans or payouts). % returns come from it.
- Every profit or loss carries a sign and a colour.

More: [[14 The accountant and the bank]], [[15 The competition]].
