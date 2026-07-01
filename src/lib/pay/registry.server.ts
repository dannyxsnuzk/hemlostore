// Server-only: resolves which payment methods are enabled & ready, reads their
// deposit addresses from bot_settings, and provides the live LTC/USD rate.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { PAY_METHODS, PAY_METHOD_MAP, type PayMethod, type PayMethodKey } from "@/lib/pay/methods";

export type ReadyMethod = PayMethod & { address: string; iconId?: string };

// Parse the admin-configured map of { payMethodKey: telegram custom_emoji_id }.
function parseIcons(raw?: string): Record<string, string> {
  if (!raw) return {};
  try {
    const obj = JSON.parse(raw) as Record<string, unknown>;
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (typeof v === "string" && /^\d+$/.test(v)) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

let _cache: { rows: Record<string, string>; at: number } | null = null;

async function loadSettings(): Promise<Record<string, string>> {
  if (_cache && Date.now() - _cache.at < 20_000) return _cache.rows;
  const { data } = await supabaseAdmin.from("bot_settings").select("key,value");
  const rows: Record<string, string> = {};
  for (const r of (data ?? []) as Array<{ key: string; value: string }>) rows[r.key] = r.value;
  _cache = { rows, at: Date.now() };
  return rows;
}

export function invalidatePayCache() {
  _cache = null;
}

function enabledSet(rows: Record<string, string>): Set<string> {
  return new Set(
    (rows.pay_enabled_methods ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  );
}

function hasSecrets(m: PayMethod): boolean {
  if (!m.secrets || m.secrets.length === 0) return true;
  return m.secrets.every((s) => Boolean(process.env[s]));
}

// A method is "ready" (shown to users) when enabled AND its requirements are met.
export async function getReadyMethods(): Promise<ReadyMethod[]> {
  const rows = await loadSettings();
  const enabled = enabledSet(rows);
  const icons = parseIcons(rows.pay_method_icons);
  const out: ReadyMethod[] = [];
  for (const m of PAY_METHODS) {
    if (!enabled.has(m.key)) continue;
    const address = m.addressKey ? (rows[m.addressKey] ?? "").trim() : "";
    if (m.addressKey && !address) continue;
    if (!hasSecrets(m)) continue;
    out.push({ ...m, address, iconId: icons[m.key] });
  }
  return out;
}


export async function getReadyMethod(key: PayMethodKey): Promise<ReadyMethod | null> {
  const all = await getReadyMethods();
  return all.find((m) => m.key === key) ?? null;
}

export async function isAnyMethodReady(): Promise<boolean> {
  return (await getReadyMethods()).length > 0;
}

// Admin-facing snapshot: every method with its enabled/address/ready state.
export async function getPaymentsConfig(): Promise<
  Array<PayMethod & { enabled: boolean; address: string; hasSecrets: boolean; ready: boolean; iconId: string }>
> {
  const rows = await loadSettings();
  const enabled = enabledSet(rows);
  const icons = parseIcons(rows.pay_method_icons);
  return PAY_METHODS.map((m) => {
    const address = m.addressKey ? (rows[m.addressKey] ?? "").trim() : "";
    const secretsOk = hasSecrets(m);
    const isEnabled = enabled.has(m.key);
    const ready = isEnabled && secretsOk && (!m.addressKey || !!address);
    return { ...m, enabled: isEnabled, address, hasSecrets: secretsOk, ready, iconId: icons[m.key] ?? "" };
  });
}

// ---- Live LTC/USD rate (cached 60s) ----
// CoinGecko's free API is frequently rate-limited/blocked from datacenter
// (Cloudflare Worker) IPs, so we try several public price sources in order and
// use whichever responds first. This prevents LTC invoices from silently
// failing to generate.
let _ltc: { price: number; at: number } | null = null;

type PriceSource = { url: string; pick: (data: any) => number };

const LTC_PRICE_SOURCES: PriceSource[] = [
  { url: "https://api.binance.com/api/v3/ticker/price?symbol=LTCUSDT", pick: (d) => Number(d?.price) },
  { url: "https://api.coinbase.com/v2/prices/LTC-USD/spot", pick: (d) => Number(d?.data?.amount) },
  { url: "https://api.kraken.com/0/public/Ticker?pair=LTCUSD", pick: (d) => Number(d?.result?.XLTCZUSD?.c?.[0]) },
  {
    url: "https://api.coingecko.com/api/v3/simple/price?ids=litecoin&vs_currencies=usd",
    pick: (d) => Number(d?.litecoin?.usd),
  },
];

async function fetchPriceFrom(src: PriceSource): Promise<number | null> {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6000);
    const res = await fetch(src.url, { headers: { Accept: "application/json" }, signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = await res.json();
    const price = src.pick(data);
    return price && isFinite(price) && price > 0 ? price : null;
  } catch {
    return null;
  }
}

export async function getLtcUsdPrice(): Promise<number> {
  if (_ltc && Date.now() - _ltc.at < 60_000) return _ltc.price;
  for (const src of LTC_PRICE_SOURCES) {
    const price = await fetchPriceFrom(src);
    if (price) {
      _ltc = { price, at: Date.now() };
      return price;
    }
  }
  // Fall back to the last known price if every source is unreachable, so a
  // transient outage doesn't break LTC invoices entirely.
  if (_ltc) return _ltc.price;
  throw new Error("Could not fetch LTC price");
}

export { PAY_METHOD_MAP };
