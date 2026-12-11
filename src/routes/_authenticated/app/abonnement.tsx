import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarClock,
  Check,
  Copy,
  CreditCard,
  ExternalLink,
  FileUp,
  ShieldCheck,
  Smartphone,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader, Panel, StatCard, Badge, ErrorState, LoadingRows } from "@/components/app/kit";
import { SubscriptionAdminPanel } from "@/components/app/SubscriptionAdminPanel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useShop } from "@/lib/shop";
import { dateOnly, dateTime, money } from "@/lib/format";
import { supabase } from "@/integrations/supabase/client";
import { openPrivateProof, subscriptionRequestsQuery } from "@/lib/subscription-queries";
import {
  MAX_PROOF_SIZE,
  PAYMENT_METHODS,
  normalizePaymentRecipient,
  SUBSCRIPTION_DURATION_DAYS,
  SUBSCRIPTION_PRICE,
  paymentMethodLabel,
  requestStatusLabel,
  type PaymentMethod,
} from "@/lib/subscription-payments";

export const Route = createFileRoute("/_authenticated/app/abonnement")({
  head: () => ({
    meta: [
      { title: "Abonnement et paiement manuel | GESTOCK" },
      { name: "description", content: "Payez votre abonnement GESTOCK par Wave ou Orange Money et suivez sa validation manuelle." },
      { property: "og:title", content: "Abonnement et paiement manuel | GESTOCK" },
      { property: "og:description", content: "Tarif, dépôt de preuve et suivi de votre abonnement GESTOCK." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SubscriptionPage,
});

function SubscriptionPage() {
  const { shop, access } = useShop();
  const queryClient = useQueryClient();
  const requestsQuery = useQuery(subscriptionRequestsQuery(shop.id));
  const [copied, setCopied] = useState(false);
  const [method, setMethod] = useState<PaymentMethod>("wave");
  const [reference, setReference] = useState("");
  const [phone, setPhone] = useState(shop.phone ?? "");
  const [proof, setProof] = useState<File | null>(null);
  const [fileKey, setFileKey] = useState(0);
  const [openingPath, setOpeningPath] = useState<string | null>(null);

  const recipientQuery = useQuery({
    queryKey: ["subscription-payment-recipient", method],
    queryFn: async () => {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) throw new Error("Votre session a expiré. Reconnectez-vous.");
      const response = await fetch(`/api/subscription-payment-recipient?method=${method}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const result = (await response.json().catch(() => null)) as { recipient?: { value: string; label: string; configured: boolean }; error?: string } | null;
      if (!response.ok || !result?.recipient) throw new Error(result?.error || "Impossible de charger le numéro de réception.");
      return result.recipient;
    },
    staleTime: 60_000,
    retry: 1,
  });
  const recipient = recipientQuery.data ?? normalizePaymentRecipient(undefined);
  const requests = requestsQuery.data ?? [];
  const pending = requests.find((request) => request.status === "pending");
  const latestRejected = requests.find((request) => request.status === "rejected");
  const plan = shop.plan === "trial" ? "Essai gratuit" : shop.plan === "active" ? "Abonnement actif" : "Accès suspendu";
  const end = shop.plan === "trial" ? shop.trial_ends_at : shop.subscription_ends_at;

  const submitMutation = useMutation({
    mutationFn: async () => {
      if (!recipient.configured) throw new Error("Le numéro de réception n’est pas encore configuré. Aucun transfert ne doit être effectué pour le moment.");
      const cleanReference = reference.trim();
      if (cleanReference.length < 3 || cleanReference.length > 100) {
        throw new Error("La référence de transaction doit contenir entre 3 et 100 caractères.");
      }
      if (!proof) throw new Error("Ajoutez la capture ou le reçu de votre transfert.");
      if (proof.size <= 0 || proof.size > MAX_PROOF_SIZE) throw new Error("La preuve ne doit pas dépasser 5 Mo.");
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) throw new Error("Votre session a expiré. Reconnectez-vous.");

      const form = new FormData();
      form.set("shopId", shop.id);
      form.set("method", method);
      form.set("reference", cleanReference);
      form.set("contactPhone", phone.trim());
      form.set("proof", proof);
      const response = await fetch("/api/subscription-proofs", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      });
      const result = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) throw new Error(result?.error || "L’envoi de la demande a échoué. Réessayez.");
    },
    onSuccess: async () => {
      setReference("");
      setProof(null);
      setFileKey((value) => value + 1);
      await queryClient.invalidateQueries({ queryKey: ["subscription-requests", shop.id] });
      toast.success("Demande envoyée. Votre abonnement sera activé après vérification manuelle du transfert.");
    },
    onError: (error) => toast.error(error.message),
  });

  const proofMutation = useMutation({
    mutationFn: openPrivateProof,
    onMutate: (path) => setOpeningPath(path),
    onSettled: () => setOpeningPath(null),
    onError: (error) => toast.error(error.message),
  });

  async function copyRecipient() {
    if (!recipient.configured) {
      toast.error("Le numéro de réception n’est pas encore configuré.");
      return;
    }
    try {
      await navigator.clipboard.writeText(recipient.value);
      setCopied(true);
      toast.success("Numéro de réception copié.");
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error(`Copie impossible. Notez le numéro ${recipient.label}.`);
    }
  }

  return (
    <>
      <PageHeader
        title="Abonnement"
        description="Consultez votre accès, envoyez une preuve de transfert et suivez chaque décision de validation."
      />

      <SubscriptionAdminPanel />

      <div className="mb-5 grid gap-3 sm:grid-cols-2">
        <StatCard label="Formule actuelle" value={plan} icon={CreditCard} tone="brand" hint={access.writable ? "Modifications autorisées" : "Espace en lecture seule"} />
        <StatCard
          label={shop.plan === "trial" ? "Fin de l’essai" : "Fin de l’abonnement"}
          value={end ? dateOnly(end) : "Non définie"}
          icon={ShieldCheck}
          hint={access.daysLeft !== null ? `${access.daysLeft} jour${access.daysLeft === 1 ? "" : "s"} restant${access.daysLeft === 1 ? "" : "s"}` : "Accès actif"}
        />
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-[0.9fr_1.1fr]">
        <div className="space-y-5">
          <Panel title="Un tarif simple" description="Le renouvellement ajoute 30 jours sans raccourcir une période encore active.">
            <div className="flex items-end gap-2">
              <span className="font-display text-4xl font-semibold tracking-tight">{money(SUBSCRIPTION_PRICE)}</span>
              <span className="pb-1 text-sm text-muted-foreground">pour {SUBSCRIPTION_DURATION_DAYS} jours</span>
            </div>
            <div className="mt-5 rounded-xl border border-brand/30 bg-brand-soft p-4">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Numéro de réception {method === "wave" ? "Wave" : "Orange Money"}</p>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
                <span className="tnum font-mono text-xl font-semibold">{recipient.label}</span>
                <Button type="button" variant="outline" size="sm" onClick={copyRecipient} disabled={!recipient.configured}>
                  {copied ? <Check /> : <Copy />} {copied ? "Copié" : "Copier"}
                </Button>
              </div>
            </div>
            {recipient.configured ? (
              <ol className="mt-5 space-y-3 text-sm">
                <li className="flex gap-3"><span className="font-semibold text-brand-foreground">1.</span><span>Ouvrez vous-même Wave ou Orange Money sur votre téléphone.</span></li>
                <li className="flex gap-3"><span className="font-semibold text-brand-foreground">2.</span><span>Choisissez le transfert d’argent vers le numéro indiqué ci-dessus.</span></li>
                <li className="flex gap-3"><span className="font-semibold text-brand-foreground">3.</span><span>Transférez exactement {money(SUBSCRIPTION_PRICE)}, puis conservez la référence et le reçu.</span></li>
                <li className="flex gap-3"><span className="font-semibold text-brand-foreground">4.</span><span>Envoyez la demande avec votre preuve. L’activation reste manuelle.</span></li>
              </ol>
            ) : (
              <p className="mt-5 rounded-xl border border-warning/40 bg-warning/10 p-4 text-sm text-muted-foreground">
                Le numéro de réception doit être configuré par l’administrateur avant tout paiement. N’effectuez aucun transfert tant que ce numéro n’apparaît pas ici.
              </p>
            )}
          </Panel>

          <Panel>
            <div className="flex gap-3">
              <CalendarClock className="size-5 shrink-0 text-muted-foreground" />
              <div>
                <h2 className="font-semibold">Vérification humaine</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Aucun paiement n’est confirmé automatiquement. L’administrateur compare votre référence et votre preuve au transfert reçu avant toute activation.
                </p>
              </div>
            </div>
          </Panel>
        </div>

        <Panel
          title="Demande d’activation ou de renouvellement"
          description="La référence de transaction et la preuve sont obligatoires. Formats acceptés : JPEG, PNG, WebP ou PDF, 5 Mo maximum."
        >
          {pending ? (
            <div className="rounded-xl border border-warning/40 bg-warning/10 p-5">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="warning">En attente de vérification</Badge>
                <span className="text-xs text-muted-foreground">Envoyée le {dateTime(pending.created_at)}</span>
              </div>
              <p className="mt-3 text-sm">Référence : <span className="font-mono font-medium">{pending.transaction_reference}</span></p>
              <p className="mt-2 text-sm text-muted-foreground">Une seule demande peut être en attente. Vous pourrez en envoyer une autre après la décision.</p>
            </div>
          ) : (
            <>
              {latestRejected && (
                <div className="mb-5 rounded-xl border border-destructive/25 bg-destructive/5 p-4">
                  <Badge tone="danger">Demande précédente refusée</Badge>
                  <p className="mt-2 text-sm font-medium">Motif : {latestRejected.rejection_reason}</p>
                  <p className="mt-1 text-xs text-muted-foreground">La demande refusée reste dans l’historique. Corrigez les informations puis envoyez une nouvelle demande ci-dessous.</p>
                </div>
              )}
              <form
                id="nouvelle-demande"
                className="space-y-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  submitMutation.mutate();
                }}
              >
                <fieldset>
                  <legend className="mb-2 text-sm font-medium">Moyen utilisé *</legend>
                  <div className="grid grid-cols-2 gap-3">
                    {PAYMENT_METHODS.map((item) => (
                      <label key={item.value} className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3 text-sm font-medium transition-colors ${method === item.value ? "border-brand bg-brand-soft" : "border-input bg-background hover:bg-accent"}`}>
                        <input type="radio" name="payment-method" value={item.value} checked={method === item.value} onChange={() => setMethod(item.value)} className="size-4 accent-primary" />
                        <Smartphone className="size-4 text-muted-foreground" /> {item.label}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <div>
                  <label htmlFor="transaction-reference" className="mb-1.5 block text-sm font-medium">Référence de transaction *</label>
                  <Input id="transaction-reference" value={reference} onChange={(event) => setReference(event.target.value)} placeholder="Référence indiquée sur le reçu" minLength={3} maxLength={100} required disabled={submitMutation.isPending} />
                </div>
                <div>
                  <label htmlFor="payment-phone" className="mb-1.5 block text-sm font-medium">Téléphone utilisé pour le transfert</label>
                  <Input id="payment-phone" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="Ex. 77 000 00 00" maxLength={30} disabled={submitMutation.isPending} />
                </div>
                <div>
                  <label htmlFor="payment-proof" className="mb-1.5 block text-sm font-medium">Preuve de paiement *</label>
                  <Input
                    key={fileKey}
                    id="payment-proof"
                    type="file"
                    accept=".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf"
                    onChange={(event) => setProof(event.target.files?.[0] ?? null)}
                    required
                    disabled={submitMutation.isPending}
                    className="h-auto cursor-pointer py-2.5 file:mr-3 file:cursor-pointer file:rounded-md file:border-0 file:bg-muted file:px-3 file:py-1.5 file:text-xs file:font-medium"
                  />
                  {proof && <p className="mt-1.5 text-xs text-muted-foreground">{proof.name}, {(proof.size / 1024 / 1024).toFixed(2).replace(".", ",")} Mo</p>}
                </div>
                <Button type="submit" className="w-full sm:w-auto" disabled={submitMutation.isPending || !recipient.configured}>
                  <FileUp /> {submitMutation.isPending ? "Vérification et envoi…" : "Envoyer la demande"}
                </Button>
                <p className="text-xs text-muted-foreground">{recipient.configured ? "Ce bouton dépose une demande. Il ne valide pas le paiement et n’active pas l’abonnement." : `Le numéro de réception ${method === "wave" ? "Wave" : "Orange Money"} doit être configuré avant le paiement.`}</p>
              </form>
            </>
          )}
        </Panel>
      </div>

      <Panel className="mt-5" title="Historique de vos demandes" description="Les demandes validées et refusées sont conservées avec leur décision.">
        {requestsQuery.isLoading ? (
          <LoadingRows rows={3} />
        ) : requestsQuery.isError ? (
          <ErrorState error={requestsQuery.error} onRetry={() => void requestsQuery.refetch()} />
        ) : requests.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Aucune demande envoyée pour le moment.</p>
        ) : (
          <div className="space-y-3">
            {requests.map((request) => (
              <article key={request.id} className="rounded-xl border border-border p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={request.status === "approved" ? "success" : request.status === "rejected" ? "danger" : "warning"}>{requestStatusLabel(request.status)}</Badge>
                      <span className="text-sm font-medium">{paymentMethodLabel(request.payment_method)}</span>
                      <span className="text-sm text-muted-foreground">{money(request.amount)}</span>
                    </div>
                    <p className="mt-2 text-sm">Référence : <span className="font-mono">{request.transaction_reference || "Ancienne demande sans référence"}</span></p>
                    <p className="mt-1 text-xs text-muted-foreground">Envoyée le {dateTime(request.created_at)}{request.decided_at ? `, décidée le ${dateTime(request.decided_at)}` : ""}</p>
                    {request.rejection_reason && <p className="mt-2 text-sm text-destructive">Motif du refus : {request.rejection_reason}</p>}
                  </div>
                  {request.proof_path && (
                    <Button type="button" variant="outline" size="sm" disabled={proofMutation.isPending} onClick={() => proofMutation.mutate(request.proof_path!)}>
                      <ExternalLink /> {openingPath === request.proof_path ? "Ouverture…" : "Voir la preuve"}
                    </Button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </Panel>
    </>
  );
}
