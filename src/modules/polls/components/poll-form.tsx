"use client";

import { useRouter } from "next/navigation";
import { useFieldArray } from "react-hook-form";
import { PlusIcon, TrashIcon, TriangleAlertIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  CheckboxField,
  FormError,
  SelectField,
  SubmitButton,
  TextareaField,
  TextField,
} from "@/components/shared/form-fields";
import { useActionForm } from "@/hooks/use-action-form";
import { createPollAction } from "../actions";
import {
  POLL_AUDIENCE_LABEL,
  POLL_AUDIENCES,
  POLL_KIND_LABEL,
  POLL_KINDS,
  POLL_MAX_OPTIONS,
  POLL_RESULT_LABEL,
  POLL_RESULT_VISIBILITIES,
  pollFormSchema,
  type PollFormInput,
} from "../schemas";

interface Choices {
  scope: "CLUB" | "DEPARTMENT";
  departments: { value: string; label: string }[];
  events: { value: string; label: string }[];
}

/** Neue Umfrage oder Terminfindung (ADR-0032). */
export function PollForm({ defaults, choices }: { defaults: PollFormInput; choices: Choices }) {
  const router = useRouter();
  const { form, onSubmit, isPending, formError } = useActionForm({
    schema: pollFormSchema,
    defaultValues: defaults,
    action: (values) => createPollAction(values),
    successMessage: "Umfrage gestartet.",
    onSuccess: ({ id }) => router.push(`/umfragen/${id}`),
  });
  const { fields, append, remove } = useFieldArray({ control: form.control, name: "options" });
  const kind = form.watch("kind");
  const audience = form.watch("audience");
  const optionsError = form.formState.errors.options;
  const optionsMessage = optionsError?.message ?? optionsError?.root?.message;

  const audiences = POLL_AUDIENCES.filter((a) =>
    a === "ALL_MEMBERS"
      ? choices.scope === "CLUB"
      : a === "DEPARTMENT"
        ? choices.departments.length > 0
        : choices.events.length > 0,
  ).map((a) => ({ value: a, label: POLL_AUDIENCE_LABEL[a] }));

  return (
    <form method="post" onSubmit={onSubmit} noValidate className="grid max-w-3xl gap-6">
      <Alert>
        <TriangleAlertIcon aria-hidden="true" />
        <AlertTitle>Für verbindliche Beschlüsse und Wahlen nicht geeignet.</AlertTitle>
        <AlertDescription>
          Umfragen helfen, Meinungen einzuholen und Termine zu finden. Was die Satzung als Beschluss
          oder Wahl verlangt, gehört in die Mitgliederversammlung oder die Vorstandssitzung.
        </AlertDescription>
      </Alert>
      <FormError message={formError} />

      <Card>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <SelectField
            form={form}
            name="kind"
            label="Art der Umfrage"
            required
            options={POLL_KINDS.map((k) => ({ value: k, label: POLL_KIND_LABEL[k] }))}
            hint={
              kind === "SCHEDULING"
                ? "Mitglieder antworten je Termin mit Ja, Vielleicht oder Nein."
                : "Mitglieder wählen eine oder mehrere Antworten."
            }
            className="sm:col-span-2"
          />
          <TextField
            form={form}
            name="title"
            label={kind === "SCHEDULING" ? "Wofür sucht ihr einen Termin?" : "Frage"}
            required
            className="sm:col-span-2"
          />
          <TextareaField
            form={form}
            name="description"
            label="Erklärung (freiwillig)"
            rows={3}
            className="sm:col-span-2"
          />
          <SelectField
            form={form}
            name="audience"
            label="Wer darf abstimmen?"
            required
            options={audiences}
            className="sm:col-span-2"
            hint="Abstimmen kann jedes Mitglied dieser Gruppe mit eigenem Zugang."
          />
          {audience === "DEPARTMENT" && (
            <SelectField
              form={form}
              name="departmentId"
              label="Abteilung"
              required
              placeholder="Bitte wählen"
              options={choices.departments}
              className="sm:col-span-2"
            />
          )}
          {audience === "EVENT_PARTICIPANTS" && (
            <SelectField
              form={form}
              name="eventId"
              label="Veranstaltung"
              required
              placeholder="Bitte wählen"
              options={choices.events}
              hint="Abstimmen können alle, die zugesagt haben."
              className="sm:col-span-2"
            />
          )}
        </CardContent>
      </Card>

      <fieldset className="grid gap-3">
        <legend className="mb-2 text-lg font-semibold">
          {kind === "SCHEDULING" ? "Termine zur Auswahl" : "Antworten zur Auswahl"}
        </legend>
        {optionsMessage && (
          <p role="alert" className="text-sm text-destructive">
            {optionsMessage}
          </p>
        )}
        {fields.map((field, index) => (
          <div key={field.id} className="flex flex-wrap items-end gap-2">
            {kind === "SCHEDULING" ? (
              <>
                <TextField
                  form={form}
                  name={`options.${index}.date`}
                  label={`Termin ${index + 1}: Datum`}
                  type="date"
                  className="min-w-40 flex-1"
                />
                <TextField
                  form={form}
                  name={`options.${index}.time`}
                  label={`Termin ${index + 1}: Uhrzeit`}
                  type="time"
                  className="w-32"
                />
              </>
            ) : (
              <TextField
                form={form}
                name={`options.${index}.label`}
                label={`Antwort ${index + 1}`}
                className="min-w-48 flex-1"
              />
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`${kind === "SCHEDULING" ? "Termin" : "Antwort"} ${index + 1} entfernen`}
              disabled={fields.length <= 2}
              onClick={() => remove(index)}
            >
              <TrashIcon />
            </Button>
          </div>
        ))}
        <div>
          <Button
            type="button"
            variant="outline"
            disabled={fields.length >= POLL_MAX_OPTIONS}
            onClick={() => append({ label: "", date: "", time: "" })}
          >
            <PlusIcon /> {kind === "SCHEDULING" ? "Weiterer Termin" : "Weitere Antwort"}
          </Button>
        </div>
      </fieldset>

      <Card>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          {kind === "CHOICE" && (
            <CheckboxField
              form={form}
              name="multipleChoice"
              label="Mehrere Antworten erlaubt"
              className="sm:col-span-2"
            />
          )}
          <CheckboxField
            form={form}
            name="anonymous"
            label="Anonym abstimmen"
            hint="Andere sehen nur, wie viele Stimmen jede Antwort hat – keine Namen, auch du nicht. Gespeichert wird trotzdem, wer abgestimmt hat: nur damit niemand doppelt abstimmt."
            className="sm:col-span-2"
          />
          <SelectField
            form={form}
            name="resultVisibility"
            label="Wer sieht das Ergebnis?"
            required
            options={POLL_RESULT_VISIBILITIES.map((v) => ({
              value: v,
              label: POLL_RESULT_LABEL[v],
            }))}
            hint="Du als Ersteller siehst das Ergebnis immer."
            className="sm:col-span-2"
          />
          <TextField form={form} name="closesDate" label="Ende am" type="date" required />
          <TextField form={form} name="closesTime" label="um" type="time" required />
        </CardContent>
      </Card>

      <div>
        <SubmitButton pending={isPending} className="w-full sm:w-auto">
          Umfrage starten
        </SubmitButton>
      </div>
    </form>
  );
}
