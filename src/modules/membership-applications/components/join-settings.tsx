"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  CheckboxField,
  FormError,
  SubmitButton,
  TextareaField,
  TextField,
} from "@/components/shared/form-fields";
import { useActionForm } from "@/hooks/use-action-form";
import { JOIN_NOTICE_MAX } from "@/lib/membership-application";
import { applyApplicationFinanceAction, updateJoinFormSettingsAction } from "../actions";
import { joinFormSettingsSchema } from "../schemas";

/** Vereinseinstellung „Beitrittsantrag“: was das öffentliche Formular zusätzlich verlangt (ADR-0030). */
export function JoinFormSettingsForm({
  defaults,
  directDebitReady,
}: {
  defaults: {
    addressRequired: boolean;
    offerDirectDebit: boolean;
    notice: string;
    bylawsUrl: string;
  };
  directDebitReady: boolean;
}) {
  const router = useRouter();
  const { form, onSubmit, isPending, formError } = useActionForm({
    schema: joinFormSettingsSchema,
    defaultValues: defaults,
    action: updateJoinFormSettingsAction,
    successMessage: "Einstellung gespeichert.",
    onSuccess: () => router.refresh(),
  });
  return (
    <form
      method="post"
      onSubmit={onSubmit}
      noValidate
      aria-labelledby="beitrittsantrag-einstellung"
    >
      <Card>
        <CardHeader>
          <CardTitle id="beitrittsantrag-einstellung" role="heading" aria-level={2}>
            Beitrittsantrag
          </CardTitle>
          <CardDescription>
            Was das Formular „Mitglied werden“ (QR-Code) zusätzlich abfragt. Eigene Felder nehmt ihr
            mit „Im Beitrittsantrag abfragen“ auf.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <FormError message={formError} />
          <CheckboxField form={form} name="addressRequired" label="Anschrift ist Pflicht" />
          <CheckboxField
            form={form}
            name="offerDirectDebit"
            label="Lastschrift schon im Antrag anbieten"
            hint={
              directDebitReady
                ? "Die Person gibt Kontoinhaber und IBAN an und stimmt dem Mandat zu. Klärt mit eurer Bank, ob ein online erteiltes Mandat für euch genügt."
                : "Wirkt erst, wenn die Lastschrift unter Finanzen eingerichtet ist (Gläubiger-ID und Einzugskonto)."
            }
          />
          <TextareaField
            form={form}
            name="notice"
            label="Hinweis im Formular"
            hint={`Freiwillig, z. B. zur Beitragsordnung. Höchstens ${JOIN_NOTICE_MAX} Zeichen.`}
            rows={3}
          />
          <TextField
            form={form}
            name="bylawsUrl"
            label="Link zur Satzung"
            type="url"
            inputMode="url"
            hint="Freiwillig. Mit Link muss die Person bestätigen, dass sie die Satzung gelesen hat."
          />
          <div>
            <SubmitButton pending={isPending}>Speichern</SubmitButton>
          </div>
        </CardContent>
      </Card>
    </form>
  );
}

/** Kasse: bereitliegende Beitragsangaben aus dem Beitrittsantrag übernehmen (Beitragsart, Zahlweg, Mandat). */
export function ApplyApplicationFinanceButton({ applicationId }: { applicationId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const result = await applyApplicationFinanceAction({ id: applicationId });
          if (!result.ok) {
            toast.error(result.error.message);
            router.refresh();
            return;
          }
          if (result.data.mandateLost)
            toast.warning(
              "Die Bankverbindung aus dem Antrag ließ sich nicht lesen und wurde verworfen. Zahlweg ist jetzt Überweisung – bitte das Lastschriftmandat neu einholen.",
              { duration: 20_000 },
            );
          else toast.success("Angaben aus dem Beitrittsantrag übernommen.");
          router.refresh();
        })
      }
    >
      {pending ? "Wird übernommen …" : "Angaben übernehmen"}
    </Button>
  );
}
