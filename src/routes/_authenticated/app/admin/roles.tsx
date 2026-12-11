import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ShieldCheck } from "lucide-react";
import { Badge, EmptyState, ErrorState, LoadingRows, PageHeader, Panel } from "@/components/app/kit";
import { AdminRoleDialog } from "@/components/app/AdminRoleDialog";
import { adminUsersQuery } from "@/lib/admin-queries";
import { dateTime } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/app/admin/roles")({
  head: () => ({
    meta: [
      { title: "Rôles administrateur | GESTOCK" },
      { name: "description", content: "Accordez ou retirez les rôles administrateur GESTOCK avec motif et confirmation." },
      { property: "og:title", content: "Rôles administrateur | GESTOCK" },
      { property: "og:description", content: "Gestion sécurisée et journalisée des administrateurs plateforme." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AdminRolesPage,
});

function AdminRolesPage() {
  const usersQuery = useQuery(adminUsersQuery(""));
  const users = usersQuery.data ?? [];
  return (
    <>
      <PageHeader title="Rôles administrateur" description="Chaque changement exige un motif et est journalisé. Le dernier administrateur actif ne peut pas être retiré." />
      {usersQuery.isLoading ? <LoadingRows rows={5} /> : usersQuery.isError ? (
        <Panel><ErrorState error={usersQuery.error} onRetry={() => void usersQuery.refetch()} /></Panel>
      ) : users.length === 0 ? (
        <Panel><EmptyState icon={ShieldCheck} title="Aucun compte" description="Aucun utilisateur n’est disponible pour recevoir un rôle." /></Panel>
      ) : (
        <div className="space-y-3">
          {users.map((user) => (
            <Panel key={user.id} bodyClassName="p-4 sm:p-5">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="break-all text-sm font-semibold">{user.email ?? "Compte sans e-mail"}</p>
                    <Badge tone={user.is_admin ? "brand" : "muted"}>{user.is_admin ? "Administrateur actif" : "Aucun rôle admin"}</Badge>
                  </div>
                  <p className="mt-1.5 text-xs text-muted-foreground">
                    {user.email_confirmed_at ? `E-mail confirmé le ${dateTime(user.email_confirmed_at)}` : "E-mail non confirmé"}
                  </p>
                </div>
                {user.email && user.email_confirmed_at ? (
                  <AdminRoleDialog userId={user.id} email={user.email} isAdmin={user.is_admin} />
                ) : (
                  <Badge tone="warning">Confirmation requise</Badge>
                )}
              </div>
            </Panel>
          ))}
        </div>
      )}
    </>
  );
}