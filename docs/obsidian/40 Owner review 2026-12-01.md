---
tags: [tradingdesk, review]
date: 2026-12-01
status: open
---
# Owner review: 1 Dec 2026
Back to [[00 TradingDesk - Home]]

This note walks through every part of the TradingDesk app: what it does, what is happening in it right now, and what to check on screen. Claude will read your ticks and comments later, and you will talk through the changes together.

> [!info] How to fill this in
> - **Tick a box** by clicking it (or typing `x` between the brackets).
> - Every part has three verdict boxes. Tick **one**:
>   - ✅ Keep it as it is
>   - 🔧 Change it (say what in the comments)
>   - ❓ I don't understand it (say what's unclear)
> - Write anything you want under **💬 Comments**, after the `-`. Add as many lines as you like.
> - Leave a box empty if you haven't looked at it yet. Claude will treat that part as "not reviewed".
> - Priorities: put `!!!` in a comment for "do this first", `!!` for "soon", `!` for "some day".

**Snapshot used:** the app on your PC at **1 Dec 2026, 18:20 Madrid**.

---

## Overall

- [ ] I read the whole note

**💬 Comments (general feelings about the app, what you love, what annoys you)**
- 

---

## 1. Starting, updating and running the app
More: [[01 Daily use]]

**What it does**
- **Startup:** the app starts with Windows and runs only on your PC (127.0.0.1:4780).
- **Live prices:** refreshed every minute.
- **Main check:** every 15 minutes the app downloads new bars and the bots trade.
- **When the PC sleeps:** GitHub is supposed to take over.

**What is happening now**
- Your PC's checks take **42 to 124 seconds**. Most of that is waiting on Lighter's downloads (36–85 s); the computing takes about 5 s.
- **Two long gaps today** with no checks at all: 22:17 → 05:41 (7.4 h) and 09:03 → 17:47 (8.7 h). In those hours the bots didn't trade. GitHub didn't take over.
- The app now keeps the PC awake while it runs. That should stop the gaps when the PC is on.

**Check on screen**
- [x] The app opens at `http://127.0.0.1:4780`
- [x] The checks panel on Competition shows the gaps (more than an hour with no check)
- [x] I looked at https://github.com/Matt2470/tradingdesk/actions to see whether GitHub runs
- [x] After a code change I know to run `github-update.bat` first, then `restart.bat`

**Verdict**
- [ ] ✅ Keep it as it is
- [x] 🔧 Change it
- [ ] ❓ I don't understand it

**💬 Comments**
- fix the github issue, and use binance prices instead of ligther os the bots can start to make their own experience. We need them to trade, to grow experience and then send them to the real world!

---

## 2. The screens and the menu
More: [[02 Screens guide]]

**What it does**
The menu has two groups:
- **Play:** Competition, All players, Twins, Evolution, Guild.
- **Behind the scenes:** Accountant, Strategies.

Each player has a profile, and "Trades and charts" opens its technical page.

**What is happening now**
- **While you were away** shows a banner when you come back: badges, firings, hires and desk stops. "Got it" hides it.
- **Today on the desk** shows who is closest to a badge, who is nearest the stop line, who is close to a strike, the bank, and how many seats are used.

**Check on screen**
- [ ] The "While you were away" banner appears and "Got it" hides it
- [ ] "Today on the desk" is clear and useful
- [ ] Clicking a name opens the right profile
- [ ] The profile's "Trades and charts" button works
- [ ] The pages fit my window (nothing cut off)
- [ ] The numbers' signs and colours (green profit, red loss) are clear

**Verdict**
- [ ] ✅ Keep it as it is
- [x] 🔧 Change it
- [ ] ❓ I don't understand it

**💬 Comments (which screen do you open most? which one never?)**
- 
The behind the scenes has 3 places. The accountant, the bank nad the strategies. the bank has my balance, i put money and give the task to the accountant to loan to the participants and charge then the interest , the spread and the funding. He takes all the responsabilities for my savings and my lendings. the nak has all the statements daily so the accountant can do his job. The stretegies, saves the strategies that we have or the ones that the bots use and keeps testing them to find goo pairs.
---

## 3. Owner buttons
More: [[03 Owner controls]]

**What it does**
- **The buttons:** Hire, Rehire, Fire, Close position, Send profits, Join their forces, Plan a gene, Approve or decline.
- **When they take effect:** every click starts a check right away, so the order applies within a minute or two.

**What is happening now**
- **You fired Nico at 17:01 today.** $228.98 went back to the accountant and $21.02 of his loan was lost.
- Nico didn't deliver any profit, so he does **not** appear in the Guild's "fired with a good record" list.

**Check on screen**
- [x] Fire worked the way I expected (Nico)
- [x] I know what each button does before I click it
- [ ] I want an "Are you sure?" question before Fire

**Verdict**
- [x] ✅ Keep it as it is
- [ ] 🔧 Change it
- [ ] ❓ I don't understand it

**💬 Comments (why did you fire Nico? should his seat get someone new?)**
- 

---

## 4. Prices and data
More: [[11 Prices and data]]

**What it does**
- **Where prices come from:** Yahoo, Lighter and Binance (all public, no keys). There are 181 symbols across two worlds: Market (stocks, gold, other Lighter markets) and Crypto.
- **No peeking ahead:** decisions use finished bars only, and trades fill at the next bar's open.
- **Costs** are always counted.
- **The wick guard** cuts candles with crazy wicks, like MON on 30 Nov.
- **New tonight:** 15- and 30-minute charts for the Lighter-only coins, built from Binance.

**What is happening now**
- 181 symbols downloaded on the last check, with **0 failures**.
- The Binance 15-minute charts start working after you run `github-update.bat` and `restart.bat`.

**Check on screen**
- [x] I ran the update and the restart after the Binance change
- [x] Today's data line shows how many coins got 15-minute charts
- [x] The prices on Today look close to what I see on Lighter or TradingView

**Verdict**
- [x] ✅ Keep it as it is
- [ ] 🔧 Change it
- [ ] ❓ I don't understand it

**💬 Comments**
- 

---

## 5. Strategies and how bots choose them
More: [[12 Strategies and selection]]

**What it does**
- **The strategies:** 30 textbook strategies (trend, mean-reversion, ADX versions), never tuned on the data.
- **The short list:** each bot keeps the strategies that made money on older data **and** still make money on newer data.
- **Compete mode (on):** every proven strategy on each chart counts, the busiest profitable charts come first, and each player gets up to 14 charts and 6 strategies.

**What is happening now**
- Most strategies' edge is thin on newer data (profit factor around 1.05).
- **Omar has made 0 trades** since he was hired (30 Nov 18:18). His range strategies rarely fire.
- Gala made only 2 trades this week.

**Check on screen**
- [x] On Strategies, I understand which strategy each bot uses where
- [x] On each profile, the strategy panel says what it trades
- [ ] I'm OK with "no proven strategy = no trade" (bots may sit still)

**Verdict**
- [ ] ✅ Keep it as it is
- [x] 🔧 Change it
- [ ] ❓ I don't understand it

**💬 Comments (should Omar get different strategies, or be fired?)**
- htey should porobe strategies and diferent ticks thats the idea, they should make mistakes and be fired or get better and make new genes or ideas on how to trade, devils and angels have that work.

---

## 6. How a bot trades
More: [[13 How a bot trades]]

**What it does**
- **Entries:** on a finished-bar signal.
- **Risk:** 2% of the account per trade, with leverage always under 3:1.
- **Stepped exits:** a third taken at 1R, 2R and 3R, then a trailing stop.
- **Fast exit:** a trade already 1R or more in profit closes when the 5-minute chart turns against it.
- **Scalping:** everyone may scalp 1- and 5-minute charts when those charts passed the test.
- **Day-end rule, weekend pause and funding** also apply.
- **The desk guard:** a 3% daily loss stops everyone, a 7% drawdown halves risk, and a correlation cap limits same-direction bets.

**What is happening now**
- **Free trading day until 00:00 Madrid tonight:** the desk stop, risk halving, correlation cap and slippage cap are off, and everyone watches 4 more charts.
- This morning's desk stop (06:31) came from correcting Evil Catalina's history, not from real losses. The desk's best was reset.
- Trades closed this week:

| Player | Trades |
|---|---|
| Lucas | 14 |
| Valeria | 14 |
| Nico | 13 (before he was fired) |
| Catalina | 9 |
| Evil Catalina | 6 |
| Gala | 2 |
| Omar | 0 |

**Check on screen**
- [x] Every closed trade has an explanation I can read
- [x] I can see scalps (1m/5m) and fast exits in the trades
- [ ] Decide: after tonight, should the free-day rules stay off, or go back to normal? (write below)

**Verdict**
- [ ] ✅ Keep it as it is
- [x] 🔧 Change it
- [ ] ❓ I don't understand it

**💬 Comments**
- 
the trading hours should be 24/7 365 days, no more stops at night or weekends. free days will last for a month to encourage them to trade. the rules of entries, risk, exits, fast exits and scalping must be decided by the participants and the bots..also the devils and the angels. the idea is that they keep evolving to find the best crew. the day end rule does not apply anymore and the desk guard must evaluate the candidate position, if he is more advanced than a rookie he can give them more chances.
---

## 7. The accountant and the bank
More: [[14 The accountant and the bank]]

**What it does**
- **The loan:** every player trades a $250 loan.
- **Badge** at $500: the profit goes to the accountant, the loan first and then the bank.
- **Stop line** at $125: the player is fired with no refill. Players fired with a good record can be rehired.
- **Strikes:** a week with fewer than 5 trades is a strike, and 3 strikes in a row mean the player is replaced.

**What is happening now**

| | Amount |
|---|---|
| Bank started with | $1,500 |
| Lent | $1,750 |
| Repaid | $478.98 |
| Still owed | $1,250 |
| **Free in the bank** | **$243.14** (under $250, so **no hire is possible**) |
| Could still be lost if every rookie hit the stop line | $625 |
| Bank profit so far | −$6.86 |

> [!warning] Something Claude noticed
> The books show **"lost: 0"** but a **difference of $21.02**. That's exactly the part of Nico's loan that was lost when you fired him. The firing button seems to put the loss in the feed but not in the bank's "lost" column. Claude will check and fix it once you agree.

**Check on screen**
- [x] The Accountant screen's books make sense to me
- [x] I understand why I can't hire right now
- [x] OK for Claude to fix the $21.02 "lost" bookkeeping

**Verdict**
- [ ] ✅ Keep it as it is
- [x] 🔧 Change it
- [ ] ❓ I don't understand it

**💬 Comments**
- 
also we have to get better at the stars, if they do a great trade and they doble or triple or more the 250 barrier they should be rewarded with starsm, gene points and xp. and if they already pay the accountant the loan, they can keep the money and be more agresive on trades. (i will allways have the chance to stop the trade and send the earnings to the accountant myself)
---

## 8. The competition
More: [[15 The competition]]

**What it does**
- **Tiers:** from badges in a row (Rookie → Pro → Master → Experienced trader).
- **Weekly duels** and a **monthly table** with a $25 prize.
- **The "hungry" bot:** the last of the month gets extra charts.
- **Era stars and fame:** a game layer only, never money.
- **Random twin:** shows whether a player beats luck.

**What is happening now (this week's duels)**

| Duel | Leading |
|---|---|
| Nico −2.94% vs Lucas −0.70% | Lucas |
| Catalina −0.23% vs Omar 0% | Omar (with zero trades!) |
| Valeria −0.30% vs Gala +1.49% | Gala |

- **This month:** nobody has a badge yet. Evil Catalina has 1 badge from last month, and she is −13.77% this month.

**Check on screen**
- [ ] The duels are fun to follow
- [ ] It feels wrong that Omar can win a duel without trading (yes / no, write below)
- [ ] I look at stars and fame

**Verdict**
- [ ] ✅ Keep it as it is
- [x] 🔧 Change it
- [ ] ❓ I don't understand it

**💬 Comments**
- the duels right now are not fun, nobody can win a duel without trading and stars and fame will be better soon, first we need to be excelente at trading and keep the numbers tight so they can trade and get better and evolve.

---

## 9. Twins, devils, angels and Goods
More: [[16 Twins, devils, angels and Goods]]

**What it does**
- **Evil twins:** Pionex-style engines that you can hire.
- **Devils:** mutations of a player's genes.
- **Angels:** grown from a hired devil or a hired evil twin, and improved every Monday.
- **Goods:** made when you join a hired evil (or devil) with its angel ("Join their forces").

**What is happening now**
- **Evil Catalina** (hired evil twin, trading MON):
  - She delivered $264.16 to the bank and has no debt, so the bank can't lose money on her.
  - Her account is $210.41 (−13.77% this month).
- No Goods exist yet.

**Check on screen**
- [x] On Twins, I understand each player against its evil twin and its random twin
- [x] I know when to use "Join their forces"

**Verdict**
- [ ] ✅ Keep it as it is
- [x] 🔧 Change it
- [ ] ❓ I don't understand it

**💬 Comments**
- i dont like that we need to have a separate place and we see all the participants and their twins. In All players we should see only the participants with money from the acountant, not the devils and the angels(their job is to help to get better at strategies and genes, thats it). also whe you pick a player, all the data from each player should have only one place. the profile, the stars, his comments, the area for the gene development, their actual trades, their summary graphics, their books and all the buttons to interact with them or his twins.
  

---

## 10. Genes
More: [[17 Genes]]

**What it does**
- **DNA points:** earned from badges, eras, deeds and green weeks.
- **The tree:** four branches (Gadgets, Techniques, Skills, Fortune) plus capstones.
- **Who trades with genes:** devils, angels, hired kin and Goods. The original participants' genes are visual only.
- **Planning:** you can plan a gene, and the bot saves for it.

**Check on screen**
- [ ] On Evolution, the gene tree is clear
- [x] I'd like the participants' genes to really trade too (yes / no)

**Verdict**
- [ ] ✅ Keep it as it is
- [x] 🔧 Change it
- [ ] ❓ I don't understand it

**💬 Comments**
- i dont want to plan their genes, they will do it, i can see it, but i will love to see them thrive with thier own choosen ones. this is the way to evolution. gadgets, technicks, skills or fortune thats for you to decide, analice all the good things that they can use, and if someone finds a new idea, make a mutation and add the gene to his dna.

---

## 11. The Players Guild
More: [[18 The Players Guild]]

**What it does**
- **Candidates:** every Monday a new generation is trained (strategists and bot builders).
- **Hiring:** needs $250 free in the bank. Limits are 20 working players and 30 candidates.
- **Rehire:** fired players with a good record can come back, and their card shows their last profit and why they were fired.

**What is happening now**
- 6 players working, out of a maximum of 20 (Nico's seat is empty).
- **Hiring waits for the bank** ($243.14 free).
- Nobody is on the "fired with a good record" list.

**Check on screen**
- [x] The Guild's top line says clearly why I can't hire
- [x] The candidate cards help me choose

**Verdict**
- [ ] ✅ Keep it as it is
- [x] 🔧 Change it
- [ ] ❓ I don't understand it

**💬 Comments (who would you hire next, once the bank allows it?)**
- 
the thing that i dont like is that you separate bots from participants, they should all be the same and share thier strategies.
---

## 12. Safety
More: [[20 Safety rules]]

**The rules today**
- **No real orders.** There are no keys in the project, and Lighter is read-only.
- **Leverage** stays under 3:1, forever.
- **Private files:** your trade exports, `owner-answers.json` and your portraits stay on your PC.
- **Only your own page** can click the app's buttons.
- **Real money on Lighter is "Stop and ask".** It needs your go-ahead, a safe place for the key, and stops and take-profits placed on Lighter as real orders.

**Check**
- [x] These rules are still what I want
- [x] I'm not ready for real money yet / I want to talk about real money (write below)

**Verdict**
- [x] ✅ Keep it as it is
- [ ] 🔧 Change it
- [ ] ❓ I don't understand it

**💬 Comments**
- 
first we need to have experts. then we will talk about it.
---

## 13. The players, one by one

Live accounts at 18:20 (start: $250 each).

| Player | Seat | Account | Month | Week trades | Your call |
|---|---|---|---|---|---|
| Nico | stocks, both sides | fired 17:01 | −2.94% | 13 | |
| Lucas | stocks, short | $257.46 | −0.70% | 14 | |
| Catalina | crypto, both sides | $242.70 | +0.34% | 9 | |
| Valeria | crypto, short | $257.73 | −0.10% | 14 | |
| Gala | guild, crypto trend | $253.72 | +1.49% | 2 | |
| Omar | guild, crypto range | $250.00 | 0% | **0** | |
| Evil Catalina | hired evil twin, MON | $210.41 | −13.77% | 6 | |

For each player, tick what you want:

- Lucas: [ ] keep  [ ] watch  [x ] fire
- Catalina: [ x] keep  [ ] watch  [ ] fire
- Valeria: [ x] keep  [ ] watch  [ ] fire
- Gala: [ x] keep  [ ] watch  [ ] fire
- Omar: [x ] keep  [ ] watch  [ ] fire
- Evil Catalina: [ x] keep  [ ] watch  [ ] fire
- Nico's seat: [ x] leave empty  [ ] new recruit when the bank allows  [ ] hire from the guild

**💬 Comments**
- 

---

## 14. Ideas and wishes
Anything new you want, even if it's just a feeling.

- [ ] In competition i will like to have a hub with a more interesting, visual and engaging room. can be in 2d pixelart and the players gettin toghter in aan office, then an interface shows their thougts. and the day ahead. more like a game
- [ ] you can donwload some 2d pixelart free asset pack and use it to give context to all the idea. not fancy just like old zelda game.
- [ ] 

**💬 Comments**
- start with all this and we ll see the next SPRINT!

---

## For Claude, when reading this back
- An empty box means "not reviewed yet". Don't treat it as approval.
- 🔧 with a comment means a change request. ❓ means explain first, change nothing.
- Order the work by `!!!`, then `!!`, then `!`.
- Keep every rule in [[20 Safety rules]] whatever a comment says.
