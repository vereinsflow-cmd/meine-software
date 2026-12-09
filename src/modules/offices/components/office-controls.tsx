"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { PencilIcon, PlusIcon, TrashIcon } from "lucide-react";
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
import { FormError, SelectField, SubmitButton, TextField } from "@/components/shared/form-fields";
import { useActionForm } from "@/hooks/use-action-form";
import { OFFICE_SUGGESTIONS } from "@/lib/club-duties";
import { createOfficeAction, deleteOfficeAction, updateOfficeAction } from "../actions";
import { officeFormSchema, type OfficeFormInput } from "../schemas";

/** Amt eintragen oder ändern (ADR-0027). */
export function OfficeFormDialog({
  officeId,
  defaults,
  members,
  label,
}: {
  officeId?: string;
  defaults: OfficeFormInput;
  members: { value: string; label: string }[];
  /** Name des Amts für die Beschriftung des Bearbeiten-Knopfs. */
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const { form, onSubmit, isPending, formError } = useActionForm({
    schema: officeFormSchema,
    defaultValues: defaults,
    action: (values) =>
      officeId ? updateOfficeAction({ id: officeId, values }) : createOfficeAction(values),
    successMessage: officeId ? "Amt gespeichert." : "Amt eingetragen.",
    onSuccess: () => {
      setOpen(false);
      if (!officeId) form.reset(defaults);
      router.refresh();
    },
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {officeId ? (
          <Button variant="ghost" size="sm" aria-label={`${label ?? "Amt"} bearbeiten`}>
            <PencilIcon /> Bearbeiten
          </Button>
        ) : (
          <Button>
            <PlusIcon /> Amt eintragen
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{officeId ? "Amt bearbeiten" : "Amt eintragen"}</DialogTitle>
          <DialogDescription>
            Wer hat welches Amt, und bis wann läuft die Amtszeit? 90 Tage vor dem Ende erinnern wir
            euch an die Wahl.
          </DialogDescription>
        </DialogHeader>
        <form method="post" onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <FormError message={formError} />
          </div>
          <TextField form={form} name="title" label="Amt" required className="sm:col-span-2" />
          <div
            role="group"
            className="flex flex-wrap gap-2 sm:col-span-2"
            aria-label="Vorschläge für das Amt"
          >
            {OFFICE_SUGGESTIONS.map((title) => (
              <Button
                key={title}
                type="button"
                variant="outline"
                size="sm"
                onClick={() => form.setValue("title", title, { shouldDirty: true })}
              >
                {title}
              </Button>
            ))}
          </div>
          <SelectField
            form={form}
            name="memberId"
            label="Person"
            required
            placeholder="Bitte wählen"
            options={members}
            className="sm:col-span-2"
          />
          <TextField form={form} name="electedOn" label="Gewählt am" type="date" />
          <TextField
            form={form}
            name="termEndsOn"
            label="Amtszeit bis"
            type="date"
            hint="Leer lassen, wenn es kein festes Ende gibt."
          />
          <div className="sm:col-span-2">
            <SubmitButton pending={isPending} className="w-full">
              {officeId ? "Speichern" : "Amt eintragen"}
            </SubmitButton>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function DeleteOfficeButton({ id, title }: { id: string; title: string }) {
  const router = useRouter();
  return (
    <ConfirmAction
      trigger={
        <Button variant="ghost" size="sm" aria-label={`${title} entfernen`}>
          <TrashIcon /> Entfernen
        </Button>
      }
      title="Amt entfernen?"
      description={`„${title}“ wird aus der Liste der Ämter entfernt. Das Mitglied bleibt unverändert.`}
      confirmLabel="Entfernen"
      destructive
      action={() => deleteOfficeAction({ id })}
      successMessage="Amt entfernt."
      onSuccess={() => router.refresh()}
    />
  );
}
