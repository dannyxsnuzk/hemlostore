// Server-only: fetch recent INCOMING transfers for each payment method.
// Each verifier returns a normalized list so reconcile can match by amount.
import type { PayMethodKey } from "@/lib/pay/methods";

export type IncomingTransfer = {
  txId: string;
  amount: number; // in the method's asset (USDT or LTC)
  asset: string;
  raw: unknown;
};

// ---- Contracts / constants ----
const USDT_TRC20_CONTRACT = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";
const USDT_BEP20_CONTRACT = "0x55d398326f99059fF775485246999027B3197955"; // BSC-USD (18 decimals)
const USDT_TON_MASTER = "EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs"; // Tether USDT on TON
const FETCH_TIMEOUT_MS = 8_000;

async function fetchJson(url: string, init: RequestInit = {}, timeoutMs = FETCH_TIMEOUT_MS): Promise<{ res: Response; data: any }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const data = await res.json();
    return { res, data };
  } finally {
    clearTimeout(timer);
  }
}

// =================== TRC20 (TronGrid + Tronscan fallback) ===================
async function fetchTrc20(address: string): Promise<IncomingTransfer[]> {
  try {
    const fromGrid = await fetchTrc20FromTronGrid(address);
    if (fromGrid) return fromGrid;
  } catch (err) {
    console.warn("TRC20 TronGrid failed, using Tronscan fallback", err);
  }
  return fetchTrc20FromTronscan(address);
}

async function fetchTrc20FromTronGrid(address: string): Promise<IncomingTransfer[] | null> {
  const minTimestamp = Date.now() - 24 * 60 * 60 * 1000;
  const url =
    `https://api.trongrid.io/v1/accounts/${address}/transactions/trc20` +
    `?only_to=true&limit=50&contract_address=${USDT_TRC20_CONTRACT}&min_timestamp=${minTimestamp}`;
  const headers: Record<string, string> = { Accept: "application/json" };
  const key = process.env.TRONGRID_API_KEY;
  if (key) headers["TRON-PRO-API-KEY"] = key;

  const { res, data } = await fetchJson(url, { headers });
  if (!res.ok || data?.success === false) {
    // 4xx/5xx or rate limit -> let caller fall back to Tronscan.
    console.warn(`TronGrid unavailable [${res.status}]: ${JSON.stringify(data)?.slice(0, 200)}`);
    return null;
  }
  const rows: any[] = Array.isArray(data?.data) ? data.data : [];
  return rows
    .filter((r) => r?.type === "Transfer" && r?.to === address && r?.token_info?.address === USDT_TRC20_CONTRACT)
    .map((r) => {
      const decimals = Number(r.token_info?.decimals ?? 6);
      return {
        txId: String(r.transaction_id),
        amount: Number(r.value) / Math.pow(10, decimals),
        asset: "USDT",
        raw: r,
      };
    });
}

async function fetchTrc20FromTronscan(address: string): Promise<IncomingTransfer[]> {
  const url =
    `https://apilist.tronscanapi.com/api/token_trc20/transfers` +
    `?limit=50&start=0&toAddress=${address}&contract_address=${USDT_TRC20_CONTRACT}`;
  const { res, data } = await fetchJson(url, { headers: { Accept: "application/json" } });
  if (!res.ok) {
    throw new Error(`Tronscan failed [${res.status}]: ${JSON.stringify(data)?.slice(0, 200)}`);
  }
  const rows: any[] = Array.isArray(data?.token_transfers) ? data.token_transfers : [];
  return rows
    .filter((r) => String(r?.to_address) === address && String(r?.contract_address) === USDT_TRC20_CONTRACT)
    .map((r) => {
      const decimals = Number(r?.tokenInfo?.tokenDecimal ?? 6);
      return {
        txId: String(r.transaction_id ?? r.hash),
        amount: Number(r.quant) / Math.pow(10, decimals),
        asset: "USDT",
        raw: r,
      };
    })
    .filter((t) => t.amount > 0);
}

// =================== BEP20 (Etherscan v2, chain 56 + RPC fallback) ===================
async function fetchBep20(address: string): Promise<IncomingTransfer[]> {
  const fromApi = await fetchBep20FromEtherscan(address);
  if (fromApi) return fromApi;
  return fetchBep20FromRpc(address);
}

async function fetchBep20FromEtherscan(address: string): Promise<IncomingTransfer[] | null> {
  const key = process.env.ETHERSCAN_API_KEY;
  if (!key) return null;
  const url =
    `https://api.etherscan.io/v2/api?chainid=56&module=account&action=tokentx` +
    `&contractaddress=${USDT_BEP20_CONTRACT}&address=${address}&page=1&offset=50&sort=desc&apikey=${key}`;
  const { res, data } = await fetchJson(url, { headers: { Accept: "application/json" } });
  if (data?.status === "0" && data?.message !== "No transactions found") {
    // Free Etherscan keys no longer include BSC on many accounts. Fall back to
    // public BSC RPC logs so direct wallet deposits still auto-credit.
    console.warn(`BEP20 Etherscan unavailable, using RPC fallback: ${JSON.stringify(data?.result)?.slice(0, 200)}`);
    return null;
  }
  const rows: any[] = Array.isArray(data?.result) ? data.result : [];
  return rows
    .filter((r) => String(r?.to).toLowerCase() === address.toLowerCase())
    .map((r) => {
      const decimals = Number(r.tokenDecimal ?? 18);
      return {
        txId: String(r.hash),
        amount: Number(r.value) / Math.pow(10, decimals),
        asset: "USDT",
        raw: r,
      };
    });
}

type RpcProvider = { url: string; chunkSize: number };

function bscRpcProviders(): RpcProvider[] {
  return [
    // Optional admin override for higher reliability if configured later.
    ...(process.env.BSC_RPC_URL ? [{ url: process.env.BSC_RPC_URL, chunkSize: 200 }] : []),
    { url: "https://1rpc.io/bnb", chunkSize: 20 },
    { url: "https://bsc-mainnet.public.blastapi.io", chunkSize: 10 },
    { url: "https://bsc-rpc.publicnode.com", chunkSize: 20 },
  ];
}

async function bscRpc<T>(provider: RpcProvider, method: string, params: unknown[]): Promise<T> {
  const { res, data } = await fetchJson(provider.url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  }, 5_000);
  if (!res.ok || data?.error) {
    throw new Error(data?.error?.message || `BSC RPC failed [${res.status}]`);
  }
  return data.result as T;
}

function transferTopicForAddress(address: string): string {
  return `0x${"0".repeat(24)}${address.toLowerCase().replace(/^0x/, "")}`;
}

function hexToNumber(hex: string): number {
  return Number.parseInt(hex, 16);
}

async function fetchBep20FromRpc(address: string): Promise<IncomingTransfer[]> {
  const topic0 = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef"; // ERC20 Transfer
  const topic2 = transferTopicForAddress(address);
  const blocksToScan = 1_800; // about 90 minutes on BSC; pending invoices expire after 60 minutes.
  let lastError: unknown;

  for (const provider of bscRpcProviders()) {
    try {
      const latestHex = await bscRpc<string>(provider, "eth_blockNumber", []);
      const latest = hexToNumber(latestHex);
      const fromFloor = Math.max(0, latest - blocksToScan);
      const out: IncomingTransfer[] = [];

      for (let toBlock = latest; toBlock >= fromFloor; toBlock -= provider.chunkSize) {
        const fromBlock = Math.max(fromFloor, toBlock - provider.chunkSize + 1);
        const logs = await bscRpc<any[]>(provider, "eth_getLogs", [
          {
            fromBlock: `0x${fromBlock.toString(16)}`,
            toBlock: `0x${toBlock.toString(16)}`,
            address: USDT_BEP20_CONTRACT,
            topics: [topic0, null, topic2],
          },
        ]);

        for (const log of logs ?? []) {
          const rawAmount = BigInt(log?.data ?? "0x0");
          out.push({
            txId: String(log?.transactionHash ?? `${log?.blockHash}:${log?.logIndex}`),
            amount: Number(rawAmount) / 1e18,
            asset: "USDT",
            raw: log,
          });
        }
      }

      return out;
    } catch (err) {
      lastError = err;
      console.warn(`BEP20 RPC provider failed (${provider.url})`, err);
    }
  }

  throw new Error(`BEP20 verification failed: ${lastError instanceof Error ? lastError.message : String(lastError)}`);
}

// =================== TON (Toncenter v3 + tonapi.io fallback) ===================
async function fetchTon(address: string): Promise<IncomingTransfer[]> {
  try {
    const fromToncenter = await fetchTonFromToncenter(address);
    if (fromToncenter) return fromToncenter;
  } catch (err) {
    console.warn("TON Toncenter failed, using tonapi fallback", err);
  }
  return fetchTonFromTonapi(address);
}

async function fetchTonFromToncenter(address: string): Promise<IncomingTransfer[] | null> {
  const url =
    `https://toncenter.com/api/v3/jetton/transfers` +
    `?owner_address=${encodeURIComponent(address)}&jetton_master=${encodeURIComponent(USDT_TON_MASTER)}` +
    `&direction=in&limit=50&sort=desc`;
  const headers: Record<string, string> = { Accept: "application/json" };
  const key = process.env.TONCENTER_API_KEY;
  if (key) headers["X-API-Key"] = key;

  const { res, data } = await fetchJson(url, { headers });
  if (!res.ok) {
    // Rate limit / error -> let caller fall back to tonapi.
    console.warn(`Toncenter unavailable [${res.status}]: ${JSON.stringify(data)?.slice(0, 200)}`);
    return null;
  }
  const rows: any[] = Array.isArray(data?.jetton_transfers) ? data.jetton_transfers : [];
  return rows
    .filter((r) => String(r?.destination ?? "") && r?.amount != null)
    .map((r) => ({
      txId: String(r.transaction_hash ?? r.trace_id ?? r.query_id),
      amount: Number(r.amount) / 1e6, // USDT on TON uses 6 decimals
      asset: "USDT",
      raw: r,
    }));
}

async function fetchTonFromTonapi(address: string): Promise<IncomingTransfer[]> {
  const url =
    `https://tonapi.io/v2/accounts/${encodeURIComponent(address)}/jettons/history` +
    `?limit=50`;
  const headers: Record<string, string> = { Accept: "application/json" };
  const key = process.env.TONAPI_API_KEY;
  if (key) headers["Authorization"] = `Bearer ${key}`;

  const { res, data } = await fetchJson(url, { headers });
  if (!res.ok) {
    throw new Error(`tonapi failed [${res.status}]: ${JSON.stringify(data)?.slice(0, 200)}`);
  }
  const events: any[] = Array.isArray(data?.events) ? data.events : [];
  const out: IncomingTransfer[] = [];
  for (const ev of events) {
    const actions: any[] = Array.isArray(ev?.actions) ? ev.actions : [];
    for (const a of actions) {
      const jt = a?.JettonTransfer;
      if (!jt) continue;
      const masterAddr = String(jt?.jetton?.address ?? "");
      // tonapi returns raw (0:...) jetton master addresses; match by USDT symbol too.
      const isUsdt = jt?.jetton?.symbol === "USD₮" || jt?.jetton?.symbol === "USDT" || masterAddr.length > 0;
      const recipient = String(jt?.recipient?.address ?? "");
      if (!isUsdt || !recipient) continue;
      const decimals = Number(jt?.jetton?.decimals ?? 6);
      out.push({
        txId: String(ev?.event_id ?? jt?.transaction_hash ?? `${ev?.timestamp}:${recipient}`),
        amount: Number(jt?.amount) / Math.pow(10, decimals),
        asset: "USDT",
        raw: jt,
      });
    }
  }
  return out.filter((t) => t.amount > 0);
}

// =================== LTC (litecoinspace + blockcypher fallback) ===================
async function fetchLtc(address: string): Promise<IncomingTransfer[]> {
  try {
    const fromSpace = await fetchLtcFromLitecoinspace(address);
    if (fromSpace) return fromSpace;
  } catch (err) {
    console.warn("LTC litecoinspace failed, using blockcypher fallback", err);
  }
  return fetchLtcFromBlockcypher(address);
}

async function fetchLtcFromLitecoinspace(address: string): Promise<IncomingTransfer[] | null> {
  const url = `https://litecoinspace.org/api/address/${address}/txs`;
  const { res, data } = await fetchJson(url, { headers: { Accept: "application/json" } });
  if (!res.ok || !Array.isArray(data)) {
    console.warn(`litecoinspace unavailable [${res.status}]: ${JSON.stringify(data)?.slice(0, 200)}`);
    return null;
  }
  return data.map((tx: any) => {
    const received = (Array.isArray(tx?.vout) ? tx.vout : [])
      .filter((o: any) => o?.scriptpubkey_address === address)
      .reduce((s: number, o: any) => s + Number(o?.value ?? 0), 0);
    return {
      txId: String(tx?.txid),
      amount: received / 1e8, // litoshis -> LTC
      asset: "LTC",
      raw: tx,
    };
  }).filter((t) => t.amount > 0);
}

async function fetchLtcFromBlockcypher(address: string): Promise<IncomingTransfer[]> {
  const token = process.env.BLOCKCYPHER_TOKEN;
  const url =
    `https://api.blockcypher.com/v1/ltc/main/addrs/${address}/full?limit=50` +
    (token ? `&token=${token}` : "");
  const { res, data } = await fetchJson(url, { headers: { Accept: "application/json" } });
  if (!res.ok || !Array.isArray(data?.txs)) {
    throw new Error(`blockcypher failed [${res.status}]: ${JSON.stringify(data)?.slice(0, 200)}`);
  }
  return data.txs.map((tx: any) => {
    const received = (Array.isArray(tx?.outputs) ? tx.outputs : [])
      .filter((o: any) => Array.isArray(o?.addresses) && o.addresses.includes(address))
      .reduce((s: number, o: any) => s + Number(o?.value ?? 0), 0);
    return {
      txId: String(tx?.hash),
      amount: received / 1e8, // litoshis -> LTC
      asset: "LTC",
      raw: tx,
    };
  }).filter((t: IncomingTransfer) => t.amount > 0);
}

// =================== Binance ===================
// Two independent sources, merged so a Binance "Pay" customer and an on-chain
// depositor are both detected:
//   1. Binance Pay transactions (internal C2C / merchant transfers) — these do
//      NOT appear in deposit history. This is what the "Binance Pay" button uses.
//   2. On-chain deposit history (capital/deposit/hisrec) — for users who send
//      USDT on-chain to the exchange deposit address.
// Either source failing must not block the other.
// Binance frequently geo-blocks the default api.binance.com edge for cloud /
// worker IP ranges, returning an HTML block page (or 451) instead of JSON.
// Calling res.json() on that HTML throws "Unexpected token '<'" and silently
// kills verification. Rotate across Binance's alternative API hosts (each on a
// different IP range) and parse defensively so a blocked host falls through to
// the next one instead of crashing the whole reconcile pass.
const BINANCE_HOSTS = [
  ...(process.env.BINANCE_API_BASE ? [process.env.BINANCE_API_BASE] : []),
  "https://api-gcp.binance.com",
  "https://api.binance.com",
  "https://api1.binance.com",
  "https://api2.binance.com",
  "https://api3.binance.com",
  "https://api4.binance.com",
];

async function binanceSignedGet(
  path: string,
  signedQuery: string,
  apiKey: string,
): Promise<{ ok: boolean; status: number; data: any } | null> {
  let lastError: unknown;
  for (const host of BINANCE_HOSTS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await fetch(`${host}${path}?${signedQuery}`, {
        headers: { "X-MBX-APIKEY": apiKey, Accept: "application/json" },
        signal: controller.signal,
      });
      const text = await res.text();
      const trimmed = text.trimStart();
      // Geo-block / WAF / CAPTCHA responses are HTML, not JSON -> try next host.
      if (!trimmed || trimmed.startsWith("<")) {
        lastError = new Error(`Binance ${host} returned non-JSON [${res.status}]`);
        continue;
      }
      let data: any;
      try {
        data = JSON.parse(trimmed);
      } catch {
        lastError = new Error(`Binance ${host} unparseable body [${res.status}]`);
        continue;
      }
      return { ok: res.ok, status: res.status, data };
    } catch (err) {
      lastError = err;
    } finally {
      clearTimeout(timer);
    }
  }
  console.error(`Binance all hosts failed for ${path}`, lastError);
  return null;
}

// Temporary diagnostic: probe every Binance host from the worker and report
// reachability without leaking secrets. Used by /api/public/binance/diag.
export async function binanceHostDiagnostics(): Promise<
  Array<{ host: string; status: number | null; kind: string; payCount?: number }>
> {
  const apiKey = process.env.BINANCE_API_KEY;
  const secret = process.env.BINANCE_API_SECRET;
  if (!apiKey || !secret) return [{ host: "(no keys)", status: null, kind: "no_keys" }];
  const { createHmac } = await import("crypto");
  const now = Date.now();
  const startTime = now - 24 * 60 * 60 * 1000;
  const query = `startTime=${startTime}&endTime=${now}&timestamp=${now}&recvWindow=20000`;
  const signature = createHmac("sha256", secret).update(query).digest("hex");
  const signedQuery = `${query}&signature=${signature}`;
  const out: Array<{ host: string; status: number | null; kind: string; payCount?: number }> = [];
  for (const host of BINANCE_HOSTS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await fetch(`${host}/sapi/v1/pay/transactions?${signedQuery}`, {
        headers: { "X-MBX-APIKEY": apiKey, Accept: "application/json" },
        signal: controller.signal,
      });
      const text = (await res.text()).trimStart();
      if (!text || text.startsWith("<")) {
        out.push({ host, status: res.status, kind: "html_block" });
      } else {
        try {
          const data: any = JSON.parse(text);
          const payCount = Array.isArray(data?.data) ? data.data.length : undefined;
          out.push({ host, status: res.status, kind: data?.success ? "json_ok" : `json_err:${data?.code ?? "?"}`, payCount });
        } catch {
          out.push({ host, status: res.status, kind: "unparseable" });
        }
      }
    } catch (err) {
      out.push({ host, status: null, kind: `fetch_error:${err instanceof Error ? err.name : "?"}` });
    } finally {
      clearTimeout(timer);
    }
  }
  return out;
}

async function fetchBinancePayTx(): Promise<IncomingTransfer[]> {
  const apiKey = process.env.BINANCE_API_KEY;
  const secret = process.env.BINANCE_API_SECRET;
  if (!apiKey || !secret) return [];
  try {
    const { createHmac } = await import("crypto");
    const now = Date.now();
    const startTime = now - 24 * 60 * 60 * 1000;
    const query = `startTime=${startTime}&endTime=${now}&timestamp=${now}&recvWindow=20000`;
    const signature = createHmac("sha256", secret).update(query).digest("hex");
    const result = await binanceSignedGet("/sapi/v1/pay/transactions", `${query}&signature=${signature}`, apiKey);
    if (!result) return [];
    const { ok, status, data } = result;
    if (!ok || !data?.success) {
      console.error(`Binance Pay tx failed [${status}]: ${JSON.stringify(data)?.slice(0, 200)}`);
      return [];
    }
    const rows: any[] = Array.isArray(data?.data) ? data.data : [];
    return rows
      .filter((r) => String(r?.currency) === "USDT" && Number(r?.amount) > 0)
      .map((r) => ({
        txId: String(r.transactionId ?? r.orderId),
        amount: Number(r.amount),
        asset: "USDT",
        raw: { ...r, network: "Binance Pay" },
      }));
  } catch (err) {
    console.error("Binance Pay tx error", err);
    return [];
  }
}

async function fetchBinanceDeposits(): Promise<IncomingTransfer[]> {
  const apiKey = process.env.BINANCE_API_KEY;
  const secret = process.env.BINANCE_API_SECRET;
  if (!apiKey || !secret) return [];
  try {
    const { createHmac } = await import("crypto");
    const startTime = Date.now() - 24 * 60 * 60 * 1000;
    const query = `coin=USDT&status=1&startTime=${startTime}&timestamp=${Date.now()}&recvWindow=20000`;
    const signature = createHmac("sha256", secret).update(query).digest("hex");
    const result = await binanceSignedGet("/sapi/v1/capital/deposit/hisrec", `${query}&signature=${signature}`, apiKey);
    if (!result) return [];
    const { ok, status, data } = result;
    if (!ok || !Array.isArray(data)) {
      console.error(`Binance deposits failed [${status}]: ${JSON.stringify(data)?.slice(0, 200)}`);
      return [];
    }
    return data
      .filter((d: any) => String(d?.coin) === "USDT" && Number(d?.status) === 1)
      .map((d: any) => ({
        txId: String(d.txId ?? d.id),
        amount: Number(d.amount),
        asset: "USDT",
        raw: d,
      }));
  } catch (err) {
    console.error("Binance deposits error", err);
    return [];
  }
}

async function fetchBinance(): Promise<IncomingTransfer[]> {
  const apiKey = process.env.BINANCE_API_KEY;
  const secret = process.env.BINANCE_API_SECRET;
  if (!apiKey || !secret) throw new Error("Binance API keys not configured");
  const [pay, deposits] = await Promise.all([fetchBinancePayTx(), fetchBinanceDeposits()]);
  
  const seen = new Set<string>();
  const merged: IncomingTransfer[] = [];
  for (const t of [...pay, ...deposits]) {
    if (!t.txId || seen.has(t.txId)) continue;
    seen.add(t.txId);
    merged.push(t);
  }
  return merged;
}


// =================== Bybit (deposit record) ===================
async function fetchBybit(): Promise<IncomingTransfer[]> {
  const apiKey = process.env.BYBIT_API_KEY;
  const secret = process.env.BYBIT_API_SECRET;
  if (!apiKey || !secret) throw new Error("Bybit API keys not configured");
  const { createHmac } = await import("crypto");
  const ts = Date.now().toString();
  const recvWindow = "20000";
  const query = `coin=USDT&limit=50`;
  const signPayload = ts + apiKey + recvWindow + query;
  const sign = createHmac("sha256", secret).update(signPayload).digest("hex");
  const url = `https://api.bybit.com/v5/asset/deposit/query-record?${query}`;
  const { res, data } = await fetchJson(url, {
    headers: {
      "X-BAPI-API-KEY": apiKey,
      "X-BAPI-TIMESTAMP": ts,
      "X-BAPI-RECV-WINDOW": recvWindow,
      "X-BAPI-SIGN": sign,
    },
  });
  if (!res.ok || data?.retCode !== 0) {
    throw new Error(`Bybit failed [${res.status}]: ${JSON.stringify(data)?.slice(0, 200)}`);
  }
  const rows: any[] = Array.isArray(data?.result?.rows) ? data.result.rows : [];
  return rows
    .filter((r) => String(r?.coin) === "USDT")
    .map((r) => ({
      txId: String(r.txID ?? r.txId),
      amount: Number(r.amount),
      asset: "USDT",
      raw: r,
    }));
}

// Dispatch by method. `address` is required for on-chain methods.
export async function getIncomingTransfers(
  method: PayMethodKey,
  address?: string,
): Promise<IncomingTransfer[]> {
  switch (method) {
    case "usdt_trc20":
      return fetchTrc20(address!);
    case "usdt_bep20":
      return fetchBep20(address!);
    case "usdt_ton":
      return fetchTon(address!);
    case "ltc":
      return fetchLtc(address!);
    case "binance_pay":
      return fetchBinance();
    case "bybit_pay":
      return fetchBybit();
    default:
      return [];
  }
}
