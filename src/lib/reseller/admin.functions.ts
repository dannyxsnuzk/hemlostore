// Admin-only server functions for managing resellers. Every function verifies
// the caller is an admin before touching the privileged (service-role) tables.
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

async function assertAdmin(userId: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin
    .from("user_roles")
    .select("id")
    .eq("user_id", userId)
    .eq("role", "admin")
    .maybeSingle();
  if (error || !data) throw new Error("Forbidden: admin only");
}

export const listResellers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("resellers")
      .select("id,name,api_key_prefix,balance_usd,is_active,created_at")
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return data ?? [];
  });

export const createReseller = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ name: z.string().min(1).max(80) }).parse(d))
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    const { generateApiKey } = await import("@/lib/reseller/api.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const key = generateApiKey();
    const { data: row, error } = await supabaseAdmin
      .from("resellers")
      .insert({ name: data.name, api_key_hash: key.hash, api_key_prefix: key.prefix })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    return { id: row.id, apiKey: key.raw };
  });

export const rotateResellerKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    const { generateApiKey } = await import("@/lib/reseller/api.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const key = generateApiKey();
    const { error } = await supabaseAdmin
      .from("resellers")
      .update({ api_key_hash: key.hash, api_key_prefix: key.prefix })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { apiKey: key.raw };
  });

export const setResellerActive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ id: z.string().uuid(), is_active: z.boolean() }).parse(d),
  )
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("resellers")
      .update({ is_active: data.is_active })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const topupReseller = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ id: z.string().uuid(), amount: z.number().finite() }).parse(d),
  )
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: balance, error } = await supabaseAdmin.rpc("reseller_topup", {
      p_reseller_id: data.id,
      p_amount: data.amount,
      p_reference: "admin_adjust",
    });
    if (error) throw new Error(error.message);
    return { balance };
  });

export const listResellerOrders = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: orders, error } = await supabaseAdmin
      .from("reseller_orders")
      .select("id,product_title,quantity,amount_usd,status,created_at")
      .eq("reseller_id", data.id)
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) throw new Error(error.message);
    return orders ?? [];
  });
