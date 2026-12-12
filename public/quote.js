/**
 * WarungPay quote engine.
 *
 * A small merchant (warung / UMKM) prices a bill in USD. The customer pays
 * with a Solana token they already hold. CoinGecko onchain data (price, DEX
 * reserve, 24h volume) drives the quote: token amount, a liquidity-aware
 * safety buffer, a rough price-impact estimate, and plain-language warnings.
 *
 * No transaction is created or signed here. The output is a quote, a
 * Solana Pay URL the merchant can show as a QR in their own wallet app, and
 * a copyable receipt. The merchant's own address is entered by the merchant;
 * WarungPay never custodies funds.
 */




const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

/** Decode a base58 string and require the 32-byte length of a Solana public key. */
export function isValidSolanaAddress(address) {
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)) return false;
  let leadingZeroes = 0;
  while (leadingZeroes < address.length && address[leadingZeroes] === "1") leadingZeroes += 1;
  const bytes = [];
  for (const char of address) {
    let carry = BASE58_ALPHABET.indexOf(char);
    if (carry < 0) return false;
    for (let i = 0; i < bytes.length; i += 1) {
      carry += bytes[i] * 58;
      bytes[i] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  return leadingZeroes + bytes.length === 32;
}

/** Base58-encode bytes (used for Solana Pay reference keys). */
export function base58Encode(bytes) {
  let leadingZeroes = 0;
  while (leadingZeroes < bytes.length && bytes[leadingZeroes] === 0) leadingZeroes += 1;
  const digits = [];
  for (let i = leadingZeroes; i < bytes.length; i += 1) {
    let carry = bytes[i];
    for (let j = 0; j < digits.length; j += 1) {
      carry += digits[j] * 256;
      digits[j] = carry % 58;
      carry = Math.floor(carry / 58);
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = Math.floor(carry / 58);
    }
  }
  return "1".repeat(leadingZeroes) + digits.reverse().map((d) => BASE58_ALPHABET[d]).join("");
}

/** Safety buffer by DEX reserve depth: thinner market, bigger cushion. */
export function bufferForReserve(reserveUsd) {
  if (reserveUsd === null) return { bufferPct: 5, tier: "unknown" };
  if (reserveUsd >= 1_000_000) return { bufferPct: 0.5, tier: "deep" };
  if (reserveUsd >= 100_000) return { bufferPct: 1, tier: "healthy" };
  if (reserveUsd >= 10_000) return { bufferPct: 2.5, tier: "thin" };
  return { bufferPct: 5, tier: "very-thin" };
}

export function formatTokenAmount(amount, symbol) {
  const abs = Math.abs(amount);
  const digits = abs >= 1000 ? 2 : abs >= 1 ? 4 : abs >= 0.01 ? 6 : 8;
  return `${amount.toLocaleString("en-US", { maximumFractionDigits: digits })} ${symbol}`;
}

function buildSolanaPayUrl(input, tokenAmount) {
  const recipient = input.recipient?.trim();
  if (!recipient || !isValidSolanaAddress(recipient)) return null;
  const params = new URLSearchParams();
  // Solana Pay amounts are decimal UI amounts. Round to the token's decimals
  // (max 9) so wallets accept the value.
  const decimals = Math.min(input.token.decimals ?? 6, 9);
  params.set("amount", tokenAmount.toFixed(decimals).replace(/\.?0+$/, ""));
  if (!input.token.isNativeSol) params.set("spl-token", input.token.mint);
  if (input.reference && isValidSolanaAddress(input.reference)) {
    params.set("reference", input.reference);
  }
  params.set("label", input.merchantLabel?.trim() || "WarungPay merchant");
  params.set(
    "message",
    input.itemLabel?.trim() || `Payment of $${input.billUsd.toFixed(2)} via WarungPay`,
  );
  return `solana:${recipient}?${params.toString()}`;
}

export function buildQuote(input) {
  const { token } = input;
  const warnings = [];
  const { bufferPct, tier } = bufferForReserve(token.totalReserveUsd);
  const billIdr =
    input.idrPerUsd && input.idrPerUsd > 0 ? input.billUsd * input.idrPerUsd : null;

  const base = {
    ok: false,
    error: null,
    billUsd: input.billUsd,
    billIdr,
    symbol: token.symbol,
    mint: token.mint,
    priceUsd: token.priceUsd,
    tokenAmount: null,
    tokenAmountDisplay: "—",
    bufferPct,
    bufferUsd: null,
    totalUsd: null,
    estimatedImpactPct: null,
    liquidityTier: tier,
    warnings,
    solanaPayUrl: null,
    receipt: "",
  };

  if (!Number.isFinite(input.billUsd) || input.billUsd <= 0) {
    return { ...base, error: "Enter a bill amount above $0." };
  }
  if (token.priceUsd === null || token.priceUsd <= 0) {
    return {
      ...base,
      error: `CoinGecko did not return a price for ${token.symbol}; no quote can be made. Pick another token.`,
    };
  }

  const bufferUsd = (input.billUsd * bufferPct) / 100;
  const totalUsd = input.billUsd + bufferUsd;
  const tokenAmount = totalUsd / token.priceUsd;

  // Rough constant-product impact estimate against half the reported reserve
  // (one side of the pools). Labeled as an estimate everywhere it is shown.
  let estimatedImpactPct = null;
  if (token.totalReserveUsd !== null && token.totalReserveUsd > 0) {
    const halfReserve = token.totalReserveUsd / 2;
    estimatedImpactPct = (input.billUsd / (halfReserve + input.billUsd)) * 100;
    const shareOfReserve = (input.billUsd / token.totalReserveUsd) * 100;
    if (shareOfReserve > 5) {
      warnings.push(
        `This bill is ${shareOfReserve.toFixed(1)}% of all reported DEX reserve for ${token.symbol}. ` +
          "Selling it later could move the price a lot. Prefer a deeper token (USDC/SOL) for bills this size.",
      );
    } else if (shareOfReserve > 1) {
      warnings.push(
        `This bill is ${shareOfReserve.toFixed(2)}% of reported DEX reserve for ${token.symbol}; expect noticeable slippage when converting.`,
      );
    }
  } else {
    warnings.push(
      `CoinGecko did not return DEX reserve for ${token.symbol}, so liquidity cannot be checked. The maximum 5% buffer is applied.`,
    );
  }

  if (tier === "very-thin") {
    warnings.push(
      `${token.symbol} liquidity is very thin (under $10k reserve). WarungPay does not recommend accepting it for payment.`,
    );
  } else if (tier === "thin") {
    warnings.push(
      `${token.symbol} liquidity is thin (under $100k reserve); the buffer is raised to ${bufferPct}%.`,
    );
  }
  if (token.volume24hUsd !== null && token.totalReserveUsd) {
    const turnover = token.volume24hUsd / token.totalReserveUsd;
    if (turnover > 5) {
      warnings.push(
        `24h volume is ${turnover.toFixed(1)}x reserve for ${token.symbol} — extreme churn. The quoted price may not hold.`,
      );
    }
  }

  const solanaPayUrl = buildSolanaPayUrl(input, tokenAmount);
  if (input.recipient && !solanaPayUrl) {
    warnings.push("Merchant address is not a valid Solana address, so no Solana Pay URL was generated.");
  }

  const receiptLines = [
    `WarungPay receipt / Struk WarungPay`,
    input.merchantLabel?.trim() ? `Merchant: ${input.merchantLabel.trim()}` : null,
    input.itemLabel?.trim() ? `Item: ${input.itemLabel.trim()}` : null,
    `Bill / Tagihan: $${input.billUsd.toFixed(2)}${billIdr ? ` (≈ Rp${Math.round(billIdr).toLocaleString("id-ID")} at merchant rate)` : ""}`,
    `Pay with / Bayar pakai: ${formatTokenAmount(tokenAmount, token.symbol)}`,
    `Price used / Harga: $${token.priceUsd} per ${token.symbol} (CoinGecko onchain)`,
    `Safety buffer / Buffer aman: ${bufferPct}% ($${bufferUsd.toFixed(2)}) — covers price movement between quote and payment`,
    estimatedImpactPct !== null
      ? `Estimated price impact / Estimasi dampak harga: ~${estimatedImpactPct.toFixed(3)}% (rough estimate from DEX reserve)`
      : null,
    solanaPayUrl ? `Solana Pay: ${solanaPayUrl}` : "Solana Pay URL: add the merchant Solana address to generate one.",
    warnings.length ? `Warnings / Peringatan: ${warnings.join(" ")}` : null,
    "Quote only — no transaction was created or signed by WarungPay. Market data by CoinGecko.",
  ].filter(Boolean);

  return {
    ...base,
    ok: true,
    tokenAmount,
    tokenAmountDisplay: formatTokenAmount(tokenAmount, token.symbol),
    bufferUsd,
    totalUsd,
    estimatedImpactPct,
    warnings,
    solanaPayUrl,
    receipt: receiptLines.join("\n"),
  };
}

/** Tokens offered in the demo. Mints verified against CoinGecko onchain. */
export const SUPPORTED_TOKENS = [
  { mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", symbol: "USDC" },
  { mint: "So11111111111111111111111111111111111111112", symbol: "SOL", isNativeSol: true },
  { mint: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", symbol: "USDT" },
  { mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", symbol: "BONK" },
  { mint: "HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3", symbol: "PYTH" },
];
