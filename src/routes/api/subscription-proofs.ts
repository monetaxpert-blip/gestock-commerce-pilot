import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/integrations/supabase/types";
import {
  MAX_PROOF_SIZE,
  PROOF_BUCKET,
  validateProofContent,
  normalizePaymentRecipient,
} from "@/lib/subscription-payments";

const fieldsSchema = z.object({
  shopId: z.string().uuid(),
  method: z.enum(["wave", "orange_money"]),
  reference: z.string().trim().min(3).max(100),
  contactPhone: z.string().trim().max(30).optional(),
});

function json(body: Record<string, unknown>, status = 200): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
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

export const Route = createFileRoute("/api/subscription-proofs")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const authorization = request.headers.get("authorization");
          if (!authorization?.startsWith("Bearer ")) return json({ error: "Connexion requise." }, 401);
          const token = authorization.slice(7);
          if (token.split(".").length !== 3) return json({ error: "Session invalide." }, 401);

          const contentLength = Number(request.headers.get("content-length") ?? 0);
          if (contentLength > MAX_PROOF_SIZE + 128 * 1024) return json({ error: "La preuve ne doit pas dépasser 5 Mo." }, 413);

          const supabase = userClient(token);
          const { data: authData, error: authError } = await supabase.auth.getUser(token);
          if (authError || !authData.user) return json({ error: "Votre session a expiré. Reconnectez-vous." }, 401);

          let form: FormData;
          try {
            form = await request.formData();
          } catch {
            return json({ error: "Le formulaire envoyé est illisible." }, 400);
          }
          const parsed = fieldsSchema.safeParse({
            shopId: form.get("shopId"),
            method: form.get("method"),
            reference: form.get("reference"),
            contactPhone: form.get("contactPhone") || undefined,
          });
          if (!parsed.success) return json({ error: "Vérifiez la boutique, le moyen de paiement et la référence de transaction." }, 422);

          // Enforce recipient configuration on the server too; the browser is not a security boundary.
          const rawRecipient = parsed.data.method === "wave"
            ? process.env["WAVE_PAYMENT_RECIPIENT"]
            : process.env["ORANGE_MONEY_PAYMENT_RECIPIENT"];
          if (!normalizePaymentRecipient(rawRecipient).configured) {
            return json({ error: "Ce moyen de paiement n’est pas encore configuré. N’effectuez aucun transfert pour le moment." }, 503);
          }

          const proof = form.get("proof");
          if (!(proof instanceof File)) return json({ error: "Ajoutez une preuve de paiement." }, 422);
          const bytes = new Uint8Array(await proof.arrayBuffer());
          const validation = validateProofContent({
            fileName: proof.name,
            declaredMime: proof.type,
            size: proof.size,
            bytes,
          });
          if (!validation.ok) return json({ error: validation.error }, 422);

          const { data: shop, error: shopError } = await supabase
            .from("shops")
            .select("id, owner_id")
            .eq("id", parsed.data.shopId)
            .maybeSingle();
          if (shopError || !shop || shop.owner_id !== authData.user.id) {
            return json({ error: "Boutique introuvable ou accès refusé." }, 403);
          }

          const requestId = crypto.randomUUID();
          const path = `${shop.id}/${requestId}/proof.${validation.extension}`;
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { error: uploadError } = await supabaseAdmin.storage.from(PROOF_BUCKET).upload(path, bytes, {
            contentType: validation.mime,
            upsert: false,
          });
          if (uploadError) {
            console.error("Subscription proof upload failed", uploadError.message);
            return json({ error: "Le téléversement de la preuve a échoué. Réessayez." }, 502);
          }

          const { error: requestError } = await supabase.rpc("create_subscription_payment_request", {
            _request_id: requestId,
            _shop: shop.id,
            _method: parsed.data.method,
            _reference: parsed.data.reference,
            _contact_phone: parsed.data.contactPhone ?? "",
            _proof_path: path,
            _proof_mime: validation.mime,
            _proof_size: proof.size,
          });
          if (requestError) {
            await supabaseAdmin.storage.from(PROOF_BUCKET).remove([path]);
            const duplicate = requestError.code === "GS409" || requestError.code === "23505";
            return json(
              { error: duplicate ? "Une demande est déjà en attente pour cette boutique." : requestError.message },
              duplicate ? 409 : 422,
            );
          }

          return json({ id: requestId, status: "pending" }, 201);
        } catch (error) {
          console.error("Subscription proof request failed", error instanceof Error ? error.message : "unknown");
          return json({ error: "Le service est momentanément indisponible. Réessayez." }, 500);
        }
      },
    },
  },
});
