// Server-only Telegram bot engine. Runs with service-role DB access.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { sendMessage, sendDocument, editMessageText, answerCallbackQuery, getBotUsername, notifyAdmins, type InlineButton } from "@/lib/telegram.server";
import { getReadyMethods, getReadyMethod, isAnyMethodReady, getLtcUsdPrice, type ReadyMethod } from "@/lib/pay/registry.server";
import { type PayMethodKey } from "@/lib/pay/methods";
import { loadEmoji, loadMenuButtons, loadWelcomeConfig, extractCustomEmojis, captureCustomEmojis, type EmojiMap, type MenuButtons } from "@/lib/bot/emoji.server";

type TgUser = { id: number; username?: string; first_name?: string };

const money = (n: number) => `$${Number(n).toFixed(2)}`;

// Prefix / suffix helpers that gracefully drop empty icons (used by minimal style).
const ic = (icon: string) => (icon ? `${icon} ` : "");
const sx = (icon: string) => (icon ? ` ${icon}` : "");

const SUPPORT_USERNAME = "hemloobrdr";

// Orders above this many items are delivered as a downloadable .txt file
// instead of an inline message (cleaner and avoids Telegram's length limit).
const FILE_DELIVERY_THRESHOLD = 10;

function deliveryFilename(title: string | null | undefined): string {
  const base = String(title ?? "order")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "order";
  return `${base}.txt`;
}

function supportText(E: EmojiMap) {
  return `${ic(E.support)}Need help? Contact our support and we'll get back to you as soon as possible.\n\nMessage us: @${SUPPORT_USERNAME}${sx(E.support)}`;
}

function shortId(prefix: string): string {
  return (prefix + Math.random().toString(36).slice(2) + Date.now().toString(36))
    .replace(/[^a-zA-Z0-9]/g, "")
    .slice(0, 30);
}

async function getOrCreateUser(tg: TgUser) {
  const { data: existing } = await supabaseAdmin
    .from("bot_users")
    .select("*")
    .eq("telegram_id", tg.id)
    .maybeSingle();
  if (existing) {
    // keep username fresh
    if (existing.username !== (tg.username ?? null) || existing.first_name !== (tg.first_name ?? null)) {
      await supabaseAdmin
        .from("bot_users")
        .update({ username: tg.username ?? null, first_name: tg.first_name ?? null })
        .eq("id", existing.id);
    }
    return existing;
  }
  const { data: created, error } = await supabaseAdmin
    .from("bot_users")
    .insert({ telegram_id: tg.id, username: tg.username ?? null, first_name: tg.first_name ?? null })
    .select("*")
    .single();
  if (error) throw error;
  return created;
}

function mainMenuKeyboard(buttons: MenuButtons): InlineButton[][] {
  // When an animated icon (custom_emoji_id) is set, Telegram renders it before
  // the label, so we drop the leading unicode emoji to avoid showing both.
  const btn = (
    b: { emoji: string; text: string; iconId?: string; style?: "primary" | "success" | "danger" },
    callback_data: string,
  ): InlineButton => {
    const base: InlineButton = b.iconId
      ? { text: b.text, callback_data, icon_custom_emoji_id: b.iconId }
      : { text: `${b.emoji ? `${b.emoji} ` : ""}${b.text}`, callback_data };
    return b.style ? { ...base, style: b.style } : base;
  };
  return [
    [btn(buttons.shop, "catalog"), btn(buttons.wallet, "balance")],
    [btn(buttons.deposit, "topup"), btn(buttons.orders, "orders")],
    [btn(buttons.support, "support")],
  ];
}


async function mainMenuText(E: EmojiMap, user: { id: string; first_name?: string | null; username?: string | null }) {
  const w = await loadWelcomeConfig();
  const name = escapeHtml((user.first_name || user.username || "there").toString().slice(0, 60));
  const features = w.features
    .map((f) => {
      // When an animated icon is assigned, wrap the emoji in a tg-emoji tag so it
      // renders animated in the message text (needs Telegram Premium on the bot).
      const icon = f.iconId
        ? `<tg-emoji emoji-id="${f.iconId}">${f.emoji || "⭐"}</tg-emoji> `
        : f.emoji
          ? `${f.emoji} `
          : "";
      return `${icon}<b>${escapeHtml(f.title)}</b>${f.desc ? ` — ${escapeHtml(f.desc)}` : ""}`;
    })
    .join("\n");
  return (
    `${ic(E.store)}<b>Welcome to ${escapeHtml(w.storeName)}!</b>${sx(E.sparkle)}\n\n` +
    `Hey <b>${name}</b>! 👋\n\n` +
    `${escapeHtml(w.tagline)}\n\n` +
    (features ? `<blockquote>${features}</blockquote>\n\n` : "") +
    `${ic(E.point)}<b>Choose an option below to continue!</b>`
  );
}



async function availableStockMap(productIds: string[]): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  if (productIds.length === 0) return counts;
  const { data } = await supabaseAdmin
    .from("stock_items")
    .select("product_id")
    .in("product_id", productIds)
    .eq("status", "available");
  for (const row of (data ?? []) as Array<{ product_id: string }>) {
    counts[row.product_id] = (counts[row.product_id] ?? 0) + 1;
  }
  return counts;
}

async function productsView(E: EmojiMap, categoryId?: string): Promise<{ text: string; kb: InlineButton[][] }> {
  // No category filter -> show every active product directly (Shop opens the list).
  let query = supabaseAdmin
    .from("products")
    .select("id,title,price_usd,icon_id,manual_delivery,manual_stock")
    .eq("is_active", true);
  if (categoryId && categoryId !== "all") {
    query = categoryId === "none" ? query.is("category_id", null) : query.eq("category_id", categoryId);
  }
  const { data: products } = await query.order("sort_order");
  const stock = await availableStockMap((products ?? []).map((p) => p.id));
  // In stock -> "primary" (matching colour), out of stock -> "danger" (red).
  const kb: InlineButton[][] = (products ?? []).map((p: any) => {
    const inStock = p.manual_delivery ? Number(p.manual_stock ?? 0) > 0 : (stock[p.id] ?? 0) > 0;
    const iconId = typeof p.icon_id === "string" && /^\d+$/.test(p.icon_id) ? p.icon_id : "";
    const base: InlineButton = iconId
      ? { text: `${p.title} — ${money(p.price_usd)}`, callback_data: `prod:${p.id}`, icon_custom_emoji_id: iconId }
      : { text: `${ic(inStock ? E.cart : E.blocked)}${p.title} — ${money(p.price_usd)}`, callback_data: `prod:${p.id}` };
    return [{ ...base, style: inStock ? ("primary" as const) : ("danger" as const) }];
  });

  kb.push([{ text: `${ic(E.home)}Back`, callback_data: "menu", style: "danger" as const }]);
  const text = products && products.length
    ? `${ic(E.shop)}<b>Shop</b>${sx(E.sparkle)}\nSelect an item:`
    : `${ic(E.warning)}No products available yet. Check back soon!`;
  return { text, kb };
}


async function availableStock(productId: string): Promise<number> {
  const { count } = await supabaseAdmin
    .from("stock_items")
    .select("id", { count: "exact", head: true })
    .eq("product_id", productId)
    .eq("status", "available");
  return count ?? 0;
}

type ProductRow = {
  id: string;
  title: string;
  description: string | null;
  price_usd: number;
  category_id: string | null;
  product_type: string;
  subscription_days: number | null;
  is_active: boolean;
  warranty: string | null;
  note: string | null;
  icon_id: string | null;
  manual_delivery: boolean;
  manual_stock: number;
};

async function loadProduct(productId: string): Promise<ProductRow | null> {
  const { data } = await (supabaseAdmin as any)
    .from("products")
    .select("id,title,description,price_usd,category_id,product_type,subscription_days,is_active,warranty,note,icon_id,manual_delivery,manual_stock")
    .eq("id", productId)
    .maybeSingle();
  return (data as ProductRow) ?? null;
}

// Stock count for a product: manual-delivery products track their own count,
// instant products count available stock_items.
async function stockFor(p: { id: string; manual_delivery?: boolean | null; manual_stock?: number | null }): Promise<number> {
  if (p.manual_delivery) return Math.max(0, Number(p.manual_stock ?? 0));
  return availableStock(p.id);
}

// Title with an optional animated custom emoji in front (needs Telegram Premium
// on the bot owner). Falls back to the cart emoji when no icon is set.
function productTitle(E: EmojiMap, p: ProductRow): string {
  const iconId = typeof p.icon_id === "string" && /^\d+$/.test(p.icon_id) ? p.icon_id : "";
  const prefix = iconId ? `<tg-emoji emoji-id="${iconId}">⭐</tg-emoji> ` : ic(E.cart);
  return `${prefix}<b>${escapeHtml(p.title)}</b>`;
}


function clampQty(qty: number, stock: number): number {
  const max = Math.max(stock, 1);
  if (!Number.isFinite(qty) || qty < 1) return 1;
  return Math.min(Math.floor(qty), max);
}

async function productView(
  E: EmojiMap,
  productId: string,
  qty: number,
  balanceUsd: number,
): Promise<{ text: string; kb: InlineButton[][] }> {
  const p = await loadProduct(productId);
  if (!p || !p.is_active) {
    return { text: `${ic(E.error)}This item is no longer available.`, kb: [[{ text: `${ic(E.shop)}Shop`, callback_data: "catalog", style: "primary" as const }]] };
  }
  const stock = await stockFor(p);
  const q = clampQty(qty, stock);
  const total = p.price_usd * q;
  const backCb = p.category_id ? `cat:${p.category_id}` : "catalog";

  const lines = [
    productTitle(E, p),
    "",
    p.description ? escapeHtml(p.description) : "",
    p.product_type === "subscription" && p.subscription_days ? `${ic(E.clock)}Duration: ${p.subscription_days} days` : "",
    `${ic(E.money)}<b>Price Base:</b> ${money(p.price_usd)}`,
    `${ic(E.stock)}<b>Available Stock:</b> ${stock}`,
    p.manual_delivery ? `${ic(E.clock)}<b>Delivery:</b> Manual (sent by our team after purchase)` : "",
    `${ic(E.warranty)}<b>Warranty:</b> ${p.warranty ? escapeHtml(p.warranty) : "—"}`,
    `${ic(E.qty)}<b>Selected Qty:</b> ${q}`,
    `${ic(E.crypto)}<b>Total Amount:</b> ${money(total)}`,
    `${ic(E.wallet)}<b>Wallet:</b> ${money(balanceUsd)}`,
  ].filter(Boolean);

  const kb: InlineButton[][] = [];
  if (stock > 0) {
    const dec = Math.max(1, q - 1);
    const inc = Math.min(stock, q + 1);
    kb.push([
      { text: "➖", callback_data: `pq:${p.id}:${dec}`, style: "danger" as const },
      { text: `${q}`, callback_data: "noop" },
      { text: "➕", callback_data: `pq:${p.id}:${inc}`, style: "success" as const },
    ]);
    kb.push([{ text: `${ic(E.cart)}Buy Now`, callback_data: `bn:${p.id}:${q}`, style: "success" as const }]);
    kb.push([
      { text: `${ic(E.refresh)}Refresh`, callback_data: `pq:${p.id}:${q}`, style: "success" as const },
      { text: `${ic(E.edit)}Custom Quantity`, callback_data: `cq:${p.id}`, style: "primary" as const },
    ]);
  } else {
    lines.push(`\n${ic(E.warning)}Out of stock.`);
  }
  kb.push([
    { text: `${ic(E.link)}Copy Link`, callback_data: `lk:${p.id}`, style: "primary" as const },
    { text: `${ic(E.note)}View Note`, callback_data: `nt:${p.id}`, style: "danger" as const },
  ]);
  kb.push([{ text: `${ic(E.back)}Back`, callback_data: backCb, style: "primary" as const }]);
  return { text: lines.join("\n"), kb };
}

async function buyNowView(
  E: EmojiMap,
  productId: string,
  qty: number,
): Promise<{ text: string; kb: InlineButton[][] }> {
  const p = await loadProduct(productId);
  if (!p || !p.is_active) {
    return { text: `${ic(E.error)}This item is no longer available.`, kb: [[{ text: `${ic(E.shop)}Shop`, callback_data: "catalog", style: "primary" as const }]] };
  }
  const stock = await stockFor(p);
  const q = clampQty(qty, stock);
  if (stock <= 0) {
    return { text: `${ic(E.sad)}This item just went out of stock.`, kb: [[{ text: `${ic(E.back)}Back`, callback_data: `prod:${p.id}`, style: "primary" as const }]] };
  }
  const total = p.price_usd * q;
  const text =
    `${productTitle(E, p)}\n\n` +
    `${ic(E.qty)}Quantity: <b>${q}</b>\n` +
    `${ic(E.crypto)}Total: <b>${money(total)}</b>\n\n` +
    `${ic(E.point)}Choose how you want to pay:`;
  const kb: InlineButton[][] = [
    [{ text: `${ic(E.gem)}Buy with balance (${money(total)})`, callback_data: `bbq:${p.id}:${q}`, style: "success" as const }],
  ];
  if (await isAnyMethodReady()) {
    kb.push([{ text: `${ic(E.crypto)}Pay with crypto`, callback_data: `bcq:${p.id}:${q}`, style: "primary" as const }]);
  }
  kb.push([{ text: `${ic(E.back)}Back`, callback_data: `pq:${p.id}:${q}`, style: "danger" as const }]);
  return { text, kb };
}

async function noteView(E: EmojiMap, productId: string, qty: number): Promise<{ text: string; kb: InlineButton[][] }> {
  const p = await loadProduct(productId);
  if (!p) {
    return { text: `${ic(E.error)}This item is no longer available.`, kb: [[{ text: `${ic(E.shop)}Shop`, callback_data: "catalog", style: "primary" as const }]] };
  }
  const text = p.note
    ? `${ic(E.note)}<b>Note — ${escapeHtml(p.title)}</b>\n\n${escapeHtml(p.note)}`
    : `${ic(E.note)}<b>${escapeHtml(p.title)}</b>\n\nNo note for this product.`;
  return { text, kb: [[{ text: `${ic(E.back)}Back`, callback_data: `pq:${p.id}:${clampQty(qty, 1000)}`, style: "primary" as const }]] };
}

async function copyLinkView(E: EmojiMap, productId: string, qty: number): Promise<{ text: string; kb: InlineButton[][] }> {
  const p = await loadProduct(productId);
  if (!p) {
    return { text: `${ic(E.error)}This item is no longer available.`, kb: [[{ text: `${ic(E.shop)}Shop`, callback_data: "catalog", style: "primary" as const }]] };
  }
  const username = await getBotUsername();
  const link = username ? `https://t.me/${username}?start=p_${p.id}` : `Product ID: ${p.id}`;
  const text =
    `${ic(E.link)}<b>Share this product</b>\n\n` +
    `${ic(E.point)}Tap to copy:\n<code>${escapeHtml(link)}</code>`;
  return { text, kb: [[{ text: `${ic(E.back)}Back`, callback_data: `pq:${p.id}:${clampQty(qty, 1000)}`, style: "primary" as const }]] };
}

async function balanceView(E: EmojiMap, userId: string): Promise<{ text: string; kb: InlineButton[][] }> {
  const { data: u } = await supabaseAdmin.from("bot_users").select("balance_usd").eq("id", userId).single();
  const { data: txs } = await supabaseAdmin
    .from("wallet_transactions")
    .select("type,amount_usd,created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(5);
  const txLines = (txs ?? [])
    .map((t) => `${ic(t.amount_usd >= 0 ? E.up : E.down)}${t.type} ${t.amount_usd >= 0 ? "+" : ""}${money(t.amount_usd)}`)
    .join("\n");
  const text =
    `${ic(E.wallet)}<b>Your Wallet</b>\n\n` +
    `${ic(E.money)}Balance: <b>${money(u?.balance_usd ?? 0)}</b>\n\n` +
    (txLines ? `${ic(E.chart)}<b>Recent activity:</b>\n${txLines}` : `${ic(E.note)}No transactions yet.`);
  return {
    text,
    kb: [[{ text: `${ic(E.deposit)}Deposit`, callback_data: "topup", style: "success" as const }], [{ text: `${ic(E.home)}Back`, callback_data: "menu", style: "danger" as const }]],
  };
}

async function ordersView(E: EmojiMap, userId: string): Promise<{ text: string; kb: InlineButton[][] }> {
  const { data: orders } = await supabaseAdmin
    .from("orders")
    .select("product_title,amount_usd,status,delivered_payload,created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(10);
  if (!orders || orders.length === 0) {
    return {
      text: `${ic(E.empty)}You have no orders yet.`,
      kb: [[{ text: `${ic(E.shop)}Shop`, callback_data: "catalog", style: "primary" as const }], [{ text: `${ic(E.home)}Back`, callback_data: "menu", style: "danger" as const }]],
    };
  }
  const statusIcon: Record<string, string> = {
    delivered: E.success,
    pending: E.pending,
    failed: E.error,
    refunded: E.refunded,
  };
  const lines = orders.map((o) => {
    const icon = statusIcon[o.status] ?? E.orders;
    const head = `${ic(icon)}<b>${o.product_title}</b> — ${money(o.amount_usd)} (${o.status})`;
    const payload = o.status === "delivered" && o.delivered_payload ? `\n<code>${escapeHtml(o.delivered_payload)}</code>` : "";
    return head + payload;
  });
  return {
    text: `${ic(E.orders)}<b>My Orders</b>${sx(E.sparkle)}\n\n${lines.join("\n\n")}`,
    kb: [[{ text: `${ic(E.home)}Back`, callback_data: "menu", style: "danger" as const }]],
  };
}

async function topupView(E: EmojiMap): Promise<{ text: string; kb: InlineButton[][] }> {
  if (!(await isAnyMethodReady())) {
    return {
      text: `${ic(E.crypto)}Crypto deposit is not available right now. Please contact support.${sx(E.support)}`,
      kb: [[{ text: `${ic(E.home)}Back`, callback_data: "menu", style: "danger" as const }]],
    };
  }
  return {
    text: `${ic(E.deposit)}<b>Deposit to your wallet</b>${sx(E.gem)}\nChoose an amount (USD):`,
    kb: [
      [
        { text: `${ic(E.deposit)}$10`, callback_data: "tu:10", style: "success" as const },
        { text: `${ic(E.deposit)}$25`, callback_data: "tu:25", style: "success" as const },
        { text: `${ic(E.deposit)}$50`, callback_data: "tu:50", style: "success" as const },
      ],
      [
        { text: `${ic(E.money)}$100`, callback_data: "tu:100", style: "success" as const },
        { text: `${ic(E.money)}$250`, callback_data: "tu:250", style: "success" as const },
      ],
      [{ text: `${ic(E.edit)}Custom amount`, callback_data: "tucustom", style: "primary" as const }],
      [{ text: `${ic(E.home)}Back`, callback_data: "menu", style: "danger" as const }],
    ],
  };
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// Pick a payable amount whose smallest digits are unique among active pending
// payments of the same method, so an incoming deposit matches exactly one.
async function makeUniqueAmount(method: PayMethodKey, base: number, asset: "USDT" | "LTC"): Promise<number> {
  // Keep the added offset TINY so the user pays almost exactly what they asked.
  // USDT: nudge only the 5th decimal place (max +0.005). LTC: nudge the 6th.
  const decimals = asset === "LTC" ? 6 : 5;
  const factor = Math.pow(10, decimals);
  const unit = asset === "LTC" ? 0.000001 : 0.00001;
  const span = asset === "LTC" ? 500 : 500; // up to +0.0005 (LTC) / +0.005 (USDT)
  for (let i = 0; i < 300; i++) {
    const offset = (Math.floor(Math.random() * span) + 1) * unit;
    const candidate = Math.round((base + offset) * factor) / factor;
    const { data } = await supabaseAdmin
      .from("payments")
      .select("id")
      .eq("status", "pending")
      .eq("method", method)
      .gte("asset_amount", candidate - unit / 2)
      .lte("asset_amount", candidate + unit / 2)
      .limit(1)
      .maybeSingle();
    if (!data) return candidate;
  }
  return Math.round((base + ((Date.now() % span) + 1) * unit) * factor) / factor;
}


function depositInstructions(
  E: EmojiMap,
  opts: { title: string; method: ReadyMethod; payable: number; usdValue?: number },
): string {
  const { method } = opts;
  // Show full precision (trim trailing zeros) so the unique decimals are visible.
  const trimAmt = (n: number, d: number) => n.toFixed(d).replace(/\.?0+$/, "");
  const amtStr =
    method.asset === "LTC" ? `${trimAmt(opts.payable, 6)} LTC` : `${trimAmt(opts.payable, 5)} USDT`;
  const lines = [
    `${ic(E.invoice)}<b>${opts.title}</b>${sx(E.gem)}`,
    "",
    `${ic(E.point)}Send <b>exactly</b> this amount:`,
    `<code>${amtStr}</code>`,
  ];
  if (method.asset === "LTC" && opts.usdValue) {
    lines.push(`${ic(E.price)}(≈ ${money(opts.usdValue)})`);
  }
  lines.push(
    `${ic(E.crypto)}Network: <b>${method.network}</b>`,
    `${ic(E.deposit)}Address:`,
    `<code>${method.address}</code>`,
    "",
    `${ic(E.warning)}Send the <b>exact</b> amount on the <b>${method.network}</b> network only. ` +
      `It is credited automatically within ~1–2 minutes. Tap “I've paid” to check instantly.${sx(E.instant)}`,
  );
  return lines.join("\n");
}

const invoiceKb = (E: EmojiMap, paymentId?: string): InlineButton[][] => [
  [{ text: `${ic(E.success)}I've paid — check now`, callback_data: paymentId ? `checkpay:${paymentId}` : "checkpay", style: "success" as const }],
  [{ text: `${ic(E.home)}Back`, callback_data: "menu", style: "danger" as const }],
];

// Method picker shown when more than one payment method is available.
function methodPicker(E: EmojiMap, methods: ReadyMethod[], cbPrefix: string): InlineButton[][] {
  // When an animated icon (custom_emoji_id) is configured for a method, Telegram
  // renders it before the label, so we drop the leading unicode emoji to avoid
  // showing both. Otherwise fall back to the static emoji.
  const kb: InlineButton[][] = methods.map((m) => [
    m.iconId
      ? { text: m.label, callback_data: `${cbPrefix}${m.key}`, icon_custom_emoji_id: m.iconId, style: "primary" as const }
      : { text: `${m.emoji} ${m.label}`, callback_data: `${cbPrefix}${m.key}`, style: "primary" as const },
  ]);
  kb.push([{ text: `${ic(E.home)}Back`, callback_data: "menu", style: "danger" as const }]);
  return kb;
}

const cryptoUnavailable = (E: EmojiMap) => ({
  text: `${ic(E.crypto)}Crypto payment is not available right now. Please contact support.${sx(E.support)}`,
  kb: [[{ text: `${ic(E.home)}Back`, callback_data: "menu", style: "danger" as const }]],
});

// Entry point for "Deposit $X": show picker, or skip straight to invoice if one method.
async function topupChooseMethod(E: EmojiMap, user: { id: string }, amount: number): Promise<{ text: string; kb: InlineButton[][] }> {
  const methods = await getReadyMethods();
  if (methods.length === 0) return cryptoUnavailable(E);
  if (methods.length === 1) return createTopupInvoice(E, user, amount, methods[0].key);
  return {
    text: `${ic(E.deposit)}<b>Deposit ${money(amount)}</b>\nChoose how you want to pay:`,
    kb: methodPicker(E, methods, `pmt:${amount}:`),
  };
}

async function orderChooseMethod(E: EmojiMap, user: { id: string }, productId: string, qty: number): Promise<{ text: string; kb: InlineButton[][] }> {
  const methods = await getReadyMethods();
  if (methods.length === 0) return cryptoUnavailable(E);
  if (methods.length === 1) return createOrderInvoice(E, user, productId, qty, methods[0].key);
  return {
    text: `${ic(E.crypto)}<b>Choose a payment method:</b>`,
    kb: methodPicker(E, methods, `pmo:${productId}:${qty}:`),
  };
}

async function createTopupInvoice(
  E: EmojiMap,
  user: { id: string },
  amount: number,
  methodKey: PayMethodKey,
): Promise<{ text: string; kb: InlineButton[][] }> {
  const method = await getReadyMethod(methodKey);
  if (!method) return cryptoUnavailable(E);

  let payable: number;
  let usdValue: number | undefined;
  let creditUsd: number;
  if (method.asset === "LTC") {
    const price = await getLtcUsdPrice();
    payable = await makeUniqueAmount(methodKey, amount / price, "LTC");
    usdValue = amount;
    creditUsd = amount;
  } else {
    payable = await makeUniqueAmount(methodKey, amount, "USDT");
    creditUsd = payable;
  }

  const { data: pay } = await supabaseAdmin.from("payments").insert({
    merchant_trade_no: shortId("TU"),
    provider: methodKey,
    method: methodKey,
    kind: "topup",
    user_id: user.id,
    amount_usd: creditUsd,
    asset: method.asset,
    asset_amount: payable,
    status: "pending",
  }).select("id").maybeSingle();
  return {
    text: depositInstructions(E, { title: "Deposit to your wallet", method, payable, usdValue }),
    kb: invoiceKb(E, pay?.id),
  };
}

async function createOrderInvoice(
  E: EmojiMap,
  user: { id: string },
  productId: string,
  qty: number,
  methodKey: PayMethodKey,
): Promise<{ text: string; kb: InlineButton[][] }> {
  const { data: p } = await (supabaseAdmin as any)
    .from("products")
    .select("id,title,price_usd,is_active,manual_delivery,manual_stock")
    .eq("id", productId)
    .maybeSingle();
  if (!p || !p.is_active) {
    return { text: `${ic(E.error)}This item is no longer available.`, kb: [[{ text: `${ic(E.shop)}Shop`, callback_data: "catalog", style: "primary" as const }]] };
  }
  const stock = await stockFor(p);
  if (stock <= 0) {
    return { text: `${ic(E.sad)}Sorry, this item just went out of stock.`, kb: [[{ text: `${ic(E.shop)}Shop`, callback_data: "catalog", style: "primary" as const }]] };
  }
  const q = clampQty(qty, stock);
  const totalUsd = Math.round(p.price_usd * q * 100) / 100;
  const method = await getReadyMethod(methodKey);
  if (!method) return cryptoUnavailable(E);

  const { data: order } = await (supabaseAdmin as any)
    .from("orders")
    .insert({
      user_id: user.id,
      product_id: p.id,
      product_title: p.title,
      amount_usd: totalUsd,
      quantity: q,
      status: "pending",
      payment_method: "crypto",
      method: methodKey,
    })
    .select("id")
    .single();

  let payable: number;
  let usdValue: number | undefined;
  if (method.asset === "LTC") {
    const price = await getLtcUsdPrice();
    payable = await makeUniqueAmount(methodKey, totalUsd / price, "LTC");
    usdValue = totalUsd;
  } else {
    payable = await makeUniqueAmount(methodKey, totalUsd, "USDT");
  }

  const { data: pay } = await supabaseAdmin.from("payments").insert({
    merchant_trade_no: shortId("OR"),
    provider: methodKey,
    method: methodKey,
    kind: "order",
    user_id: user.id,
    order_id: order!.id,
    amount_usd: method.asset === "LTC" ? totalUsd : payable,
    asset: method.asset,
    asset_amount: payable,
    status: "pending",
  }).select("id").maybeSingle();
  const title = q > 1 ? `Invoice — ${p.title} ×${q}` : `Invoice — ${p.title}`;
  return {
    text: depositInstructions(E, { title, method, payable, usdValue }),
    kb: invoiceKb(E, pay?.id),
  };
}


async function buyManualFromBalance(E: EmojiMap, user: { id: string }, productId: string, qty: number, product: ProductRow): Promise<{ text: string; kb: InlineButton[][] }> {
  const { data, error } = await (supabaseAdmin as any).rpc("purchase_manual_from_balance", {
    p_user_id: user.id,
    p_product_id: productId,
    p_qty: Math.max(1, Math.floor(qty)),
  });
  if (error) {
    return { text: `${ic(E.warning)}Something went wrong. Please try again.`, kb: [[{ text: `${ic(E.home)}Back`, callback_data: "menu", style: "danger" as const }]] };
  }
  const res = data as any;
  if (!res.ok) {
    const map: Record<string, string> = {
      insufficient_balance: `${ic(E.error)}Not enough balance. Total ${money(res.price ?? 0)}, your balance ${money(res.balance ?? 0)}. ${ic(E.deposit)}Deposit and try again.`,
      out_of_stock: `${ic(E.sad)}Not enough stock available${res.available != null ? ` (only ${res.available} left)` : ""}.`,
      product_unavailable: `${ic(E.error)}This item is no longer available.`,
      blocked: `${ic(E.blocked)}Your account is restricted. Contact support.`,
    };
    const kb: InlineButton[][] = res.error === "insufficient_balance"
      ? [[{ text: `${ic(E.deposit)}Deposit`, callback_data: "topup", style: "success" as const }], [{ text: `${ic(E.home)}Back`, callback_data: "menu", style: "danger" as const }]]
      : [[{ text: `${ic(E.back)}Back`, callback_data: `prod:${productId}`, style: "danger" as const }]];
    return { text: map[res.error] ?? `${ic(E.error)}Purchase failed.`, kb };
  }

  const qtyLabel = res.quantity > 1 ? ` ×${res.quantity}` : "";
  try {
    const { data: bu } = await supabaseAdmin
      .from("bot_users")
      .select("username,first_name,telegram_id")
      .eq("id", user.id)
      .maybeSingle();
    await notifyAdmins(
      `🛒 <b>New MANUAL order (wallet balance)</b>\n👤 ${adminUserLabel(bu as any)}\n📦 ${escapeHtml(String(res.title ?? "—"))}${qtyLabel}\n💵 ${money(product.price_usd * res.quantity)}\n⏳ Awaiting manual delivery — open Admin → Orders to deliver.`,
    );
  } catch (e) {
    console.error("buyManualFromBalance notify error", e);
  }

  return {
    text:
      `${ic(E.success)}<b>Order received!</b>${sx(E.sparkle)}\n${ic(E.cart)}${escapeHtml(res.title)}${qtyLabel}\n\n` +
      `${ic(E.clock)}This product is delivered manually. Our team will send it to you here shortly.\n\n` +
      `${ic(E.wallet)}New balance: <b>${money(res.balance)}</b>`,
    kb: [
      [{ text: `${ic(E.orders)}My Orders`, callback_data: "orders", style: "primary" as const }],
      [{ text: `${ic(E.home)}Menu`, callback_data: "menu", style: "danger" as const }],
    ],
  };
}

async function buyFromBalance(E: EmojiMap, user: { id: string }, productId: string, qty: number): Promise<{ text: string; kb: InlineButton[][] }> {
  const product = await loadProduct(productId);
  if (!product || !product.is_active) {
    return { text: `${ic(E.error)}This item is no longer available.`, kb: [[{ text: `${ic(E.shop)}Shop`, callback_data: "catalog", style: "primary" as const }]] };
  }
  if (product.manual_delivery) {
    return buyManualFromBalance(E, user, productId, qty, product);
  }
  const { data, error } = await (supabaseAdmin as any).rpc("purchase_from_balance_qty", {
    p_user_id: user.id,
    p_product_id: productId,
    p_qty: Math.max(1, Math.floor(qty)),
  });
  if (error) {
    return { text: `${ic(E.warning)}Something went wrong. Please try again.`, kb: [[{ text: `${ic(E.home)}Back`, callback_data: "menu", style: "danger" as const }]] };
  }
  const res = data as any;
  if (!res.ok) {
    const map: Record<string, string> = {
      insufficient_balance: `${ic(E.error)}Not enough balance. Total ${money(res.price ?? 0)}, your balance ${money(res.balance ?? 0)}. ${ic(E.deposit)}Deposit and try again.`,
      out_of_stock: `${ic(E.sad)}Not enough stock available${res.available != null ? ` (only ${res.available} left)` : ""}.`,
      product_unavailable: `${ic(E.error)}This item is no longer available.`,
      blocked: `${ic(E.blocked)}Your account is restricted. Contact support.`,
    };
    const kb: InlineButton[][] = res.error === "insufficient_balance"
      ? [[{ text: `${ic(E.deposit)}Deposit`, callback_data: "topup", style: "success" as const }], [{ text: `${ic(E.home)}Back`, callback_data: "menu", style: "danger" as const }]]
      : [[{ text: `${ic(E.back)}Back`, callback_data: `prod:${productId}`, style: "danger" as const }]];
    return { text: map[res.error] ?? `${ic(E.error)}Purchase failed.`, kb };
  }
  const qtyLabel = res.quantity > 1 ? ` ×${res.quantity}` : "";
  const itemsLabel = res.quantity > 1 ? "Here are your items:" : "Here is your item:";
  type BuyerRow = { username?: string | null; first_name?: string | null; telegram_id?: number | null };
  let bu: BuyerRow | null = null;
  try {
    const { data } = await supabaseAdmin
      .from("bot_users")
      .select("username,first_name,telegram_id")
      .eq("id", user.id)
      .maybeSingle();
    bu = data as BuyerRow | null;
    await notifyAdmins(
      `🛒 <b>New order (wallet balance)</b>\n👤 ${adminUserLabel(bu)}\n📦 ${escapeHtml(String(res.title ?? "—"))}${qtyLabel}\n💵 ${money(res.price ?? 0)}`,
    );
  } catch (e) {
    console.error("buyFromBalance notify error", e);
  }

  const shopKb: InlineButton[][] = [
    [{ text: `${ic(E.shop)}Shop`, callback_data: "catalog", style: "primary" as const }],
    [{ text: `${ic(E.home)}Menu`, callback_data: "menu", style: "danger" as const }],
  ];

  // Large orders: deliver items as a downloadable .txt file. Keeps the chat
  // clean and sidesteps Telegram's per-message length limit.
  if (res.quantity > FILE_DELIVERY_THRESHOLD && bu?.telegram_id) {
    try {
      await sendDocument(
        bu.telegram_id,
        deliveryFilename(res.title),
        String(res.payload ?? ""),
        `${ic(E.party)}<b>Purchase complete!</b>${sx(E.success)}\n${ic(E.cart)}${escapeHtml(res.title)}${qtyLabel}\n${ic(E.gift)}Your ${res.quantity} items are in the file above.\n${ic(E.wallet)}New balance: <b>${money(res.balance)}</b>`,
        shopKb,
      );
      return {
        text: `${ic(E.success)}Order delivered — see the file just sent.${sx(E.success)}`,
        kb: shopKb,
      };
    } catch (e) {
      console.error("buyFromBalance file delivery error", e);
      // Fall back to inline text (sendMessage auto-splits) if the upload fails.
    }
  }

  return {
    text:
      `${ic(E.party)}<b>Purchase complete!</b>${sx(E.success)}\n${ic(E.cart)}${escapeHtml(res.title)}${qtyLabel}\n\n` +
      `${ic(E.gift)}${itemsLabel}\n<code>${escapeHtml(res.payload)}</code>\n\n` +
      `${ic(E.wallet)}New balance: <b>${money(res.balance)}</b>`,
    kb: shopKb,
  };
}

async function setState(userId: string, state: Record<string, unknown> | null) {
  await supabaseAdmin.from("bot_users").update({ state: state as never }).eq("id", userId);
}

async function getMaintenance(): Promise<{ on: boolean; message: string }> {
  const DEFAULT_MSG =
    "🛠️ The bot is currently under maintenance.\n\nWe'll be back shortly. Please check again in a little while. Thank you for your patience!";
  try {
    const { data } = await supabaseAdmin
      .from("bot_settings")
      .select("key,value")
      .in("key", ["maintenance_mode", "maintenance_message"]);
    const map: Record<string, string> = {};
    for (const row of (data ?? []) as Array<{ key: string; value: string }>) map[row.key] = row.value;
    const on = map.maintenance_mode === "on" || map.maintenance_mode === "true";
    const message = map.maintenance_message?.trim() ? map.maintenance_message.trim() : DEFAULT_MSG;
    return { on, message };
  } catch {
    return { on: false, message: DEFAULT_MSG };
  }
}

export async function handleUpdate(update: any): Promise<void> {
  // Maintenance mode: respond with a note and skip all bot functionality.
  const maint = await getMaintenance();
  if (maint.on) {
    if (update.message?.chat?.id) {
      await sendMessage(update.message.chat.id, maint.message);
    } else if (update.callback_query) {
      const cq = update.callback_query;
      await answerCallbackQuery(cq.id, "Bot is under maintenance", true);
      if (cq.message?.chat?.id) await sendMessage(cq.message.chat.id, maint.message);
    }
    return;
  }
  if (update.message) {
    await handleMessage(update.message);
  } else if (update.callback_query) {
    await handleCallback(update.callback_query);
  }
}


async function handleMessage(message: any) {
  const from: TgUser = message.from;
  if (!from) return;
  const E = await loadEmoji();
  const chatId = message.chat.id;
  const user = await getOrCreateUser(from);
  if (user.is_blocked) {
    await sendMessage(chatId, `${ic(E.blocked)}Your account is restricted. Please contact support.`);
    return;
  }
  const text: string = (message.text ?? "").trim();

  // Capture any Telegram custom (animated) emoji the user sends, so admins can
  // assign them to bot menus from the dashboard (Bot Theme → Custom).
  const customEmojis = extractCustomEmojis(message);
  if (customEmojis.length > 0) {
    await captureCustomEmojis(customEmojis);
    await sendMessage(
      chatId,
      `${ic(E.success)}Captured <b>${customEmojis.length}</b> custom emoji.\nOpen your admin dashboard → <b>Bot Theme</b> to assign ${customEmojis.length > 1 ? "them" : "it"} to menus.`,
    );
    return;
  }

  const state = user.state as { awaiting?: string; productId?: string } | null;

  // Awaiting a custom top-up amount?
  if (state?.awaiting === "topup_amount" && !text.startsWith("/")) {
    const amount = Number(text.replace(/[^0-9.]/g, ""));
    if (!amount || amount < 1 || amount > 100000) {
      await sendMessage(chatId, `${ic(E.warning)}Please enter a valid amount between 1 and 100000.`);
      return;
    }
    await setState(user.id, null);
    try {
      const v = await topupChooseMethod(E, user, Math.round(amount * 100) / 100);
      await sendMessage(chatId, v.text, v.kb);
    } catch {
      await sendMessage(chatId, `${ic(E.warning)}Could not create the invoice right now. Please try again later.`);
    }
    return;
  }

  // Awaiting a custom product quantity?
  if (state?.awaiting === "custom_qty" && state.productId && !text.startsWith("/")) {
    const qty = Math.floor(Number(text.replace(/[^0-9]/g, "")));
    if (!qty || qty < 1) {
      await sendMessage(chatId, `${ic(E.warning)}Please enter a valid quantity (a whole number).`);
      return;
    }
    const pid = state.productId;
    await setState(user.id, null);
    const v = await productView(E, pid, qty, Number(user.balance_usd ?? 0));
    await sendMessage(chatId, v.text, v.kb);
    return;
  }

  // /id (or /myid) replies with this chat's numeric Telegram ID, so the owner
  // can paste it into Admin → Settings to receive deposit/order notifications.
  if (text === "/id" || text === "/myid") {
    await sendMessage(
      chatId,
      `${ic(E.success)}Your Telegram chat ID is:\n<code>${chatId}</code>\n\nPaste this into your admin dashboard to receive deposit & order notifications.`,
    );
    return;
  }

  // Deep link: /start p_<productId> opens that product directly.
  if (text.startsWith("/start")) {
    const param = text.split(/\s+/)[1] ?? "";
    if (param.startsWith("p_")) {
      const v = await productView(E, param.slice(2), 1, Number(user.balance_usd ?? 0));
      await sendMessage(chatId, v.text, v.kb);
      return;
    }
  }

  await sendMessage(chatId, await mainMenuText(E, user), mainMenuKeyboard(await loadMenuButtons()));
}

async function handleCallback(cq: any) {
  const from: TgUser = cq.from;
  const E = await loadEmoji();
  const chatId = cq.message?.chat?.id;
  const messageId = cq.message?.message_id;
  const data: string = cq.data ?? "";
  if (!chatId || !messageId) {
    await answerCallbackQuery(cq.id);
    return;
  }
  const user = await getOrCreateUser(from);
  if (user.is_blocked) {
    await answerCallbackQuery(cq.id, "Account restricted");
    return;
  }

  const edit = async (v: { text: string; kb: InlineButton[][] }) => {
    await editMessageText(chatId, messageId, v.text, v.kb);
  };

  try {
    if (data === "menu") {
      await edit({ text: await mainMenuText(E, user), kb: mainMenuKeyboard(await loadMenuButtons()) });
    } else if (data === "catalog") {
      await edit(await productsView(E));
    } else if (data.startsWith("cat:")) {
      await edit(await productsView(E, data.slice(4)));
    } else if (data === "noop") {
      // Quantity display button — nothing to do.
    } else if (data.startsWith("prod:")) {
      await edit(await productView(E, data.slice(5), 1, Number(user.balance_usd ?? 0)));
    } else if (data.startsWith("pq:")) {
      // pq:<productId>:<qty>
      const rest = data.slice(3);
      const ci = rest.lastIndexOf(":");
      await edit(await productView(E, rest.slice(0, ci), Number(rest.slice(ci + 1)), Number(user.balance_usd ?? 0)));
    } else if (data.startsWith("bn:")) {
      // bn:<productId>:<qty>
      const rest = data.slice(3);
      const ci = rest.lastIndexOf(":");
      await edit(await buyNowView(E, rest.slice(0, ci), Number(rest.slice(ci + 1))));
    } else if (data.startsWith("nt:")) {
      await edit(await noteView(E, data.slice(3), 1));
    } else if (data.startsWith("lk:")) {
      await edit(await copyLinkView(E, data.slice(3), 1));
    } else if (data.startsWith("cq:")) {
      const pid = data.slice(3);
      await setState(user.id, { awaiting: "custom_qty", productId: pid });
      await edit({
        text: `${ic(E.edit)}Send me the quantity you want to buy (e.g. 3).${sx(E.cart)}`,
        kb: [[{ text: `${ic(E.back)}Back`, callback_data: `prod:${pid}`, style: "danger" as const }]],
      });
    } else if (data.startsWith("bbq:")) {
      // bbq:<productId>:<qty>  (buy with balance)
      await answerCallbackQuery(cq.id, "Processing...");
      const rest = data.slice(4);
      const ci = rest.lastIndexOf(":");
      const v = await buyFromBalance(E, user, rest.slice(0, ci), Number(rest.slice(ci + 1)));
      await edit(v);
      return;
    } else if (data.startsWith("bcq:")) {
      // bcq:<productId>:<qty>  (pay with crypto)
      await answerCallbackQuery(cq.id, "Loading payment methods...");
      const rest = data.slice(4);
      const ci = rest.lastIndexOf(":");
      const v = await orderChooseMethod(E, user, rest.slice(0, ci), Number(rest.slice(ci + 1)));
      await edit(v);
      return;
    } else if (data.startsWith("buybal:")) {
      await answerCallbackQuery(cq.id, "Processing...");
      const v = await buyFromBalance(E, user, data.slice(7), 1);
      await edit(v);
      return;
    } else if (data.startsWith("buycrypto:")) {
      await answerCallbackQuery(cq.id, "Loading payment methods...");
      const v = await orderChooseMethod(E, user, data.slice(10), 1);
      await edit(v);
      return;
    } else if (data.startsWith("pmo:")) {
      // pmo:<productId>:<qty>:<methodKey>
      await answerCallbackQuery(cq.id, "Creating invoice...");
      const parts = data.slice(4).split(":");
      const methodKey = parts.pop() as PayMethodKey;
      const qty = Number(parts.pop());
      const productId = parts.join(":");
      const v = await createOrderInvoice(E, user, productId, qty, methodKey);
      await edit(v);
      return;
    } else if (data.startsWith("pmt:")) {
      // pmt:<amount>:<methodKey>
      await answerCallbackQuery(cq.id, "Creating invoice...");
      const rest = data.slice(4);
      const ci = rest.lastIndexOf(":");
      const v = await createTopupInvoice(E, user, Number(rest.slice(0, ci)), rest.slice(ci + 1) as PayMethodKey);
      await edit(v);
      return;
    } else if (data === "balance") {
      await edit(await balanceView(E, user.id));
    } else if (data === "orders") {
      await edit(await ordersView(E, user.id));
    } else if (data === "topup") {
      await edit(await topupView(E));
    } else if (data.startsWith("tu:")) {
      await answerCallbackQuery(cq.id, "Loading payment methods...");
      const v = await topupChooseMethod(E, user, Number(data.slice(3)));
      await edit(v);
      return;
    } else if (data === "tucustom") {
      await setState(user.id, { awaiting: "topup_amount" });
      await edit({
        text: `${ic(E.edit)}Send me the amount in USD you want to deposit (e.g. 35).${sx(E.deposit)}`,
        kb: [[{ text: `${ic(E.home)}Back`, callback_data: "menu", style: "danger" as const }]],
      });
    } else if (data === "checkpay" || data.startsWith("checkpay:")) {
      const payId = data.startsWith("checkpay:") ? data.slice(9) : "";
      await answerCallbackQuery(cq.id, "Checking your payment…");
      try {
        if (payId) {
          const { reconcilePayment } = await import("@/lib/bot/reconcile.server");
          await reconcilePayment(payId);
        } else {
          const { reconcileDeposits } = await import("@/lib/bot/reconcile.server");
          await reconcileDeposits({ onlyMethods: ["binance_pay"] });
        }
      } catch (e) {
        console.error("checkpay reconcile error", e);
      }

      // Look up the specific invoice this button belongs to so we never close it
      // prematurely. Only show success once the deposit has actually matched.
      if (payId) {
        const { data: pay } = await supabaseAdmin
          .from("payments")
          .select("status,kind")
          .eq("id", payId)
          .maybeSingle();

        if (pay && pay.status === "paid") {
          // Matched & delivered (deliverPaidPayment already sent the goods/credit).
          if (pay.kind === "order") {
            await edit({
              text: `${ic(E.party)}<b>Payment received!</b>${sx(E.success)}\n${ic(E.gift)}Your order has been delivered above.`,
              kb: [[{ text: `${ic(E.shop)}Shop`, callback_data: "catalog", style: "primary" as const }], [{ text: `${ic(E.home)}Menu`, callback_data: "menu", style: "danger" as const }]],
            });
          } else {
            await edit(await balanceView(E, user.id));
          }
          return;
        }

        if (pay && pay.status === "expired") {
          // The invoice timed out before payment arrived — guide them to retry.
          await edit({
            text: `${ic(E.warning)}<b>This invoice has expired.</b>\n\nIf you have already sent the payment, contact support and we'll credit it manually. Otherwise please create a new order.`,
            kb: [[{ text: `${ic(E.support)}Contact Support`, url: `https://t.me/${SUPPORT_USERNAME}` }], [{ text: `${ic(E.shop)}Shop`, callback_data: "catalog", style: "primary" as const }], [{ text: `${ic(E.home)}Menu`, callback_data: "menu", style: "danger" as const }]],
          });
          return;
        }

        // Still pending — keep the invoice fully intact so the user can retry,
        // and the unique amount/address stay valid. Just show a gentle toast.
        await sendMessage(
          cq.message.chat.id,
          `${ic(E.pending)}Payment check is running, but I do not see it on this invoice yet. Keep this invoice open and tap “I've paid” again in 1–2 minutes.`,
        );
        return;
      }

      // Legacy invoices without an attached id: fall back to the wallet view.
      await edit(await balanceView(E, user.id));
       return;
     } else if (data === "support") {
      await edit({ text: `${ic(E.support)}<b>Support</b>\n\n${supportText(E)}`, kb: [[{ text: `${ic(E.support)}Contact Support`, url: `https://t.me/${SUPPORT_USERNAME}` }], [{ text: `${ic(E.home)}Back`, callback_data: "menu", style: "danger" as const }]] });
    }
  } catch (err) {
    console.error("callback error", err);
    if (chatId) {
      await sendMessage(
        chatId,
        `${ic(E.warning)}Sorry, something went wrong. Please try again in a moment.`,
      ).catch(() => {});
    }
  }
  await answerCallbackQuery(cq.id);
}

// Runs a buyer-facing Telegram send without letting a failure bubble up.
// Delivery is already committed in the DB by the time we message the buyer, so
// a failed send (buyer blocked the bot, HTML parse issue, transient gateway
// error) must NOT abort the rest of the flow — especially the admin notification.
async function safeSend(fn: () => Promise<unknown>): Promise<void> {
  try {
    await fn();
  } catch (e) {
    console.error("deliverPaidPayment buyer send failed", e);
  }
}

// Called by the Binance webhook once a payment is confirmed.
export async function deliverPaidPayment(paymentId: string): Promise<void> {
  const E = await loadEmoji();
  const { data: payment } = await supabaseAdmin.from("payments").select("*").eq("id", paymentId).single();
  if (!payment) return;
  const { data: botUser } = await supabaseAdmin
    .from("bot_users")
    .select("telegram_id,username,first_name")
    .eq("id", payment.user_id)
    .single();
  const chatId = botUser?.telegram_id;
  if (!chatId) return;
  const who = adminUserLabel(botUser);

  if (payment.kind === "topup") {
    const newBalance = await supabaseAdmin.rpc("credit_balance", {
      p_user_id: payment.user_id,
      p_amount: payment.amount_usd,
      p_type: "topup",
      p_reference: `payment:${payment.merchant_trade_no}`,
    });
    await safeSend(() =>
      sendMessage(
        chatId,
        `${ic(E.party)}<b>Deposit received!</b>${sx(E.success)}\n${ic(E.deposit)}+${money(payment.amount_usd)} added.\n${ic(E.wallet)}New balance: <b>${money((newBalance.data as number) ?? 0)}</b>`,
        [[{ text: `${ic(E.shop)}Shop`, callback_data: "catalog", style: "primary" as const }]],
      ),
    );
    await notifyAdmins(
      `💰 <b>New deposit</b>\n👤 ${who}\n💵 Amount: <b>${money(payment.amount_usd)}</b>\n🏦 Method: ${escapeHtml(String(payment.method ?? "—"))}`,
    );
  } else if (payment.kind === "order" && payment.order_id) {
    // Manual-delivery products: mark the order paid (awaiting manual delivery)
    // instead of auto-delivering stock. The admin delivers from Admin → Orders.
    const { data: ord } = await (supabaseAdmin as any)
      .from("orders")
      .select("product_id")
      .eq("id", payment.order_id)
      .maybeSingle();
    let isManual = false;
    if (ord?.product_id) {
      const { data: prod } = await (supabaseAdmin as any)
        .from("products")
        .select("manual_delivery")
        .eq("id", ord.product_id)
        .maybeSingle();
      isManual = Boolean(prod?.manual_delivery);
    }
    if (isManual) {
      const { data: mres } = await (supabaseAdmin as any).rpc("reserve_manual_order", { p_order_id: payment.order_id });
      const mr = mres as any;
      await safeSend(() =>
        sendMessage(
          chatId,
          `${ic(E.party)}<b>Payment received!</b>${sx(E.success)}\n${ic(E.cart)}${escapeHtml(String(mr?.title ?? payment.method ?? "your order"))}\n\n${ic(E.clock)}This product is delivered manually. Our team will send it to you here shortly.`,
          [[{ text: `${ic(E.orders)}My Orders`, callback_data: "orders", style: "primary" as const }]],
        ),
      );
      await notifyAdmins(
        `🛒 <b>New MANUAL order (paid by crypto)</b>\n👤 ${who}\n📦 ${escapeHtml(String(mr?.title ?? "—"))}\n💵 Amount: <b>${money(payment.amount_usd)}</b>\n🏦 Method: ${escapeHtml(String(payment.method ?? "—"))}\n⏳ Awaiting manual delivery — open Admin → Orders to deliver.`,
      );
      return;
    }
    const { data: res } = await supabaseAdmin.rpc("fulfill_crypto_order", { p_order_id: payment.order_id });
    const r = res as any;
    if (r?.ok) {
      const itemCount = String(r.payload ?? "").split("\n").filter((l: string) => l.trim()).length;
      const shopKb: InlineButton[][] = [[{ text: `${ic(E.shop)}Shop`, callback_data: "catalog", style: "primary" as const }]];
      let deliveredAsFile = false;
      if (itemCount > FILE_DELIVERY_THRESHOLD) {
        try {
          await sendDocument(
            chatId,
            deliveryFilename(r.title),
            String(r.payload ?? ""),
            `${ic(E.party)}<b>Payment received — order delivered!</b>${sx(E.instant)}\n${ic(E.cart)}${escapeHtml(String(r.title ?? "—"))}\n${ic(E.gift)}Your ${itemCount} items are in the file above.`,
            shopKb,
          );
          deliveredAsFile = true;
        } catch (e) {
          console.error("deliverPaidPayment file delivery error", e);
        }
      }
      if (!deliveredAsFile) {
        await safeSend(() =>
          sendMessage(
            chatId,
            `${ic(E.party)}<b>Payment received — order delivered!</b>${sx(E.instant)}\n${ic(E.cart)}${escapeHtml(String(r.title ?? "—"))}\n\n${ic(E.gift)}<code>${escapeHtml(String(r.payload ?? ""))}</code>`,
            shopKb,
          ),
        );
      }
      await notifyAdmins(
        `🛒 <b>New order (paid)</b>\n👤 ${who}\n📦 ${escapeHtml(String(r.title ?? "—"))}\n💵 Amount: <b>${money(payment.amount_usd)}</b>\n🏦 Method: ${escapeHtml(String(payment.method ?? "—"))}`,
      );
    } else {
      await safeSend(() =>
        sendMessage(
          chatId,
          `${ic(E.success)}Payment received for <b>${escapeHtml(String(r?.title ?? "your order"))}</b>, but it is temporarily out of stock. Our team will deliver it shortly or refund you.`,
          [[{ text: `${ic(E.support)}Support`, callback_data: "support", style: "danger" as const }]],
        ),
      );
      await notifyAdmins(
        `⚠️ <b>Order paid but OUT OF STOCK</b>\n👤 ${who}\n📦 ${escapeHtml(String(r?.title ?? "your order"))}\n💵 Amount: <b>${money(payment.amount_usd)}</b>\nNeeds manual delivery or refund.`,
      );
    }
  }
}

// Builds a readable "@username (Name)" label for admin notifications.
function adminUserLabel(u: { username?: string | null; first_name?: string | null } | null | undefined): string {
  const name = u?.first_name ? escapeHtml(u.first_name) : "";
  const handle = u?.username ? `@${escapeHtml(u.username)}` : "";
  return [handle, name].filter(Boolean).join(" ") || "a customer";
}
