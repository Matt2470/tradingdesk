---
tags: [tradingdesk, safety]
---
# Safety rules
Back to [[00 TradingDesk - Home]]

> [!danger] Never
> - **No real orders.** No exchange keys, wallet keys or broker passwords in the project. Lighter is read-only;
>   `lighter.live: true` makes the app refuse to start.
> - **Leverage stays under 3:1.** The ceiling can never be raised.
> - **Your trade exports (`data/imports`, `data/feedback.json`) are private**: never published or copied.
> - `scout-to-alert/` (it has a `.env`) is never published. The `.gitignore` is an allow-list.
> - The server listens on 127.0.0.1 only.
> - Owner pictures in `web/portraits/` and `data/owner-answers.json` stay on the PC.
> - Nothing under `data/` is deleted or rewritten by hand.

## Before real money (decided, not built)
Live trading on Lighter (500 USDC, stocks and gold) is "Stop and ask": it needs your go-ahead, a way to keep the key out
of the project folder (Windows storage or GitHub secrets, never pasted in chat), and stops and take-profits sitting on
Lighter as real orders. The wick guard (1 Dec 2026) is a first step against bad prints and liquidation cascades.

## No promises
Screens never say a strategy "works" or will make money; they say what happened in the test and how thin the evidence is.
