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
import {
  CheckboxField,
  FormError,
  SelectField,
  SubmitButton,
  TextField,
} from "@/components/shared/form-fields";
import { useActionForm } from "@/hooks/use-action-form";
import { trimmedIdString } from "@/lib/id-schema";
import { centsToInput } from "@/lib/money";
import { RETURN_REASONS, returnFormSchema, type ReturnFormInput } from "../schemas";
import {
  bookDebitCreditAction,
  bookDebitReturnAction,
  cancelDebitBatchAction,
  createDebitBatchAction,
  sendPrenotificationsAction,
  submitDebitBatchAction,
} from "../actions";

/**
 * Knöpfe rund um den Lastschrift-Einzug (Etappe 12): erstellen (genau der Plan), Vorabankündigung, eingereicht, verwerfen,
 * Gutschrift buchen.
 */

/** Rückfrage mit einem Knopf, der eine Aktion ausführt (Meldung, danach ggf. weiterleiten). */
function ConfirmAction({
  label,
  title,
  description,
  confirm,
  variant = "default",
  run,
}: {
  label: string;
  title: string;
  description: string;
  confirm: string;
  variant?: "default" | "outline";
  run: () => Promise<boolean>;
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
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Abbrechen</AlertDialogCancel>
          <Button
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                if (await run()) setOpen(false);
              })
            }
          >
            {pending ? "Einen Moment …" : confirm}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function CreateBatchButton({
  collectionDate,
  dateText,
  inputHash,
  count,
  totalText,
}: {
  collectionDate: string;
  dateText: string;
  inputHash: string;
  count: number;
  totalText: string;
}) {
  const router = useRouter();
  const label = `Einzug über ${count} ${count === 1 ? "Lastschrift" : "Lastschriften"} erstellen`;
  return (
    <ConfirmAction
      label={label}
      title={`${label}?`}
      description={`Am ${dateText} werden ${totalText} eingezogen. Danach lädst du die SEPA-Datei herunter, verschickst die Vorabankündigung und reichst die Datei bei der Bank ein. Verwerfen geht bis dahin.`}
      confirm="Erstellen"
      run={async () => {
        const result = await createDebitBatchAction({ collectionDate, inputHash });
        if (!result.ok) {
          toast.error(result.error.message);
          router.refresh();
          return true;
        }
        toast.success(`Einzug ${result.data.label} erstellt.`);
        router.push(`/finanzen/lastschrift/${result.data.id}`);
        return true;
      }}
    />
  );
}

export function PrenotifyButton({ id, again }: { id: string; again: boolean }) {
  return (
    <ConfirmAction
      variant="outline"
      label={again ? "Vorabankündigung noch einmal senden" : "Vorabankündigung per E-Mail senden"}
      title="Vorabankündigung per E-Mail senden?"
      description="Jeder Zahler mit E-Mail-Adresse bekommt Betrag, Tag, Mandatsreferenz und Gläubiger-ID. Zahler ohne Adresse informierst du selbst (z. B. per Brief)."
      confirm="Senden"
      run={async () => {
        const result = await sendPrenotificationsAction({ id });
        if (!result.ok) {
          toast.error(result.error.message);
          return true;
        }
        toast.success(
          `${result.data.sent} ${result.data.sent === 1 ? "E-Mail" : "E-Mails"} verschickt.`,
          {
            description:
              result.data.withoutEmail.length > 0
                ? `Ohne E-Mail-Adresse: ${result.data.withoutEmail.join(", ")}`
                : undefined,
          },
        );
        return true;
      }}
    />
  );
}

export function SubmitBatchButton({ id }: { id: string }) {
  return (
    <ConfirmAction
      label="Bei der Bank eingereicht"
      title="Datei bei der Bank eingereicht?"
      description="Erst bestätigen, wenn die SEPA-Datei im Online-Banking hochgeladen und freigegeben ist. Danach lässt sich der Einzug nicht mehr verwerfen."
      confirm="Ja, eingereicht"
      run={async () => {
        const result = await submitDebitBatchAction({ id });
        if (!result.ok) toast.error(result.error.message);
        else toast.success("Als eingereicht vermerkt.");
        return true;
      }}
    />
  );
}

const cancelSchema = z.object({
  id: trimmedIdString,
  reason: z.string().trim().min(2, "Bitte gib kurz den Grund an.").max(300),
});

export function CancelBatchDialog({ id, label }: { id: string; label: string }) {
  const [open, setOpen] = useState(false);
  const { form, onSubmit, isPending, formError } = useActionForm({
    schema: cancelSchema,
    defaultValues: { id, reason: "" },
    action: cancelDebitBatchAction,
    successMessage: `Einzug ${label} verworfen.`,
    onSuccess: () => setOpen(false),
  });
  return (
    <Dialog open={open} onOpenChange={(next) => !isPending && setOpen(next)}>
      <DialogTrigger asChild>
        <Button variant="outline">Einzug verwerfen</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Einzug {label} verwerfen?</DialogTitle>
          <DialogDescription>
            Nur, wenn die Datei noch nicht bei der Bank ist. Die Beiträge sind danach frei für einen
            neuen Einzug; die Nummer bleibt als „verworfen“ sichtbar.
          </DialogDescription>
        </DialogHeader>
        <form method="post" onSubmit={onSubmit} noValidate className="grid gap-4">
          <TextField
            form={form}
            name="reason"
            label="Grund"
            required
            placeholder="z. B. falscher Tag"
          />
          <FormError message={formError} />
          <SubmitButton pending={isPending} variant="destructive" className="justify-self-start">
            Verwerfen
          </SubmitButton>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const creditSchema = z.object({
  id: trimmedIdString,
  bookingDate: z.string().trim().min(1, "Bitte gib ein Datum ein."),
});

export function BookCreditDialog({
  id,
  label,
  totalText,
  defaultDate,
}: {
  id: string;
  label: string;
  totalText: string;
  defaultDate: string;
}) {
  const [open, setOpen] = useState(false);
  const { form, onSubmit, isPending, formError } = useActionForm({
    schema: creditSchema,
    defaultValues: { id, bookingDate: defaultDate },
    action: bookDebitCreditAction,
    onSuccess: (result) => {
      toast.success(`Gutschrift gebucht (Nr. ${result.label}).`);
      setOpen(false);
    },
  });
  return (
    <Dialog open={open} onOpenChange={(next) => !isPending && setOpen(next)}>
      <DialogTrigger asChild>
        <Button>Gutschrift buchen</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Gutschrift zum Einzug {label} buchen</DialogTitle>
          <DialogDescription>
            {totalText} sind auf dem Konto eingegangen. Jede Lastschrift wird als Zahlung ihres
            Beitrags gebucht – in einer Einnahme. Mit eingelesenem Kontoauszug geht das auch über
            „Bank“ (der Umsatz wird dann gleich verknüpft).
          </DialogDescription>
        </DialogHeader>
        <form method="post" onSubmit={onSubmit} noValidate className="grid gap-4">
          <TextField
            form={form}
            name="bookingDate"
            label="Gutgeschrieben am"
            type="date"
            required
            inputClassName="sm:max-w-48"
          />
          <FormError message={formError} />
          <SubmitButton pending={isPending} className="justify-self-start">
            Buchen
          </SubmitButton>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** „Rücklastschrift erfassen“ für eine eingegangene Lastschrift (ohne eingelesenen Kontoauszug). */
export function ReturnDialog({
  itemId,
  number,
  payerName,
  amountCents,
  today,
}: {
  itemId: string;
  number: string;
  payerName: string;
  amountCents: number;
  today: string;
}) {
  const [open, setOpen] = useState(false);
  const { form, onSubmit, isPending, formError } = useActionForm({
    schema: returnFormSchema,
    defaultValues: {
      itemId,
      bookingDate: today,
      amount: centsToInput(amountCents),
      returnReason: "MD06",
      passOnFee: false,
    } satisfies ReturnFormInput,
    action: bookDebitReturnAction,
    onSuccess: (result) => {
      toast.success(`Rücklastschrift gebucht (Nr. ${result.label}).`, {
        description: result.feeChargeNumber
          ? `Gebühr berechnet als ${result.feeChargeNumber}.`
          : undefined,
      });
      setOpen(false);
    },
  });
  return (
    <Dialog open={open} onOpenChange={(next) => !isPending && setOpen(next)}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm" aria-label={`Rücklastschrift zu ${number} erfassen`}>
          Rücklastschrift …
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Rücklastschrift zu {number}</DialogTitle>
          <DialogDescription>
            Die Lastschrift von {payerName} kam zurück. Der Beitrag ist danach wieder offen und wird
            nicht von selbst neu eingezogen; eine Gebühr der Bank geht an „Bankgebühren“.
          </DialogDescription>
        </DialogHeader>
        <form method="post" onSubmit={onSubmit} noValidate className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField form={form} name="bookingDate" label="Belastet am" type="date" required />
            <TextField
              form={form}
              name="amount"
              label="Belastung in € (mit Gebühr)"
              inputMode="decimal"
              required
            />
          </div>
          <SelectField
            form={form}
            name="returnReason"
            label="Grund laut Bank"
            options={RETURN_REASONS}
          />
          <CheckboxField form={form} name="passOnFee" label={`Gebühr ${payerName} berechnen`} />
          <FormError message={formError} />
          <SubmitButton pending={isPending} className="justify-self-start">
            Buchen
          </SubmitButton>
        </form>
      </DialogContent>
    </Dialog>
  );
}
