// Server-only deposit reconciliation across ALL enabled payment methods.
// Matches incoming transfers (on-chain or exchange) to pending payments by the
// exact unique amount, then credits/delivers automatically. Idempotent via the
// provider deposits table (tx id primary key).
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { getReadyMethods, type ReadyMethod } from "@/lib/pay/registry.server";
import { getIncomingTransfers, type IncomingTransfer } from "@/lib/pay/verifiers.server";
import type { PayMethodKey } from "@/lib/pay/methods";

const PENDING_TTL_MS = 60 * 60 * 1000; // pending payments expire after 60 min
const DISPLAY_AMOUNT_FALLBACK_EPS = 0.005;
const DISPLAY_AMOUNT_FALLBACK_WINDOW_MS = 2 * 60 * 60 * 1000;

type ReconcileOptions = {
  onlyMethods?: PayMethodKey[];
  onlyPaymentId?: string;
};

type StoredDepositRow = {
  tx_id: string;
  amount: number | string;
  coin: string;
  network: string | null;
  raw: unknown;
};

function epsilonFor(asset: string): number {
  // Tight tolerance: offsets now live in the 5th/6th decimal, so matching must be
  // precise enough not to collide between two close pending amounts.
  return asset === "LTC" ? 0.0000005 : 0.000005;
}

function rawValue(raw: unknown, key: string): string {
  if (!raw || typeof raw !== "object") return "";
  const value = (raw as Record<string, unknown>)[key];
  return typeof value === "string" || typeof value === "number" ? String(value) : "";
}

function normAddress(value: string): string {
  return value.trim().toLowerCase();
}

function networkCandidates(d: IncomingTransfer, methods: ReadyMethod[]): PayMethodKey[] {
  const rawNetwork = rawValue(d.raw, "network").toUpperCase();
  const rawAddress = normAddress(rawValue(d.raw, "address"));
  const candidates: PayMethodKey[] = [];

  for (const method of methods) {
    if (method.asset !== d.asset) continue;
    const addressMatches = rawAddress && method.address && normAddress(method.address) === rawAddress;
    const networkMatches =
      (method.key === "binance_pay" && rawNetwork === "BINANCE PAY") ||
      (method.key === "usdt_bep20" && ["BSC", "BEP20", "BSC-USD"].includes(rawNetwork)) ||
      (method.key === "usdt_trc20" && ["TRX", "TRON", "TRC20"].includes(rawNetwork)) ||
      (method.key === "usdt_ton" && rawNetwork === "TON") ||
      (method.key === "ltc" && ["LTC", "LITECOIN"].includes(rawNetwork));

    if (addressMatches || (networkMatches && (!rawAddress || !method.address || addressMatches))) {
      candidates.push(method.key as PayMethodKey);
    }
  }

  return candidates;
}

function depositNetworkLabel(d: IncomingTransfer, fallback: string): string {
  const network = rawValue(d.raw, "network");
  return network || fallback;
}

function storedTransfer(row: StoredDepositRow): IncomingTransfer {
  const raw = row.raw && typeof row.raw === "object" ? { ...(row.raw as Record<string, unknown>) } : {};
  if (!raw.network && row.network) raw.network = row.network;
  return {
    txId: row.tx_id,
    amount: Number(row.amount),
    asset: row.coin,
    raw,
  };
}

async function getStoredUnmatchedTransfers(methods: ReadyMethod[]): Promise<IncomingTransfer[]> {
  const assets = Array.from(new Set(methods.map((m) => m.asset)));
  if (assets.length === 0) return [];
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { data } = await supabaseAdmin
    .from("binance_deposits")
    .select("tx_id,amount,coin,network,raw")
    .is("matched_payment_id", null)
    .in("coin", assets)
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(100);
  return ((data ?? []) as StoredDepositRow[]).map(storedTransfer).filter((d) => d.txId && d.amount > 0);
}

function transferTimeMs(d: IncomingTransfer): number | null {
  const keys = ["transactionTime", "completeTime", "insertTime", "timestamp", "timeStamp"];
  for (const key of keys) {
    const raw = rawValue(d.raw, key);
    if (!raw) continue;
    const n = raw.startsWith("0x") ? Number.parseInt(raw, 16) : Number(raw);
    if (!Number.isFinite(n) || n <= 0) continue;
    return n > 10_000_000_000 ? n : n * 1000;
  }
  return null;
}

function isNearTransferTime(createdAt: string, d: IncomingTransfer): boolean {
  const txMs = transferTimeMs(d);
  if (!txMs) return true;
  const createdMs = Date.parse(createdAt);
  if (!Number.isFinite(createdMs)) return false;
  return Math.abs(txMs - createdMs) <= DISPLAY_AMOUNT_FALLBACK_WINDOW_MS;
}

async function findPendingPayment(method: PayMethodKey, d: IncomingTransfer, paymentId?: string) {
  const eps = epsilonFor(d.asset);
  let query = supabaseAdmin
    .from("payments")
    .select("id")
    .eq("status", "pending")
    .eq("method", method)
    .gte("asset_amount", d.amount - eps)
    .lte("asset_amount", d.amount + eps);
  if (paymentId) query = query.eq("id", paymentId);
  const { data: pay } = await query
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  return pay;
}

async function findDisplayAmountPayment(method: PayMethodKey, d: IncomingTransfer, paymentId?: string) {
  // Some customers send the visible 2-decimal USDT price and miss the tiny
  // unique suffix. Use this only when there is exactly one safe candidate, so
  // we do not credit the wrong customer during same-price orders.
  if (d.asset !== "USDT") return null;

  let query = supabaseAdmin
    .from("payments")
    .select("id,created_at")
    .eq("status", "pending")
    .eq("method", method)
    .gte("amount_usd", d.amount - DISPLAY_AMOUNT_FALLBACK_EPS)
    .lte("amount_usd", d.amount + DISPLAY_AMOUNT_FALLBACK_EPS)
    .order("created_at", { ascending: true })
    .limit(3);
  if (paymentId) query = query.eq("id", paymentId);

  const { data } = await query;
  const safe = ((data ?? []) as Array<{ id: string; created_at: string }>).filter((p) => isNearTransferTime(p.created_at, d));
  return safe.length === 1 ? { id: safe[0].id } : null;
}

export async function reconcileDeposits(options: ReconcileOptions = {}): Promise<{ matched: number }> {
  // Expire stale pending payments so their unique amounts can be reused.
  const cutoff = new Date(Date.now() - PENDING_TTL_MS).toISOString();
  await supabaseAdmin
    .from("payments")
    .update({ status: "expired" })
    .eq("status", "pending")
    .lt("created_at", cutoff);

  // Cheap guard: skip network calls entirely when nothing is awaiting payment.
  let pendingQuery = supabaseAdmin
    .from("payments")
    .select("id", { count: "exact", head: true })
    .eq("status", "pending");
  if (options.onlyPaymentId) pendingQuery = pendingQuery.eq("id", options.onlyPaymentId);
  if (options.onlyMethods?.length) pendingQuery = pendingQuery.in("method", options.onlyMethods);
  const { count } = await pendingQuery;
  if (!count) return { matched: 0 };

  const methodFilter = options.onlyMethods?.length ? new Set(options.onlyMethods) : null;
  const methods = (await getReadyMethods()).filter((m) => !methodFilter || methodFilter.has(m.key as PayMethodKey));
  if (methods.length === 0) return { matched: 0 };

  let matched = 0;
  const storedUnmatched = await getStoredUnmatchedTransfers(methods);
  for (const m of methods) {
    const methodStored = storedUnmatched.filter((stored) => {
      const candidates = networkCandidates(stored, methods);
      return stored.asset === m.asset && (candidates.length === 0 || candidates.includes(m.key as PayMethodKey));
    });

    let deposits: IncomingTransfer[] = methodStored;
    const preMatchedTx = new Set<string>();

    // First retry already-seen, unmatched deposits from our DB. This makes the
    // user's "I've paid" button fast when a previous/cron check saw the payment
    // but could not match it yet, and avoids waiting on slow external explorers.
    for (const d of methodStored) {
      const methodKeys = Array.from(new Set([m.key as PayMethodKey, ...networkCandidates(d, methods)]));
      let pay: { id: string } | null = null;
      let matchedMethod: PayMethodKey = m.key as PayMethodKey;
      for (const key of methodKeys) {
        pay = await findPendingPayment(key, d, options.onlyPaymentId);
        if (!pay) pay = await findDisplayAmountPayment(key, d, options.onlyPaymentId);
        if (pay) {
          matchedMethod = key;
          break;
        }
      }
      if (!pay) continue;

      await supabaseAdmin
        .from("payments")
        .update({ status: "paid", raw: { txId: d.txId, amount: d.amount, method: matchedMethod } as never })
        .eq("id", pay.id);
      await supabaseAdmin
        .from("binance_deposits")
        .update({ matched_payment_id: pay.id })
        .eq("tx_id", d.txId);

      const { deliverPaidPayment } = await import("@/lib/bot/engine.server");
      await deliverPaidPayment(pay.id);
      preMatchedTx.add(d.txId);
      matched++;
    }

    if (options.onlyPaymentId && preMatchedTx.size > 0) continue;

    try {
      deposits = await getIncomingTransfers(m.key, m.address || undefined);
    } catch (err) {
      console.error(`reconcile: ${m.key} fetch failed`, err);
      deposits = [];
    }

    const seenTx = new Set(deposits.map((d) => d.txId));
    for (const stored of methodStored) {
      if (seenTx.has(stored.txId)) continue;
      deposits.push(stored);
      seenTx.add(stored.txId);
    }

    for (const d of deposits) {
      if (preMatchedTx.has(d.txId)) continue;
      if (!d.txId || !(d.amount > 0)) continue;

      // Record the deposit; tx_id PK makes this idempotent.
      const { error: insErr } = await supabaseAdmin.from("binance_deposits").insert({
        tx_id: d.txId,
        amount: d.amount,
        coin: d.asset,
        network: depositNetworkLabel(d, m.network),
        raw: d.raw as never,
      });
      if (insErr) {
        // Already seen. It may have been recorded on an earlier pass BEFORE the
        // matching pending payment existed (user paid first, created the invoice
        // moments later). Only skip if it's already matched; otherwise fall
        // through and try to match it again now.
        const { data: existing } = await supabaseAdmin
          .from("binance_deposits")
          .select("matched_payment_id")
          .eq("tx_id", d.txId)
          .maybeSingle();
        if (existing?.matched_payment_id) continue;
      }

      const methodKeys = Array.from(new Set([m.key as PayMethodKey, ...networkCandidates(d, methods)]));
      let pay: { id: string } | null = null;
      let matchedMethod: PayMethodKey = m.key as PayMethodKey;
      for (const key of methodKeys) {
        pay = await findPendingPayment(key, d, options.onlyPaymentId);
        if (!pay) pay = await findDisplayAmountPayment(key, d, options.onlyPaymentId);
        if (pay) {
          matchedMethod = key;
          break;
        }
      }

      if (!pay) continue;

      await supabaseAdmin
        .from("payments")
        .update({ status: "paid", raw: { txId: d.txId, amount: d.amount, method: matchedMethod } as never })
        .eq("id", pay.id);
      await supabaseAdmin
        .from("binance_deposits")
        .update({ matched_payment_id: pay.id })
        .eq("tx_id", d.txId);

      const { deliverPaidPayment } = await import("@/lib/bot/engine.server");
      await deliverPaidPayment(pay.id);
      matched++;
    }
  }

  return { matched };
}

export async function reconcilePayment(paymentId: string): Promise<{ matched: boolean; status: string | null }> {
  const { data: payment } = await supabaseAdmin
    .from("payments")
    .select("id,status,method")
    .eq("id", paymentId)
    .maybeSingle();

  if (!payment) return { matched: false, status: null };
  if (payment.status !== "pending") return { matched: payment.status === "paid", status: payment.status };
  const method = payment.method as PayMethodKey | null;
  if (!method) return { matched: false, status: payment.status };

  await reconcileDeposits({ onlyMethods: [method], onlyPaymentId: paymentId });

  const { data: refreshed } = await supabaseAdmin
    .from("payments")
    .select("status")
    .eq("id", paymentId)
    .maybeSingle();
  const status = refreshed?.status ?? payment.status;
  return { matched: status === "paid", status };
}
