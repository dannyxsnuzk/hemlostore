import { createFileRoute } from "@tanstack/react-router";

// TEMPORARY diagnostic: reports which Binance API hosts are reachable from the
// worker (geo-block detection). Auth via the same cron secret. No secrets leak.
export const Route = createFileRoute("/api/public/binance/diag")({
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
        const { binanceHostDiagnostics } = await import("@/lib/pay/verifiers.server");
        const hosts = await binanceHostDiagnostics();
        return Response.json({ ok: true, hosts });
      },
    },
  },
});
