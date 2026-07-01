// GET /api/public/reseller/balance
// Returns the reseller's prepaid balance. Requires a valid reseller API key.
import { createFileRoute } from "@tanstack/react-router";
import { authenticateReseller, jsonResponse, unauthorized } from "@/lib/reseller/api.server";

export const Route = createFileRoute("/api/public/reseller/balance")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const reseller = await authenticateReseller(request);
        if (!reseller) return unauthorized();
        return jsonResponse({
          ok: true,
          reseller: reseller.name,
          balance_usd: Number(reseller.balance_usd),
        });
      },
    },
  },
});
