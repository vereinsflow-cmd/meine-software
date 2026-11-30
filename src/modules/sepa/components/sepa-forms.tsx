"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { FormError, SelectField, SubmitButton, TextField } from "@/components/shared/form-fields";
import { useActionForm } from "@/hooks/use-action-form";
import { formatCalendarDate } from "@/lib/dates";
import { createMandateAction, revokeMandateAction, updateSepaSettingsAction } from "../actions";
import {
  mandateCreateSchema,
  mandateRevokeSchema,
  sepaSettingsSchema,
  type MandateCreateInput,
  type SepaSettingsInput,
} from "../schemas";
import type { MandateDto, SepaSettings } from "../service";

/**
 * Formulare der Lastschrift (Etappe 11): Einstellungen (Gläubiger-ID, Name, Einzugskonto mit IBAN, Vorabankündigung) und
 * Mandate auf der Karte „Beitrag“ eines Mitglieds.
 */

export function SepaSettingsForm({ settings }: { settings: SepaSettings }) {
  const { form, onSubmit, isPending, formError } = useActionForm({
    schema: sepaSettingsSchema,
    defaultValues: {
      creditorId: settings.creditorId ?? "",
      creditorName: settings.creditorName,
      accountId: settings.accountId ?? "",
      iban: "",
      bic: settings.bic ?? "",
      prenotificationDays: String(settings.prenotificationDays),
    } satisfies SepaSettingsInput,
    action: updateSepaSettingsAction,
    successMessage: "Lastschrift-Einstellungen gespeichert.",
    onSuccess: (_data, f) => f.setValue("iban", ""),
  });
  return (
    <form method="post" onSubmit={onSubmit} noValidate className="grid gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          form={form}
          name="creditorId"
          label="Gläubiger-ID"
          required
          placeholder="DE98ZZZ09999999999"
          hint="Von der Bundesbank, steht in der Vereinbarung mit der Bank zur Lastschrift."
        />
        <TextField
          form={form}
          name="creditorName"
          label="Name auf dem Kontoauszug der Mitglieder"
          required
          hint="Höchstens 70 Zeichen, Umlaute werden ausgeschrieben."
        />
        <SelectField
          form={form}
          name="accountId"
          label="Einzug auf das Konto"
          options={settings.accounts}
          required
        />
        <TextField
          form={form}
          name="iban"
          label="IBAN dieses Kontos"
          placeholder={settings.ibanMasked ?? "DE89 3704 0044 0532 0130 00"}
          required={!settings.ibanMasked}
          hint={
            settings.ibanMasked
              ? `Gespeichert: ${settings.ibanMasked} – nur ausfüllen, um sie zu ändern.`
              : "Wird verschlüsselt gespeichert."
          }
          autoComplete="off"
        />
        <TextField
          form={form}
          name="bic"
          label="BIC (freiwillig)"
          hint="Leer lassen – bei deutschen Konten ergänzt VereinsFlow sie aus der IBAN."
        />
        <TextField
          form={form}
          name="prenotificationDays"
          label="Vorabankündigung (Tage vor dem Einzug)"
          inputMode="numeric"
          required
          hint="Gesetzlich 14 Tage – kürzer nur, wenn es so im Mandat oder in der Beitragsordnung steht."
          inputClassName="sm:max-w-24"
        />
      </div>
      <FormError message={formError} />
      <SubmitButton pending={isPending} className="justify-self-start">
        Speichern
      </SubmitButton>
    </form>
  );
}

/** Lastschrift auf der Karte „Beitrag“: geltendes Mandat (oder Hinweis), anlegen, widerrufen. */
export function MandateSection({
  memberId,
  memberName,
  mandates,
  canManage,
  directDebit,
  today,
}: {
  memberId: string;
  memberName: string;
  mandates: MandateDto[];
  canManage: boolean;
  /** Zahlweg ist Lastschrift (dann fehlt ohne Mandat etwas). */
  directDebit: boolean;
  today: string;
}) {
  const active = mandates.find((m) => m.status === "ACTIVE") ?? null;
  return (
    <div className="grid gap-2 rounded-xl border p-3">
      <p className="font-medium">Lastschrift</p>
      {active ? (
        <div className="grid gap-1">
          <p>
            Mandat <span className="tabular-nums">{active.reference}</span> · {active.ibanMasked}
            {active.bankName && <span className="text-muted-foreground"> · {active.bankName}</span>}
          </p>
          <p className="text-xs text-muted-foreground">
            {active.accountHolder}, unterschrieben am {formatCalendarDate(active.signedOn)}
            {active.lastCollectedOn
              ? ` · zuletzt eingezogen am ${formatCalendarDate(active.lastCollectedOn)}`
              : " · noch nicht eingezogen"}
          </p>
          {active.expired && (
            <p className="text-amber-700 dark:text-amber-400">
              36 Monate ohne Einzug – das Mandat ist verfallen. Bitte ein neues unterschreiben
              lassen.
            </p>
          )}
        </div>
      ) : (
        <p className={directDebit ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground"}>
          {directDebit
            ? "Zahlweg Lastschrift, aber kein Mandat – ohne Mandat wird nicht eingezogen."
            : "Kein Mandat."}
        </p>
      )}
      {canManage && (
        <div className="flex flex-wrap gap-2">
          {active ? (
            <RevokeMandateDialog id={active.id} reference={active.reference} />
          ) : (
            <CreateMandateDialog memberId={memberId} memberName={memberName} today={today} />
          )}
        </div>
      )}
      {mandates.some((m) => m.status === "REVOKED") && (
        <p className="text-xs text-muted-foreground">
          Widerrufen:{" "}
          {mandates
            .filter((m) => m.status === "REVOKED")
            .map((m) => `${m.reference} (${m.revokedReason})`)
            .join(", ")}
        </p>
      )}
    </div>
  );
}

function CreateMandateDialog({
  memberId,
  memberName,
  today,
}: {
  memberId: string;
  memberName: string;
  today: string;
}) {
  const [open, setOpen] = useState(false);
  const { form, onSubmit, isPending, formError } = useActionForm({
    schema: mandateCreateSchema,
    defaultValues: {
      memberId,
      iban: "",
      accountHolder: memberName,
      signedOn: today,
      reference: "",
      bic: "",
    } satisfies MandateCreateInput,
    action: createMandateAction,
    resetOnSuccess: true,
    onSuccess: (result) => {
      toast.success(`Mandat ${result.reference} angelegt.`);
      setOpen(false);
    },
  });
  return (
    <Dialog open={open} onOpenChange={(next) => !isPending && setOpen(next)}>
      <DialogTrigger asChild>
        <Button variant="outline">Mandat anlegen</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Lastschriftmandat anlegen</DialogTitle>
          <DialogDescription>
            Das unterschriebene Mandat (Papier oder PDF) bewahrt der Verein auf. Hier stehen die
            Angaben daraus – die IBAN wird verschlüsselt gespeichert.
          </DialogDescription>
        </DialogHeader>
        <form method="post" onSubmit={onSubmit} noValidate className="grid gap-4">
          <TextField form={form} name="iban" label="IBAN" required autoComplete="off" />
          <TextField form={form} name="accountHolder" label="Kontoinhaber" required />
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField form={form} name="signedOn" label="Unterschrieben am" type="date" required />
            <TextField
              form={form}
              name="reference"
              label="Mandatsreferenz (freiwillig)"
              hint="Leer = automatisch, z. B. M-2026-0012."
            />
          </div>
          <FormError message={formError} />
          <SubmitButton pending={isPending} className="justify-self-start">
            Mandat anlegen
          </SubmitButton>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RevokeMandateDialog({ id, reference }: { id: string; reference: string }) {
  const [open, setOpen] = useState(false);
  const [, startTransition] = useTransition();
  const { form, onSubmit, isPending, formError } = useActionForm({
    schema: mandateRevokeSchema,
    defaultValues: { id, reason: "" },
    action: revokeMandateAction,
    successMessage: `Mandat ${reference} widerrufen.`,
    onSuccess: () => startTransition(() => setOpen(false)),
  });
  return (
    <Dialog open={open} onOpenChange={(next) => !isPending && setOpen(next)}>
      <DialogTrigger asChild>
        <Button variant="outline">Mandat widerrufen</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Mandat {reference} widerrufen?</DialogTitle>
          <DialogDescription>
            Danach wird von diesem Konto nicht mehr eingezogen. Ein neues Konto braucht ein neues
            Mandat.
          </DialogDescription>
        </DialogHeader>
        <form method="post" onSubmit={onSubmit} noValidate className="grid gap-4">
          <TextField
            form={form}
            name="reason"
            label="Grund"
            required
            placeholder="z. B. Zahler hat schriftlich widerrufen"
          />
          <FormError message={formError} />
          <SubmitButton pending={isPending} variant="destructive" className="justify-self-start">
            Widerrufen
          </SubmitButton>
        </form>
      </DialogContent>
    </Dialog>
  );
}
