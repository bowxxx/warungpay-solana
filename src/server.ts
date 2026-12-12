import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { SUPPORTED_TOKENS } from "../public/quote.js";

const publicDir = fileURLToPath(new URL("../public/", import.meta.url));
const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};

type JsonObject = Record<string, unknown>;
const asObject = (v: unknown): JsonObject =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as JsonObject) : {};
const asNumber = (v: unknown): number | null => {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};
const asString = (v: unknown): string | null =>
  typeof v === "string" && v.trim() !== "" ? v : null;

/** Parse one CoinGecko onchain token payload into WarungPay market data. */
export function parseTokenMarket(
  mint: string,
  symbol: string,
  isNativeSol: boolean,
  raw: unknown,
) {
  const body = asObject(raw);
  const attrs = asObject(asObject(body.data).attributes);
  const volume = asObject(attrs.volume_usd);
  const pools = (Array.isArray(body.included) ? body.included : [])
    .filter((item) => asString(asObject(item).type)?.includes("pool"))
    .map((item) => asObject(asObject(item).attributes))
    .sort((a, b) => (asNumber(b.reserve_in_usd) ?? 0) - (asNumber(a.reserve_in_usd) ?? 0));
  return {
    mint,
    symbol, // configured display symbol (API casing varies, e.g. "Bonk")
    name: asString(attrs.name) ?? symbol,
    decimals: asNumber(attrs.decimals),
    priceUsd: asNumber(attrs.price_usd),
    totalReserveUsd: asNumber(attrs.total_reserve_in_usd),
    volume24hUsd: asNumber(volume.h24),
    topPoolName: pools.length ? asString(pools[0].name) : null,
    isNativeSol,
  };
}

async function coinGecko(path: string, apiKey: string): Promise<unknown> {
  const keyType = (process.env.COINGECKO_API_KEY_TYPE ?? "pro").trim().toLowerCase();
  const base = (
    process.env.COINGECKO_API_BASE_URL ??
    (keyType === "demo" ? "https://api.coingecko.com/api/v3" : "https://pro-api.coingecko.com/api/v3")
  ).replace(/\/$/, "");
  const headerName = keyType === "demo" ? "x-cg-demo-api-key" : "x-cg-pro-api-key";
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);
  try {
    const res = await fetch(`${base}${path}`, {
      headers: { accept: "application/json", [headerName]: apiKey },
      signal: controller.signal,
    });
    if (!res.ok) {
      // Never echo upstream bodies (may carry plan details) to the browser.
      throw new Error(`CoinGecko request failed (${res.status}).`);
    }
    return res.json();
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchLiveTokens(apiKey: string) {
  return Promise.all(
    SUPPORTED_TOKENS.map(async (t) => {
      const raw = await coinGecko(
        `/onchain/networks/solana/tokens/${encodeURIComponent(t.mint)}?include=top_pools`,
        apiKey,
      );
      return parseTokenMarket(t.mint, t.symbol, Boolean(t.isNativeSol), raw);
    }),
  );
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

export function createAppServer() {
  return createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const apiKey = process.env.COINGECKO_API_KEY?.trim();

    if (url.pathname === "/api/health") {
      if (req.method !== "GET") return sendJson(res, 405, { error: "method not allowed" });
      return sendJson(res, 200, {
        ok: true,
        service: "warungpay-solana",
        mode: apiKey ? "live" : "snapshot",
      });
    }
    if (url.pathname === "/api/tokens") {
      if (req.method !== "GET") return sendJson(res, 405, { error: "method not allowed" });
      if (!apiKey) {
        return sendJson(res, 503, {
          error: "No COINGECKO_API_KEY on the server; the UI uses the labeled snapshot instead.",
        });
      }
      try {
        const tokens = await fetchLiveTokens(apiKey);
        return sendJson(res, 200, {
          mode: "live",
          capturedAt: new Date().toISOString(),
          note: "Live CoinGecko onchain data fetched server-side. Market data by CoinGecko.",
          tokens,
        });
      } catch (error) {
        return sendJson(res, 502, {
          error: error instanceof Error ? error.message : "CoinGecko fetch failed.",
        });
      }
    }
    if (url.pathname.startsWith("/api/")) return sendJson(res, 404, { error: "not found" });

    const rel = url.pathname === "/" ? "index.html" : url.pathname.replace(/^\//, "");
    const filePath = normalize(join(publicDir, rel));
    if (!filePath.startsWith(publicDir)) {
      res.writeHead(403);
      return res.end("forbidden");
    }
    try {
      const data = await readFile(filePath);
      res.writeHead(200, { "content-type": MIME[extname(filePath)] ?? "application/octet-stream" });
      res.end(data);
    } catch {
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("not found");
    }
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.env.PORT ?? 4174);
  createAppServer().listen(port, () => {
    const mode = process.env.COINGECKO_API_KEY?.trim() ? "live" : "snapshot";
    console.log(`WarungPay (${mode} mode) at http://localhost:${port}`);
  });
}
