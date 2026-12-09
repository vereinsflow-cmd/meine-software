"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useWatch } from "react-hook-form";
import {
  ArchiveIcon,
  ArrowDownIcon,
  ArrowUpIcon,
  PencilIcon,
  PlusIcon,
  Trash2Icon,
  Undo2Icon,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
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
import type { CustomFieldType, CustomFieldVisibility } from "@/generated/prisma/enums";
import { CUSTOM_FIELD_TYPE_LABEL, CUSTOM_FIELD_VISIBILITY_LABEL } from "@/lib/custom-fields";
import { options } from "@/lib/labels";
import {
  archiveCustomFieldAction,
  createCustomFieldAction,
  deleteCustomFieldAction,
  moveCustomFieldAction,
  updateCustomFieldAction,
} from "../custom-field-actions";
import {
  customFieldFormSchema,
  emptyCustomField,
  type CustomFieldFormInput,
} from "../custom-field-schemas";

export interface CustomFieldRow {
  id: string;
  label: string;
  type: CustomFieldType;
  options: string[];
  required: boolean;
  visibility: CustomFieldVisibility;
  askOnApplication: boolean;
  archivedAt: Date | null;
  valueCount: number;
}

function CustomFieldDialog({ field }: { field?: CustomFieldRow }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const defaults: CustomFieldFormInput = field
    ? {
        label: field.label,
        type: field.type,
        optionsText: field.options.join("\n"),
        required: field.required,
        visibility: field.visibility,
        askOnApplication: field.askOnApplication,
      }
    : emptyCustomField;
  const { form, onSubmit, isPending, formError } = useActionForm({
    schema: customFieldFormSchema,
    defaultValues: defaults,
    action: (values) =>
      field ? updateCustomFieldAction({ id: field.id, values }) : createCustomFieldAction(values),
    successMessage: field ? "Feld gespeichert." : "Feld angelegt.",
    onSuccess: () => {
      setOpen(false);
      if (!field) form.reset(emptyCustomField);
      router.refresh();
    },
  });
  const type = useWatch({ control: form.control, name: "type" });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {field ? (
          <Button variant="ghost" size="sm" aria-label={`${field.label} bearbeiten`}>
            <PencilIcon /> Bearbeiten
          </Button>
        ) : (
          <Button variant="outline">
            <PlusIcon /> Feld anlegen
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{field ? "Feld bearbeiten" : "Eigenes Feld anlegen"}</DialogTitle>
          <DialogDescription>
            Keine Gesundheitsdaten oder andere besonders schützenswerte Angaben speichern.
          </DialogDescription>
        </DialogHeader>
        <form method="post" onSubmit={onSubmit} noValidate className="grid gap-4">
          <FormError message={formError} />
          <TextField form={form} name="label" label="Name des Felds" required />
          {field ? (
            <p className="text-sm">
              <span className="font-medium">Art:</span> {CUSTOM_FIELD_TYPE_LABEL[field.type]}{" "}
              <span className="text-muted-foreground">(lässt sich nachträglich nicht ändern)</span>
            </p>
          ) : (
            <SelectField
              form={form}
              name="type"
              label="Art"
              required
              options={options(CUSTOM_FIELD_TYPE_LABEL)}
            />
          )}
          {type === "SELECT" && (
            <TextareaField
              form={form}
              name="optionsText"
              label="Auswahlmöglichkeiten"
              hint="Eine je Zeile."
              rows={4}
              required
            />
          )}
          <SelectField
            form={form}
            name="visibility"
            label="Wer sieht das Feld?"
            required
            options={options(CUSTOM_FIELD_VISIBILITY_LABEL)}
          />
          <CheckboxField form={form} name="askOnApplication" label="Im Beitrittsantrag abfragen" />
          <CheckboxField
            form={form}
            name="required"
            label="Pflichtfeld im Mitgliederformular der Verwaltung"
          />
          <SubmitButton pending={isPending}>{field ? "Speichern" : "Feld anlegen"}</SubmitButton>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function MoveButtons({
  field,
  first,
  last,
}: {
  field: CustomFieldRow;
  first: boolean;
  last: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const move = (direction: "up" | "down") =>
    startTransition(async () => {
      const result = await moveCustomFieldAction({ id: field.id, direction });
      if (!result.ok) toast.error(result.error.message);
      router.refresh();
    });
  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        disabled={pending || first}
        aria-label={`${field.label} nach oben`}
        onClick={() => move("up")}
      >
        <ArrowUpIcon />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        disabled={pending || last}
        aria-label={`${field.label} nach unten`}
        onClick={() => move("down")}
      >
        <ArrowDownIcon />
      </Button>
    </>
  );
}

/** Verwaltung der eigenen Mitgliederfelder unter „Einstellungen“ (ADR-0028). */
export function CustomFieldSettings({ fields }: { fields: CustomFieldRow[] }) {
  const router = useRouter();
  const active = fields.filter((f) => !f.archivedAt);
  const archived = fields.filter((f) => f.archivedAt);
  const describe = (f: CustomFieldRow) =>
    [
      CUSTOM_FIELD_TYPE_LABEL[f.type],
      CUSTOM_FIELD_VISIBILITY_LABEL[f.visibility],
      f.askOnApplication ? "im Beitrittsantrag" : null,
      f.required ? "Pflicht" : null,
      `${f.valueCount} ${f.valueCount === 1 ? "Wert" : "Werte"}`,
    ]
      .filter(Boolean)
      .join(" · ");

  return (
    <Card>
      <CardHeader>
        <CardTitle id="eigene-felder" role="heading" aria-level={2}>
          Mitglieder: eigene Felder
        </CardTitle>
        <CardDescription>
          Zusätzliche Angaben zu Mitgliedern, z. B. Trikotgröße oder „Schlüssel erhalten“. Keine
          Gesundheitsdaten oder andere besonders schützenswerte Angaben speichern.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {active.length === 0 ? (
          <p className="text-sm text-muted-foreground">Noch keine eigenen Felder.</p>
        ) : (
          <ul className="divide-y rounded-md border">
            {active.map((field, index) => (
              <li key={field.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{field.label}</p>
                  <p className="text-sm text-muted-foreground">{describe(field)}</p>
                  {field.type === "SELECT" && (
                    <p className="text-sm text-muted-foreground">
                      Auswahl: {field.options.join(", ")}
                    </p>
                  )}
                </div>
                <MoveButtons field={field} first={index === 0} last={index === active.length - 1} />
                <CustomFieldDialog field={field} />
                <ConfirmAction
                  trigger={
                    <Button variant="ghost" size="sm" aria-label={`${field.label} archivieren`}>
                      <ArchiveIcon /> Archivieren
                    </Button>
                  }
                  title="Feld archivieren?"
                  description={`„${field.label}“ verschwindet aus Formular, Liste und Export. Die gespeicherten Werte bleiben erhalten; du kannst das Feld wieder aktivieren.`}
                  confirmLabel="Archivieren"
                  action={() => archiveCustomFieldAction({ id: field.id, archived: true })}
                  successMessage="Feld archiviert."
                  onSuccess={() => router.refresh()}
                />
              </li>
            ))}
          </ul>
        )}
        <div>
          <CustomFieldDialog />
        </div>
        {archived.length > 0 && (
          <div className="grid gap-2">
            <h3 className="text-sm font-medium">Archiviert</h3>
            <ul className="divide-y rounded-md border">
              {archived.map((field) => (
                <li key={field.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">
                      {field.label} <Badge variant="outline">archiviert</Badge>
                    </p>
                    <p className="text-sm text-muted-foreground">{describe(field)}</p>
                  </div>
                  <ConfirmAction
                    trigger={
                      <Button variant="ghost" size="sm" aria-label={`${field.label} aktivieren`}>
                        <Undo2Icon /> Wieder aktivieren
                      </Button>
                    }
                    title="Feld wieder aktivieren?"
                    description={`„${field.label}“ erscheint wieder in Formular, Liste und Export.`}
                    confirmLabel="Aktivieren"
                    action={() => archiveCustomFieldAction({ id: field.id, archived: false })}
                    successMessage="Feld wieder aktiv."
                    onSuccess={() => router.refresh()}
                  />
                  {field.valueCount === 0 && (
                    <ConfirmAction
                      trigger={
                        <Button variant="ghost" size="sm" aria-label={`${field.label} löschen`}>
                          <Trash2Icon /> Löschen
                        </Button>
                      }
                      title="Feld endgültig löschen?"
                      description={`„${field.label}“ hat keine Werte und wird für immer gelöscht.`}
                      confirmLabel="Löschen"
                      destructive
                      action={() => deleteCustomFieldAction({ id: field.id })}
                      successMessage="Feld gelöscht."
                      onSuccess={() => router.refresh()}
                    />
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
