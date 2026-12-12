import { buildQuote, base58Encode, isValidSolanaAddress } from "./quote.js";

const statusEl = document.querySelector("#status");
const modeBadge = document.querySelector("#modeBadge");
const tokensEl = document.querySelector("#tokens");

let tokens = [];
let selectedMint = null;
let reference = null;
let lastQuote = null;

const money = (v) => v === null || v === undefined
  ? "Not returned"
  : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: v < 1 ? 6 : 2 }).format(v);

function newReference() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return base58Encode(bytes);
}

async function loadTokens() {
  // Live server first; static hosting falls back to the labeled snapshot.
  try {
    const health = await fetch("api/health").then((r) => {
      if (!r.ok) throw new Error("no server");
      return r.json();
    });
    if (health.mode === "live") {
      const data = await fetch("api/tokens").then((r) => {
        if (!r.ok) throw new Error("live fetch failed");
        return r.json();
      });
      modeBadge.textContent = `LIVE MODE — CoinGecko onchain data fetched ${data.capturedAt} (server-side key)`;
      modeBadge.classList.add("live");
      return data.tokens;
    }
    throw new Error("snapshot mode");
  } catch {
    const snap = await fetch("snapshot.json").then((r) => {
      if (!r.ok) throw new Error("snapshot unavailable");
      return r.json();
    });
    modeBadge.textContent = `SNAPSHOT DEMO — real CoinGecko data captured ${snap.capturedAt}; run locally with your own key for live quotes`;
    modeBadge.classList.add("live");
    return snap.tokens;
  }
}

function renderTokens() {
  tokensEl.replaceChildren();
  for (const token of tokens) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "token" + (token.mint === selectedMint ? " selected" : "");
    const title = document.createElement("strong");
    title.textContent = token.symbol;
    const sub = document.createElement("span");
    sub.textContent = `${money(token.priceUsd)} · reserve ${money(token.totalReserveUsd)}`;
    btn.append(title, sub);
    btn.addEventListener("click", () => {
      selectedMint = token.mint;
      reference = newReference();
      renderTokens();
      renderQuote();
    });
    tokensEl.append(btn);
  }
}

function renderQuote() {
  const token = tokens.find((t) => t.mint === selectedMint) || tokens[0];
  if (!token) return;
  const billUsd = Number(document.querySelector("#bill").value);
  const idrRate = Number(document.querySelector("#idrRate").value) || null;
  const recipient = document.querySelector("#recipient").value.trim() || null;
  const quote = buildQuote({
    billUsd,
    token,
    idrPerUsd: idrRate,
    recipient,
    reference,
    merchantLabel: document.querySelector("#merchant").value,
    itemLabel: document.querySelector("#item").value,
  });
  lastQuote = quote;

  const warningsEl = document.querySelector("#warnings");
  warningsEl.replaceChildren();
  document.querySelector("#payUrl").value = quote.solanaPayUrl || "";
  document.querySelector("#receipt").value = quote.ok ? quote.receipt : "";

  if (!quote.ok) {
    document.querySelector("#payAmount").textContent = "—";
    document.querySelector("#paySub").textContent = quote.error;
    document.querySelector("#quoteRows").replaceChildren();
    statusEl.className = "error";
    statusEl.textContent = quote.error;
    return;
  }
  statusEl.className = "";
  statusEl.textContent = recipient && !isValidSolanaAddress(recipient)
    ? "Merchant address is not valid yet — quote works, Solana Pay URL waits for a valid address."
    : "Quote updated. Confirm payment in your own wallet before handing over goods.";

  document.querySelector("#payAmount").textContent = quote.tokenAmountDisplay;
  document.querySelector("#paySub").textContent =
    `for a $${quote.billUsd.toFixed(2)} bill${quote.billIdr ? ` (≈ Rp${Math.round(quote.billIdr).toLocaleString("id-ID")} at your rate)` : ""} · ${token.name}`;

  const rows = [
    ["Price used (CoinGecko)", `${money(quote.priceUsd)} / ${token.symbol}`],
    ["DEX reserve (liquidity)", money(token.totalReserveUsd)],
    ["Liquidity tier", quote.liquidityTier],
    ["Safety buffer", `${quote.bufferPct}% (${money(quote.bufferUsd)})`],
    ["Total covered", money(quote.totalUsd)],
    ["Est. price impact", quote.estimatedImpactPct === null ? "Not returned" : `~${quote.estimatedImpactPct.toFixed(3)}% (rough)`],
    ["Top pool", token.topPoolName || "Not returned"],
    ["Reference", reference || "—"],
  ];
  const rowsEl = document.querySelector("#quoteRows");
  rowsEl.replaceChildren();
  for (const [label, value] of rows) {
    const row = document.createElement("div");
    row.className = "qrow";
    const a = document.createElement("span");
    a.textContent = label;
    const b = document.createElement("strong");
    b.textContent = value;
    row.append(a, b);
    rowsEl.append(row);
  }

  if (quote.warnings.length) {
    const h = document.createElement("strong");
    h.textContent = "⚠ Before you accept / Sebelum menerima:";
    warningsEl.append(h);
    const ul = document.createElement("ul");
    for (const w of quote.warnings) {
      const li = document.createElement("li");
      li.textContent = w;
      ul.append(li);
    }
    warningsEl.append(ul);
  }
}

for (const id of ["#merchant", "#item", "#bill", "#idrRate", "#recipient"]) {
  document.querySelector(id).addEventListener("input", renderQuote);
}

async function copyText(text, okMsg) {
  try {
    await navigator.clipboard.writeText(text);
    statusEl.textContent = okMsg;
  } catch {
    statusEl.textContent = "Copy failed in this browser context — select the text manually.";
  }
}
document.querySelector("#copyUrl").addEventListener("click", () => {
  const v = document.querySelector("#payUrl").value;
  if (v) copyText(v, "Solana Pay URL copied.");
});
document.querySelector("#copyReceipt").addEventListener("click", () => {
  const v = document.querySelector("#receipt").value;
  if (v) copyText(v, "Receipt copied.");
});
document.querySelector("#downloadReceipt").addEventListener("click", () => {
  if (!lastQuote?.ok) return;
  const url = URL.createObjectURL(new Blob([lastQuote.receipt + "\n"], { type: "text/plain" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "warungpay-receipt.txt";
  a.click();
  URL.revokeObjectURL(url);
});

loadTokens()
  .then((loaded) => {
    tokens = loaded;
    selectedMint = tokens[0]?.mint ?? null;
    reference = newReference();
    renderTokens();
    renderQuote();
    const params = new URLSearchParams(location.search);
    const symbol = params.get("token");
    if (symbol) {
      const t = tokens.find((x) => x.symbol.toLowerCase() === symbol.toLowerCase());
      if (t) {
        selectedMint = t.mint;
        renderTokens();
        renderQuote();
      }
    }
    if (params.get("bill")) {
      document.querySelector("#bill").value = params.get("bill");
      renderQuote();
    }
    if (params.get("recipient")) {
      document.querySelector("#recipient").value = params.get("recipient");
      renderQuote();
    }
    if (params.get("idr")) {
      document.querySelector("#idrRate").value = params.get("idr");
      renderQuote();
    }
  })
  .catch((error) => {
    modeBadge.textContent = "Data load failed";
    statusEl.className = "error";
    statusEl.textContent = error.message;
  });
