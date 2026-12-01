---
tags: [tradingdesk, controls]
---
# Owner controls
Back to [[00 TradingDesk - Home]]

Every button saves your order in `data/owner-answers.json` (on this PC only, never published) and **starts a check
right away** (about a minute or two). The trading check applies it. Most orders can be cancelled before that check.

| Button | Where | Key saved | What happens |
|---|---|---|---|
| Hire (evil twin) | Profile (Twins part) | `hire-evil-<seat>-<recruit>` | The evil twin becomes a player with its own 250 loan, keeping the account it built. The seat gets a new evil twin. |
| Hire (devil) | Profile (Twins part) | `hire-devil-<seat>-<recruit>-<gen>` | The devil becomes a player; the seat gets an angel with its genes. |
| Hire (angel) | Profile (Twins part) | `hire-angel-...` | The angel becomes a player; the seat gets a new devil. |
| Hire (guild) | Guild | `hire-guild-<id>` | A candidate joins as a participant with its own loan (needs 250 in the bank). |
| Rehire | Guild | `rehire-<seat>-<recruit>` | A fired player that delivered profit comes back with its name, genes and DNA on a new loan. |
| Fire | Profile | `fire-<seat>-<recruit>` | Closes its positions, settles the loan, money back to the accountant; a seat gets a recruit, a guild player leaves. Hired devils from it stay. |
| Close position | Profile | `close-<bot>-<recruit>-<chart>` | Closes that one position at the latest price (reason "owner-close"). |
| Send profits | Profile | `payout-<bot>-<recruit>` | Everything above 250 (from cash) goes to the accountant: the loan first, then the bank. Once the loan is repaid the players keep their profits, so this is how the bank takes them. |
| Join their forces | Profile (Twins part) | `fuse-<id>` | A hired evil (or hired devil) and its own angel become one **Good**: the angel's engine/genes on the evil's account. |
| ~~Plan a gene~~ | removed 1 Dec 2026 | — | The players choose their own genes and style (your review: "I don't want to plan their genes"). |
| Approve / decline | Accountant | approvals | Hiring recruits and the real-money request (recorded only; real orders stay off). |

See [[16 Twins, devils, angels and Goods]], [[18 The Players Guild]], [[17 Genes]].
