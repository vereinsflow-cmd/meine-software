"use client";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  FormError,
  SelectField,
  SubmitButton,
  TextareaField,
} from "@/components/shared/form-fields";
import type { MenuDialogProps } from "@/components/shared/more-actions";
import { useActionForm } from "@/hooks/use-action-form";
import { REPORT_REASON_LABEL, REPORT_REASONS } from "@/lib/chat-rules";
import { reportMessageAction } from "../report-actions";
import { reportMessageSchema, type ReportMessageFormInput } from "../report-schemas";

/** „Nachricht melden“ mit Grund und optionalem Text (ADR-0027). */
export function ReportMessageDialog({
  messageId,
  open,
  onOpenChange,
  onCloseAutoFocus,
}: { messageId: string } & MenuDialogProps) {
  const defaults: ReportMessageFormInput = {
    messageId,
    reason: "" as ReportMessageFormInput["reason"],
    note: "",
  };
  const { form, onSubmit, isPending, formError } = useActionForm({
    schema: reportMessageSchema,
    defaultValues: defaults,
    action: reportMessageAction,
    successMessage: "Danke. Der Verein sieht sich die Nachricht an.",
    onSuccess: () => {
      onOpenChange(false);
      form.reset(defaults);
    },
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent onCloseAutoFocus={onCloseAutoFocus} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Nachricht melden</DialogTitle>
          <DialogDescription>
            Die Meldung geht an den Vorstand bzw. die Vereinsverwaltung. Die Person, die die
            Nachricht geschrieben hat, erfährt nicht, wer gemeldet hat.
          </DialogDescription>
        </DialogHeader>
        <form method="post" onSubmit={onSubmit} noValidate className="grid gap-4">
          <FormError message={formError} />
          <SelectField
            form={form}
            name="reason"
            label="Grund"
            required
            placeholder="Bitte wählen"
            options={REPORT_REASONS.map((value) => ({ value, label: REPORT_REASON_LABEL[value] }))}
          />
          <TextareaField form={form} name="note" label="Was ist passiert? (freiwillig)" rows={3} />
          <p className="text-sm text-muted-foreground">
            Bei Fehlern der Software hilft „Hilfe &amp; Support“ – Meldungen von Nachrichten bleiben
            im Verein.
          </p>
          <SubmitButton pending={isPending} className="w-full">
            Melden
          </SubmitButton>
        </form>
      </DialogContent>
    </Dialog>
  );
}
