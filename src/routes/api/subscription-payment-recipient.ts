import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { normalizePaymentRecipient, type PaymentMethod } from "@/lib/subscription-payments";

function json(body: Record<string, unknown>, status = 200): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store, private" } });
}

function userClient(token: string) {
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) throw new Error("Configuration du service indisponible.");
  return createClient<Database>(url, key, {
    global: {
      headers: { Authorization: `Bearer ${token}` },
      fetch: (input, init) => {
        const headers = new Headers(init?.headers);
        if (key.startsWith("sb_") && headers.get("Authorization") === `Bearer ${key}`) headers.delete("Authorization");
        headers.set("apikey", key);
        return fetch(input, { ...init, headers });
      },
    },
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
  });
}

export const Route = createFileRoute("/api/subscription-payment-recipient")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const authorization = request.headers.get("authorization");
          if (!authorization?.startsWith("Bearer ")) return json({ error: "Connexion requise." }, 401);
          const token = authorization.slice(7);
          if (token.split(".").length !== 3) return json({ error: "Session invalide." }, 401);

          const method = new URL(request.url).searchParams.get("method");
          if (method !== "wave" && method !== "orange_money") {
            return json({ error: "Moyen de paiement invalide." }, 422);
          }

          const supabase = userClient(token);
          const { data, error } = await supabase.auth.getUser(token);
          if (error || !data.user) return json({ error: "Votre session a expiré. Reconnectez-vous." }, 401);

          // These values are server-only. Never prefix them with VITE_.
          const raw = method === "wave"
            ? process.env["WAVE_PAYMENT_RECIPIENT"]
            : process.env["ORANGE_MONEY_PAYMENT_RECIPIENT"];
          const recipient = normalizePaymentRecipient(raw);
          return json({ recipient });
        } catch (error) {
          console.error("Subscription recipient lookup failed", error instanceof Error ? error.message : "unknown");
          return json({ error: "Configuration du paiement indisponible." }, 503);
        }
      },
    },
  },
});
