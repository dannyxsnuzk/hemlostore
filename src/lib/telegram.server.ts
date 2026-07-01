// Server-only Telegram helpers. Calls go through the Lovable connector gateway,
// which injects the bot token, so we never handle the raw BotFather token here.
import { createHash } from "crypto";
import { applyCustomEmoji } from "@/lib/bot/emoji.server";

const GATEWAY_URL = "https://connector-gateway.lovable.dev/telegram";

function creds() {
  const lovableKey = process.env.LOVABLE_API_KEY;
  const connectionKey = process.env.TELEGRAM_API_KEY;
  if (!lovableKey) throw new Error("LOVABLE_API_KEY is not configured");
  if (!connectionKey) throw new Error("TELEGRAM_API_KEY is not configured");
  return { lovableKey, connectionKey };
}

async function call<T = unknown>(method: string, body: Record<string, unknown>): Promise<T> {
  const { lovableKey, connectionKey } = creds();
  const res = await fetch(`${GATEWAY_URL}/${method}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${lovableKey}`,
      "X-Connection-Api-Key": connectionKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const data = (await res.json()) as { ok?: boolean; result?: T; description?: string };
  if (!res.ok || !data.ok) {
    throw new Error(`Telegram ${method} failed [${res.status}]: ${data.description ?? JSON.stringify(data)}`);
  }
  return data.result as T;
}

// Bot API 9.4+: inline buttons support an animated custom-emoji icon
// (icon_custom_emoji_id) and a color style. The icon renders only when the bot
// owner has Telegram Premium or the bot owns a Fragment username — same rule as
// custom emoji inside message text.
export type InlineButton = {
  text: string;
  callback_data?: string;
  url?: string;
  icon_custom_emoji_id?: string;
  style?: "danger" | "success" | "primary";
};

// Telegram rejects any message body over 4096 characters. Large deliveries
// (e.g. dozens of links wrapped in <code>) blow past this, so we split into
// HTML-safe chunks that keep tags balanced, reopening any open tag in the next
// chunk. Leave headroom for the reopened/closing tags.
const TELEGRAM_MAX = 4096;
const CHUNK_BUDGET = 3800;

function splitHtmlForTelegram(html: string, limit = CHUNK_BUDGET): string[] {
  if (html.length <= TELEGRAM_MAX) return [html];

  const tagRe = /<\/?[a-zA-Z][\w-]*(?:\s[^>]*)?>/g;
  const tokens: { tag: boolean; value: string; close?: boolean; name?: string }[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(html))) {
    if (m.index > last) tokens.push({ tag: false, value: html.slice(last, m.index) });
    const full = m[0];
    const close = full.startsWith("</");
    const name = full.replace(/^<\/?/, "").split(/[\s>]/)[0].toLowerCase();
    tokens.push({ tag: true, value: full, close, name });
    last = tagRe.lastIndex;
  }
  if (last < html.length) tokens.push({ tag: false, value: html.slice(last) });

  const chunks: string[] = [];
  const stack: { name: string; open: string }[] = [];
  let current = "";

  const closeTags = () => stack.map((t) => `</${t.name}>`).reverse().join("");
  const openTags = () => stack.map((t) => t.open).join("");

  const flush = () => {
    if (!current && stack.length === 0) return;
    chunks.push(current + closeTags());
    current = openTags();
  };

  const fits = (extra: number) => current.length + extra + closeTags().length <= limit;

  for (const tok of tokens) {
    if (tok.tag) {
      if (!fits(tok.value.length)) flush();
      current += tok.value;
      if (tok.close) {
        for (let i = stack.length - 1; i >= 0; i--) {
          if (stack[i].name === tok.name) {
            stack.splice(i, 1);
            break;
          }
        }
      } else if (!/\/>$/.test(tok.value)) {
        stack.push({ name: tok.name!, open: tok.value });
      }
      continue;
    }

    // Text token: split on newlines, then hard-split if a single line is huge.
    let rest = tok.value;
    while (rest.length > 0) {
      const room = limit - current.length - closeTags().length;
      if (room <= 0) {
        flush();
        continue;
      }
      if (rest.length <= room) {
        current += rest;
        rest = "";
        break;
      }
      let cut = rest.lastIndexOf("\n", room);
      if (cut <= 0) cut = room;
      current += rest.slice(0, cut);
      rest = rest.slice(cut);
      flush();
    }
  }

  if (current && current !== openTags()) chunks.push(current + closeTags());
  return chunks.filter((c) => c.trim().length > 0);
}

export async function sendMessage(
  chatId: number | string,
  text: string,
  keyboard?: InlineButton[][],
) {
  const rendered = await applyCustomEmoji(text);
  const parts = splitHtmlForTelegram(rendered);

  let result: unknown;
  for (let i = 0; i < parts.length; i++) {
    const isLast = i === parts.length - 1;
    result = await call("sendMessage", {
      chat_id: chatId,
      text: parts[i],
      parse_mode: "HTML",
      disable_web_page_preview: true,
      // Keyboard belongs only on the final chunk.
      ...(keyboard && isLast ? { reply_markup: { inline_keyboard: keyboard } } : {}),
    });
  }
  return result;
}

export async function editMessageText(
  chatId: number | string,
  messageId: number,
  text: string,
  keyboard?: InlineButton[][],
) {
  try {
    return await call("editMessageText", {
      chat_id: chatId,
      message_id: messageId,
      text: await applyCustomEmoji(text),
      parse_mode: "HTML",
      disable_web_page_preview: true,
      ...(keyboard ? { reply_markup: { inline_keyboard: keyboard } } : {}),
    });
  } catch {
    // Fallback: editing fails if content is identical or message too old.
    return sendMessage(chatId, text, keyboard);
  }
}

// Uploads a text file (e.g. a list of delivered links) to the chat. Used for
// large deliveries that would otherwise overflow Telegram's message limit or be
// awkward to copy. Goes through the connector gateway as multipart/form-data.
export async function sendDocument(
  chatId: number | string,
  filename: string,
  content: string,
  caption?: string,
  keyboard?: InlineButton[][],
) {
  const { lovableKey, connectionKey } = creds();
  const form = new FormData();
  form.append("chat_id", String(chatId));
  if (caption) {
    form.append("caption", await applyCustomEmoji(caption));
    form.append("parse_mode", "HTML");
  }
  if (keyboard) form.append("reply_markup", JSON.stringify({ inline_keyboard: keyboard }));
  form.append("document", new Blob([content], { type: "text/plain" }), filename);

  const res = await fetch(`${GATEWAY_URL}/sendDocument`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${lovableKey}`,
      "X-Connection-Api-Key": connectionKey,
    },
    body: form,
  });
  const data = (await res.json()) as { ok?: boolean; result?: unknown; description?: string };
  if (!res.ok || !data.ok) {
    throw new Error(`Telegram sendDocument failed [${res.status}]: ${data.description ?? JSON.stringify(data)}`);
  }
  return data.result;
}



export async function answerCallbackQuery(callbackQueryId: string, text?: string, showAlert?: boolean) {
  return call("answerCallbackQuery", {
    callback_query_id: callbackQueryId,
    ...(text ? { text } : {}),
    ...(showAlert ? { show_alert: true } : {}),
  });
}

// Sends an admin notification (e.g. successful deposit / order) to every chat ID
// configured in bot_settings.admin_notify_chat_id (comma/space/newline separated).
// Best-effort: never throws so it can't break the customer-facing flow.
export async function notifyAdmins(text: string): Promise<void> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin
      .from("bot_settings")
      .select("value")
      .eq("key", "admin_notify_chat_id")
      .maybeSingle();
    const raw = (data?.value ?? "").toString();
    const ids = raw
      .split(/[\s,]+/)
      .map((s) => s.trim())
      .filter((s) => /^-?\d+$/.test(s));
    for (const id of ids) {
      try {
        await call("sendMessage", {
          chat_id: id,
          text,
          parse_mode: "HTML",
          disable_web_page_preview: true,
        });
      } catch (err) {
        console.error("notifyAdmins send failed", id, err);
      }
    }
  } catch (err) {
    console.error("notifyAdmins error", err);
  }
}

// Sends a message to every bot user, in rate-safe batches. Returns delivery
// counts. Custom animated emoji are applied automatically by sendMessage when
// the "custom" emoji style is active. Best-effort: failures are counted, not thrown.
export async function broadcastToAllUsers(
  text: string,
  includeBlocked = false,
): Promise<{ total: number; sent: number; failed: number }> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  let query = supabaseAdmin.from("bot_users").select("telegram_id");
  if (!includeBlocked) query = query.eq("is_blocked", false);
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
  // Telegram allows ~30 messages/sec to different users. Send in small batches
  // with a short pause to stay well under the limit.
  const BATCH = 25;
  for (let i = 0; i < ids.length; i += BATCH) {
    const slice = ids.slice(i, i + BATCH);
    const results = await Promise.allSettled(slice.map((id) => sendMessage(id, text)));
    for (const r of results) {
      if (r.status === "fulfilled") sent++;
      else failed++;
    }
    if (i + BATCH < ids.length) await new Promise((res) => setTimeout(res, 1100));
  }
  return { total: ids.length, sent, failed };
}

// Cached bot username, used to build product deep-links (t.me/<bot>?start=...).
let _botUsername: string | null = null;
export async function getBotUsername(): Promise<string | null> {
  if (_botUsername) return _botUsername;
  try {
    const me = await call<{ username?: string }>("getMe", {});
    _botUsername = me?.username ?? null;
  } catch {
    _botUsername = null;
  }
  return _botUsername;
}

// Webhook secret token must match the one registered via setWebhook.
export function deriveWebhookSecret(): string {
  const { connectionKey } = creds();
  return createHash("sha256").update(`telegram-webhook:${connectionKey}`).digest("base64url");
}
