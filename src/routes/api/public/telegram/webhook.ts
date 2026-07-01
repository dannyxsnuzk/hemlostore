import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/telegram/webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { deriveWebhookSecret } = await import("@/lib/telegram.server");
        let expected: string;
        try {
          expected = deriveWebhookSecret();
        } catch {
          return new Response("Not configured", { status: 503 });
        }
        const provided = request.headers.get("X-Telegram-Bot-Api-Secret-Token") ?? "";
        if (provided !== expected) {
          return new Response("Unauthorized", { status: 401 });
        }

        let update: unknown;
        try {
          update = await request.json();
        } catch {
          return Response.json({ ok: true });
        }

        try {
          const { handleUpdate } = await import("@/lib/bot/engine.server");
          await handleUpdate(update);
        } catch (err) {
          // Always 200 so Telegram does not hammer retries; log for debugging.
          console.error("telegram webhook error", err);
        }
        return Response.json({ ok: true });
      },
    },
  },
});
