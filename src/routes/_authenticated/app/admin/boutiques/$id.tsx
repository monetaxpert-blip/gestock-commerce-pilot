import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, CreditCard, Store } from "lucide-react";
import { Badge, EmptyState, ErrorState, LoadingRows, PageHeader, Panel } from "@/components/app/kit";
import { Button } from "@/components/ui/button";
import { ShopSuspensionDialog } from "@/components/app/ShopSuspensionDialog";
import { adminShopQuery } from "@/lib/admin-queries";
import { adminPlanLabel, adminShopStatus } from "@/lib/admin";
import { adminSubscriptionRequestsQuery } from "@/lib/subscription-queries";
import { paymentMethodLabel, requestStatusLabel } from "@/lib/subscription-payments";
import { dateOnly, dateTime, money } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/app/admin/boutiques/$id")({
  head: () => ({
    meta: [
      { title: "Détail boutique admin | GESTOCK" },
      { name: "description", content: "État, abonnement et suspension d’une boutique GESTOCK." },
      { property: "og:title", content: "Détail boutique admin | GESTOCK" },
      { property: "og:description", content: "Supervision sécurisée d’une boutique et de son historique d’abonnement." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AdminShopDetailPage,
});

function AdminShopDetailPage() {
  const { id } = Route.useParams();
  const shopQuery = useQuery(adminShopQuery(id));
  const requestsQuery = useQuery(adminSubscriptionRequestsQuery("all"));
  const shop = shopQuery.data;

  if (shopQuery.isLoading) return <><PageHeader title="Fiche boutique" /><LoadingRows rows={5} /></>;
  if (shopQuery.isError) return <><PageHeader title="Fiche boutique" /><Panel><ErrorState error={shopQuery.error} onRetry={() => void shopQuery.refetch()} /></Panel></>;
  if (!shop) return <><PageHeader title="Fiche boutique" /><Panel><EmptyState icon={Store} title="Boutique introuvable" description="Cette boutique n’existe pas ou n’est plus disponible." action={<Button asChild variant="outline"><Link to="/app/admin/boutiques">Retour aux boutiques</Link></Button>} /></Panel></>;

  const status = adminShopStatus(shop);
  const requests = (requestsQuery.data ?? []).filter((request) => request.shop_id === shop.id).slice(0, 10);
  return (
    <>
      <Button asChild variant="ghost" size="sm" className="mb-3 -ml-2"><Link to="/app/admin/boutiques"><ArrowLeft /> Toutes les boutiques</Link></Button>
      <PageHeader
        title={shop.name}
        description={`${shop.owner_email ?? "Propriétaire sans e-mail"} · créée le ${dateOnly(shop.created_at)}`}
        actions={<ShopSuspensionDialog shopId={shop.id} shopName={shop.name} suspended={shop.plan === "suspended"} />}
      />
      <div className="grid gap-6 xl:grid-cols-[1.2fr_1fr]">
        <Panel title="État de la boutique" description="Les dates affichées sont celles actuellement enregistrées.">
          <div className="mb-4"><Badge tone={status.tone}>{status.label}</Badge></div>
          <dl className="grid gap-4 text-sm sm:grid-cols-2">
            <div><dt className="text-muted-foreground">Plan enregistré</dt><dd className="mt-1 font-medium">{adminPlanLabel(shop.plan)}</dd></div>
            <div><dt className="text-muted-foreground">Secteur</dt><dd className="mt-1 font-medium">{shop.sector ?? "Non renseigné"}</dd></div>
            <div><dt className="text-muted-foreground">Fin d’essai</dt><dd className="mt-1 font-medium">{dateTime(shop.trial_ends_at)}</dd></div>
            <div><dt className="text-muted-foreground">Fin d’abonnement</dt><dd className="mt-1 font-medium">{shop.subscription_ends_at ? dateTime(shop.subscription_ends_at) : "Aucune"}</dd></div>
            <div><dt className="text-muted-foreground">Téléphone</dt><dd className="mt-1 font-medium">{shop.phone ?? "Non renseigné"}</dd></div>
            <div><dt className="text-muted-foreground">Ville</dt><dd className="mt-1 font-medium">{shop.city ?? "Non renseignée"}</dd></div>
          </dl>
          {shop.plan === "suspended" && (
            <div className="mt-5 rounded-xl border border-warning/40 bg-warning/10 p-4 text-sm">
              <p className="font-medium">Sauvegarde avant suspension</p>
              <p className="mt-1 text-muted-foreground">
                {shop.suspended_at && shop.suspended_plan
                  ? `${adminPlanLabel(shop.suspended_plan)}, suspendue le ${dateTime(shop.suspended_at)}. La réactivation restaurera ce plan et ses dates exactes.`
                  : "Aucun état antérieur fiable n’est disponible. Une réactivation demandera une décision humaine et ne réattribuera aucun accès."}
              </p>
            </div>
          )}
        </Panel>
        <Panel title="Coordonnées" description="Informations déclarées par le commerçant.">
          <dl className="space-y-4 text-sm">
            <div><dt className="text-muted-foreground">E-mail du propriétaire</dt><dd className="mt-1 break-all font-medium">{shop.owner_email ?? "Non renseigné"}</dd></div>
            <div><dt className="text-muted-foreground">Adresse</dt><dd className="mt-1 font-medium">{shop.address ?? "Non renseignée"}</dd></div>
            <div><dt className="text-muted-foreground">Dernière mise à jour</dt><dd className="mt-1 font-medium">{dateTime(shop.updated_at)}</dd></div>
          </dl>
        </Panel>
      </div>
      <Panel className="mt-6" title="Demandes d’abonnement" description="Les dix dernières demandes de cette boutique.">
        {requestsQuery.isLoading ? <LoadingRows rows={3} /> : requestsQuery.isError ? (
          <ErrorState error={requestsQuery.error} onRetry={() => void requestsQuery.refetch()} />
        ) : requests.length === 0 ? (
          <EmptyState icon={CreditCard} title="Aucune demande" description="Cette boutique n’a pas encore déposé de demande de paiement." />
        ) : (
          <ul className="divide-y divide-border">
            {requests.map((request) => (
              <li key={request.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="font-medium tabular-nums">{money(request.amount)} · {paymentMethodLabel(request.payment_method)}</p>
                  <p className="mt-1 break-all text-xs text-muted-foreground">Référence {request.transaction_reference ?? "non renseignée"} · {dateTime(request.created_at)}</p>
                </div>
                <Badge tone={request.status === "approved" ? "success" : request.status === "rejected" ? "danger" : "warning"}>{requestStatusLabel(request.status)}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  );
}