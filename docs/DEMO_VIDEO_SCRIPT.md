# WarungPay — demo video script (under 3 minutes)

Record the **snapshot demo** (badge visible the whole time) or live mode with
your own key server-side. Never show an API key, seed phrase, or a real
merchant address you do not want public. State clearly: snapshot data, quote
only, no real transaction.

## 0:00–0:25 — Problem
**Screen:** WarungPay home, SNAPSHOT badge visible.
**Narration:** "A small shop prices in dollars, but the customer holds BONK or SOL. WarungPay turns the bill into a clear token quote using CoinGecko onchain price and liquidity data. This demo uses a labeled snapshot of real CoinGecko data captured on 12 December 2026."

## 0:25–0:55 — A normal quote
**Screen:** $4.50 bill, USDC selected, IDR rate filled.
**Narration:** "The merchant enters the bill. WarungPay shows exactly how much USDC covers it, including a half-percent safety buffer because USDC liquidity is deep. The receipt explains the price, the buffer, and the estimated impact in English and Indonesian."

## 0:55–1:25 — Pay with a memecoin
**Screen:** Switch to BONK.
**Narration:** "Same bill, paid in BONK. The amount is large, but the math is transparent: bill divided by the CoinGecko price, plus the buffer for BONK's liquidity tier."

## 1:25–1:55 — Liquidity warning
**Screen:** PYTH with a $20,000 bill; warning box visible.
**Narration:** "If the bill is large compared with a token's total DEX reserve, WarungPay warns the merchant before they accept, and estimates the price impact. Thin or churning tokens get bigger buffers and plain-language warnings."

## 1:55–2:25 — Solana Pay + receipt
**Screen:** SOL quote and receipt; merchant address field.
**Narration:** "With the merchant's own Solana address, WarungPay builds a Solana Pay URL with amount, token mint, and a random reference for matching the payment. No wallet connection, no signing, no custody — and no transaction happens in this demo."

## 2:25–2:45 — Close
**Screen:** Home with badge.
**Narration:** "WarungPay helps a warung accept the token the customer already holds, without guessing the price or the liquidity risk. Market data by CoinGecko."
