import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ShieldMinus, ShieldPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { grantPlatformAdmin, revokePlatformAdmin } from "@/lib/admin-queries";

export function AdminRoleDialog({ userId, email, isAdmin }: { userId: string; email: string; isAdmin: boolean }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: () => isAdmin ? revokePlatformAdmin(userId, reason) : grantPlatformAdmin(userId, reason),
    onSuccess: async (result) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-users"] }),
        queryClient.invalidateQueries({ queryKey: ["admin-overview"] }),
        queryClient.invalidateQueries({ queryKey: ["admin-actions"] }),
        queryClient.invalidateQueries({ queryKey: ["gestock-admin"] }),
      ]);
      if (result.status === "already_admin" || result.status === "not_admin") {
        toast.info("Le rôle était déjà dans l’état demandé.");
      } else {
        toast.success(isAdmin ? "Rôle administrateur retiré." : "Rôle administrateur accordé.");
      }
      setReason("");
      setOpen(false);
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Le rôle n’a pas pu être modifié."),
  });

  function changeOpen(next: boolean) {
    if (mutation.isPending) return;
    setOpen(next);
    if (!next) setReason("");
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button type="button" size="sm" variant={isAdmin ? "outline" : "default"}>
          {isAdmin ? <ShieldMinus /> : <ShieldPlus />}
          {isAdmin ? "Retirer le rôle" : "Accorder le rôle"}
        </Button>
      </DialogTrigger>
      <DialogContent className="w-[calc(100%-2rem)] max-w-lg p-5 sm:p-6">
        <DialogHeader>
          <DialogTitle>{isAdmin ? "Retirer" : "Accorder"} l’accès administrateur</DialogTitle>
          <DialogDescription>
            Compte concerné : <span className="font-medium text-foreground">{email}</span>. Cette décision sera enregistrée dans le journal.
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
            <Label htmlFor={`role-reason-${userId}`}>Motif obligatoire</Label>
            <Textarea
              id={`role-reason-${userId}`}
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
            <Button type="submit" variant={isAdmin ? "destructive" : "default"} disabled={mutation.isPending}>
              {mutation.isPending ? "Enregistrement…" : isAdmin ? "Confirmer le retrait" : "Confirmer l’attribution"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}