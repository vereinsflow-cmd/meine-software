"use client";

import { useRouter } from "next/navigation";
import { useWatch } from "react-hook-form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ConfirmAction } from "@/components/shared/confirm-dialog";
import {
  CheckboxField,
  FormError,
  SelectField,
  SubmitButton,
  TextField,
  TextareaField,
} from "@/components/shared/form-fields";
import { useActionForm } from "@/hooks/use-action-form";
import {
  NOTICE_UNIT_LABEL,
  NOTICE_UNITS,
  RESIGNATION_EFFECTIVE,
  RESIGNATION_EFFECTIVE_LABEL,
  describeResignationRule,
  type ResignationSettings,
} from "@/lib/resignation";
import {
  confirmResignationAction,
  declareResignationAction,
  updateResignationSettingsAction,
  withdrawResignationAction,
} from "../resignation-actions";
import { declareResignationSchema, resignationSettingsSchema } from "../resignation-schemas";

/** Vereinseinstellung „Austritt in der App“ (unter Vereinseinstellungen). */
export function ResignationSettingsForm({ defaults }: { defaults: ResignationSettings }) {
  const router = useRouter();
  const { form, onSubmit, isPending, formError } = useActionForm({
    schema: resignationSettingsSchema,
    defaultValues: { ...defaults, note: defaults.note ?? "" },
    action: updateResignationSettingsAction,
    successMessage: "Einstellung zum Austritt gespeichert.",
    onSuccess: () => router.refresh(),
  });
  const [enabled, effective, noticeAmount, noticeUnit] = useWatch({
    control: form.control,
    name: ["enabled", "effective", "noticeAmount", "noticeUnit"],
  });
  const amount = Number(noticeAmount);
  return (
    <form method="post" onSubmit={onSubmit} noValidate aria-labelledby="austritt-einstellung">
      <Card>
        <CardHeader>
          <CardTitle id="austritt-einstellung" role="heading" aria-level={2}>
            Mitgliedschaft: Austritt in der App
          </CardTitle>
          <CardDescription>
            Mitglieder können ihren Austritt unter „Mein Profil“ erklären. Ihr bestätigt ihn danach.
            Termin und Frist stehen in eurer Satzung – bitte hier genauso einstellen.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <FormError message={formError} />
          <CheckboxField
            form={form}
            name="enabled"
            label="Mitglieder können den Austritt in der App erklären"
            className="sm:col-span-2"
          />
          <SelectField
            form={form}
            name="effective"
            label="Austritt gilt"
            options={RESIGNATION_EFFECTIVE.map((value) => ({
              value,
              label: RESIGNATION_EFFECTIVE_LABEL[value],
            }))}
          />
          <div className="grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)] gap-3">
            <TextField
              form={form}
              name="noticeAmount"
              label="Frist"
              type="number"
              inputMode="numeric"
              hint="0 = keine"
            />
            <SelectField
              form={form}
              name="noticeUnit"
              label="Einheit"
              options={NOTICE_UNITS.map((value) => ({ value, label: NOTICE_UNIT_LABEL[value] }))}
            />
          </div>
          <TextareaField
            form={form}
            name="note"
            label="Hinweis für die Mitglieder (freiwillig)"
            hint="Zum Beispiel: „Der Austritt richtet sich nach § 5 unserer Satzung.“"
            rows={3}
            className="sm:col-span-2"
          />
          <p className="text-sm text-muted-foreground sm:col-span-2" aria-live="polite">
            {enabled
              ? `So gilt es: Austritt ${Number.isInteger(amount) && amount >= 0 ? describeResignationRule({ effective, noticeAmount: amount, noticeUnit }) : RESIGNATION_EFFECTIVE_LABEL[effective]}.`
              : "Ausgeschaltet: Mitglieder sehen die Möglichkeit nicht."}
          </p>
          <div className="sm:col-span-2">
            <SubmitButton pending={isPending}>Speichern</SubmitButton>
          </div>
        </CardContent>
      </Card>
    </form>
  );
}

/** Mitglied: Austritt erklären (Pflicht-Bestätigung, Grund freiwillig). */
export function DeclareResignationForm({ effectiveLabel }: { effectiveLabel: string }) {
  const router = useRouter();
  const { form, onSubmit, isPending, formError } = useActionForm({
    schema: declareResignationSchema,
    defaultValues: { confirm: false as unknown as true, reason: "" },
    action: declareResignationAction,
    successMessage: "Deine Austrittserklärung ist eingegangen.",
    onSuccess: () => router.refresh(),
  });
  return (
    <form method="post" onSubmit={onSubmit} noValidate className="grid gap-4">
      <FormError message={formError} />
      <TextareaField
        form={form}
        name="reason"
        label="Grund (freiwillig)"
        hint="Hilft dem Verein, besser zu werden. Du musst nichts angeben."
        rows={3}
      />
      <CheckboxField
        form={form}
        name="confirm"
        required
        label={`Ich trete aus dem Verein aus. Meine Mitgliedschaft endet mit dem ${effectiveLabel}.`}
      />
      <div>
        <SubmitButton pending={isPending} pendingLabel="Wird gesendet …" variant="destructive">
          Austritt erklären
        </SubmitButton>
      </div>
    </form>
  );
}

export function WithdrawResignationButton() {
  const router = useRouter();
  return (
    <ConfirmAction
      trigger={<Button variant="outline">Erklärung zurücknehmen</Button>}
      title="Austrittserklärung zurücknehmen?"
      description="Du bleibst Mitglied. Der Verein bekommt einen Hinweis."
      confirmLabel="Zurücknehmen"
      action={() => withdrawResignationAction()}
      successMessage="Deine Austrittserklärung ist zurückgenommen."
      onSuccess={() => router.refresh()}
    />
  );
}

export function ConfirmResignationButton({
  id,
  memberName,
  effectiveLabel,
}: {
  id: string;
  memberName: string;
  effectiveLabel: string;
}) {
  const router = useRouter();
  return (
    <ConfirmAction
      trigger={<Button>Austritt bestätigen</Button>}
      title={`Austritt von ${memberName} bestätigen?`}
      description={`Als Austrittsdatum wird der ${effectiveLabel} eingetragen. Ist der Tag schon erreicht, wird das Mitglied gleich „ausgetreten“ und sein Zugang gesperrt; sonst geschieht das am Tag danach.`}
      confirmLabel="Bestätigen"
      action={() => confirmResignationAction({ id })}
      successMessage="Austritt bestätigt."
      onSuccess={() => router.refresh()}
    />
  );
}
