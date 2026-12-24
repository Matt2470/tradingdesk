---
tags: [tradingdesk, guild]
---
# The Players Guild
Back to [[00 TradingDesk - Home]]

Every Monday a new **generation** of candidates is trained from the theories the desk is testing. Since 1 Dec 2026 they
are all traders ("they should all be the same and share their strategies"):
- **9 strategists**: genes for side, strategy family, ADX filter, chart speed and world; try-out = the playbook those genes
  pick, scored on the newer data.

It keeps the best 4, breeds mutants of the best two and adds a newcomer. (Bot builders with Pionex-style engines are gone.) Seeded by the generation
so the PC and GitHub agree.

## Hiring
"Hire" needs 250 available in the bank. A hire joins as a **participant**: its own seat, loan, random twin, devil/angel,
genes and duels. A builder trades the strategies that match its engine (trailing → trend both ways; neutral grid → range
both ways; reverse grid / martingale → range short).

## Fired with a good record → Rehire (1 Dec 2026)
Fired players that delivered profit to the bank at least once (a badge or "Send profits") are listed with their **last
profit**, what they delivered, their badges and **why they were fired**. "Rehire" brings them back with their name,
genes and DNA on a new 250 loan.

## Limits
At most 20 working players and 30 candidates on the guild list (see [[30 Audit 2026-12-01]]).

## The break room and the scouting bench (2026-12-01 night)
- A hired candidate leaves the guild straight away; the check breeds a refill that keeps everyone else and fills the empty place.
- The scouting file is a bench: the guild shows its first 4 bots that are not hired yet. When one is hired, the next one comes in.
- A daily research task (6:38 Madrid) adds trending online bots when fewer than 6 are waiting.
- The Guild screen opens with the break room (`web/cozy/guild.html`, on the PC only): click a candidate to see the stats and hire.

## Children, inventors and the family tree (24 December 2026)
- Traders with 20 or more real trades and a profit are the **parents** of two children in every new generation. A child takes each characteristic and style gene from one parent or the other; half of them also carry one invented gene.
- One candidate is an **inventor**: two invented genes, a new line.
- The **family tree** on the Guild screen shows the real results of each step of the line. We are evolving when each step does better than the one before.
Source: `src/bot/guild.ts`, `src/bot/memory.ts`.
