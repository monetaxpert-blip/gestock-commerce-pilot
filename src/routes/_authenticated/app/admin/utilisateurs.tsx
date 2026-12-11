import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { Search, Users } from "lucide-react";
import { Badge, EmptyState, ErrorState, LoadingRows, PageHeader, Panel } from "@/components/app/kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { adminUsersQuery } from "@/lib/admin-queries";
import { dateTime } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/app/admin/utilisateurs")({
  validateSearch: (search): { q?: string } => typeof search["q"] === "string" && search["q"].trim() ? { q: search["q"] } : {},
  head: () => ({
    meta: [
      { title: "Utilisateurs admin | GESTOCK" },
      { name: "description", content: "Consultez les comptes utilisateurs et leurs boutiques GESTOCK." },
      { property: "og:title", content: "Utilisateurs admin | GESTOCK" },
      { property: "og:description", content: "Comptes, confirmation d’e-mail et boutique associée." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AdminUsersPage,
});

function AdminUsersPage() {
  const { q } = Route.useSearch();
  const navigate = useNavigate();
  const [value, setValue] = useState(q ?? "");
  const usersQuery = useQuery(adminUsersQuery(q ?? ""));
  useEffect(() => setValue(q ?? ""), [q]);

  function submit(event: FormEvent) {
    event.preventDefault();
    const cleaned = value.trim();
    void navigate({ to: "/app/admin/utilisateurs", search: cleaned ? { q: cleaned } : {} });
  }

  return (
    <>
      <PageHeader title="Utilisateurs" description="Consultez les comptes, leur confirmation et la boutique associée." />
      <Panel className="mb-5">
        <form onSubmit={submit} className="flex flex-col gap-2 sm:flex-row" role="search">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground" />
            <Input value={value} onChange={(event) => setValue(event.target.value)} className="pl-9" placeholder="Adresse e-mail" aria-label="Rechercher un utilisateur" />
          </div>
          <Button type="submit" disabled={usersQuery.isFetching}>Rechercher</Button>
          {q && <Button type="button" variant="outline" onClick={() => { setValue(""); void navigate({ to: "/app/admin/utilisateurs", search: {} }); }}>Effacer</Button>}
        </form>
      </Panel>
      {usersQuery.isLoading ? <LoadingRows rows={5} /> : usersQuery.isError ? (
        <Panel><ErrorState error={usersQuery.error} onRetry={() => void usersQuery.refetch()} /></Panel>
      ) : (usersQuery.data ?? []).length === 0 ? (
        <Panel><EmptyState icon={Users} title="Aucun utilisateur trouvé" description={q ? "Modifiez votre recherche ou effacez le filtre." : "Aucun compte n’est enregistré pour le moment."} /></Panel>
      ) : (
        <div className="space-y-3">
          {(usersQuery.data ?? []).map((user) => (
            <Panel key={user.id} bodyClassName="p-4 sm:p-5">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="break-all text-sm font-semibold">{user.email ?? "Compte sans e-mail"}</p>
                    {user.is_admin && <Badge tone="brand">Administrateur</Badge>}
                    <Badge tone={user.email_confirmed_at ? "success" : "warning"}>{user.email_confirmed_at ? "E-mail confirmé" : "E-mail non confirmé"}</Badge>
                  </div>
                  <p className="mt-1.5 text-xs text-muted-foreground">Inscrit le {dateTime(user.created_at)} · Dernière connexion {user.last_sign_in_at ? dateTime(user.last_sign_in_at) : "jamais"}</p>
                </div>
                {user.shop_id && <Button asChild variant="outline" size="sm"><Link to="/app/admin/boutiques/$id" params={{ id: user.shop_id }}>{user.shop_name ?? "Voir la boutique"}</Link></Button>}
              </div>
            </Panel>
          ))}
        </div>
      )}
    </>
  );
}