// Client-safe catalog of payment methods (no server imports).
// Used by both the bot engine (server) and the admin Payments UI (client).

export type PayMethodKey =
  | "usdt_trc20"
  | "usdt_bep20"
  | "usdt_ton"
  | "ltc"
  | "binance_pay"
  | "bybit_pay";

export type PayMethod = {
  key: PayMethodKey;
  label: string;
  asset: "USDT" | "LTC";
  network: string; // human label
  kind: "onchain" | "exchange";
  /** bot_settings key that stores the deposit address (on-chain only) */
  addressKey?: string;
  /** secret names that must exist for an exchange method to work */
  secrets?: string[];
  emoji: string;
  /** short hint shown in admin */
  hint: string;
};

export const PAY_METHODS: PayMethod[] = [
  {
    key: "binance_pay",
    label: "Binance Pay",
    asset: "USDT",
    network: "Binance (USDT)",
    kind: "exchange",
    addressKey: "pay_binance_address",
    secrets: ["BINANCE_API_KEY", "BINANCE_API_SECRET"],
    emoji: "🟡",
    hint: "Your Binance USDT deposit address. User sends USDT to it; auto-verified via the Binance API (uses your existing Binance keys).",
  },
  {
    key: "bybit_pay",
    label: "Bybit Pay",
    asset: "USDT",
    network: "Bybit (USDT)",
    kind: "exchange",
    addressKey: "pay_bybit_address",
    secrets: ["BYBIT_API_KEY", "BYBIT_API_SECRET"],
    emoji: "⬛",
    hint: "Your Bybit USDT deposit address. User sends USDT to it; auto-verified via the Bybit API (needs a read-only Bybit API key).",
  },

  {
    key: "usdt_bep20",
    label: "USDT (BEP20 · BSC)",
    asset: "USDT",
    network: "BEP20 (BSC)",
    kind: "onchain",
    addressKey: "pay_bep20_address",
    secrets: ["ETHERSCAN_API_KEY"],
    emoji: "🟨",
    hint: "Your BSC (BEP20) wallet address. Auto-verified on-chain (needs a free Etherscan API key).",
  },
  {
    key: "usdt_trc20",
    label: "USDT TRC20",
    asset: "USDT",
    network: "TRC20 (TRON)",
    kind: "onchain",
    addressKey: "pay_trc20_address",
    emoji: "🟢",
    hint: "Your TRON (TRC20) wallet address. Auto-verified on-chain via TronGrid.",
  },
  {
    key: "usdt_ton",
    label: "USDT TON",
    asset: "USDT",
    network: "TON",
    kind: "onchain",
    addressKey: "pay_ton_address",
    emoji: "🔵",
    hint: "Your TON wallet address. Auto-verified on-chain via Toncenter.",
  },
  {
    key: "ltc",
    label: "LTC (Litecoin)",
    asset: "LTC",
    network: "Litecoin",
    kind: "onchain",
    addressKey: "pay_ltc_address",
    emoji: "⚪",
    hint: "Your Litecoin address. The bot converts the USD price to LTC at the live rate and auto-verifies on-chain.",
  },
];

export const PAY_METHOD_MAP: Record<PayMethodKey, PayMethod> = Object.fromEntries(
  PAY_METHODS.map((m) => [m.key, m]),
) as Record<PayMethodKey, PayMethod>;

export function isPayMethodKey(v: string): v is PayMethodKey {
  return v in PAY_METHOD_MAP;
}

// Address validators per network (also used in admin to reject typos).
export const ADDRESS_VALIDATORS: Partial<Record<PayMethodKey, RegExp>> = {
  usdt_trc20: /^T[1-9A-HJ-NP-Za-km-z]{33}$/,
  usdt_bep20: /^0x[a-fA-F0-9]{40}$/,
  usdt_ton: /^[EU]Q[A-Za-z0-9_-]{46}$/,
  ltc: /^(ltc1[a-z0-9]{20,80}|[LM3][1-9A-HJ-NP-Za-km-z]{25,40})$/,
};

export function validateAddress(key: PayMethodKey, address: string): boolean {
  const re = ADDRESS_VALIDATORS[key];
  if (!re) return true;
  return re.test(address);
}
