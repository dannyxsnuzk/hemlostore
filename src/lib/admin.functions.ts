import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { PAY_METHODS, PAY_METHOD_MAP, isPayMethodKey, validateAddress, type PayMethodKey } from "@/lib/pay/methods";

const EMOJI_STYLES = ["vibrant", "minimal", "monochrome", "custom"] as const;

// Default announcement sent to all users when new stock is added (if enabled).
// Placeholders: {product}, {stock}, {price}. The unicode emoji below are
// automatically swapped for the admin's animated custom emoji when the
// "custom" emoji style is active.
const DEFAULT_STOCK_BROADCAST =
  "🎉 <b>Restock alert!</b>\n\n📦 <b>{product}</b> is back in stock — <b>{stock}</b> available now.\n💵 Price: <b>{price}</b>\n\n🛍️ Tap <b>Shop</b> to grab yours before it's gone! ⚡";


async function assertAdmin(context: { supabase: any; userId: string }) {
  // Role check via service-role read of user_roles (the role-check helper now
  // lives in a private, non-API-exposed schema). userId is verified by middleware.
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin
    .from("user_roles")
    .select("id")
    .eq("user_id", context.userId)
    .eq("role", "admin")
    .maybeSingle();
  if (error || !data) throw new Error("Forbidden: admin only");
}

// Shared snapshot for the admin Payments card: every method (with its configured
// animated icon) plus the list of custom emoji the bot has captured so far.
async function loadPaymentsState(sb: any) {
  const { getPaymentsConfig: load } = await import("@/lib/pay/registry.server");
  const methods = await load();
  const { data } = await sb
    .from("bot_settings")
    .select("value")
    .eq("key", "emoji_captured")
    .maybeSingle();
  let capturedEmojis: Array<{ id: string; emoji: string; seen_at: string }> = [];
  try {
    capturedEmojis = data?.value ? (JSON.parse(data.value) as typeof capturedEmojis) : [];
  } catch {
    capturedEmojis = [];
  }
  return { methods, capturedEmojis };
}

// Claims the first admin role if none exists yet, then returns admin status.
export const getAdminStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin.rpc("claim_first_admin", {
      _user_id: context.userId,
    });
    if (error) throw new Error(error.message);
    return { isAdmin: Boolean(data) };
  });

export const getDashboardStats = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const sb = context.supabase;
    const [users, orders, delivered, products, stock] = await Promise.all([
      sb.from("bot_users").select("id", { count: "exact", head: true }),
      sb.from("orders").select("id", { count: "exact", head: true }),
      sb.from("orders").select("amount_usd").eq("status", "delivered"),
      sb.from("products").select("id", { count: "exact", head: true }).eq("is_active", true),
      sb.from("stock_items").select("id", { count: "exact", head: true }).eq("status", "available"),
    ]);
    const revenue = (delivered.data ?? []).reduce((s: number, o: any) => s + Number(o.amount_usd), 0);
    const { data: recent } = await sb
      .from("orders")
      .select("id,product_title,amount_usd,status,payment_method,created_at")
      .order("created_at", { ascending: false })
      .limit(8);
    return {
      totalUsers: users.count ?? 0,
      totalOrders: orders.count ?? 0,
      deliveredOrders: delivered.data?.length ?? 0,
      revenue,
      activeProducts: products.count ?? 0,
      availableStock: stock.count ?? 0,
      recentOrders: recent ?? [],
    };
  });

// ---------- Categories ----------
export const listCategories = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { data, error } = await context.supabase
      .from("categories")
      .select("*")
      .order("sort_order");
    if (error) throw new Error(error.message);
    return data;
  });

export const upsertCategory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id?: string; name: string; description?: string; sort_order?: number; is_active?: boolean }) =>
    z
      .object({
        id: z.string().uuid().optional(),
        name: z.string().min(1).max(120),
        description: z.string().max(2000).optional().nullable(),
        sort_order: z.number().int().optional(),
        is_active: z.boolean().optional(),
      })
      .parse(d),
  )
  .handler(async ({ context, data }) => {
    await assertAdmin(context);
    const payload = {
      name: data.name,
      description: data.description ?? null,
      sort_order: data.sort_order ?? 0,
      is_active: data.is_active ?? true,
    };
    const q = data.id
      ? context.supabase.from("categories").update(payload).eq("id", data.id).select().single()
      : context.supabase.from("categories").insert(payload).select().single();
    const { data: row, error } = await q;
    if (error) throw new Error(error.message);
    return row;
  });

export const deleteCategory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ context, data }) => {
    await assertAdmin(context);
    const { error } = await context.supabase.from("categories").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// ---------- Products ----------

// Custom (animated) emoji the bot has captured from messages — used to pick a
// product's animated icon in the admin UI.
export const getCapturedEmojis = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { data } = await context.supabase
      .from("bot_settings")
      .select("value")
      .eq("key", "emoji_captured")
      .maybeSingle();
    try {
      return data?.value
        ? (JSON.parse(data.value) as Array<{ id: string; emoji: string; seen_at: string }>)
        : [];
    } catch {
      return [];
    }
  });

export const listProducts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { data: products, error } = await context.supabase
      .from("products")
      .select("*, categories(name)")
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    // attach available stock counts
    const { data: stock } = await context.supabase
      .from("stock_items")
      .select("product_id")
      .eq("status", "available");
    const counts: Record<string, number> = {};
    for (const s of stock ?? []) counts[s.product_id] = (counts[s.product_id] ?? 0) + 1;
    return (products ?? []).map((p: any) => ({ ...p, available_stock: counts[p.id] ?? 0 }));
  });

export const upsertProduct = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: {
      id?: string;
      title: string;
      description?: string | null;
      category_id?: string | null;
      price_usd: number;
      product_type: "account" | "key" | "code" | "subscription";
      subscription_days?: number | null;
      warranty?: string | null;
      note?: string | null;
      icon_id?: string | null;
      is_active?: boolean;
      sort_order?: number;
      manual_delivery?: boolean;
      manual_stock?: number;
    }) =>
      z
        .object({
          id: z.string().uuid().optional(),
          title: z.string().min(1).max(200),
          description: z.string().max(4000).optional().nullable(),
          category_id: z.string().uuid().optional().nullable(),
          price_usd: z.number().min(0).max(1000000),
          product_type: z.enum(["account", "key", "code", "subscription"]),
          subscription_days: z.number().int().min(1).max(36500).optional().nullable(),
          warranty: z.string().max(200).optional().nullable(),
          note: z.string().max(4000).optional().nullable(),
          icon_id: z.string().max(40).optional().nullable(),
          is_active: z.boolean().optional(),
          sort_order: z.number().int().optional(),
          manual_delivery: z.boolean().optional(),
          manual_stock: z.number().int().min(0).max(1000000).optional(),
        })
        .parse(d),
  )
  .handler(async ({ context, data }) => {
    await assertAdmin(context);
    const iconId = String(data.icon_id ?? "").trim();
    const payload = {
      title: data.title,
      description: data.description ?? null,
      category_id: data.category_id ?? null,
      price_usd: data.price_usd,
      product_type: data.product_type,
      subscription_days: data.product_type === "subscription" ? data.subscription_days ?? null : null,
      warranty: data.warranty?.trim() ? data.warranty.trim() : null,
      note: data.note?.trim() ? data.note.trim() : null,
      icon_id: /^\d+$/.test(iconId) ? iconId : null,
      is_active: data.is_active ?? true,
      sort_order: data.sort_order ?? 0,
      manual_delivery: data.manual_delivery ?? false,
      manual_stock: data.manual_delivery ? data.manual_stock ?? 0 : 0,
    };
    const table = context.supabase.from("products") as any;
    const q = data.id
      ? table.update(payload).eq("id", data.id).select().single()
      : table.insert(payload).select().single();
    const { data: row, error } = await q;
    if (error) throw new Error(error.message);
    return row;
  });

export const deleteProduct = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ context, data }) => {
    await assertAdmin(context);
    const { error } = await context.supabase.from("products").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// ---------- Stock ----------
export const listStock = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { productId: string }) => z.object({ productId: z.string().uuid() }).parse(d))
  .handler(async ({ context, data }) => {
    await assertAdmin(context);
    const { data: rows, error } = await context.supabase
      .from("stock_items")
      .select("id,payload,status,sold_at,created_at")
      .eq("product_id", data.productId)
      .order("created_at", { ascending: false })
      .limit(500);
    if (error) throw new Error(error.message);
    return rows;
  });

export const addStock = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { productId: string; items: string[] }) =>
    z.object({ productId: z.string().uuid(), items: z.array(z.string().min(1)).min(1).max(5000) }).parse(d),
  )
  .handler(async ({ context, data }) => {
    await assertAdmin(context);
    const rows = data.items
      .map((p) => p.trim())
      .filter(Boolean)
      .map((payload) => ({ product_id: data.productId, payload }));
    if (rows.length === 0) return { added: 0 };
    const { error } = await context.supabase.from("stock_items").insert(rows);
    if (error) throw new Error(error.message);

    // Auto-announce the restock to all bot users when enabled.
    let broadcast: { total: number; sent: number; failed: number } | null = null;
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: settings } = await supabaseAdmin
        .from("bot_settings")
        .select("key,value")
        .in("key", ["stock_broadcast_enabled", "stock_broadcast_template"]);
      const sMap: Record<string, string> = {};
      for (const r of (settings ?? []) as Array<{ key: string; value: string }>) sMap[r.key] = r.value;

      if (sMap.stock_broadcast_enabled === "on") {
        const { data: product } = await supabaseAdmin
          .from("products")
          .select("title,price_usd")
          .eq("id", data.productId)
          .maybeSingle();
        const { count } = await supabaseAdmin
          .from("stock_items")
          .select("id", { count: "exact", head: true })
          .eq("product_id", data.productId)
          .eq("status", "available");

        const template = (sMap.stock_broadcast_template || DEFAULT_STOCK_BROADCAST).trim() || DEFAULT_STOCK_BROADCAST;
        const price =
          product?.price_usd != null ? `$${Number(product.price_usd).toFixed(2)}` : "";
        const text = template
          .replaceAll("{product}", product?.title ?? "this product")
          .replaceAll("{stock}", String(count ?? rows.length))
          .replaceAll("{price}", price);

        const { broadcastToAllUsers } = await import("@/lib/telegram.server");
        broadcast = await broadcastToAllUsers(text);
      }
    } catch (err) {
      console.error("stock restock broadcast failed", err);
    }

    return { added: rows.length, broadcast };
  });

export const deleteStockItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ context, data }) => {
    await assertAdmin(context);
    const { error } = await context.supabase
      .from("stock_items")
      .delete()
      .eq("id", data.id)
      .eq("status", "available");
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// ---------- Orders ----------
export const listOrders = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { data, error } = await context.supabase
      .from("orders")
      .select("*, bot_users(telegram_id,username)")
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) throw new Error(error.message);
    return data;
  });

// Manually deliver a paid order: send the content to the buyer via the bot,
// then mark the order delivered. Works for manual-delivery products and for
// any order awaiting fulfilment (e.g. crypto paid but out of stock).
export const deliverManualOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; payload: string }) =>
    z.object({ id: z.string().uuid(), payload: z.string().min(1).max(8000) }).parse(d),
  )
  .handler(async ({ context, data }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: order, error: oErr } = await (supabaseAdmin as any)
      .from("orders")
      .select("id,status,product_title,quantity,user_id,bot_users(telegram_id)")
      .eq("id", data.id)
      .maybeSingle();
    if (oErr) throw new Error(oErr.message);
    if (!order) throw new Error("Order not found");
    if (order.status === "delivered") throw new Error("This order is already delivered");
    const chatId = order.bot_users?.telegram_id;
    if (!chatId) throw new Error("Buyer's Telegram is not available");

    const { sendMessage } = await import("@/lib/telegram.server");
    const qtyLabel = order.quantity > 1 ? ` ×${order.quantity}` : "";
    const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    await sendMessage(
      chatId,
      `🎉 <b>Your order has been delivered!</b>\n🛒 ${escape(String(order.product_title ?? "Order"))}${qtyLabel}\n\n🎁 <code>${escape(data.payload)}</code>`,
      [[{ text: "🛍️ Shop", callback_data: "catalog", style: "primary" as const }]],
    );

    const { data: res, error: rErr } = await (supabaseAdmin as any).rpc("fulfill_manual_order", {
      p_order_id: data.id,
      p_payload: data.payload,
    });
    if (rErr) throw new Error(rErr.message);
    if (!res?.ok) throw new Error(String(res?.error ?? "Could not mark delivered"));
    return { ok: true };
  });


// ---------- Users ----------
export const listUsers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { data, error } = await context.supabase
      .from("bot_users")
      .select("id,telegram_id,username,first_name,balance_usd,is_blocked,created_at")
      .order("created_at", { ascending: false })
      .limit(500);
    if (error) throw new Error(error.message);
    return data;
  });

export const setUserBlocked = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; blocked: boolean }) =>
    z.object({ id: z.string().uuid(), blocked: z.boolean() }).parse(d),
  )
  .handler(async ({ context, data }) => {
    await assertAdmin(context);
    const { error } = await context.supabase
      .from("bot_users")
      .update({ is_blocked: data.blocked })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const adjustBalance = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; amount: number; note?: string }) =>
    z.object({ id: z.string().uuid(), amount: z.number().min(-100000).max(100000), note: z.string().max(200).optional() }).parse(d),
  )
  .handler(async ({ context, data }) => {
    await assertAdmin(context);
    // credit_balance is server-only; use the service role after verifying admin.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: balance, error } = await supabaseAdmin.rpc("credit_balance", {
      p_user_id: data.id,
      p_amount: data.amount,
      p_type: "admin_adjust",
      p_reference: data.note ?? "admin adjustment",
    });
    if (error) throw new Error(error.message);
    return { balance };
  });

// ---------- Bot settings ----------
export const getBotSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { data, error } = await (context.supabase as any)
      .from("bot_settings")
      .select("key,value");
    if (error) throw new Error(error.message);
    const map: Record<string, string> = {};
    for (const row of (data ?? []) as Array<{ key: string; value: string }>) map[row.key] = row.value;
    const emojiStyle = EMOJI_STYLES.includes(map.emoji_style as any) ? map.emoji_style : "vibrant";

    const safeParse = <T,>(value: unknown, fallback: T): T => {
      if (typeof value !== "string" || !value.trim()) return fallback;
      try {
        return JSON.parse(value) as T;
      } catch {
        return fallback;
      }
    };

    const customEmojiMap = safeParse<Record<string, string>>(map.emoji_custom_map, {});
    const capturedEmojis = safeParse<
      Array<{ id: string; emoji: string; seen_at: string }>
    >(map.emoji_captured, []);

    const MENU_BUTTON_DEFAULTS: Record<
      string,
      { emoji: string; text: string; style?: "primary" | "success" | "danger" }
    > = {
      shop: { emoji: "🛍️", text: "Shop", style: "primary" },
      wallet: { emoji: "👛", text: "Wallet", style: "success" },
      deposit: { emoji: "💵", text: "Deposit", style: "primary" },
      orders: { emoji: "📦", text: "My Orders", style: "success" },
      support: { emoji: "🤝", text: "Support", style: "danger" },
    };
    const isStyle = (v: unknown): v is "primary" | "success" | "danger" =>
      v === "primary" || v === "success" || v === "danger";
    const savedButtons = safeParse<
      Record<string, { emoji?: string; text?: string; iconId?: string; style?: string }>
    >(map.menu_buttons, {});
    const menuButtons: Record<
      string,
      { emoji: string; text: string; iconId?: string; style?: "primary" | "success" | "danger" }
    > = {};
    for (const key of Object.keys(MENU_BUTTON_DEFAULTS)) {
      const def = MENU_BUTTON_DEFAULTS[key];
      const ov = savedButtons[key] ?? {};
      const iconId = typeof ov.iconId === "string" && /^\d+$/.test(ov.iconId) ? ov.iconId : "";
      menuButtons[key] = {
        emoji: typeof ov.emoji === "string" ? ov.emoji : def.emoji,
        text: typeof ov.text === "string" && ov.text.trim() ? ov.text : def.text,
        iconId,
        style: isStyle(ov.style) ? ov.style : def.style,
      };
    }


    const WELCOME_DEFAULTS = {
      storeName: "Our Digital Store",
      tagline:
        "We offer premium digital products at the best prices. Fast, secure, and fully automated delivery.",
      features: [
        { emoji: "🛍️", title: "Shop", desc: "Browse & buy products" },
        { emoji: "💵", title: "Deposit", desc: "Add funds to your wallet" },
        { emoji: "👤", title: "My Profile", desc: "Balance, orders & settings" },
        { emoji: "🆘", title: "Support", desc: "Get help" },
        { emoji: "⭐", title: "Refer & Earn", desc: "Invite friends & earn rewards" },
      ],
    };
    const savedWelcome = safeParse<{
      storeName?: string;
      tagline?: string;
      features?: Array<{ emoji?: string; title?: string; desc?: string; iconId?: string }>;
    }>(map.welcome_config, {});
    const welcomeConfig = {
      storeName:
        typeof savedWelcome.storeName === "string" && savedWelcome.storeName.trim()
          ? savedWelcome.storeName
          : WELCOME_DEFAULTS.storeName,
      tagline:
        typeof savedWelcome.tagline === "string" && savedWelcome.tagline.trim()
          ? savedWelcome.tagline
          : WELCOME_DEFAULTS.tagline,
      features:
        Array.isArray(savedWelcome.features) && savedWelcome.features.length
          ? savedWelcome.features.map((f) => {
              const iconId = String(f?.iconId ?? "").trim();
              return {
                emoji: String(f?.emoji ?? ""),
                title: String(f?.title ?? ""),
                desc: String(f?.desc ?? ""),
                iconId: /^\d+$/.test(iconId) ? iconId : "",
              };
            })
          : WELCOME_DEFAULTS.features.map((f) => ({ ...f, iconId: "" })),
    };

    const depositAddress = typeof map.crypto_deposit_address === "string" ? map.crypto_deposit_address.trim() : "";

    const maintenanceMode = map.maintenance_mode === "on" || map.maintenance_mode === "true";
    const maintenanceMessage =
      typeof map.maintenance_message === "string" ? map.maintenance_message : "";

    const adminNotifyChatId =
      typeof map.admin_notify_chat_id === "string" ? map.admin_notify_chat_id : "";

    const stockBroadcastEnabled = map.stock_broadcast_enabled === "on";
    const stockBroadcastTemplate =
      typeof map.stock_broadcast_template === "string" && map.stock_broadcast_template.trim()
        ? map.stock_broadcast_template
        : DEFAULT_STOCK_BROADCAST;

    return {
      emojiStyle,
      customEmojiMap,
      capturedEmojis,
      menuButtons,
      welcomeConfig,
      depositAddress,
      maintenanceMode,
      maintenanceMessage,
      adminNotifyChatId,
      stockBroadcastEnabled,
      stockBroadcastTemplate,
    };
  });

export const setMaintenanceMode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { enabled: boolean; message?: string }) =>
    z.object({ enabled: z.boolean(), message: z.string().trim().max(1000).optional() }).parse(d),
  )
  .handler(async ({ context, data }) => {
    await assertAdmin(context);
    const sb = context.supabase as any;
    const rows = [{ key: "maintenance_mode", value: data.enabled ? "on" : "off" }];
    if (typeof data.message === "string") {
      rows.push({ key: "maintenance_message", value: data.message });
    }
    const { error } = await sb.from("bot_settings").upsert(rows, { onConflict: "key" });
    if (error) throw new Error(error.message);
    return { maintenanceMode: data.enabled, maintenanceMessage: data.message ?? "" };
  });

export const setAdminNotifyChatId = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { chatId: string }) =>
    z.object({ chatId: z.string().trim().max(500) }).parse(d),
  )
  .handler(async ({ context, data }) => {
    await assertAdmin(context);
    // Keep only valid numeric chat IDs (comma/space/newline separated).
    const cleaned = data.chatId
      .split(/[\s,]+/)
      .map((s) => s.trim())
      .filter((s) => /^-?\d+$/.test(s))
      .join(", ");
    const sb = context.supabase as any;
    const { error } = await sb
      .from("bot_settings")
      .upsert({ key: "admin_notify_chat_id", value: cleaned }, { onConflict: "key" });
    if (error) throw new Error(error.message);
    return { adminNotifyChatId: cleaned };
  });

// Saves the auto-restock-broadcast config: whether to announce, and the message
// template (placeholders {product}, {stock}, {price}; HTML + custom emoji supported).
export const setStockBroadcast = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { enabled: boolean; template?: string }) =>
    z.object({ enabled: z.boolean(), template: z.string().trim().max(4000).optional() }).parse(d),
  )
  .handler(async ({ context, data }) => {
    await assertAdmin(context);
    const sb = context.supabase as any;
    const rows: Array<{ key: string; value: string }> = [
      { key: "stock_broadcast_enabled", value: data.enabled ? "on" : "off" },
    ];
    if (typeof data.template === "string") {
      rows.push({ key: "stock_broadcast_template", value: data.template });
    }
    const { error } = await sb.from("bot_settings").upsert(rows, { onConflict: "key" });
    if (error) throw new Error(error.message);
    return {
      stockBroadcastEnabled: data.enabled,
      stockBroadcastTemplate:
        typeof data.template === "string" && data.template.trim()
          ? data.template
          : DEFAULT_STOCK_BROADCAST,
    };
  });




// Basic TRON (Base58) address shape: starts with 'T', 34 chars, base58 alphabet.
const TRON_ADDRESS_RE = /^T[1-9A-HJ-NP-Za-km-z]{33}$/;

export const setDepositAddress = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { address: string }) =>
    z.object({ address: z.string().trim().max(64) }).parse(d),
  )
  .handler(async ({ context, data }) => {
    await assertAdmin(context);
    const address = data.address.trim();
    if (address && !TRON_ADDRESS_RE.test(address)) {
      throw new Error("That doesn't look like a TRON (TRC20) address. It should start with 'T' and be 34 characters.");
    }
    const { error } = await (context.supabase as any)
      .from("bot_settings")
      .upsert({ key: "crypto_deposit_address", value: address }, { onConflict: "key" });
    if (error) throw new Error(error.message);
    return { depositAddress: address };
  });

export const setWelcomeConfig = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: {
      storeName: string;
      tagline: string;
      features: Array<{ emoji: string; title: string; desc: string; iconId?: string }>;
    }) =>
      z
        .object({
          storeName: z.string().max(80),
          tagline: z.string().max(600),
          features: z
            .array(
              z.object({
                emoji: z.string().max(16),
                title: z.string().max(60),
                desc: z.string().max(120),
                iconId: z.string().optional(),
              }),
            )
            .max(10),
        })
        .parse(d),
  )
  .handler(async ({ context, data }) => {
    await assertAdmin(context);
    const cleaned = {
      storeName: data.storeName.trim().slice(0, 80),
      tagline: data.tagline.trim().slice(0, 600),
      features: data.features
        .filter((f) => f.title.trim() || f.desc.trim())
        .slice(0, 10)
        .map((f) => {
          const iconId = String(f.iconId ?? "").trim();
          return {
            emoji: f.emoji.slice(0, 16),
            title: f.title.slice(0, 60),
            desc: f.desc.slice(0, 120),
            ...(/^\d+$/.test(iconId) ? { iconId } : {}),
          };
        }),
    };
    const { error } = await (context.supabase as any)
      .from("bot_settings")
      .upsert({ key: "welcome_config", value: JSON.stringify(cleaned) }, { onConflict: "key" });
    if (error) throw new Error(error.message);
    return { welcomeConfig: cleaned };
  });

export const setMenuButtons = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: {
      buttons: Record<
        string,
        { emoji: string; text: string; iconId?: string; style?: string }
      >;
    }) =>
      z
        .object({
          buttons: z.record(
            z.string(),
            z.object({
              emoji: z.string(),
              text: z.string(),
              iconId: z.string().optional(),
              style: z.enum(["primary", "success", "danger"]).optional(),
            }),
          ),
        })
        .parse(d),
  )
  .handler(async ({ context, data }) => {
    await assertAdmin(context);
    const allowed = ["shop", "wallet", "deposit", "orders", "support"];
    const cleaned: Record<
      string,
      { emoji: string; text: string; iconId?: string; style?: "primary" | "success" | "danger" }
    > = {};
    for (const key of allowed) {
      const b = data.buttons[key];
      if (!b) continue;
      const iconId = String(b.iconId ?? "").trim();
      const style = b.style;
      cleaned[key] = {
        emoji: String(b.emoji ?? "").slice(0, 16),
        text: String(b.text ?? "").slice(0, 40),
        ...(/^\d+$/.test(iconId) ? { iconId } : {}),
        ...(style === "primary" || style === "success" || style === "danger" ? { style } : {}),
      };
    }

    const { error } = await (context.supabase as any)
      .from("bot_settings")
      .upsert({ key: "menu_buttons", value: JSON.stringify(cleaned) }, { onConflict: "key" });
    if (error) throw new Error(error.message);
    return { menuButtons: cleaned };
  });

export const setEmojiStyle = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { style: (typeof EMOJI_STYLES)[number] }) =>
    z.object({ style: z.enum(EMOJI_STYLES) }).parse(d),
  )
  .handler(async ({ context, data }) => {
    await assertAdmin(context);
    const { error } = await (context.supabase as any)
      .from("bot_settings")
      .upsert({ key: "emoji_style", value: data.style }, { onConflict: "key" });
    if (error) throw new Error(error.message);
    return { emojiStyle: data.style };
  });

export const setCustomEmojiMap = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { map: Record<string, string> }) =>
    z
      .object({
        // base emoji char -> custom_emoji_id (numeric string). Empty values are dropped.
        map: z.record(z.string(), z.string()),
      })
      .parse(d),
  )
  .handler(async ({ context, data }) => {
    await assertAdmin(context);
    const cleaned: Record<string, string> = {};
    for (const [ch, id] of Object.entries(data.map)) {
      const trimmed = String(id ?? "").trim();
      if (/^\d+$/.test(trimmed)) cleaned[ch] = trimmed;
    }
    const { error } = await (context.supabase as any)
      .from("bot_settings")
      .upsert(
        { key: "emoji_custom_map", value: JSON.stringify(cleaned) },
        { onConflict: "key" },
      );
    if (error) throw new Error(error.message);
    return { customEmojiMap: cleaned };
  });



// ---------- Payment methods ----------
const PAY_METHOD_KEYS = PAY_METHODS.map((m) => m.key) as [PayMethodKey, ...PayMethodKey[]];

// Snapshot of every payment method with enabled/address/ready state.
export const getPaymentsConfig = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    return loadPaymentsState(context.supabase as any);
  });

// Enable/disable a method and (optionally) set its deposit address.
export const setPaymentMethod = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { key: string; enabled: boolean; address?: string }) =>
    z
      .object({
        key: z.string().refine(isPayMethodKey, "Unknown payment method"),
        enabled: z.boolean(),
        address: z.string().trim().max(120).optional(),
      })
      .parse(d),
  )
  .handler(async ({ context, data }) => {
    await assertAdmin(context);
    const key = data.key as PayMethodKey;
    const meta = PAY_METHOD_MAP[key];
    const sb = context.supabase as any;

    if (data.address !== undefined && meta.addressKey) {
      const addr = data.address.trim();
      if (addr && !validateAddress(key, addr)) {
        throw new Error(`That doesn't look like a valid ${meta.network} address.`);
      }
      const { error } = await sb
        .from("bot_settings")
        .upsert({ key: meta.addressKey, value: addr }, { onConflict: "key" });
      if (error) throw new Error(error.message);
      // Keep the legacy TRC20 key mirrored for backwards compatibility.
      if (key === "usdt_trc20") {
        await sb.from("bot_settings").upsert({ key: "crypto_deposit_address", value: addr }, { onConflict: "key" });
      }
    }

    // Update the enabled CSV.
    const { data: row } = await sb.from("bot_settings").select("value").eq("key", "pay_enabled_methods").maybeSingle();
    const set = new Set(
      String(row?.value ?? "")
        .split(",")
        .map((s: string) => s.trim())
        .filter(Boolean),
    );
    if (data.enabled) set.add(key);
    else set.delete(key);
    const { error: e2 } = await sb
      .from("bot_settings")
      .upsert({ key: "pay_enabled_methods", value: Array.from(set).join(",") }, { onConflict: "key" });
    if (e2) throw new Error(e2.message);

    const { invalidatePayCache } = await import("@/lib/pay/registry.server");
    invalidatePayCache();
    return loadPaymentsState(sb);
  });

// Assign (or clear) a custom animated emoji shown before a payment method name in
// the bot's deposit/checkout picker. iconId is a Telegram custom_emoji_id (numeric
// string); pass an empty string to remove it and fall back to the static emoji.
export const setPaymentIcon = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { key: string; iconId: string }) =>
    z
      .object({
        key: z.string().refine(isPayMethodKey, "Unknown payment method"),
        iconId: z.string().trim().max(40),
      })
      .parse(d),
  )
  .handler(async ({ context, data }) => {
    await assertAdmin(context);
    const sb = context.supabase as any;
    const { data: row } = await sb
      .from("bot_settings")
      .select("value")
      .eq("key", "pay_method_icons")
      .maybeSingle();
    let map: Record<string, string> = {};
    try {
      map = row?.value ? (JSON.parse(row.value) as Record<string, string>) : {};
    } catch {
      map = {};
    }
    if (data.iconId && /^\d+$/.test(data.iconId)) map[data.key] = data.iconId;
    else delete map[data.key];
    const { error } = await sb
      .from("bot_settings")
      .upsert({ key: "pay_method_icons", value: JSON.stringify(map) }, { onConflict: "key" });
    if (error) throw new Error(error.message);
    const { invalidatePayCache } = await import("@/lib/pay/registry.server");
    invalidatePayCache();
    return loadPaymentsState(sb);
  });

// Live reachability test for a method from the server runtime (the deployed Worker).
export const testPaymentConnection = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { key: string }) =>
    z.object({ key: z.string().refine(isPayMethodKey, "Unknown payment method") }).parse(d),
  )
  .handler(async ({ context, data }) => {
    await assertAdmin(context);
    const key = data.key as PayMethodKey;
    const meta = PAY_METHOD_MAP[key];
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    let address = "";
    if (meta.addressKey) {
      const { data: row } = await supabaseAdmin
        .from("bot_settings")
        .select("value")
        .eq("key", meta.addressKey)
        .maybeSingle();
      address = String(row?.value ?? "").trim();
      if (!address) return { ok: false, error: "No deposit address set for this method yet." };
    }
    if (meta.secrets) {
      const missing = meta.secrets.filter((s) => !process.env[s]);
      if (missing.length) return { ok: false, error: `Missing API key(s): ${missing.join(", ")}.` };
    }

    try {
      const { getIncomingTransfers } = await import("@/lib/pay/verifiers.server");
      const list = await getIncomingTransfers(key, address || undefined);
      return { ok: true, count: list.length };
    } catch (err: any) {
      return { ok: false, error: String(err?.message ?? err).slice(0, 240) };
    }
  });

// ---------- Broadcast ----------
// Sends a single message to every (non-blocked) bot user inside Telegram.
export const broadcastMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { text: string; includeBlocked?: boolean }) =>
    z
      .object({
        text: z.string().trim().min(1, "Message cannot be empty.").max(4000),
        includeBlocked: z.boolean().optional(),
      })
      .parse(d),
  )
  .handler(async ({ context, data }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { sendMessage } = await import("@/lib/telegram.server");

    let query = supabaseAdmin.from("bot_users").select("telegram_id");
    if (!data.includeBlocked) query = query.eq("is_blocked", false);
    const { data: users, error } = await query;
    if (error) throw new Error(error.message);

    const ids = Array.from(
      new Set(
        ((users ?? []) as Array<{ telegram_id: number | string | null }>)
          .map((u) => u.telegram_id)
          .filter((id): id is number | string => id != null),
      ),
    );

    let sent = 0;
    let failed = 0;
    // Telegram allows ~30 messages/sec to different users. Send in small
    // batches with a short pause to stay well under the limit.
    const BATCH = 25;
    for (let i = 0; i < ids.length; i += BATCH) {
      const slice = ids.slice(i, i + BATCH);
      const results = await Promise.allSettled(slice.map((id) => sendMessage(id, data.text)));
      for (const r of results) {
        if (r.status === "fulfilled") sent++;
        else failed++;
      }
      if (i + BATCH < ids.length) await new Promise((res) => setTimeout(res, 1100));
    }

    return { total: ids.length, sent, failed };
  });
