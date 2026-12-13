import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { must, rpc } from "@/lib/rpc";
import { PROOF_BUCKET, type AdminSubscriptionRequest, type SubscriptionReviewHistoryEntry } from "@/lib/subscription-payments";

export function subscriptionRequestsQuery(shopId: string) {
  return queryOptions({
    queryKey: ["subscription-requests", shopId],
    queryFn: async () =>
      must(
        await supabase
          .from("subscription_requests")
          .select("*")
          .eq("shop_id", shopId)
          .order("created_at", { ascending: false })
          .limit(100),
      ),
    staleTime: 15_000,
  });
}

export const adminStatusQuery = queryOptions({
  queryKey: ["gestock-admin"],
  queryFn: () => rpc<boolean>("is_gestock_admin", {}),
  staleTime: 60_000,
});

export function adminSubscriptionRequestsQuery(status: string) {
  return queryOptions({
    queryKey: ["admin-subscription-requests", status],
    queryFn: () => rpc<AdminSubscriptionRequest[]>("list_subscription_payment_requests", { _status: status }),
    staleTime: 10_000,
  });
}

export async function createProofSignedUrl(path: string): Promise<string> {
  const { data, error } = await supabase.storage.from(PROOF_BUCKET).createSignedUrl(path, 300);
  if (error || !data?.signedUrl) throw new Error("La preuve privée n’a pas pu être ouverte. Réessayez.");
  return data.signedUrl;
}

/**
 * Ouvre une fenêtre pendant le clic utilisateur, avant l'appel réseau, pour
 * éviter que le navigateur bloque le nouvel onglet après l'attente de l'URL signée.
 */
export async function openPrivateProof(path: string): Promise<void> {
  const popup = window.open("about:blank", "_blank");
  if (!popup) {
    throw new Error("Le navigateur a bloqué l’ouverture. Autorisez les fenêtres surgissantes puis réessayez.");
  }

  popup.opener = null;
  try {
    const url = await createProofSignedUrl(path);
    popup.location.replace(url);
  } catch (error) {
    popup.close();
    throw error;
  }
}

export const adminSubscriptionReviewsQuery = queryOptions({
  queryKey: ["admin-subscription-reviews"],
  queryFn: () => rpc<SubscriptionReviewHistoryEntry[]>("list_subscription_payment_reviews", { _limit: 100 }),
  staleTime: 15_000,
});
