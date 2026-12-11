import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { ArrowRight, Search, Store } from "lucide-react";
import { Badge, EmptyState, ErrorState, LoadingRows, PageHeader, Panel } from "@/components/app/kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { adminShopsQuery } from "@/lib/admin-queries";
import { adminShopStatus } from "@/lib/admin";
import { dateOnly } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/app/admin/boutiques/")({
  validateSearch: (search): { q?: string } => typeof search["q"] === "string" && search["q"].trim() ? { q: search["q"] } : {},
  head: () => ({
    meta: [
      { title: "Boutiques admin | GESTOCK" },
      { name: "description", content: "Recherchez et supervisez les boutiques GESTOCK." },
      { property: "og:title", content: "Boutiques admin | GESTOCK" },
      { property: "og:description", content: "État des boutiques et accès à leur détail." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AdminShopsPage,
});

function AdminShopsPage() {
  const { q } = Route.useSearch();
  const navigate = useNavigate();
  const [value, setValue] = useState(q ?? "");
  const shopsQuery = useQuery(adminShopsQuery(q ?? ""));
  useEffect(() => setValue(q ?? ""), [q]);

  function submit(event: FormEvent) {
    event.preventDefault();
    const cleaned = value.trim();
    void navigate({ to: "/app/admin/boutiques", search: cleaned ? { q: cleaned } : {} });
  }

  return (
    <>
      <PageHeader title="Boutiques" description="Consultez l’état d’accès et ouvrez une fiche pour suspendre ou réactiver une boutique." />
      <Panel className="mb-5">
        <form onSubmit={submit} className="flex flex-col gap-2 sm:flex-row" role="search">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground" />
            <Input value={value} onChange={(event) => setValue(event.target.value)} className="pl-9" placeholder="Nom de boutique ou e-mail du propriétaire" aria-label="Rechercher une boutique" />
          </div>
          <Button type="submit" disabled={shopsQuery.isFetching}>Rechercher</Button>
          {q && <Button type="button" variant="outline" onClick={() => { setValue(""); void navigate({ to: "/app/admin/boutiques", search: {} }); }}>Effacer</Button>}
        </form>
      </Panel>
      {shopsQuery.isLoading ? <LoadingRows rows={5} /> : shopsQuery.isError ? (
        <Panel><ErrorState error={shopsQuery.error} onRetry={() => void shopsQuery.refetch()} /></Panel>
      ) : (shopsQuery.data ?? []).length === 0 ? (
        <Panel><EmptyState icon={Store} title="Aucune boutique trouvée" description={q ? "Modifiez votre recherche ou effacez le filtre." : "Aucune boutique n’est enregistrée pour le moment."} /></Panel>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {(shopsQuery.data ?? []).map((shop) => {
            const status = adminShopStatus(shop);
            return (
              <Link key={shop.id} to="/app/admin/boutiques/$id" params={{ id: shop.id }} className="group rounded-2xl border border-border bg-card p-5 shadow-soft transition-shadow hover:shadow-lift">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="truncate font-semibold group-hover:text-brand">{shop.name}</h2>
                    <p className="mt-1 truncate text-sm text-muted-foreground">{shop.owner_email ?? "Propriétaire sans e-mail"}</p>
                  </div>
                  <Badge tone={status.tone}>{status.label}</Badge>
                </div>
                <dl className="mt-4 space-y-2 text-sm">
                  <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Ville</dt><dd className="text-right">{shop.city ?? "Non renseignée"}</dd></div>
                  <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Fin d’essai</dt><dd>{dateOnly(shop.trial_ends_at)}</dd></div>
                  <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Fin d’abonnement</dt><dd className="text-right">{shop.subscription_ends_at ? dateOnly(shop.subscription_ends_at) : "Aucune"}</dd></div>
                </dl>
                <span className="mt-4 flex items-center gap-1 text-xs font-medium text-brand">Voir la fiche <ArrowRight className="size-3.5" /></span>
              </Link>
            );
          })}
        </div>
      )}
    </>
  );
}