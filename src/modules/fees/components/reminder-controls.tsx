"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { z } from "zod";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { FormError, SubmitButton, TextField } from "@/components/shared/form-fields";
import { useActionForm } from "@/hooks/use-action-form";
import { trimmedIdString } from "@/lib/id-schema";
import {
  sendRemindersAction,
  updateReminderSettingsAction,
  writeOffChargeAction,
} from "../actions";
import { reminderSettingsSchema, type ReminderSettingsInput } from "../reminders-schemas";

/** Bedienelemente der Erinnerungen (Etappe 14): senden, Briefe vermerken, Einstellungen, Ausbuchen. */

function SendButton({
  label,
  description,
  input,
  variant = "default",
  afterDone,
}: {
  label: string;
  description: string;
  input: { channel: "EMAIL" | "LETTER"; payerMemberIds?: string[] };
  variant?: "default" | "outline";
  afterDone?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  return (
    <AlertDialog open={open} onOpenChange={(next) => !pending && setOpen(next)}>
      <AlertDialogTrigger asChild>
        <Button variant={variant}>{label}</Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{label}?</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Abbrechen</AlertDialogCancel>
          <Button
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                const result = await sendRemindersAction(input);
                setOpen(false);
                if (!result.ok) {
                  toast.error(result.error.message);
                  return;
                }
                toast.success(
                  input.channel === "EMAIL"
                    ? `${result.data.sent} ${result.data.sent === 1 ? "Erinnerung" : "Erinnerungen"} verschickt.`
                    : `${result.data.sent} ${result.data.sent === 1 ? "Brief" : "Briefe"} vermerkt.`,
                  {
                    description:
                      result.data.withoutEmail.length > 0
                        ? `Ohne E-Mail-Adresse (bitte per Brief): ${result.data.withoutEmail.join(", ")}`
                        : undefined,
                  },
                );
                afterDone?.();
              })
            }
          >
            {pending ? "Einen Moment …" : "Ja"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function SendRemindersButton({ count }: { count: number }) {
  return (
    <SendButton
      label={`${count} ${count === 1 ? "Erinnerung" : "Erinnerungen"} per E-Mail senden`}
      description="Jeder Zahler mit E-Mail-Adresse bekommt eine Nachricht mit allen seinen überfälligen Beiträgen; die Beiträge steigen eine Stufe. Zahler ohne Adresse bleiben für den Brief stehen."
      input={{ channel: "EMAIL" }}
    />
  );
}

export function MarkLettersButton({ payerMemberIds }: { payerMemberIds: string[] }) {
  const router = useRouter();
  return (
    <SendButton
      variant="outline"
      label={`${payerMemberIds.length} ${payerMemberIds.length === 1 ? "Brief" : "Briefe"} als verschickt vermerken`}
      description="Erst vermerken, wenn die Briefe gedruckt und unterwegs sind – die Beiträge steigen dann eine Stufe."
      input={{ channel: "LETTER", payerMemberIds }}
      afterDone={() => router.push("/finanzen/beitraege/erinnerungen")}
    />
  );
}

export function ReminderSettingsForm({ defaults }: { defaults: ReminderSettingsInput }) {
  const { form, onSubmit, isPending, formError } = useActionForm({
    schema: reminderSettingsSchema,
    defaultValues: defaults,
    action: updateReminderSettingsAction,
    successMessage: "Einstellungen für Erinnerungen gespeichert.",
  });
  return (
    <form method="post" onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-3">
      <TextField
        form={form}
        name="afterDays"
        label="Erinnern nach (Tage überfällig)"
        inputMode="numeric"
        required
      />
      <TextField
        form={form}
        name="intervalDays"
        label="Nächste Stufe nach (Tagen)"
        inputMode="numeric"
        required
      />
      <TextField
        form={form}
        name="dunningFee"
        label="Mahngebühr ab der Mahnung (€)"
        inputMode="decimal"
        hint="Leer = keine. Nur, wenn Satzung oder Beitragsordnung eine Mahngebühr vorsehen."
      />
      <FormError message={formError} />
      <SubmitButton pending={isPending} className="justify-self-start sm:col-span-3">
        Speichern
      </SubmitButton>
    </form>
  );
}

const writeOffSchema = z.object({
  id: trimmedIdString,
  reason: z.string().trim().min(2, "Bitte gib kurz den Grund an.").max(300),
});

export function WriteOffDialog({
  id,
  number,
  openText,
}: {
  id: string;
  number: string;
  openText: string;
}) {
  const [open, setOpen] = useState(false);
  const { form, onSubmit, isPending, formError } = useActionForm({
    schema: writeOffSchema,
    defaultValues: { id, reason: "" },
    action: writeOffChargeAction,
    successMessage: `Beitrag ${number} ausgebucht.`,
    onSuccess: () => setOpen(false),
  });
  return (
    <Dialog open={open} onOpenChange={(next) => !isPending && setOpen(next)}>
      <DialogTrigger asChild>
        <Button variant="outline">Ausbuchen</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Beitrag {number} ausbuchen?</DialogTitle>
          <DialogDescription>
            Die offenen {openText} gelten dann als nicht mehr zu bekommen – endgültig. Bereits
            Bezahltes bleibt. Nicht zu verwechseln mit „Streichen“ (der Beitrag war ein Fehler).
          </DialogDescription>
        </DialogHeader>
        <form method="post" onSubmit={onSubmit} noValidate className="grid gap-4">
          <TextField
            form={form}
            name="reason"
            label="Grund"
            required
            placeholder="z. B. Austritt, nicht erreichbar"
          />
          <FormError message={formError} />
          <SubmitButton pending={isPending} variant="destructive" className="justify-self-start">
            Ausbuchen
          </SubmitButton>
        </form>
      </DialogContent>
    </Dialog>
  );
}
