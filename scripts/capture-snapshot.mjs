#!/usr/bin/env node
/**
 * Maintainer tool: capture real CoinGecko onchain market data for the
 * supported payment tokens into public/snapshot.json (labeled snapshot demo).
 * Key never enters repo/browser: use COINGECKO_API_KEY in env, or
 * COINGECKO_HELPER=/path/to/helper.py (read-only vault helper printing
 * {"status":200,"data":...} for an /onchain/... path).
 */
import { execFile } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import { SUPPORTED_TOKENS } from "../public/quote.js";
import { parseTokenMarket } from "../src/server.ts";

const execFileAsync = promisify(execFile);

async function coinGecko(path) {
  const helper = process.env.COINGECKO_HELPER;
  if (helper) {
    const { stdout } = await execFileAsync("python3", [helper, path], { maxBuffer: 16 * 1024 * 1024 });
    const parsed = JSON.parse(stdout);
    if (parsed.status !== 200) throw new Error(`CoinGecko helper ${path} -> ${parsed.status}`);
    return parsed.data;
  }
  const key = process.env.COINGECKO_API_KEY?.trim();
  if (!key) throw new Error("Set COINGECKO_API_KEY or COINGECKO_HELPER.");
  const res = await fetch(`https://pro-api.coingecko.com/api/v3${path}`, {
    headers: { accept: "application/json", "x-cg-pro-api-key": key },
  });
  if (!res.ok) throw new Error(`CoinGecko ${path} -> ${res.status}`);
  return res.json();
}

const capturedAt = new Date().toISOString();
const tokens = [];
for (const t of SUPPORTED_TOKENS) {
  const raw = await coinGecko(`/onchain/networks/solana/tokens/${t.mint}?include=top_pools`);
  const market = parseTokenMarket(t.mint, t.symbol, Boolean(t.isNativeSol), raw);
  tokens.push(market);
  console.log(`${market.symbol} price=${market.priceUsd} reserve=${Math.round(market.totalReserveUsd ?? 0)}`);
}
const snapshot = {
  mode: "snapshot",
  capturedAt,
  note: "SNAPSHOT DEMO: real CoinGecko onchain data captured server-side at capturedAt. Not live. Run the Node server locally with your own CoinGecko key for live quotes. Market data by CoinGecko.",
  tokens,
};
await writeFile(new URL("../public/snapshot.json", import.meta.url), JSON.stringify(snapshot, null, 2) + "\n");
console.log(`Wrote public/snapshot.json capturedAt=${capturedAt} tokens=${tokens.length}`);
