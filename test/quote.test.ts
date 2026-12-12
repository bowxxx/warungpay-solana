import assert from "node:assert/strict";
import test from "node:test";
import {
  base58Encode,
  bufferForReserve,
  buildQuote,
  isValidSolanaAddress,
  SUPPORTED_TOKENS,
} from "../public/quote.js";
import { createAppServer, parseTokenMarket } from "../src/server.ts";

const USDC = {
  mint: SUPPORTED_TOKENS[0].mint,
  symbol: "USDC",
  name: "USD Coin",
  decimals: 6,
  priceUsd: 1.0,
  totalReserveUsd: 297_000_000,
  volume24hUsd: 413_000_000,
  topPoolName: "USDC / SOL",
};
const BONK = {
  mint: SUPPORTED_TOKENS[3].mint,
  symbol: "BONK",
  name: "Bonk",
  decimals: 5,
  priceUsd: 0.000002,
  totalReserveUsd: 1_264_091,
  volume24hUsd: 244_104,
  topPoolName: "BONK / SOL",
};
const MERCHANT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"; // any valid address shape for URL tests

test("buffer tiers follow DEX reserve depth", () => {
  assert.deepEqual(bufferForReserve(5_000_000), { bufferPct: 0.5, tier: "deep" });
  assert.deepEqual(bufferForReserve(500_000), { bufferPct: 1, tier: "healthy" });
  assert.deepEqual(bufferForReserve(50_000), { bufferPct: 2.5, tier: "thin" });
  assert.deepEqual(bufferForReserve(5_000), { bufferPct: 5, tier: "very-thin" });
  assert.deepEqual(bufferForReserve(null), { bufferPct: 5, tier: "unknown" });
});

test("USDC quote adds the deep-market buffer", () => {
  const q = buildQuote({ billUsd: 10, token: USDC });
  assert.equal(q.ok, true);
  assert.equal(q.bufferPct, 0.5);
  assert.ok(Math.abs(q.tokenAmount - 10.05) < 1e-9);
  assert.equal(q.warnings.length, 0);
  assert.match(q.receipt, /10\.05 USDC/);
  assert.match(q.receipt, /Market data by CoinGecko/);
});

test("memecoin quote converts price correctly", () => {
  const q = buildQuote({ billUsd: 4.5, token: BONK, idrPerUsd: 16000 });
  assert.equal(q.ok, true);
  // 4.5 * 1.005 / 0.000002 = 2,261,250 BONK
  assert.ok(Math.abs(q.tokenAmount - 2_261_250) < 1);
  assert.equal(q.billIdr, 72_000);
  assert.match(q.receipt, /Rp72\.000/);
});

test("thin liquidity and churn produce plain-language warnings", () => {
  const thin = { ...BONK, totalReserveUsd: 5_324, volume24hUsd: 1_413_000 };
  const q = buildQuote({ billUsd: 20, token: thin });
  assert.equal(q.bufferPct, 5);
  assert.ok(q.warnings.some((w) => w.includes("very thin")));
  assert.ok(q.warnings.some((w) => w.includes("extreme churn")));
});

test("bill large relative to reserve is warned", () => {
  const q = buildQuote({ billUsd: 100_000, token: BONK });
  assert.ok(q.warnings.some((w) => w.includes("of all reported DEX reserve")));
  assert.ok(q.estimatedImpactPct > 5);
});

test("missing price or bad bill cannot quote", () => {
  assert.equal(buildQuote({ billUsd: 10, token: { ...USDC, priceUsd: null } }).ok, false);
  assert.equal(buildQuote({ billUsd: 0, token: USDC }).ok, false);
  assert.equal(buildQuote({ billUsd: -5, token: USDC }).ok, false);
});

test("Solana Pay URL carries amount, spl-token, reference, label", () => {
  const reference = base58Encode(new Uint8Array(32).fill(7));
  assert.equal(isValidSolanaAddress(reference), true);
  const q = buildQuote({
    billUsd: 10,
    token: USDC,
    recipient: MERCHANT,
    reference,
    merchantLabel: "Warung Bu Sari",
    itemLabel: "Nasi campur",
  });
  assert.ok(q.solanaPayUrl.startsWith(`solana:${MERCHANT}?`));
  const params = new URLSearchParams(q.solanaPayUrl.split("?")[1]);
  assert.equal(params.get("amount"), "10.05");
  assert.equal(params.get("spl-token"), USDC.mint);
  assert.equal(params.get("reference"), reference);
  assert.equal(params.get("label"), "Warung Bu Sari");
});

test("native SOL URL omits spl-token; invalid recipient yields no URL", () => {
  const sol = {
    mint: SUPPORTED_TOKENS[1].mint, symbol: "SOL", name: "Wrapped SOL", decimals: 9,
    priceUsd: 58, totalReserveUsd: 15_000_000_000, volume24hUsd: 1_900_000_000,
    topPoolName: "SOL / USDC", isNativeSol: true,
  };
  const q = buildQuote({ billUsd: 58, token: sol, recipient: MERCHANT });
  const params = new URLSearchParams(q.solanaPayUrl.split("?")[1]);
  assert.equal(params.get("spl-token"), null);
  assert.ok(Math.abs(Number(params.get("amount")) - 1.005) < 1e-9);

  const bad = buildQuote({ billUsd: 10, token: USDC, recipient: "not-an-address" });
  assert.equal(bad.solanaPayUrl, null);
  assert.ok(bad.warnings.some((w) => w.includes("not a valid Solana address")));
});

test("parseTokenMarket reads CoinGecko onchain payload", () => {
  const market = parseTokenMarket(USDC.mint, "USDC", false, {
    data: {
      attributes: {
        name: "USD Coin", symbol: "USDC", decimals: 6, price_usd: "0.999",
        total_reserve_in_usd: "297000000", volume_usd: { h24: "413000000" },
      },
    },
    included: [
      { type: "pool", attributes: { name: "small", reserve_in_usd: "10" } },
      { type: "pool", attributes: { name: "big", reserve_in_usd: "999" } },
    ],
  });
  assert.equal(market.priceUsd, 0.999);
  assert.equal(market.totalReserveUsd, 297_000_000);
  assert.equal(market.topPoolName, "big");
});

test("server smoke test: health, UI, snapshot fallback without key", async () => {
  const previous = process.env.COINGECKO_API_KEY;
  delete process.env.COINGECKO_API_KEY;
  const server = createAppServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const base = `http://127.0.0.1:${address.port}`;
    const health = await fetch(`${base}/api/health`).then((r) => r.json());
    assert.deepEqual(health, { ok: true, service: "warungpay-solana", mode: "snapshot" });
    const tokensRes = await fetch(`${base}/api/tokens`);
    assert.equal(tokensRes.status, 503);
    const html = await fetch(base).then((r) => r.text());
    assert.match(html, /WarungPay/);
    const quoteJs = await fetch(`${base}/quote.js`).then((r) => r.text());
    assert.match(quoteJs, /buildQuote/);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
    if (previous) process.env.COINGECKO_API_KEY = previous;
  }
});
