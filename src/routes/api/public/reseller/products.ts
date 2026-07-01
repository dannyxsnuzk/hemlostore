// GET /api/public/reseller/products
// Lists all active products with current price and available stock. Requires a
// valid reseller API key. Public prefix bypasses site auth, so we authenticate
// the caller inside the handler.
import { createFileRoute } from "@tanstack/react-router";
import { authenticateReseller, jsonResponse, unauthorized } from "@/lib/reseller/api.server";

export const Route = createFileRoute("/api/public/reseller/products")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const reseller = await authenticateReseller(request);
        if (!reseller) return unauthorized();

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

        const { data: products, error } = await supabaseAdmin
          .from("products")
          .select("id,title,description,price_usd,product_type,subscription_days,warranty")
          .eq("is_active", true)
          .order("sort_order");
        if (error) return jsonResponse({ ok: false, error: "server_error" }, 500);

        const ids = (products ?? []).map((p: any) => p.id);
        const stockCounts: Record<string, number> = {};
        if (ids.length) {
          const { data: stock } = await supabaseAdmin
            .from("stock_items")
            .select("product_id")
            .in("product_id", ids)
            .eq("status", "available");
          for (const row of (stock ?? []) as Array<{ product_id: string }>) {
            stockCounts[row.product_id] = (stockCounts[row.product_id] ?? 0) + 1;
          }
        }

        return jsonResponse({
          ok: true,
          products: (products ?? []).map((p: any) => ({
            id: p.id,
            title: p.title,
            description: p.description,
            price_usd: Number(p.price_usd),
            type: p.product_type,
            subscription_days: p.subscription_days,
            warranty: p.warranty,
            stock: stockCounts[p.id] ?? 0,
          })),
        });
      },
    },
  },
});
