---
tags: [tradingdesk, data]
---
# Prices and data
Back to [[00 TradingDesk - Home]]

## Two worlds
- **Market**: stocks, gold, and context benchmarks (SPY, QQQ, SMH). Nico and Lucas also trade every other liquid
  Lighter market that is not crypto (`config/lighter-other.json`).
- **Crypto**: the universe coins, plus for Catalina every liquid Lighter coin in `config/lighter-crypto.json`.

## Timeframes
| Chart | Source | History |
|---|---|---|
| 1m, 5m crypto | **Binance** (since 1 Dec 2026), Lighter if Binance does not list the coin | 3 / 20 days |
| 1m, 5m stocks and gold | Lighter (scalping, bots only) | 3 / 20 days |
| 15m, 30m, 1h, 4h crypto | **Binance** (30m built from 15m, 4h from 1h), when Binance lists the coin | 60 / 365 days |
| 15m, 30m | Yahoo, or Lighter for symbols liquid there | 60 days |
| 1h | Yahoo (730 days) or Lighter (365 days) | |
| 15m, 30m for Lighter-only coins | Binance public data (no key), when Binance lists the coin (1 Dec 2026) | 60 days |
| 4h | built from 1h | |
| 1d | Yahoo 5 years (Binance fallback), Lighter days joined after | |

Stocks and gold that are **liquid on Lighter** (open interest ≥ 25,000 USD, a recent trade, price within 2% of mark)
trade around the clock on Lighter candles. The others trade only in US market hours.

## Rules that protect the data
- **No lookahead**: a decision uses only finished bars; it fills at the next bar's open.
- **Unfinished bars are never signals** (`splitComplete`).
- **Costs always on**: 3 to 40 bps per side by Lighter open interest for the competition.
- **The wick guard** (1 Dec 2026): a candle whose high or low reaches more than 25% beyond its open/close body is cut back
  to the body. Reason: on 30 Nov 19:00 MON printed 0.0088 → 0.0045 → 0.0087 in one hour and gave Evil Catalina a fake
  badge. On a year of data it hit only that MON candle on the Lighter coins, plus real crash candles such as 10 Oct 2025.
- Lighter allows 60 public calls a minute: the app spaces them (one per 1.3 s) and spreads first downloads. That was the slow part of every check, so since the review crypto comes from Binance (no key, a much larger limit), and with no player on stocks their Lighter candles refresh once an hour.
- Yahoo: about 17 live-price calls a minute at most; on a "429" it pauses 5 minutes.

Files: `data/cache/bars/SYMBOL[.lighter].tf.json`. See [[10 Architecture]].
