import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, CheckCircle2, Clock3, CreditCard, History, ShieldCheck, Store, Users } from "lucide-react";
import { Badge, EmptyState, ErrorState, LoadingRows, PageHeader, Panel, StatCard } from "@/components/app/kit";
import { Button } from "@/components/ui/button";
import { adminActionsQuery, adminOverviewQuery } from "@/lib/admin-queries";
import { adminActionLabel } from "@/lib/admin";
import { dateTime } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/app/admin/")({
  head: () => ({
    meta: [
      { title: "Vue d’ensemble admin | GESTOCK" },
      { name: "description", content: "Indicateurs et activité récente de l’administration GESTOCK." },
      { property: "og:title", content: "Vue d’ensemble admin | GESTOCK" },
      { property: "og:description", content: "Supervision des boutiques, comptes et demandes d’abonnement." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AdminOverviewPage,
});

function AdminOverviewPage() {
  const overviewQuery = useQuery(adminOverviewQuery);
  const actionsQuery = useQuery(adminActionsQuery);
  const overview = overviewQuery.data;
  return (
    <>
      <PageHeader title="Vue d’ensemble" description="L’activité de la plateforme et les décisions qui demandent votre attention." />
      {overviewQuery.isLoading ? <LoadingRows rows={4} /> : overviewQuery.isError ? (
        <Panel><ErrorState error={overviewQuery.error} onRetry={() => void overviewQuery.refetch()} /></Panel>
      ) : overview ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label="Boutiques" value={overview.shops} icon={Store} hint={`${overview.active_shops} active${overview.active_shops > 1 ? "s" : ""}`} />
          <StatCard label="Abonnements à vérifier" value={overview.pending_requests} icon={CreditCard} hint="Transferts en attente" tone={overview.pending_requests ? "brand" : "default"} />
          <StatCard label="Utilisateurs" value={overview.users} icon={Users} hint={`${overview.admins} administrateur${overview.admins > 1 ? "s" : ""}`} />
          <StatCard label="Boutiques suspendues" value={overview.suspended_shops} icon={ShieldCheck} hint={`${overview.expired_shops} accès expiré${overview.expired_shops > 1 ? "s" : ""}`} />
        </div>
      ) : null}

      <div className="mt-6 grid gap-6 xl:grid-cols-[1fr_1.6fr]">
        <Panel title="Accès rapides" description="Les opérations d’administration disponibles.">
          <div className="space-y-3">
            <Button asChild className="w-full justify-between" variant="outline"><Link to="/app/admin/abonnements">Vérifier les paiements <ArrowRight /></Link></Button>
            <Button asChild className="w-full justify-between" variant="outline"><Link to="/app/admin/boutiques">Gérer les boutiques <ArrowRight /></Link></Button>
            <Button asChild className="w-full justify-between" variant="outline"><Link to="/app/admin/roles">Gérer les rôles <ArrowRight /></Link></Button>
          </div>
        </Panel>
        <Panel title="Activité récente" description="Journal des décisions administrateur et système.">
          {actionsQuery.isLoading ? <LoadingRows rows={4} /> : actionsQuery.isError ? (
            <ErrorState error={actionsQuery.error} onRetry={() => void actionsQuery.refetch()} />
          ) : (actionsQuery.data ?? []).length === 0 ? (
            <EmptyState icon={History} title="Aucune action enregistrée" description="Les prochaines décisions apparaîtront ici." />
          ) : (
            <ul className="divide-y divide-border">
              {(actionsQuery.data ?? []).slice(0, 12).map((entry) => (
                <li key={entry.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {entry.action === "shop_reactivation_requires_review" ? <Clock3 className="size-4 text-warning-foreground" /> : <CheckCircle2 className="size-4 text-success" />}
                      <p className="text-sm font-medium">{adminActionLabel(entry.action)}</p>
                    </div>
                    <p className="mt-1 break-words text-xs text-muted-foreground">
                      {entry.target_shop_name ?? entry.target_email ?? "Plateforme"} · {entry.actor_email ?? "Système (initialisation)"}
                    </p>
                    {entry.reason && <p className="mt-1 text-xs text-muted-foreground">{entry.reason}</p>}
                  </div>
                  <Badge>{dateTime(entry.created_at)}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}