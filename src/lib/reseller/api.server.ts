// Server-only helpers for the reseller API. Resellers authenticate with an
// API key (sent as `X-API-Key` or `Authorization: Bearer <key>`). We only ever
// store the SHA-256 hash of the key, never the raw value.
import { createHash, randomBytes } from "crypto";

export type ResellerRow = {
  id: string;
  name: string;
  api_key_hash: string;
  api_key_prefix: string;
  balance_usd: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

const KEY_PREFIX = "rsk_live_";

export function hashApiKey(key: string): string {
  return createHash("sha256").update(key.trim()).digest("hex");
}

// Generates a fresh API key. Returns the raw key (shown to the admin ONCE),
// its hash (stored), and a short prefix for later display.
export function generateApiKey(): { raw: string; hash: string; prefix: string } {
  const raw = KEY_PREFIX + randomBytes(24).toString("base64url");
  return { raw, hash: hashApiKey(raw), prefix: raw.slice(0, KEY_PREFIX.length + 6) + "…" };
}

function extractKey(request: Request): string | null {
  const header = request.headers.get("x-api-key");
  if (header && header.trim()) return header.trim();
  const auth = request.headers.get("authorization");
  if (auth && /^bearer\s+/i.test(auth)) return auth.replace(/^bearer\s+/i, "").trim();
  return null;
}

// Resolves the reseller for an incoming request, or null when the key is
// missing, unknown, or the reseller is disabled.
export async function authenticateReseller(request: Request): Promise<ResellerRow | null> {
  const key = extractKey(request);
  if (!key) return null;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin
    .from("resellers")
    .select("*")
    .eq("api_key_hash", hashApiKey(key))
    .eq("is_active", true)
    .maybeSingle();
  return (data as ResellerRow) ?? null;
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

export function unauthorized(): Response {
  return jsonResponse({ ok: false, error: "unauthorized", message: "Missing or invalid API key." }, 401);
}
