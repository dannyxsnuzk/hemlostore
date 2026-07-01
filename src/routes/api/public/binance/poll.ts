import { createFileRoute } from "@tanstack/react-router";

// Background auto-verification endpoint. Called every minute by pg_cron with the
// internal cron secret. Triggers a Binance deposit reconciliation pass.
export const Route = createFileRoute("/api/public/binance/poll")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const provided = request.headers.get("x-cron-secret") ?? "";

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: row } = await supabaseAdmin
          .from("bot_settings")
          .select("value")
          .eq("key", "cron_secret")
          .maybeSingle();
        const expected = row?.value ?? "";

        const a = Buffer.from(provided);
        const b = Buffer.from(expected);
        const { timingSafeEqual } = await import("crypto");
        if (!expected || a.length !== b.length || !timingSafeEqual(a, b)) {
          return new Response("Unauthorized", { status: 401 });
        }

        try {
          const { reconcileDeposits } = await import("@/lib/bot/reconcile.server");
          const res = await reconcileDeposits();
          return Response.json({ ok: true, ...res });
        } catch (err) {
          console.error("binance poll error", err);
          return Response.json({ ok: false }, { status: 500 });
        }
      },
    },
  },
});
