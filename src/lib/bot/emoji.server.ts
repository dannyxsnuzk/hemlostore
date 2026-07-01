// Server-only emoji theme resolver for the Telegram bot.
// The active style is an admin setting stored in public.bot_settings (key = "emoji_style").
// The "custom" style overlays Telegram Premium custom (animated) emoji on top of the
// vibrant base, mapping each base emoji character to a custom_emoji_id provided by the admin.
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export type EmojiStyle = "vibrant" | "minimal" | "monochrome" | "custom";

export const EMOJI_STYLES: EmojiStyle[] = ["vibrant", "minimal", "monochrome", "custom"];

// All emoji "tokens" used across the bot. Empty string = no icon for that style.
export type EmojiMap = {
  store: string;
  shop: string;
  wallet: string;
  deposit: string;
  orders: string;
  support: string;
  sparkle: string;
  cart: string;
  gem: string;
  instant: string;
  back: string;
  home: string;
  category: string;
  price: string;
  stock: string;
  crypto: string;
  success: string;
  error: string;
  warning: string;
  sad: string;
  party: string;
  gift: string;
  empty: string;
  pending: string;
  refunded: string;
  clock: string;
  chart: string;
  up: string;
  down: string;
  note: string;
  invoice: string;
  edit: string;
  money: string;
  blocked: string;
  point: string;
  warranty: string;
  qty: string;
  refresh: string;
  link: string;
};

const STYLES: Record<Exclude<EmojiStyle, "custom">, EmojiMap> = {
  // Colorful, lively — the default look.
  vibrant: {
    store: "🏪",
    shop: "🛍️",
    wallet: "👛",
    deposit: "💵",
    orders: "📦",
    support: "🤝",
    sparkle: "✨",
    cart: "🛒",
    gem: "💎",
    instant: "⚡",
    back: "🔙",
    home: "🏠",
    category: "🗂️",
    price: "💵",
    stock: "📦",
    crypto: "💳",
    success: "✅",
    error: "❌",
    warning: "⚠️",
    sad: "😔",
    party: "🎉",
    gift: "🎁",
    empty: "📭",
    pending: "⏳",
    refunded: "↩️",
    clock: "⏳",
    chart: "📊",
    up: "🟢",
    down: "🔴",
    note: "🗒️",
    invoice: "🧾",
    edit: "✏️",
    money: "💰",
    blocked: "⛔",
    point: "👉",
    warranty: "🛡️",
    qty: "🧮",
    refresh: "🔄",
    link: "🔗",
  },
  // Clean and calm — a few flat emojis only, no decorative ones.
  minimal: {
    store: "🛍",
    shop: "🛍",
    wallet: "💰",
    deposit: "💳",
    orders: "📦",
    support: "💬",
    sparkle: "",
    cart: "",
    gem: "",
    instant: "",
    back: "←",
    home: "⌂",
    category: "",
    price: "",
    stock: "",
    crypto: "💳",
    success: "✓",
    error: "✕",
    warning: "!",
    sad: "",
    party: "",
    gift: "",
    empty: "",
    pending: "…",
    refunded: "↩",
    clock: "",
    chart: "",
    up: "+",
    down: "−",
    note: "",
    invoice: "",
    edit: "✎",
    money: "💰",
    blocked: "✕",
    point: "",
    warranty: "🛡",
    qty: "",
    refresh: "↻",
    link: "",
  },
  // Black & white text symbols only — no colored emoji.
  monochrome: {
    store: "▪",
    shop: "▸",
    wallet: "◈",
    deposit: "+",
    orders: "▣",
    support: "✉",
    sparkle: "",
    cart: "▸",
    gem: "◆",
    instant: "»",
    back: "‹",
    home: "⌂",
    category: "▫",
    price: "$",
    stock: "#",
    crypto: "▸",
    success: "✓",
    error: "✕",
    warning: "!",
    sad: "",
    party: "★",
    gift: "◆",
    empty: "∅",
    pending: "…",
    refunded: "↩",
    clock: "◷",
    chart: "▦",
    up: "▲",
    down: "▼",
    note: "▤",
    invoice: "▤",
    edit: "✎",
    money: "◈",
    blocked: "⊘",
    point: "▸",
    warranty: "◇",
    qty: "#",
    refresh: "↻",
    link: "↗",
  },
};

// The unique base emoji characters the bot uses (from the vibrant style).
// These are the slots an admin can replace with Telegram custom (animated) emoji.
export const CUSTOM_EMOJI_SLOTS: { key: string; label: string; emoji: string }[] = [
  { key: "store", label: "Store", emoji: "🏪" },
  { key: "shop", label: "Shop", emoji: "🛍️" },
  { key: "cart", label: "Cart", emoji: "🛒" },
  { key: "wallet", label: "Wallet", emoji: "👛" },
  { key: "money", label: "Money", emoji: "💰" },
  { key: "deposit", label: "Cash / Deposit", emoji: "💵" },
  { key: "crypto", label: "Card / Crypto", emoji: "💳" },
  { key: "gem", label: "Gem", emoji: "💎" },
  { key: "orders", label: "Orders / Package", emoji: "📦" },
  { key: "support", label: "Support", emoji: "🤝" },
  { key: "sparkle", label: "Sparkle", emoji: "✨" },
  { key: "instant", label: "Lightning", emoji: "⚡" },
  { key: "party", label: "Party", emoji: "🎉" },
  { key: "gift", label: "Gift", emoji: "🎁" },
  { key: "success", label: "Success", emoji: "✅" },
  { key: "error", label: "Error", emoji: "❌" },
  { key: "warning", label: "Warning", emoji: "⚠️" },
  { key: "pending", label: "Pending", emoji: "⏳" },
  { key: "chart", label: "Chart", emoji: "📊" },
  { key: "up", label: "Up / Credit", emoji: "🟢" },
  { key: "down", label: "Down / Debit", emoji: "🔴" },
  { key: "invoice", label: "Invoice", emoji: "🧾" },
  { key: "home", label: "Home", emoji: "🏠" },
  { key: "back", label: "Back", emoji: "🔙" },
  { key: "point", label: "Pointer", emoji: "👉" },
  { key: "category", label: "Category", emoji: "🗂️" },
  { key: "blocked", label: "Blocked", emoji: "⛔" },
  { key: "warranty", label: "Warranty / Shield", emoji: "🛡️" },
  { key: "qty", label: "Quantity", emoji: "🧮" },
  { key: "refresh", label: "Refresh", emoji: "🔄" },
  { key: "link", label: "Link", emoji: "🔗" },
];

export type CustomEmojiMap = Record<string, string>; // base emoji char -> custom_emoji_id
export type CapturedEmoji = { id: string; emoji: string; seen_at: string };

// ---------- Main menu button labels (emoji + text the user sees on /start) ----------
export type MenuButtonKey = "shop" | "wallet" | "deposit" | "orders" | "support";
// iconId = Telegram custom_emoji_id shown as an animated icon before the label
// (Bot API 9.4+). Requires the bot owner to have Telegram Premium.
// style = colored button background (Bot API 9.4+). Telegram only supports
// "primary" (blue), "success" (green) and "danger" (red); omit for the default look.
export type ButtonStyle = "primary" | "success" | "danger";
export const BUTTON_STYLES: ButtonStyle[] = ["primary", "success", "danger"];
export type MenuButton = { emoji: string; text: string; iconId?: string; style?: ButtonStyle };
export type MenuButtons = Record<MenuButtonKey, MenuButton>;

export const MENU_BUTTON_ORDER: MenuButtonKey[] = ["shop", "wallet", "deposit", "orders", "support"];

// A warm, premium-feeling colorful palette that mirrors the reference layout.
export const MENU_BUTTON_DEFAULTS: MenuButtons = {
  shop: { emoji: "🛍️", text: "Shop", style: "primary" },
  wallet: { emoji: "👛", text: "Wallet", style: "success" },
  deposit: { emoji: "💵", text: "Deposit", style: "primary" },
  orders: { emoji: "📦", text: "My Orders", style: "success" },
  support: { emoji: "🤝", text: "Support", style: "danger" },
};

export function isButtonStyle(v: unknown): v is ButtonStyle {
  return v === "primary" || v === "success" || v === "danger";
}

export function mergeMenuButtons(
  overrides: Partial<Record<MenuButtonKey, Partial<MenuButton>>>,
): MenuButtons {
  const out = {} as MenuButtons;
  for (const key of MENU_BUTTON_ORDER) {
    const def = MENU_BUTTON_DEFAULTS[key];
    const ov = overrides?.[key] ?? {};
    const iconId = typeof ov.iconId === "string" && /^\d+$/.test(ov.iconId) ? ov.iconId : undefined;
    const style = isButtonStyle(ov.style) ? ov.style : def.style;
    out[key] = {
      emoji: typeof ov.emoji === "string" ? ov.emoji : def.emoji,
      text: typeof ov.text === "string" && ov.text.trim() ? ov.text : def.text,
      ...(iconId ? { iconId } : {}),
      ...(style ? { style } : {}),
    };
  }
  return out;
}


// ---------- Welcome / home message (shown on /start) ----------
// Fully editable from the admin dashboard. Feature lines render inside a
// Telegram blockquote (the quoted block in the reference screenshot).
// iconId = Telegram custom_emoji_id (numeric string). When set and the bot
// owner has Telegram Premium, the line's emoji renders as an animated emoji.
export type WelcomeFeature = { emoji: string; title: string; desc: string; iconId?: string };
export type WelcomeConfig = {
  storeName: string;
  tagline: string;
  features: WelcomeFeature[];
};

export const WELCOME_DEFAULTS: WelcomeConfig = {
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

export function mergeWelcomeConfig(overrides: Partial<WelcomeConfig> | null | undefined): WelcomeConfig {
  const o = overrides ?? {};
  const storeName =
    typeof o.storeName === "string" && o.storeName.trim()
      ? o.storeName.trim().slice(0, 80)
      : WELCOME_DEFAULTS.storeName;
  const tagline =
    typeof o.tagline === "string" && o.tagline.trim()
      ? o.tagline.trim().slice(0, 600)
      : WELCOME_DEFAULTS.tagline;
  const features = Array.isArray(o.features)
    ? o.features
        .filter((f) => f && (String(f.title ?? "").trim() || String(f.desc ?? "").trim()))
        .slice(0, 10)
        .map((f) => {
          const iconId = String(f.iconId ?? "").trim();
          return {
            emoji: String(f.emoji ?? "").slice(0, 16),
            title: String(f.title ?? "").slice(0, 60),
            desc: String(f.desc ?? "").slice(0, 120),
            ...(/^\d+$/.test(iconId) ? { iconId } : {}),
          };
        })
    : WELCOME_DEFAULTS.features;
  return { storeName, tagline, features: features.length ? features : WELCOME_DEFAULTS.features };
}

let cache: {
  style: EmojiStyle;
  customMap: CustomEmojiMap;
  menuButtons: MenuButtons;
  welcome: WelcomeConfig;
  at: number;
} | null = null;
const TTL_MS = 5000;

export function isEmojiStyle(v: unknown): v is EmojiStyle {
  return v === "vibrant" || v === "minimal" || v === "monochrome" || v === "custom";
}

function safeParse<T>(value: unknown, fallback: T): T {
  if (typeof value !== "string" || !value.trim()) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

async function loadActive(): Promise<{
  style: EmojiStyle;
  customMap: CustomEmojiMap;
  menuButtons: MenuButtons;
  welcome: WelcomeConfig;
}> {
  const now = Date.now();
  if (cache && now - cache.at < TTL_MS)
    return {
      style: cache.style,
      customMap: cache.customMap,
      menuButtons: cache.menuButtons,
      welcome: cache.welcome,
    };
  let style: EmojiStyle = "vibrant";
  let customMap: CustomEmojiMap = {};
  let menuButtons: MenuButtons = mergeMenuButtons({});
  let welcome: WelcomeConfig = mergeWelcomeConfig({});
  try {
    const { data } = await (supabaseAdmin as any)
      .from("bot_settings")
      .select("key,value")
      .in("key", ["emoji_style", "emoji_custom_map", "menu_buttons", "welcome_config"]);
    const rows = (data ?? []) as Array<{ key: string; value: string }>;
    for (const row of rows) {
      if (row.key === "emoji_style" && isEmojiStyle(row.value)) style = row.value;
      if (row.key === "emoji_custom_map") customMap = safeParse<CustomEmojiMap>(row.value, {});
      if (row.key === "menu_buttons")
        menuButtons = mergeMenuButtons(
          safeParse<Partial<Record<MenuButtonKey, Partial<MenuButton>>>>(row.value, {}),
        );
      if (row.key === "welcome_config")
        welcome = mergeWelcomeConfig(safeParse<Partial<WelcomeConfig>>(row.value, {}));
    }
  } catch {
    // fall back to defaults
  }
  cache = { style, customMap, menuButtons, welcome, at: now };
  return { style, customMap, menuButtons, welcome };
}

export async function loadEmojiStyle(): Promise<EmojiStyle> {
  return (await loadActive()).style;
}

export async function loadMenuButtons(): Promise<MenuButtons> {
  return (await loadActive()).menuButtons;
}

export async function loadWelcomeConfig(): Promise<WelcomeConfig> {
  return (await loadActive()).welcome;
}

export function getEmojiMap(style: EmojiStyle): EmojiMap {
  // "custom" uses the vibrant base for plain-text fallbacks and button labels;
  // the animated overlay is applied to message text in applyCustomEmoji().
  if (style === "custom") return STYLES.vibrant;
  return STYLES[style];
}

export async function loadEmoji(): Promise<EmojiMap> {
  return getEmojiMap(await loadEmojiStyle());
}

// Wrap known base emoji characters in message TEXT with Telegram custom emoji tags.
// Only active when the "custom" style is selected and IDs are configured.
// Inline keyboard button labels are NOT processed (Telegram does not render custom
// emoji inside buttons).
export async function applyCustomEmoji(text: string): Promise<string> {
  const { style, customMap } = await loadActive();
  if (style !== "custom" || !text) return text;
  const entries = Object.entries(customMap).filter(([, id]) => /^\d+$/.test(String(id)));
  if (entries.length === 0) return text;
  // Replace longer emoji sequences first to avoid partial overlaps.
  entries.sort((a, b) => b[0].length - a[0].length);
  const wrap = (segment: string) => {
    let out = segment;
    for (const [ch, id] of entries) {
      if (!ch) continue;
      out = out.split(ch).join(`<tg-emoji emoji-id="${id}">${ch}</tg-emoji>`);
    }
    return out;
  };
  // Leave content that's already wrapped in a <tg-emoji> tag untouched (e.g. the
  // welcome feature icons), so we never nest tags.
  return text
    .split(/(<tg-emoji[^>]*>.*?<\/tg-emoji>)/g)
    .map((part) => (part.startsWith("<tg-emoji") ? part : wrap(part)))
    .join("");
}

// ---------- Custom emoji capture (from messages users send to the bot) ----------

export function extractCustomEmojis(message: any): CapturedEmoji[] {
  const entities = (message?.entities ?? message?.caption_entities ?? []) as Array<{
    type: string;
    offset: number;
    length: number;
    custom_emoji_id?: string;
  }>;
  const src: string = message?.text ?? message?.caption ?? "";
  const seen = new Map<string, CapturedEmoji>();
  for (const e of entities) {
    if (e.type !== "custom_emoji" || !e.custom_emoji_id) continue;
    const emoji = src.slice(e.offset, e.offset + e.length) || "⭐";
    seen.set(e.custom_emoji_id, { id: e.custom_emoji_id, emoji, seen_at: new Date().toISOString() });
  }
  return [...seen.values()];
}

export async function captureCustomEmojis(list: CapturedEmoji[]): Promise<void> {
  if (list.length === 0) return;
  try {
    const { data } = await (supabaseAdmin as any)
      .from("bot_settings")
      .select("value")
      .eq("key", "emoji_captured")
      .maybeSingle();
    const existing = safeParse<CapturedEmoji[]>(data?.value, []);
    const byId = new Map<string, CapturedEmoji>();
    // New ones first, then existing, capped at 60.
    for (const item of [...list, ...existing]) {
      if (!byId.has(item.id)) byId.set(item.id, item);
    }
    const merged = [...byId.values()].slice(0, 60);
    await (supabaseAdmin as any)
      .from("bot_settings")
      .upsert({ key: "emoji_captured", value: JSON.stringify(merged) }, { onConflict: "key" });
    // Invalidate cache so changes apply promptly.
    cache = null;
  } catch {
    // ignore capture failures
  }
}
