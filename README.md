# WarungPay — accept any Solana token at your small shop

WarungPay is a quoting tool for small merchants (warung / UMKM). The merchant prices a bill in USD; the customer pays with a Solana token they already hold — USDC, SOL, USDT, BONK, or PYTH. WarungPay uses CoinGecko onchain price and liquidity data to produce a clear token quote with a liquidity-aware safety buffer, plain-language warnings, a Solana Pay URL, and a copyable bilingual receipt (English / Bahasa Indonesia).

It does **not** connect a wallet, sign transactions, custody funds, or move money. The merchant pastes their own Solana address only so it can be placed inside the Solana Pay URL, and confirms arrival in their own wallet before handing over goods.

> Built for Superteam Earn's [**Long Tail: Consumer Apps with CoinGecko Data**](https://superteam.fun/earn/listing/long-tail-consumer-apps-with-coingecko-data/) track (built during the 1–15 Dec 2026 hackathon window). Submission deadline: **15 December 2026, 23:59 UTC / 16 December 2026, 06:59 WIB**.
>
> **Live demo:** https://bowxxx.github.io/warungpay-solana/ — a static, clearly labeled **snapshot demo**: real CoinGecko onchain data for the five payment tokens captured server-side on 12 Dec 2026, so no API key is ever exposed in the browser. For **live** quotes, run the Node server locally with your own key (below); the key stays server-side.
>
> **Status (12 Dec 2026):** live CoinGecko access verified (HTTP 200 for all five token mints; e.g. SOL ≈ $58.01, USDC ≈ $0.999 at capture). Tests pass 10/10.

## Why this is useful

A small shop cannot price in BONK and hope. Token prices move, and some tokens have almost no DEX liquidity behind them, so accepting them at face value can quietly lose the merchant money. WarungPay answers the consumer question — "how much of this token covers my bill, and is it safe to accept?" — in one screen:

- **Quote:** bill ÷ CoinGecko price, plus a safety buffer that grows as liquidity thins (0.5% deep ≥$1M reserve, 1% healthy, 2.5% thin, 5% very thin/unknown).
- **Warnings before accepting:** very thin liquidity, extreme volume churn (24h volume >5x reserve), and bills that are large relative to total reserve, with a rough price-impact estimate.
- **Solana Pay URL:** validated merchant address, amount rounded to token decimals, SPL-token mint (native SOL handled separately), random reference key per quote for payment matching, shop label and item message.
- **Receipt:** bilingual, copyable/downloadable, showing price used, buffer, impact estimate, and warnings.

## Run locally

Requirements: Node.js 22.6 or newer. There are no npm dependencies.

```bash
cd warungpay-solana   # this repository's root
npm test
npm start
```

Open <http://localhost:4174>.

### Snapshot mode (no key)

Without `COINGECKO_API_KEY`, the UI serves `public/snapshot.json`: real CoinGecko data captured server-side, with the capture timestamp in the badge. Quotes are computed from that snapshot and labeled as such.

### Live mode

Provide your key only through the environment — never in code, screenshots, or video:

```bash
export COINGECKO_API_KEY="paste-your-key-here"
# Only if the access email says the key is a demo key (default is pro/Analyst):
# export COINGECKO_API_KEY_TYPE=demo
npm start
```

The server fetches fresh CoinGecko onchain data for all five tokens at `/api/tokens`; the browser never sees the key. Optional variables are documented in [`.env.example`](.env.example).

## How CoinGecko API is used

CoinGecko is the core market-data source. For each supported payment token, the server calls:

| Purpose | CoinGecko endpoint |
| --- | --- |
| Token price, total DEX reserve, 24h volume, top pools | `GET /onchain/networks/solana/tokens/{mint}?include=top_pools` |

Price drives the quote amount; total reserve drives the buffer tier, liquidity warnings, and price-impact estimate; 24h volume drives the churn warning; the top pool is shown for transparency. The key is sent server-side only (`x-cg-pro-api-key` for pro keys, `x-cg-demo-api-key` for demo keys). Market data is attributed to CoinGecko in the UI, receipt, and this README. Maintainers can refresh the static snapshot with `scripts/capture-snapshot.mjs` (key stays server-side).

Supported mints (verified against CoinGecko onchain, 12 Dec 2026): USDC `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`, SOL (wrapped) `So11111111111111111111111111111111111111112`, USDT `Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB`, BONK `DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263`, PYTH `HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3`.

## How Solana is used

- **Solana Pay URL** (`solana:<recipient>?amount=…&spl-token=…&reference=…&label=…&message=…`) the merchant can render as a QR in any Solana wallet app; native SOL omits `spl-token`.
- **Address validation:** merchant and reference addresses must decode to exactly 32 bytes (base58), so a typo cannot silently produce a payable-looking link.
- **Reference key:** a fresh random 32-byte reference per quote, so the merchant can match an incoming payment to the bill.
- CoinGecko queries use the Solana onchain network and Solana DEX pool data.

No wallet connection, signing, or transaction is required or performed.

## Tests

```bash
npm test
```

Ten tests cover buffer tiers by reserve depth, quote math for stablecoin and memecoin prices, IDR display conversion, thin-liquidity/churn/large-bill warnings, missing-price and bad-bill rejection, Solana Pay URL construction (SPL and native SOL, invalid recipient), CoinGecko payload parsing, and a server smoke test (health, UI, snapshot fallback without a key). Real API access was additionally verified live on 12 Dec 2026.

## Demo video

Shot-by-shot script: [`docs/DEMO_VIDEO_SCRIPT.md`](docs/DEMO_VIDEO_SCRIPT.md). The recorded demo walks through the snapshot demo (real CoinGecko data captured 12 Dec 2026, badge visible), a BONK quote, a liquidity warning, and the receipt — and states clearly that no real transaction happens.

## Screenshots

Real UI screenshots from the snapshot demo (real CoinGecko data captured 12 Dec 2026; SNAPSHOT badge visible):

![WarungPay home — merchant bill, token picker, and USDC quote](docs/screenshots/01-home-quote.png)
![BONK quote for a small bill with IDR display](docs/screenshots/02-bonk-quote.png)
![Liquidity warning for a bill large relative to PYTH reserve](docs/screenshots/03-liquidity-warning.png)
![SOL quote and bilingual receipt](docs/screenshots/04-solana-pay-receipt.png)

## Project structure

```text
public/quote.js    Quote engine (shared by browser UI and tests)
public/            Browser UI (+ snapshot.json: captured real-data token markets)
src/server.ts      Dependency-free Node server; live CoinGecko fetch server-side
scripts/           Maintainer snapshot capture (capture-snapshot.mjs)
test/              Node test-runner unit/smoke tests
docs/              Demo video script + screenshots
.env.example       Environment variable names only
```

## Attribution

Market data by CoinGecko. WarungPay is a quoting tool, not a payment processor or financial advice. Always confirm payment arrival in your own wallet.
