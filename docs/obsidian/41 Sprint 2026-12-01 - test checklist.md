---
tags: [tradingdesk, review, test]
date: 2026-12-01
status: open
---
# Sprint 2026-12-01: what changed, and how to test it
Back to [[00 TradingDesk - Home]] · Your review: [[40 Owner review 2026-12-01]]

This note lists every idea from your review and what was built for it. Under each one there are boxes to tick while you
test, and a place for your comments. It works the same way as the review note: Claude reads it back afterwards.

> [!info] Before testing
> 1. Run `github-update.bat`, then `restart.bat`.
> 2. Open GitHub → **Actions** → **Bots** → **Run workflow** once, so the new GitHub loop starts now and not at the next
>    hourly restart.
> 3. The first check after the restart downloads Binance history for every crypto coin, so it can take a few minutes.
>
> **Safety copy:** `backups/TradingDesk-backup-2026-12-01-evening.zip` (19:20, before any change). `RESTORE.txt` inside
> says how to go back.

Write `!!!`, `!!` or `!` in a comment for the priority.

---

## 1. GitHub runs when the PC sleeps
**You said:** "fix the github issue".
**Found:** GitHub ran the "every 15 minutes" schedule only about three times a day (05:11, 14:45 and 03:52 on recent
days), so the bots stopped whenever the PC slept.
**Built:** one GitHub run now stays on for about 5.5 hours and checks the bots every 15 minutes itself. It skips a check
when the PC has just done one, and when it ends it starts the next run. An hourly schedule restarts the chain if it ever
breaks.

- [ ] On GitHub → Actions, a "Bots" run is going (it says "in progress" for hours, which is now normal)
- [ ] With the PC asleep for an hour or more, the Competition screen's checks list shows GitHub checks every 15 minutes
- [ ] No gap of more than an hour in the checks panel

**💬 Comments**
- 

## 2. Binance prices instead of Lighter
**You said:** "use binance prices instead of lighter so the bots can start to make their own experience".
**Built:**
- **Crypto:** every crypto chart (1m, 5m, 15m, 30m, 1h, 4h) now comes from Binance when Binance lists the coin. Lighter is only used for coins Binance doesn't list.
- **More charts:** the Lighter-only coins also get 1- and 5-minute charts now.
- **Stocks:** they still use Lighter (Binance has none). While nobody trades them, they refresh once an hour, so checks are faster.

- [ ] Checks on the PC are faster (the checks panel shows how long each took; it was 42–124 s)
- [ ] Profiles show 1m/5m/15m charts on coins that only had 1h before

**💬 Comments**
- 

## 3. Behind the scenes: accountant, bank, strategies
**You said:** "the bank has my balance ... the accountant ... charge them the interest, the spread and the funding ... the bank has all the statements daily".
**Built:**
- **New Bank screen:** your balance, profit, interest earned and loans lost, plus **daily statements** of every loan, repayment, delivered profit, interest, prize and player leaving, with the balance after each day.
- **Accountant screen:** it now says what the accountant charges.
- **Interest:** **1% a week** on what a player still owes. It's charged from the second week, taken from the account and paid to the bank. The debt never grows.
- **Spread and funding:** charged as before.
- **Fix:** the $21.02 Nico couldn't repay is now counted as a lost loan.

- [ ] The Bank screen makes sense, and the last balance matches the Accountant's
- [ ] Decide: is 1% a week the interest you want? (write below)

**💬 Comments**
- 

## 4. Strategies: probe, make mistakes, get better
**You said:** "they should probe strategies and different ticks ... make mistakes and be fired or get better".
**Built:**
- **Probes:** every player keeps **3 probes**, untested chart-and-strategy pairs chosen by chance, traded at **half risk**. After 3 trades, a probe that made money becomes one of the player's pairs, and one that lost is dropped as a mistake.
- **Sharing:** players share strategies, so each one picks from the short lists of everyone in its world.

- [ ] On a profile → Summary → "Probes", I can see what each player is trying
- [ ] Over a few days some probes become "kept" and some "dropped"

**💬 Comments**
- 

## 5. Trading rules: 24/7, free month, the players' own rules, a fairer guard
**You said:** "24/7 365 days ... free days will last for a month ... the rules of entries, risk, exits, fast exits and
scalping must be decided by the participants and the bots ... the day end rule does not apply anymore ... the desk guard
must evaluate the candidate".
**Built:**
- **Hours:** no weekend pause and no night stop.
- **Day-end rule:** off.
- **Free trading:** until **31 Dec 2026**.
- **Their own rules (style genes):**
  - **What they cover:** risk, fast exit, trailing stop, take-profits, how far they chase an entry, and scalping first.
  - **How they're found:** every Monday each player tests 4 one-change variations of its rules on the last 14 days, and keeps a change only when it would have done clearly better.
  - **Devils:** they try random changes too.
- **Guard per player by tier:** a Rookie stops for the day at −6% and halves its risk 12% under its best. A Pro stops at −9% and halves at 18%, a Master at −12% and 24%, an Experienced trader at −15% and 30%. Only rookies have the correlation cap. The guard stays off while free trading lasts.

- [ ] Trades happen on Saturday and Sunday
- [ ] On a profile → Genes → "Style", I see each player's rules and its latest test
- [ ] Decide: are the guard limits by tier right? (write below)

**💬 Comments**
- 

## 6. Big wins, keeping the money, stars and XP
**You said:** "if they double or triple ... rewarded with stars, gene points and xp ... if they already pay the
accountant the loan, they can keep the money and be more aggressive".
**Built:**
- **Level badges:** once the loan is repaid, reaching 500, then 750, 1,000 and so on earns a badge, +1 DNA and stars. Nothing closes and the money stays.
- **Bolder risk:** the "Bold" style then risks 3%.
- **Sending profits:** you can still send a player's profits to the bank from its profile.
- **Great trades:** a trade that makes half the grant (125) or more gives +1 DNA, a star on the new "Great trades" medallion, and XP.
- **XP and levels:** they show on the profile and on the Players cards.

- [ ] Profiles show the experience level and the 8th medallion
- [ ] Evil Catalina, who repaid her loan: at 500 she gets a badge and keeps trading her money

**💬 Comments**
- 

## 7. Duels
**You said:** "nobody can win a duel without trading".
**Built:**
- **Nobody traded:** a week with no trade on either side is no contest, and nobody gets points.
- **Only one traded:** that player wins.

- [ ] This week's duels look fair

**💬 Comments**
- 

## 8. One place per player
**You said:** "In All players we should see only the participants with money from the accountant ... all the data from
each player should have only one place".
**Built:**
- **Players screen:** it lists only the players with a loan. A card opens the profile.
- **The profile:** it holds everything: stars, XP, thoughts, strategy, trades with Close buttons, Summary (the account line, day by day, its charts, probes), Money and books, Genes (style genes, the tree, how it grew), Twins (random twin, devil or angel, with Hire and Join their forces), Fire and Send profits. Buttons at the top jump to each part.
- **Old pages:** Twins, Evolution and Trades and charts left the menu. Their links open the profile.

- [ ] I find everything about a player on its profile
- [ ] Nothing I used is missing

**💬 Comments**
- 

## 9. Genes are theirs
**You said:** "I'd like the participants' genes to really trade too" and "I don't want to plan their genes".
**Built:**
- **Genes trade:** every player now trades with its genes.
- **No planning:** planning genes is gone. They choose by their results, and new ideas arrive as style mutations.

- [ ] Genes are shown as their own choices, and there are no "Plan it" buttons

**💬 Comments**
- 

## 10. The guild: all the same
**You said:** "they should all be the same and share their strategies".
**Built:**
- **Candidates:** from next Monday's generation, all candidates are traders (9 strategists; the best 4 are kept).
- **No more bot builders.**

- [ ] Next Monday the guild shows 9 trader candidates

**💬 Comments**
- 

> [!warning] Changed at 20:10: you asked not to fire Lucas. His firing is taken back at the next check (his loan and the $257.86 come back; the positions closed then stay closed). Every player may now trade stocks, gold and crypto. The guild has Pionex-style bots again plus a weekly scouting of the best online bots. The office is switched off until we design it together.

## 11. The players
**You said:** fire Lucas, keep the others, leave Nico's seat empty. (Corrected: Lucas stays.)
**Built:**
- **Lucas:** fired at the first check after the restart.
- **Empty seats:** Nico's and Lucas's seats stay empty, with no recruit. All the active players now trade crypto.
- **Gala and Omar:** they see every crypto now, including 1m/5m charts and probes, so Omar should finally trade.

- [ ] Lucas is in "Players who left the desk" and both stock seats are gone
- [ ] Omar makes trades

**💬 Comments**
- 

## 12. The office hub
**You said:** "a hub ... 2d pixelart and the players getting together in an office, then an interface shows their
thoughts and the day ahead ... like old zelda".
**Built:**
- **The office:** the Competition screen opens with it. Each player sits at a desk in its colours, and a monitor shows its day in green or red. The board shows today's results, and the accountant sits by the bank's vault.
- **Thoughts:** a bubble shows one player's thought at a time. Hover over a player to see theirs, and click to open their profile.
- **The day ahead:** free days left, who is closest to a badge, who needs trades, the duels and the bank.
- **The art:** drawn in code as original pixel art, with no downloaded pictures, so there are no licence questions.

- [ ] I like the office
- [ ] What I would add to it (write below)

**💬 Comments**
- 

---

## The guild's break room (late fix)
Open **Guild**. The candidates sit at lunch tables and by the coffee counter.
- [ ] Clicking someone shows their try-out, genes or engine, and why the scouting picked them
- [ ] **Hire** works: a check starts, and after it the player is on the Players screen and gone from the guild
- [ ] A hired scouted bot's place goes to the next bot from the scouting (a new name with a blue badge)
- [ ] The other candidates stay the same after a hire
- [ ] The Accountant's decisions show **Yes (chosen)** right after I answer (no more "Waiting for your decision")
- [ ] The office and the break room keep moving while the page refreshes

**💬 Comments**
- 

---

## Faster clicks and the accountant (2 Dec)
- [ ] **Send profits** is booked within a few seconds (Accountant screen, "Profits you sent")
- [ ] Today's report says "You sent me $… of profit"
- [ ] The Accountant no longer asks to hire a recruit for Lucas's seat
- [ ] The app feels quicker while a check is running

**💬 Comments**
- 

---

## Next sprint
Ideas for what comes next:
- [ ] 
- [ ] 

**💬 Comments**
- 
