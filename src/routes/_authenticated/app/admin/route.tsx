import { createFileRoute, Link, Outlet, redirect, useRouter, useRouterState, type ErrorComponentProps } from "@tanstack/react-router";
import { CreditCard, LayoutDashboard, ShieldCheck, Store, Users } from "lucide-react";
import { LoadingRows, PageHeader, Panel, ErrorState } from "@/components/app/kit";
import { adminStatusQuery } from "@/lib/subscription-queries";
import { cn } from "@/lib/utils";

const ADMIN_NAV = [
  { to: "/app/admin", label: "Vue d’ensemble", icon: LayoutDashboard, exact: true },
  { to: "/app/admin/boutiques", label: "Boutiques", icon: Store, exact: false },
  { to: "/app/admin/utilisateurs", label: "Utilisateurs", icon: Users, exact: false },
  { to: "/app/admin/roles", label: "Rôles", icon: ShieldCheck, exact: false },
  { to: "/app/admin/abonnements", label: "Abonnements", icon: CreditCard, exact: false },
] as const;

export const Route = createFileRoute("/_authenticated/app/admin")({
  beforeLoad: async ({ context }) => {
    const isAdmin = await context.queryClient.fetchQuery({ ...adminStatusQuery, staleTime: 0 });
    if (!isAdmin) throw redirect({ to: "/app" });
  },
  head: () => ({
    meta: [
      { title: "Administration | GESTOCK" },
      { name: "description", content: "Supervision sécurisée des boutiques, utilisateurs et abonnements GESTOCK." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AdminLayout,
  pendingComponent: AdminPending,
  errorComponent: AdminError,
});

function AdminLayout() {
  const path = useRouterState({ select: (state) => state.location.pathname });
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2 text-sm text-muted-foreground"><ShieldCheck className="size-4" /> Administration plateforme</div>
      <nav className="-mx-4 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0" aria-label="Administration">
        <ul className="flex min-w-max gap-2">
          {ADMIN_NAV.map((item) => {
            const active = item.exact ? path === item.to || path === `${item.to}/` : path === item.to || path.startsWith(`${item.to}/`);
            const Icon = item.icon;
            return (
              <li key={item.to}>
                <Link
                  to={item.to}
                  className={cn(
                    "flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition-colors",
                    active ? "border-brand bg-brand-soft text-brand-foreground" : "border-border bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Icon className="size-4" /> {item.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <Outlet />
    </div>
  );
}

function AdminPending() {
  return <><PageHeader title="Administration" description="Vérification de votre accès." /><LoadingRows rows={4} /></>;
}

function AdminError({ error }: ErrorComponentProps) {
  const router = useRouter();
  return <><PageHeader title="Administration" /><Panel><ErrorState error={error} onRetry={() => void router.invalidate()} /></Panel></>;
}