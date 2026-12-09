"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ConfirmAction } from "@/components/shared/confirm-dialog";
import {
  CheckboxField,
  FormError,
  SelectField,
  SubmitButton,
  TextField,
} from "@/components/shared/form-fields";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useActionForm } from "@/hooks/use-action-form";
import { GENDER_LABEL } from "@/lib/labels";
import { GENDER_VALUES } from "../schemas";
import {
  approveChangeRequestAction,
  rejectChangeRequestAction,
  requestBankChangeAction,
  requestContactChangeAction,
  updateSelfServiceSettingsAction,
  withdrawChangeRequestAction,
} from "../change-request-actions";
import {
  bankRequestSchema,
  contactRequestSchema,
  selfServiceSettingsSchema,
} from "../change-request-schemas";
import type { MyMemberData } from "../change-requests";

/** Mitglied: Änderung der eigenen Kontaktdaten und Felder beantragen (ADR-0029). */
export function ContactRequestForm({
  values,
  customFields,
  autoApply,
}: {
  values: MyMemberData["values"];
  customFields: MyMemberData["customFields"];
  autoApply: boolean;
}) {
  const router = useRouter();
  const editable = customFields.filter((f) => f.editable);
  const { form, onSubmit, isPending, formError } = useActionForm({
    schema: contactRequestSchema,
    defaultValues: {
      street: values.street ?? "",
      postalCode: values.postalCode ?? "",
      city: values.city ?? "",
      phone: values.phone ?? "",
      email: values.email ?? "",
      gender: (values.gender ?? "") as "",
      custom: Object.fromEntries(editable.map((f) => [f.id, f.value ?? ""])),
    },
    action: requestContactChangeAction,
    onSuccess: (result) => {
      toast.success(
        result.pending.length > 0
          ? "Dein Antrag ist beim Verein eingegangen."
          : "Deine Angaben sind gespeichert.",
      );
      router.refresh();
    },
  });
  return (
    <form method="post" onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
      <FormError message={formError} />
      <TextField
        form={form}
        name="street"
        label="Straße und Hausnummer"
        autoComplete="street-address"
        className="sm:col-span-2"
      />
      <TextField form={form} name="postalCode" label="PLZ" autoComplete="postal-code" />
      <TextField form={form} name="city" label="Ort" autoComplete="address-level2" />
      <TextField form={form} name="phone" label="Telefon" type="tel" autoComplete="tel" />
      <TextField
        form={form}
        name="email"
        label="Kontakt-E-Mail"
        type="email"
        autoComplete="email"
        hint="Für Post vom Verein. Deine Anmelde-Adresse bleibt gleich."
      />
      <SelectField
        form={form}
        name="gender"
        label="Geschlecht (freiwillig)"
        options={[
          { value: "", label: "ohne Angabe" },
          ...GENDER_VALUES.map((value) => ({ value, label: GENDER_LABEL[value] })),
        ]}
      />
      {editable.map((field) =>
        field.type === "SELECT" || field.type === "BOOLEAN" ? (
          <SelectField
            key={field.id}
            form={form}
            name={`custom.${field.id}`}
            label={field.label}
            options={[
              { value: "", label: "– leer –" },
              ...(field.type === "BOOLEAN"
                ? [
                    { value: "true", label: "Ja" },
                    { value: "false", label: "Nein" },
                  ]
                : field.options.map((o) => ({ value: o, label: o }))),
            ]}
          />
        ) : (
          <TextField
            key={field.id}
            form={form}
            name={`custom.${field.id}`}
            label={field.label}
            type={field.type === "DATE" ? "date" : "text"}
            inputMode={field.type === "NUMBER" ? "decimal" : undefined}
          />
        ),
      )}
      <p className="text-sm text-muted-foreground sm:col-span-2">
        {autoApply
          ? "Telefon und Kontakt-E-Mail gelten sofort. Alles andere prüft der Verein und übernimmt es dann."
          : "Der Verein prüft deine Angaben und übernimmt sie dann. Du bekommst eine Nachricht."}
      </p>
      <div className="sm:col-span-2">
        <SubmitButton pending={isPending}>Änderung beantragen</SubmitButton>
      </div>
    </form>
  );
}

/** Mitglied: Kontowechsel für die Lastschrift mit Zustimmung zum neuen Mandat. */
export function BankChangeForm({ consentText }: { consentText: string }) {
  const router = useRouter();
  const { form, onSubmit, isPending, formError } = useActionForm({
    schema: bankRequestSchema,
    defaultValues: { accountHolder: "", iban: "", consent: false as unknown as true },
    action: requestBankChangeAction,
    successMessage: "Dein Kontowechsel ist beim Verein eingegangen.",
    onSuccess: () => router.refresh(),
    resetOnSuccess: true,
  });
  return (
    <form method="post" onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
      <FormError message={formError} />
      <TextField form={form} name="accountHolder" label="Kontoinhaber" autoComplete="name" />
      <TextField
        form={form}
        name="iban"
        label="Neue IBAN"
        autoComplete="off"
        hint="Wir prüfen die Prüfziffer."
      />
      <p className="rounded-lg bg-muted p-3 text-sm sm:col-span-2">{consentText}</p>
      <CheckboxField
        form={form}
        name="consent"
        required
        label="Ich erteile dieses Lastschriftmandat für mein neues Konto."
        className="sm:col-span-2"
      />
      <div className="sm:col-span-2">
        <SubmitButton pending={isPending}>Kontowechsel beantragen</SubmitButton>
      </div>
    </form>
  );
}

export function WithdrawChangeRequestButton({ id }: { id: string }) {
  const router = useRouter();
  return (
    <ConfirmAction
      trigger={
        <Button variant="outline" size="sm">
          Antrag zurücknehmen
        </Button>
      }
      title="Antrag zurücknehmen?"
      description="Es bleibt bei den bisherigen Angaben. Du kannst danach einen neuen Antrag stellen."
      confirmLabel="Zurücknehmen"
      action={() => withdrawChangeRequestAction({ id })}
      successMessage="Antrag zurückgenommen."
      onSuccess={() => router.refresh()}
    />
  );
}

/** Verwaltung: übernehmen oder ablehnen (mit Begründung). */
export function ChangeRequestDecision({
  id,
  memberName,
  bank,
}: {
  id: string;
  memberName: string;
  bank: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const reject = () =>
    startTransition(async () => {
      const result = await rejectChangeRequestAction({ id, reason });
      if (!result.ok) {
        setError(Object.values(result.error.fieldErrors ?? {}).flat()[0] ?? result.error.message);
        return;
      }
      setOpen(false);
      router.refresh();
    });
  return (
    <div className="flex flex-wrap gap-2">
      <ConfirmAction
        trigger={<Button size="sm">Übernehmen</Button>}
        title={bank ? `Kontowechsel von ${memberName} übernehmen?` : `Änderung übernehmen?`}
        description={
          bank
            ? "Das bisherige Mandat wird widerrufen (Grund „Kontowechsel“) und ein neues Mandat mit neuer Referenz angelegt. Unterschriftsdatum ist der Tag der Zustimmung."
            : `Die neuen Angaben von ${memberName} werden in die Mitgliedsdaten übernommen.`
        }
        confirmLabel="Übernehmen"
        action={() => approveChangeRequestAction({ id })}
        successMessage="Übernommen."
        onSuccess={() => router.refresh()}
      />
      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          setError(null);
        }}
      >
        <DialogTrigger asChild>
          <Button size="sm" variant="outline">
            Ablehnen
          </Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Antrag von {memberName} ablehnen?</DialogTitle>
            <DialogDescription>
              Das Mitglied bekommt eine Nachricht mit deiner Begründung.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor={`ablehnen-${id}`}>Begründung</Label>
            <Textarea
              id={`ablehnen-${id}`}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
              maxLength={500}
              aria-invalid={error ? true : undefined}
            />
          </div>
          <FormError message={error} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Abbrechen
            </Button>
            <Button type="button" variant="destructive" onClick={reject} disabled={pending}>
              Ablehnen
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Vereinseinstellung: Telefon und Kontakt-E-Mail ohne Freigabe übernehmen. */
export function SelfServiceSettingsForm({ autoApplyContact }: { autoApplyContact: boolean }) {
  const router = useRouter();
  const { form, onSubmit, isPending, formError } = useActionForm({
    schema: selfServiceSettingsSchema,
    defaultValues: { autoApplyContact },
    action: updateSelfServiceSettingsAction,
    successMessage: "Einstellung gespeichert.",
    onSuccess: () => router.refresh(),
  });
  return (
    <form method="post" onSubmit={onSubmit} noValidate aria-labelledby="selbstpflege-einstellung">
      <Card>
        <CardHeader>
          <CardTitle id="selbstpflege-einstellung" role="heading" aria-level={2}>
            Mitglieder: eigene Daten ändern
          </CardTitle>
          <CardDescription>
            Mitglieder beantragen Änderungen an Anschrift, Telefon, Kontakt-E-Mail und Feldern unter
            „Mein Profil“. Ihr übernehmt sie unter Mitglieder → Änderungsanträge.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <FormError message={formError} />
          <CheckboxField
            form={form}
            name="autoApplyContact"
            label="Telefon und E-Mail ohne Freigabe sofort übernehmen"
          />
          <div>
            <SubmitButton pending={isPending}>Speichern</SubmitButton>
          </div>
        </CardContent>
      </Card>
    </form>
  );
}
