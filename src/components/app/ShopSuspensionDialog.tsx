import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { PauseCircle, PlayCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { setShopSuspended } from "@/lib/admin-queries";

export function ShopSuspensionDialog({ shopId, shopName, suspended }: { shopId: string; shopName: string; suspended: boolean }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: () => setShopSuspended({ shopId, suspended: !suspended, reason }),
    onSuccess: async (result) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-shops"] }),
        queryClient.invalidateQueries({ queryKey: ["admin-shop", shopId] }),
        queryClient.invalidateQueries({ queryKey: ["admin-overview"] }),
        queryClient.invalidateQueries({ queryKey: ["admin-actions"] }),
        queryClient.invalidateQueries({ queryKey: ["shop"] }),
      ]);
      if (result.status === "requires_review") {
        toast.warning("Aucun état antérieur fiable. La boutique reste suspendue et nécessite une décision humaine.");
      } else if (result.status === "unchanged") {
        toast.info("La boutique est déjà dans l’état demandé.");
      } else {
        toast.success(suspended ? "Boutique réactivée avec son état antérieur exact." : "Boutique suspendue.");
      }
      setReason("");
      setOpen(false);
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "L’opération a échoué."),
  });

  function changeOpen(next: boolean) {
    if (mutation.isPending) return;
    setOpen(next);
    if (!next) setReason("");
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant={suspended ? "default" : "destructive"}>
          {suspended ? <PlayCircle /> : <PauseCircle />}
          {suspended ? "Réactiver la boutique" : "Suspendre la boutique"}
        </Button>
      </DialogTrigger>
      <DialogContent className="w-[calc(100%-2rem)] max-w-lg p-5 sm:p-6">
        <DialogHeader>
          <DialogTitle>{suspended ? "Réactiver" : "Suspendre"} {shopName}</DialogTitle>
          <DialogDescription>
            {suspended
              ? "L’état antérieur sera restauré uniquement s’il est fiable. Sinon, la boutique restera suspendue."
              : "L’espace passera en lecture seule. Le plan et les dates actuels seront sauvegardés avant suspension."}
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (reason.trim().length < 3) {
              toast.error("Indiquez un motif d’au moins 3 caractères.");
              return;
            }
            mutation.mutate();
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="shop-suspension-reason">Motif obligatoire</Label>
            <Textarea
              id="shop-suspension-reason"
              rows={3}
              maxLength={1000}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Expliquez la raison de cette décision"
              disabled={mutation.isPending}
              autoFocus
            />
          </div>
          <DialogFooter className="gap-2 sm:space-x-0">
            <Button type="button" variant="outline" onClick={() => changeOpen(false)} disabled={mutation.isPending}>Annuler</Button>
            <Button type="submit" variant={suspended ? "default" : "destructive"} disabled={mutation.isPending}>
              {mutation.isPending ? "Enregistrement…" : suspended ? "Confirmer la réactivation" : "Confirmer la suspension"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}