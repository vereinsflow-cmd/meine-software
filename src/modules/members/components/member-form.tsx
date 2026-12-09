"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useController, useWatch, type Control } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  FormError,
  SelectField,
  SubmitButton,
  TextField,
  TextareaField,
} from "@/components/shared/form-fields";
import { useActionForm } from "@/hooks/use-action-form";
import { PostalCodeCity } from "@/components/shared/postal-code-city";
import { COUNTRY_OPTIONS } from "@/lib/countries";
import { CUSTOM_FIELD_TEXT_MAX } from "@/lib/custom-fields";
import { GENDER_LABEL, MEMBER_STATUS_LABEL, options } from "@/lib/labels";
import type { CustomFieldType } from "@/generated/prisma/enums";
import { createMemberAction, updateMemberAction } from "../actions";
import { memberCreateSchema, memberFormSchema, type MemberFormInput } from "../schemas";

interface DepartmentOption {
  id: string;
  name: string;
  assignable: boolean;
  isActive: boolean;
}

/**
 * Zuordnung zu Abteilungen. Nicht zuweisbare Abteilungen (z. B. fremde Abteilungen für einen Abteilungsleiter)
 * bleiben sichtbar, sind aber gesperrt. Das Festlegen von Abteilungsleitern erfordert die Berechtigung dazu.
 */
function DepartmentAssignment({
  control,
  departments,
  canSetLeaders,
  required,
}: {
  control: Control<MemberFormInput>;
  departments: DepartmentOption[];
  canSetLeaders: boolean;
  required?: boolean;
}) {
  const ids = useController({ control, name: "departmentIds" });
  const leaders = useController({ control, name: "leaderDepartmentIds" });
  const selected = new Set(ids.field.value);
  const leading = new Set(leaders.field.value);

  const toggle = (id: string, checked: boolean) => {
    const next = new Set(selected);
    if (checked) next.add(id);
    else {
      next.delete(id);
      // Wer die Abteilung verlässt, ist dort auch kein Leiter mehr.
      leaders.field.onChange([...leading].filter((l) => l !== id));
    }
    ids.field.onChange([...next]);
  };
  const toggleLeader = (id: string, checked: boolean) => {
    const next = new Set(leading);
    if (checked) next.add(id);
    else next.delete(id);
    leaders.field.onChange([...next]);
  };

  if (departments.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">Es sind noch keine Abteilungen angelegt.</p>
    );
  }

  return (
    <fieldset className="grid gap-2">
      <legend className="mb-1 text-sm font-medium">
        Abteilungen
        {required && (
          <span aria-hidden="true" data-slot="required-mark" className="text-destructive">
            {" "}
            *
          </span>
        )}
      </legend>
      {departments.map((department) => (
        <div key={department.id} className="flex flex-wrap items-center gap-x-6 gap-y-1">
          <div className="flex items-center gap-2.5">
            <input
              id={`dept-${department.id}`}
              type="checkbox"
              className="size-4 accent-primary"
              checked={selected.has(department.id)}
              disabled={!department.assignable}
              onChange={(event) => toggle(department.id, event.target.checked)}
            />
            <Label htmlFor={`dept-${department.id}`} className="font-normal">
              {department.name}
              {!department.isActive && (
                <span className="text-muted-foreground"> (deaktiviert)</span>
              )}
            </Label>
          </div>
          {canSetLeaders && selected.has(department.id) && (
            <div className="flex items-center gap-2.5">
              <input
                id={`lead-${department.id}`}
                type="checkbox"
                className="size-4 accent-primary"
                checked={leading.has(department.id)}
                onChange={(event) => toggleLeader(department.id, event.target.checked)}
              />
              <Label
                htmlFor={`lead-${department.id}`}
                className="font-normal text-muted-foreground"
              >
                Abteilungsleiter
              </Label>
            </div>
          )}
        </div>
      ))}
      {ids.fieldState.error && (
        <p role="alert" className="text-sm text-destructive">
          {ids.fieldState.error.message}
        </p>
      )}
    </fieldset>
  );
}

/** Vereinseigenes Feld fürs Formular (ADR-0028). */
export interface MemberFormCustomField {
  id: string;
  label: string;
  type: CustomFieldType;
  options: string[];
  required: boolean;
}

export function MemberForm({
  mode,
  memberId,
  defaultValues,
  departments,
  customFields = [],
  editable,
}: {
  mode: "create" | "edit";
  memberId?: string;
  defaultValues: MemberFormInput;
  departments: DepartmentOption[];
  customFields?: MemberFormCustomField[];
  /** Welche Feldgruppen der Benutzer für dieses Mitglied sehen und ändern darf. */
  editable: { contact: boolean; private: boolean; leaders: boolean };
}) {
  const router = useRouter();
  const isCreate = mode === "create";
  const { form, onSubmit, isPending, formError } = useActionForm({
    schema: isCreate ? memberCreateSchema : memberFormSchema,
    defaultValues,
    action: (values) =>
      mode === "create" ? createMemberAction(values) : updateMemberAction(memberId!, values),
    successMessage: mode === "create" ? "Mitglied angelegt." : "Änderungen gespeichert.",
    onSuccess: (data) => {
      const id = mode === "create" ? (data as { id: string }).id : memberId!;
      router.push(`/mitglieder/${id}`);
      router.refresh();
    },
  });
  const [postalCode, city, country] = useWatch({
    control: form.control,
    name: ["postalCode", "city", "country"],
  });

  return (
    <form method="post" onSubmit={onSubmit} noValidate className="grid max-w-4xl gap-6">
      <FormError message={formError} />

      <Card>
        <CardHeader>
          <CardTitle role="heading" aria-level={2}>
            Stammdaten
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <TextField form={form} name="firstName" label="Vorname" autoComplete="off" required />
          <TextField form={form} name="lastName" label="Nachname" autoComplete="off" required />
          {editable.private && (
            <TextField
              form={form}
              name="birthDate"
              label="Geburtsdatum"
              type="date"
              hint="Wird für Altersgrenzen bei Helferschichten und Jugendarbeit genutzt."
            />
          )}
          <TextField
            form={form}
            name="memberNumber"
            label="Mitgliedsnummer"
            hint="Eindeutig im Verein, z. B. M-0042."
            required={isCreate}
          />
          <SelectField
            form={form}
            name="status"
            label="Status"
            options={options(MEMBER_STATUS_LABEL)}
            required
          />
          <TextField
            form={form}
            name="clubFunction"
            label="Funktion im Verein"
            hint="z. B. Kassenwart, Trainer"
            required={isCreate}
          />
          <TextField
            form={form}
            name="joinedAt"
            label="Eintrittsdatum"
            type="date"
            required={isCreate}
          />
          <TextField form={form} name="leftAt" label="Austrittsdatum" type="date" />
          {/* Am Ende, damit die Paare der Zeilen (Status/Funktion …) stehen bleiben. */}
          {editable.private && (
            <SelectField
              form={form}
              name="gender"
              label="Geschlecht"
              placeholder="Nicht erfasst"
              options={options(GENDER_LABEL)}
              hint="Freiwillig. Wird für die Bestandsmeldung an Sportverbände gebraucht."
            />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle role="heading" aria-level={2}>
            Abteilungen
          </CardTitle>
        </CardHeader>
        <CardContent>
          <DepartmentAssignment
            control={form.control}
            departments={departments}
            canSetLeaders={editable.leaders}
            required={isCreate}
          />
        </CardContent>
      </Card>

      {editable.contact && (
        <Card>
          <CardHeader>
            <CardTitle role="heading" aria-level={2}>
              Kontakt und Anschrift
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <TextField
              form={form}
              name="email"
              label="E-Mail-Adresse"
              type="email"
              autoComplete="off"
              required={isCreate}
            />
            <TextField
              form={form}
              name="phone"
              label="Telefon"
              type="tel"
              autoComplete="off"
              required={isCreate}
            />
            <TextField
              form={form}
              name="street"
              label="Straße und Hausnummer"
              className="sm:col-span-2"
              required={isCreate}
            />
            <TextField
              form={form}
              name="postalCode"
              label="PLZ"
              inputMode="numeric"
              required={isCreate}
              inputClassName="sm:max-w-48"
            />
            <TextField form={form} name="city" label="Ort" required={isCreate} />
            <PostalCodeCity
              postalCode={postalCode}
              city={city}
              enabled={!country || country === "DE"}
              onCity={(value, { picked }) => {
                form.setValue("city", value, {
                  shouldDirty: true,
                  shouldValidate: form.formState.isSubmitted,
                });
                // Nach der Auswahl zurück ins Feld „Ort“ – die Auswahl verschwindet und mit ihr der Fokus
                if (picked) requestAnimationFrame(() => form.setFocus("city"));
              }}
            />
            <SelectField
              form={form}
              name="country"
              label="Land"
              options={COUNTRY_OPTIONS}
              placeholder="Bitte wählen"
              required={isCreate}
            />
          </CardContent>
        </Card>
      )}

      {customFields.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle role="heading" aria-level={2}>
              Weitere Angaben
            </CardTitle>
            <p className="text-sm text-muted-foreground">
              Eigene Felder eures Vereins. Keine Gesundheitsdaten oder andere besonders
              schützenswerte Angaben speichern.
            </p>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            {customFields.map((field) => {
              const name = `custom.${field.id}` as const;
              const required = field.required;
              switch (field.type) {
                case "SELECT":
                  return (
                    <SelectField
                      key={field.id}
                      form={form}
                      name={name}
                      label={field.label}
                      required={required}
                      placeholder="Keine Angabe"
                      options={field.options.map((o) => ({ value: o, label: o }))}
                    />
                  );
                case "BOOLEAN":
                  return (
                    <SelectField
                      key={field.id}
                      form={form}
                      name={name}
                      label={field.label}
                      required={required}
                      placeholder="Keine Angabe"
                      options={[
                        { value: "true", label: "Ja" },
                        { value: "false", label: "Nein" },
                      ]}
                    />
                  );
                case "DATE":
                  return (
                    <TextField
                      key={field.id}
                      form={form}
                      name={name}
                      label={field.label}
                      required={required}
                      type="date"
                    />
                  );
                case "NUMBER":
                  return (
                    <TextField
                      key={field.id}
                      form={form}
                      name={name}
                      label={field.label}
                      required={required}
                      inputMode="decimal"
                    />
                  );
                default:
                  return (
                    <TextField
                      key={field.id}
                      form={form}
                      name={name}
                      label={field.label}
                      required={required}
                      hint={`Höchstens ${CUSTOM_FIELD_TEXT_MAX} Zeichen.`}
                    />
                  );
              }
            })}
          </CardContent>
        </Card>
      )}

      {editable.private && (
        <Card>
          <CardHeader>
            <CardTitle role="heading" aria-level={2}>
              Sensible Angaben
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4">
            <TextareaField
              form={form}
              name="internalNotes"
              label="Interne Notizen"
              hint="Nur für berechtigte Personen sichtbar. Bitte nur notieren, was für die Vereinsarbeit nötig ist (Datensparsamkeit)."
            />
          </CardContent>
        </Card>
      )}

      <div className="flex flex-wrap justify-end gap-2">
        <Button asChild variant="outline">
          <Link href={mode === "edit" && memberId ? `/mitglieder/${memberId}` : "/mitglieder"}>
            Abbrechen
          </Link>
        </Button>
        <SubmitButton pending={isPending}>
          {mode === "create" ? "Mitglied anlegen" : "Änderungen speichern"}
        </SubmitButton>
      </div>
    </form>
  );
}
