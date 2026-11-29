"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { ConfirmAction } from "@/components/shared/confirm-dialog";
import { FormError, SubmitButton, TextareaField } from "@/components/shared/form-fields";
import { useActionForm } from "@/hooks/use-action-form";
import { holdRetentionAction, resumeRetentionAction } from "../ledger-actions";
import { retentionHoldSchema, type RetentionHoldInput } from "../retention-rules";

/**
 * Bereinigen anhalten bzw. fortsetzen (Etappe 22): Während einer Betriebsprüfung oder eines Rechtsstreits darf nichts aus den
 * Finanzen verschwinden (§ 147 Abs. 3 Satz 5 AO) – dann hält der Verein das Bereinigen an, mit Grund.
 */
export function HoldRetentionButton() {
  const [open, setOpen] = useState(false);
  const { form, onSubmit, isPending, formError } = useActionForm({
    schema: retentionHoldSchema,
    defaultValues: { reason: "" } satisfies RetentionHoldInput,
    action: holdRetentionAction,
    successMessage: "Bereinigen angehalten.",
    onSuccess: () => setOpen(false),
  });
  return (
    <Dialog open={open} onOpenChange={(next) => !isPending && setOpen(next)}>
      <DialogTrigger asChild>
        <Button variant="outline">Bereinigen anhalten</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Bereinigen anhalten</DialogTitle>
          <DialogDescription>
            Solange es angehalten ist, bleibt alles aus den Finanzen – auch nach Ablauf der Frist.
            Nötig etwa während einer Betriebsprüfung oder eines Rechtsstreits.
          </DialogDescription>
        </DialogHeader>
        <form method="post" onSubmit={onSubmit} noValidate className="grid gap-4">
          <TextareaField
            form={form}
            name="reason"
            label="Grund"
            hint="z. B. Betriebsprüfung ab März 2037"
            required
            rows={2}
          />
          <FormError message={formError} />
          <div>
            <SubmitButton pending={isPending}>Anhalten</SubmitButton>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ResumeRetentionButton() {
  return (
    <ConfirmAction
      trigger={<Button variant="outline">Bereinigen fortsetzen</Button>}
      title="Bereinigen fortsetzen?"
      description="Was seine Frist hinter sich hat, bereinigt VereinsFlow danach von selbst. Namen, Texte und Belege lassen sich dann nicht wiederherstellen."
      confirmLabel="Fortsetzen"
      action={() => resumeRetentionAction()}
      successMessage="Bereinigen fortgesetzt."
    />
  );
}
