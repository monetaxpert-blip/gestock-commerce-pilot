import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "@/components/app/kit";
import { SubscriptionAdminPanel } from "@/components/app/SubscriptionAdminPanel";

export const Route = createFileRoute("/_authenticated/admin")({
  head: () => ({
    meta: [
      { title: "Administration GESTOCK | Abonnements" },
      { name: "robots", content: "noindex,nofollow" },
    ],
  }),
  component: AdminPage,
});

function AdminPage() {
  return (
    <main className="mx-auto min-h-screen w-full max-w-5xl px-4 py-8 sm:px-6 lg:py-12">
      <PageHeader
        eyebrow="GESTOCK · Administration"
        title="Gestion des abonnements"
        description="Contrôlez les paiements Wave et Orange Money avant toute activation de compte."
      />
      <SubscriptionAdminPanel showDenied />
    </main>
  );
}
