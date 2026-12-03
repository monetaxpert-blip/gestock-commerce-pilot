import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { CheckCircle2, ExternalLink, RefreshCw, ShieldCheck, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Badge, ErrorState, LoadingRows, PageHeader, Panel } from "@/components/app/kit";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { adminStatusQuery, adminSubscriptionRequestsQuery, openPrivateProof } from "@/lib/subscription-queries";
import { rpc } from "@/lib/rpc";
import { money, dateTime } from "@/lib/format";
import { paymentMethodLabel, requestStatusLabel, type ReviewResult } from "@/lib/subscription-payments";

export const Route = createFileRoute("/_authenticated/app/admin/abonnements")({
  head: () => ({ meta: [{ title: "Administration des abonnements | GESTOCK" }] }),
  component: AdminSubscriptionsPage,
});

type Filter = "pending" | "all" | "approved" | "rejected";

function AdminSubscriptionsPage() {
  const queryClient = useQueryClient();
  const adminQuery = useQuery(adminStatusQuery);
  const isAdmin = adminQuery.data === true;
  const [filter, setFilter] = useState<Filter>("pending");
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [opening, setOpening] = useState<string | null>(null);
  const requestsQuery = useQuery({ ...adminSubscriptionRequestsQuery(filter), enabled: isAdmin });

  const reviewMutation = useMutation({
    mutationFn: async (input: { id: string; decision: "approved" | "rejected"; reason?: string }) => {
      if (input.decision === "rejected" && (input.reason?.trim().length ?? 0) < 3) {
        throw new Error("Indiquez un motif de refus d'au moins 3 caractères.");
      }
      return rpc<ReviewResult>("review_subscription_payment_request", {
        _request_id: input.id,
        _decision: input.decision,
        _reason: input.reason ?? null,
      });
    },
    onSuccess: async (result) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-subscription-requests"] }),
        queryClient.invalidateQueries({ queryKey: ["subscription-requests"] }),
        queryClient.invalidateQueries({ queryKey: ["shop"] }),
      ]);
      toast.success(result.status === "approved" ? "Paiement validé. Abonnement activé ou prolongé." : "Demande refusée.");
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "La décision n'a pas pu être enregistrée."),
  });

  async function showProof(path: string) {
    setOpening(path);
    try {
      await openPrivateProof(path);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Impossible d'ouvrir la preuve.");
    } finally {
      setOpening(null);
    }
  }

  if (adminQuery.isLoading) {
    return <><PageHeader title="Administration des abonnements" description="Vérification et traitement des paiements reçus." /><LoadingRows rows={4} /></>;
  }
  if (adminQuery.isError) {
    return <><PageHeader title="Administration des abonnements" /><ErrorState error={adminQuery.error} onRetry={() => void adminQuery.refetch()} /></>;
  }
  if (!isAdmin) {
    return <><PageHeader title="Accès réservé" /><Panel><div className="flex items-start gap-3"><ShieldCheck className="mt-0.5 size-5 text-muted-foreground" /><p className="text-sm text-muted-foreground">Cette page est réservée à l'administrateur GESTOCK autorisé. Votre compte ne dispose pas de cette permission.</p></div></Panel></>;
  }

  const requests = requestsQuery.data ?? [];
  return (
    <>
      <PageHeader title="Administration des abonnements" description="Vérifiez les transferts avant d'activer ou de prolonger un abonnement." />
      <Panel className="mb-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="font-semibold">Demandes de paiement</h2><p className="mt-1 text-sm text-muted-foreground">Chaque validation ajoute 30 jours à la période en cours. Une preuve ne vaut pas confirmation automatique.</p></div>
          <div className="flex flex-wrap gap-2">
            <select aria-label="Filtrer les demandes" className="h-9 rounded-md border border-input bg-background px-3 text-sm" value={filter} onChange={(event) => setFilter(event.target.value as Filter)}>
              <option value="pending">En attente</option><option value="all">Toutes</option><option value="approved">Validées</option><option value="rejected">Refusées</option>
            </select>
            <Button type="button" variant="outline" size="sm" onClick={() => void requestsQuery.refetch()} disabled={requestsQuery.isFetching}><RefreshCw className="size-4" /> Actualiser</Button>
          </div>
        </div>
      </Panel>
      {requestsQuery.isLoading ? <LoadingRows rows={4} /> : requestsQuery.isError ? <ErrorState error={requestsQuery.error} onRetry={() => void requestsQuery.refetch()} /> : requests.length === 0 ? (
        <Panel><p className="py-6 text-center text-sm text-muted-foreground">Aucune demande dans cette catégorie.</p></Panel>
      ) : (
        <div className="space-y-4">
          {requests.map((request) => (
            <Panel key={request.id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2"><h3 className="text-base font-semibold">{request.shop_name}</h3><Badge tone={request.status === "approved" ? "success" : request.status === "rejected" ? "danger" : "warning"}>{requestStatusLabel(request.status)}</Badge></div>
                  <p className="mt-1 text-sm text-muted-foreground">{request.requester_email ?? "Compte marchand"} · {request.contact_phone}</p>
                </div>
                <p className="text-lg font-semibold tabular-nums">{money(request.amount)}</p>
              </div>
              <dl className="mt-4 grid gap-3 rounded-xl bg-muted/50 p-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
                <div><dt className="text-muted-foreground">Moyen</dt><dd className="mt-1 font-medium">{paymentMethodLabel(request.payment_method)}</dd></div>
                <div><dt className="text-muted-foreground">Référence</dt><dd className="mt-1 break-all font-mono font-medium">{request.transaction_reference ?? "Non renseignée"}</dd></div>
                <div><dt className="text-muted-foreground">Date de demande</dt><dd className="mt-1 font-medium">{dateTime(request.created_at)}</dd></div>
                <div><dt className="text-muted-foreground">Durée demandée</dt><dd className="mt-1 font-medium">{request.duration_days} jours</dd></div>
                <div><dt className="text-muted-foreground">Téléphone boutique</dt><dd className="mt-1 font-medium">{request.shop_phone ?? "Non renseigné"}</dd></div>
                <div><dt className="text-muted-foreground">Fin d'abonnement actuelle</dt><dd className="mt-1 font-medium">{request.subscription_ends_at ? dateTime(request.subscription_ends_at) : "Aucun abonnement actif"}</dd></div>
              </dl>
              {request.proof_path && <div className="mt-4"><Button type="button" variant="outline" size="sm" onClick={() => void showProof(request.proof_path!)} disabled={opening !== null}><ExternalLink className="size-4" />{opening === request.proof_path ? "Ouverture…" : "Consulter la preuve privée"}</Button><span className="ml-3 text-xs text-muted-foreground">{request.proof_mime ?? "Fichier"} · {request.proof_size ? (request.proof_size / 1024 / 1024).toFixed(2) + " Mo" : ""}</span></div>}
              {request.status === "pending" && (
                <div className="mt-5 space-y-3 border-t border-border pt-4">
                  <div><label htmlFor={`reject-${request.id}`} className="mb-1.5 block text-sm font-medium">Motif de refus (obligatoire uniquement en cas de refus)</label><Textarea id={`reject-${request.id}`} rows={2} maxLength={1000} placeholder="Ex. Référence introuvable ou montant incorrect…" value={reasons[request.id] ?? ""} onChange={(event) => setReasons((current) => ({ ...current, [request.id]: event.target.value }))} /></div>
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" onClick={() => reviewMutation.mutate({ id: request.id, decision: "approved" })} disabled={reviewMutation.isPending}><CheckCircle2 className="size-4" />Valider le paiement</Button>
                    <Button type="button" variant="outline" className="border-destructive/40 text-destructive hover:bg-destructive/10" onClick={() => reviewMutation.mutate({ id: request.id, decision: "rejected", reason: reasons[request.id] ?? "" })} disabled={reviewMutation.isPending}><XCircle className="size-4" />Refuser la demande</Button>
                  </div>
                </div>
              )}
              {request.rejection_reason && <p className="mt-3 text-sm text-destructive">Motif : {request.rejection_reason}</p>}
            </Panel>
          ))}
        </div>
      )}
    </>
  );
}
