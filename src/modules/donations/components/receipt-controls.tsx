"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CopyIcon } from "lucide-react";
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
import { issueReceiptAction, recordReceiptCopyAction, voidReceiptAction } from "../actions";

/**
 * Knöpfe der Zuwendungsbestätigungen (Etappe 16): erstellen (mit Rückfrage, danach zur Druckansicht), stornieren (mit Grund),
 * Zweitschrift drucken (im Protokoll vermerkt, auf dem Blatt „Zweitschrift“).
 */

export function IssueReceiptButton({
  donationIds,
  kind,
  donorName,
  amountText,
  count,
}: {
  donationIds: string[];
  kind: "MONEY" | "IN_KIND" | "COLLECTIVE";
  donorName: string;
  amountText: string;
  count: number;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const what =
    kind === "COLLECTIVE"
      ? "Sammelbestätigung"
      : kind === "IN_KIND"
        ? "Bestätigung über die Sachspende"
        : "Bestätigung";
  const visible = kind === "COLLECTIVE" ? "Sammelbestätigung erstellen" : "Bestätigung erstellen";
  return (
    <AlertDialog open={open} onOpenChange={(next) => !pending && setOpen(next)}>
      <AlertDialogTrigger asChild>
        <Button
          size="sm"
          variant={kind === "COLLECTIVE" ? "default" : "outline"}
          // Der sichtbare Text steht vorn im Namen (WCAG 2.5.3 „Label in Name“): Sprachsteuerung trifft den Knopf mit dem, was dasteht.
          aria-label={`${visible} für ${kind === "IN_KIND" ? `die Sachspende von ${donorName}` : donorName}`}
        >
          {visible}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {what} für {donorName} erstellen?
          </AlertDialogTitle>
          <AlertDialogDescription>
            {kind === "COLLECTIVE" ? `${count} Spenden, zusammen ${amountText}.` : `${amountText}.`}{" "}
            Die Bestätigung bekommt die nächste Nummer und ist danach fest – die Spenden lassen sich
            erst wieder ändern, wenn du sie stornierst. Danach drucken, von Hand unterschreiben und
            dem Spender geben.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Abbrechen</AlertDialogCancel>
          <Button
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                const result = await issueReceiptAction({ donationIds });
                if (!result.ok) {
                  toast.error(result.error.message);
                  setOpen(false);
                  router.refresh();
                  return;
                }
                toast.success(`Zuwendungsbestätigung ${result.data.label} erstellt.`);
                setOpen(false);
                router.push(`/finanzen/spenden/bestaetigungen/${result.data.id}`);
              })
            }
          >
            {pending ? "Einen Moment …" : "Erstellen"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

const voidSchema = z.object({
  id: trimmedIdString,
  reason: z.string().trim().min(2, "Bitte gib kurz den Grund an.").max(300),
});

export function VoidReceiptDialog({ id, label }: { id: string; label: string }) {
  const [open, setOpen] = useState(false);
  const { form, onSubmit, isPending, formError } = useActionForm({
    schema: voidSchema,
    defaultValues: { id, reason: "" },
    action: voidReceiptAction,
    successMessage: `Zuwendungsbestätigung ${label} storniert.`,
    onSuccess: () => setOpen(false),
  });
  return (
    <Dialog open={open} onOpenChange={(next) => !isPending && setOpen(next)}>
      <DialogTrigger asChild>
        <Button variant="outline">Stornieren</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Bestätigung {label} stornieren?</DialogTitle>
          <DialogDescription>
            Sie gilt dann nicht mehr; das Doppel bleibt mit dem Vermerk „storniert“. Die Spenden
            sind wieder frei – zum Ändern oder für eine neue Bestätigung mit neuer Nummer. Lass dir
            das Original vom Spender zurückgeben.
          </DialogDescription>
        </DialogHeader>
        <form method="post" onSubmit={onSubmit} noValidate className="grid gap-4">
          <TextField
            form={form}
            name="reason"
            label="Grund"
            required
            placeholder="z. B. falscher Betrag, Spender hat sich vertan"
          />
          <FormError message={formError} />
          <SubmitButton pending={isPending} variant="destructive" className="justify-self-start">
            Stornieren
          </SubmitButton>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * „Zweitschrift drucken“: vermerkt den Druck im Protokoll und druckt das Doppel mit dem Vermerk „Zweitschrift“ oben auf dem
 * Blatt (Element `#zb-zweitschrift` der Druckansicht – nach dem Drucken wieder ausgeblendet).
 */
export function CopyPrintButton({ id }: { id: string }) {
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="outline"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const result = await recordReceiptCopyAction({ id });
          if (!result.ok) {
            toast.error(result.error.message);
            return;
          }
          const mark = document.getElementById("zb-zweitschrift");
          mark?.removeAttribute("hidden");
          window.addEventListener("afterprint", () => mark?.setAttribute("hidden", ""), {
            once: true,
          });
          window.print();
        })
      }
    >
      <CopyIcon /> {pending ? "Einen Moment …" : "Zweitschrift drucken"}
    </Button>
  );
}
