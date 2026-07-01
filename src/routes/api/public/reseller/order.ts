// /api/public/reseller/order
//   POST  { product_id, quantity } -> buys from prepaid balance, returns links
//   GET   ?id=<order_id>           -> returns a previously placed order
// Requires a valid reseller API key. The actual balance deduction + stock claim
// happens atomically inside the `reseller_purchase` database function.
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { authenticateReseller, jsonResponse, unauthorized } from "@/lib/reseller/api.server";

const orderSchema = z.object({
  product_id: z.string().uuid(),
  quantity: z.number().int().min(1).max(1000).optional(),
});

export const Route = createFileRoute("/api/public/reseller/order")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const reseller = await authenticateReseller(request);
        if (!reseller) return unauthorized();

        let body: unknown;
        try {
          body = await request.json();
        } catch {
          return jsonResponse({ ok: false, error: "invalid_json" }, 400);
        }
        const parsed = orderSchema.safeParse(body);
        if (!parsed.success) {
          return jsonResponse({ ok: false, error: "invalid_input", details: parsed.error.flatten() }, 400);
        }
        const qty = parsed.data.quantity ?? 1;

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data, error } = await supabaseAdmin.rpc("reseller_purchase", {
          p_reseller_id: reseller.id,
          p_product_id: parsed.data.product_id,
          p_qty: qty,
        });
        if (error) return jsonResponse({ ok: false, error: "server_error" }, 500);

        const result = data as any;
        if (!result?.ok) {
          // Map known failure reasons to appropriate HTTP codes.
          const status = result?.error === "insufficient_balance" ? 402
            : result?.error === "out_of_stock" ? 409
            : result?.error === "product_unavailable" ? 404
            : 400;
          return jsonResponse(result ?? { ok: false, error: "unknown" }, status);
        }

        return jsonResponse({
          ok: true,
          order_id: result.order_id,
          product: result.title,
          quantity: result.quantity,
          charged_usd: Number(reseller.balance_usd) - Number(result.balance),
          balance_usd: Number(result.balance),
          links: result.links ?? String(result.payload ?? "").split("\n").filter(Boolean),
        });
      },

      GET: async ({ request }) => {
        const reseller = await authenticateReseller(request);
        if (!reseller) return unauthorized();

        const url = new URL(request.url);
        const id = url.searchParams.get("id");
        if (!id || !z.string().uuid().safeParse(id).success) {
          return jsonResponse({ ok: false, error: "invalid_id" }, 400);
        }

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data } = await supabaseAdmin
          .from("reseller_orders")
          .select("id,product_title,quantity,amount_usd,status,delivered_payload,created_at")
          .eq("id", id)
          .eq("reseller_id", reseller.id)
          .maybeSingle();
        if (!data) return jsonResponse({ ok: false, error: "not_found" }, 404);

        const o = data as any;
        return jsonResponse({
          ok: true,
          order_id: o.id,
          product: o.product_title,
          quantity: o.quantity,
          amount_usd: Number(o.amount_usd),
          status: o.status,
          created_at: o.created_at,
          links: String(o.delivered_payload ?? "").split("\n").filter(Boolean),
        });
      },
    },
  },
});
