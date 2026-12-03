import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ExternalLink, RefreshCw, ShieldCheck, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Badge, ErrorState, LoadingRows, Panel } from "@/components/app/kit";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { adminStatusQuery, adminSubscriptionRequestsQuery, openPrivateProof } from "@/lib/subscription-queries";
import { money, dateTime, dateOnly } from "@/lib/format";
import { rpc } from "@/lib/rpc";
import { paymentMethodLabel, requestStatusLabel, type ReviewResult } from "@/lib/subscription-payments";

type Filter = "all" | "pending" | "approved" | "rejected";

const filters: { value: Filter; label: string }[] = [
  { value: "pending", label: "À vérifier" },
  { value: "all", label: "Toutes" },
  { value: "approved", label: "Validées" },
  { value: "rejected", label: "Refusées" },
];

export function SubscriptionAdminPanel({ showDenied = false }: { showDenied?: boolean }) {
  const queryClient = useQueryClient();
  const adminQuery = useQuery(adminStatusQuery);
  const [filter, setFilter] = useState<Filter>("pending");
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [opening, setOpening] = useState<string | null>(null);
  const requestsQuery = useQuery({
    ...adminSubscriptionRequestsQuery(filter),
    enabled: adminQuery.data === true,
  });

  const reviewMutation = useMutation({
    mutationFn: async ({ id, decision, reason }: { id: string; decision: "approved" | "rejected"; reason?: string }) =>
      rpc<ReviewResult>("review_subscription_payment_request", {
        _request_id: id,
        _decision: decision,
        _reason: reason ?? null,
      }),
    onSuccess: async (result) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-subscription-requests"] }),
        queryClient.invalidateQueries({ queryKey: ["subscription-requests"] }),
        queryClient.invalidateQueries({ queryKey: ["shop"] }),
      ]);
      if (result.status === "approved") {
        toast.success(result.idempotent ? "Cette demande était déjà validée." : "Paiement validé. Les 30 jours ont été ajoutés à l’abonnement.");
      } else {
        toast.success("Demande refusée. Le motif a été enregistré.");
      }
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "La décision n’a pas pu être enregistrée."),
  });

  if (adminQuery.isLoading) return showDenied ? <Panel title="Vérification des droits"><LoadingRows rows={2} /></Panel> : null;
  if (adminQuery.isError) return showDenied ? <ErrorState error={adminQuery.error} /> : null;
  if (adminQuery.data !== true) return showDenied ? <Panel title="Accès réservé"><p className="text-sm text-muted-foreground">Cette interface est réservée au compte administrateur GESTOCK autorisé. Connectez-vous avec l’adresse administrateur vérifiée.</p></Panel> : null;

  const requests = requestsQuery.data ?? [];

  async function viewProof(id: string, path: string) {
    setOpening(id);
    try {
      await openPrivateProof(path);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Impossible d’ouvrir la preuve.");
    } finally {
      setOpening(null);
    }
  }

  return (
    <Panel
      className="mt-6"
      title="Administration des abonnements"
      description="Vérifiez le transfert reçu avant toute activation. Aucune demande n’est approuvée automatiquement."
      actions={<Badge tone="brand"><ShieldCheck className="size-3" /> Administrateur</Badge>}
    >
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrer les demandes">
          {filters.map((item) => (
            <Button
              key={item.value}
              type="button"
              size="sm"
              variant={filter === item.value ? "default" : "outline"}
              onClick={() => setFilter(item.value)}
            >
              {item.label}
            </Button>
          ))}
        </div>
        <Button type="button" size="sm" variant="ghost" onClick={() => void requestsQuery.refetch()} disabled={requestsQuery.isFetching}>
          <RefreshCw className={requestsQuery.isFetching ? "size-4 animate-spin" : "size-4"} /> Actualiser
        </Button>
      </div>

      {requestsQuery.isLoading ? (
        <LoadingRows rows={3} />
      ) : requestsQuery.isError ? (
        <ErrorState error={requestsQuery.error} onRetry={() => void requestsQuery.refetch()} />
      ) : requests.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border px-5 py-10 text-center">
          <CheckCircle2 className="mx-auto size-8 text-muted-foreground" />
          <p className="mt-3 text-sm font-medium">Aucune demande dans cette catégorie</p>
          <p className="mt-1 text-xs text-muted-foreground">Les nouvelles demandes de paiement apparaîtront ici.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {requests.map((request) => {
            const isPending = request.status === "pending";
            const reason = reasons[request.id] ?? "";
            return (
              <article key={request.id} className="rounded-xl border border-border p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={request.status === "approved" ? "success" : request.status === "rejected" ? "danger" : "warning"}>
                        {requestStatusLabel(request.status)}
                      </Badge>
                      <span className="text-sm font-semibold">{request.shop_name}</span>
                      <span className="text-xs text-muted-foreground">{paymentMethodLabel(request.payment_method)}</span>
                    </div>
                    <p className="mt-2 text-xl font-semibold tabular-nums">{money(request.amount)}</p>
                    <p className="mt-1 break-all text-sm text-muted-foreground">Référence : <span className="font-mono text-foreground">{request.transaction_reference ?? "Non renseignée"}</span></p>
                  </div>
                  <div className="text-left text-xs text-muted-foreground sm:text-right">
                    <p>Reçue le {dateTime(request.created_at)}</p>
                    <p className="mt-1">{request.duration_days} jours · {request.currency}</p>
                  </div>
                </div>

                <div className="mt-4 grid gap-3 rounded-lg bg-muted/40 p-3 text-sm sm:grid-cols-2">
                  <div><p className="text-xs text-muted-foreground">Contact de la boutique</p><p className="mt-1 font-medium">{request.shop_phone || "Non renseigné"}</p></div>
                  <div><p className="text-xs text-muted-foreground">Téléphone du transfert</p><p className="mt-1 font-medium">{request.contact_phone || "Non renseigné"}</p></div>
                  <div><p className="text-xs text-muted-foreground">Compte demandeur</p><p className="mt-1 break-all font-medium">{request.requester_email || request.requester_name || request.requested_by}</p></div>
                  <div><p className="text-xs text-muted-foreground">Fin actuelle de l’abonnement</p><p className="mt-1 font-medium">{request.subscription_ends_at ? dateOnly(request.subscription_ends_at) : "Aucune"}</p></div>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-muted-foreground">
                    {request.proof_path ? "Justificatif privé disponible" : "Aucun justificatif associé"}
                    {request.proof_size ? ` · ${(request.proof_size / 1024 / 1024).toFixed(2).replace(".", ",")} Mo` : ""}
                  </div>
                  {request.proof_path && (
                    <Button type="button" variant="outline" size="sm" disabled={opening === request.id} onClick={() => void viewProof(request.id, request.proof_path!)}>
                      <ExternalLink /> {opening === request.id ? "Ouverture…" : "Consulter la preuve"}
                    </Button>
                  )}
                </div>

                {request.status === "rejected" && request.rejection_reason && (
                  <p className="mt-3 rounded-lg border border-destructive/20 bg-destructive/5 p-3 text-sm text-destructive">
                    Motif du refus : {request.rejection_reason}
                  </p>
                )}
                {request.status === "approved" && (
                  <p className="mt-3 rounded-lg border border-success/20 bg-success/5 p-3 text-sm">
                    Validée le {request.decided_at ? dateTime(request.decided_at) : "date inconnue"}{request.subscription_ends_at ? ` · nouvel échéancier : ${dateOnly(request.subscription_ends_at)}` : ""}
                  </p>
                )}

                {isPending && (
                  <div className="mt-4 border-t border-border pt-4">
                    <div className="mb-3">
                      <label htmlFor={`reason-${request.id}`} className="mb-1.5 block text-sm font-medium">Motif du refus (obligatoire pour refuser)</label>
                      <Textarea
                        id={`reason-${request.id}`}
                        value={reason}
                        onChange={(event) => setReasons((current) => ({ ...current, [request.id]: event.target.value }))}
                        placeholder="Ex. Référence introuvable ou montant reçu incorrect…"
                        maxLength={1000}
                        rows={2}
                        disabled={reviewMutation.isPending}
                      />
                      <p className="mt-1 text-right text-xs text-muted-foreground">{reason.trim().length}/1000</p>
                    </div>
                    <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                      <Button
                        type="button"
                        variant="outline"
                        className="text-destructive hover:text-destructive"
                        disabled={reviewMutation.isPending || reason.trim().length < 3}
                        onClick={() => {
                          if (!window.confirm("Confirmer le refus de cette demande ?")) return;
                          reviewMutation.mutate({ id: request.id, decision: "rejected", reason: reason.trim() });
                        }}
                      >
                        <XCircle /> Refuser
                      </Button>
                      <Button
                        type="button"
                        disabled={reviewMutation.isPending || !request.proof_path || !request.transaction_reference}
                        onClick={() => {
                          if (!window.confirm(`Confirmer la réception de ${money(request.amount)} pour ${request.shop_name} et activer 30 jours ?`)) return;
                          reviewMutation.mutate({ id: request.id, decision: "approved" });
                        }}
                      >
                        <CheckCircle2 /> Valider le paiement
                      </Button>
                    </div>
                    {!request.proof_path && <p className="mt-2 text-xs text-destructive">Validation bloquée : justificatif manquant.</p>}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
      <p className="mt-4 text-xs text-muted-foreground">
        {filter === "pending" ? `${requests.length} demande(s) à examiner.` : `${requests.length} demande(s) affichée(s).`} Les décisions sont enregistrées côté serveur et ne peuvent pas être modifiées par le commerçant.
      </p>
    </Panel>
  );
}
