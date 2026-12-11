import type { Tone } from "@/lib/labels";

export function adminPlanLabel(plan: string): string {
  if (plan === "trial") return "Essai";
  if (plan === "active") return "Abonnement";
  if (plan === "suspended") return "Suspendue";
  return plan;
}

export function adminShopStatus(
  shop: { plan: string; trial_ends_at: string; subscription_ends_at: string | null },
  now = new Date(),
): { label: string; tone: Tone } {
  if (shop.plan === "suspended") return { label: "Suspendue", tone: "danger" };
  if (shop.plan === "active") {
    if (!shop.subscription_ends_at || new Date(shop.subscription_ends_at) > now) return { label: "Active", tone: "success" };
    return { label: "Expirée", tone: "warning" };
  }
  if (shop.plan === "trial" && new Date(shop.trial_ends_at) > now) return { label: "Essai en cours", tone: "info" };
  return { label: "Expirée", tone: "warning" };
}

export function adminActionLabel(action: string): string {
  const labels: Record<string, string> = {
    admin_bootstrap: "Initialisation administrateur",
    admin_grant: "Rôle administrateur accordé",
    admin_revoke: "Rôle administrateur retiré",
    shop_suspend: "Boutique suspendue",
    shop_reactivate: "Boutique réactivée",
    shop_reactivation_requires_review: "Réactivation à vérifier",
  };
  return labels[action] ?? action;
}