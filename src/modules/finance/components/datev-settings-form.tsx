"use client";

import { useId } from "react";
import { useWatch, type UseFormReturn } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  CheckboxField,
  errorOf,
  FormError,
  initialText,
  SelectField,
  SubmitButton,
  TextField,
} from "@/components/shared/form-fields";
import { useActionForm } from "@/hooks/use-action-form";
import { saveDatevSettingsAction } from "../closing-actions";
import type { DatevSettingsDto } from "../datev";
import { pickDatevSuggestions } from "../datev-accounts";
import {
  DATEV_ACCOUNT_LENGTHS,
  datevSettingsSchema,
  type DatevSettingsInput,
} from "../ledger-schemas";

/**
 * „DATEV-Export“ in den Einstellungen (ADR-0025): Berater- und Mandantennummer, Kontenrahmen, Sachkontenlänge und je
 * Geldkonto und Kategorie eine Kontonummer. Vorausgewählt ist der SKR 42 mit fünf Stellen – gespeichert wird erst mit
 * „Speichern“. „Vorschläge einsetzen“ (nur SKR 42) füllt leere Felder; was schon dasteht, bleibt.
 */

type Form = UseFormReturn<DatevSettingsInput, unknown, DatevSettingsInput>;
type RowPath = `accounts.${number}.number` | `categories.${number}.number`;

const CHART_OPTIONS = [
  { value: "42", label: "SKR 42 (Vereine, Stiftungen, gGmbH)" },
  { value: "49", label: "SKR 49 (bis 2024)" },
];
const LENGTH_OPTIONS = DATEV_ACCOUNT_LENGTHS.map((value) => ({
  value,
  label: `${value} Stellen`,
}));

export function DatevSettingsForm({ settings }: { settings: DatevSettingsDto }) {
  const { form, onSubmit, isPending, formError } = useActionForm({
    schema: datevSettingsSchema,
    defaultValues: {
      consultantNumber: settings.consultantNumber != null ? String(settings.consultantNumber) : "",
      clientNumber: settings.clientNumber != null ? String(settings.clientNumber) : "",
      // Vorauswahl SKR 42 mit fünf Stellen: DATEV führt für Vereine seit 2025 nur noch diesen Kontenrahmen.
      chart: settings.chart ?? "42",
      accountLength: (settings.accountLength != null
        ? String(settings.accountLength)
        : "5") as DatevSettingsInput["accountLength"],
      includeOpening: settings.includeOpening,
      accounts: settings.accounts.map((row) => ({ id: row.id, number: row.number })),
      categories: settings.categories.map((row) => ({ id: row.id, number: row.number })),
    } satisfies DatevSettingsInput,
    action: saveDatevSettingsAction,
    successMessage: "DATEV-Einstellungen gespeichert.",
  });
  const [chart, accountLength] = useWatch({
    control: form.control,
    name: ["chart", "accountLength"],
  });
  const length = Number(accountLength);

  /** Leere Felder mit dem Vorschlag füllen – was schon dasteht, bleibt; keine Nummer landet dabei doppelt auf Geldkonten. */
  function fillSuggestions() {
    const options = { shouldDirty: true, shouldValidate: form.formState.isSubmitted };
    const rows = (list: "accounts" | "categories") =>
      settings[list].map((row, index) => ({
        number: form.getValues(`${list}.${index}.number`),
        suggestion: row.suggestion,
      }));
    // Welche Nummer wohin darf (kein Konto doppelt, keine Kategorie auf einem Geldkonto), entscheidet die reine Funktion.
    const picked = pickDatevSuggestions(rows("accounts"), rows("categories"), length);
    const fill = (path: RowPath, suggestion: string | null) => {
      if (suggestion) form.setValue(path, suggestion, options);
    };
    picked.accounts.forEach((suggestion, index) => fill(`accounts.${index}.number`, suggestion));
    picked.categories.forEach((suggestion, index) =>
      fill(`categories.${index}.number`, suggestion),
    );
  }

  const categories = settings.categories.map((row, index) => ({ ...row, index }));
  const groups = [
    { title: "Einnahmen", rows: categories.filter((row) => row.direction === "INCOME") },
    { title: "Ausgaben", rows: categories.filter((row) => row.direction === "EXPENSE") },
    { title: "Programm", rows: categories.filter((row) => row.direction === "BOTH") },
  ].filter((group) => group.rows.length > 0);

  return (
    <form method="post" onSubmit={onSubmit} noValidate className="grid gap-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          form={form}
          name="consultantNumber"
          label="Beraternummer"
          inputMode="numeric"
          autoComplete="off"
          hint="Nummer der Kanzlei bei DATEV (4 bis 7 Ziffern)."
        />
        <TextField
          form={form}
          name="clientNumber"
          label="Mandantennummer"
          inputMode="numeric"
          autoComplete="off"
          hint="Unter dieser Nummer führt die Kanzlei den Verein (1 bis 5 Ziffern)."
        />
        <SelectField
          form={form}
          name="chart"
          label="Kontenrahmen"
          options={CHART_OPTIONS}
          required
          hint={
            chart === "49"
              ? "DATEV führt den SKR 49 seit 2025 nicht mehr. Nur für Jahre bis 2024 oder ohne DATEV-Kanzlei."
              : "DATEV führt für Vereine seit 2025 nur noch den SKR 42."
          }
        />
        <SelectField
          form={form}
          name="accountLength"
          label="Sachkontenlänge"
          options={LENGTH_OPTIONS}
          required
          hint="Muss zum Mandantenbestand der Kanzlei passen – im SKR 42 üblich: 5 Stellen."
        />
      </div>
      <CheckboxField
        form={form}
        name="includeOpening"
        label="Anfangsbestände mit ausgeben"
        hint="Nur einschalten, wenn deine Kanzlei die Eröffnungswerte nicht selbst führt. Nach dem Speichern steht unten eine Zeile für das Konto des Saldenvortrags."
      />

      <div className="grid gap-3">
        <div className="grid gap-1">
          <h3 className="text-sm font-semibold">Kontonummern</h3>
          <p className="text-sm text-muted-foreground">
            Jede Nummer hat genau {length} Stellen. Für umsatzsteuerpflichtige Umsätze setzt die
            Kanzlei den Steuerschlüssel nach dem Import. Trag keine Automatikkonten ein (im
            Kontenrahmen mit AM oder AV markiert), außer deine Kanzlei will das – DATEV rechnet dort
            selbst Steuer heraus.
          </p>
        </div>
        {chart === "42" ? (
          <div className="grid justify-items-start gap-1.5">
            <Button type="button" variant="outline" onClick={fillSuggestions} disabled={length < 5}>
              Vorschläge einsetzen
            </Button>
            <p className="text-sm text-muted-foreground">
              {length < 5
                ? "Für vierstellige Konten gibt es keine Vorschläge – die Nummern bekommst du von deiner Kanzlei."
                : "Füllt nur leere Felder. Von mehreren Konten derselben Art bekommt nur das erste einen Vorschlag – die übrigen trägst du selbst ein. Für umbenannte und eigene Kategorien gibt es keinen Vorschlag."}
            </p>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            Die Nummern bekommst du von deiner Kanzlei.
          </p>
        )}
      </div>

      <NumberGroup title="Konten">
        {settings.accounts.map((row, index) => (
          <NumberRow key={row.id} form={form} path={`accounts.${index}.number`} label={row.label} />
        ))}
      </NumberGroup>
      <div className="grid gap-4">
        <h3 className="text-sm font-semibold">Kategorien</h3>
        {groups.map((group) => (
          <NumberGroup key={group.title} title={group.title} sub>
            {group.rows.map((row) => (
              <NumberRow
                key={row.id}
                form={form}
                path={`categories.${row.index}.number`}
                label={row.label}
              />
            ))}
          </NumberGroup>
        ))}
      </div>

      <FormError message={formError} />
      <SubmitButton pending={isPending} className="justify-self-start">
        Speichern
      </SubmitButton>
    </form>
  );
}

function NumberGroup({
  title,
  sub = false,
  children,
}: {
  title: string;
  /** Untergruppe (Einnahmen, Ausgaben, Programm) unter „Kategorien“. */
  sub?: boolean;
  children: React.ReactNode;
}) {
  const id = useId();
  const Heading = sub ? "h4" : "h3";
  return (
    <div className="grid gap-2">
      <Heading
        id={id}
        className={sub ? "text-sm font-medium text-muted-foreground" : "text-sm font-semibold"}
      >
        {title}
      </Heading>
      <ul aria-labelledby={id} className="grid divide-y rounded-xl border">
        {children}
      </ul>
    </div>
  );
}

/** Eine Zeile: Name links, Nummernfeld rechts – das Feld ist für Screenreader mit „DATEV-Konto für …“ beschriftet. */
function NumberRow({ form, path, label }: { form: Form; path: RowPath; label: string }) {
  const id = useId();
  const error = errorOf(form, path);
  return (
    <li className="grid gap-1 px-3 py-2">
      <div className="flex items-center justify-between gap-3">
        <span aria-hidden="true" className="min-w-0 text-sm break-words">
          {label}
        </span>
        <label htmlFor={id} className="sr-only">
          DATEV-Konto für {label}
        </label>
        <Input
          id={id}
          inputMode="numeric"
          autoComplete="off"
          maxLength={8}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          defaultValue={initialText(form, path)}
          className="w-28 shrink-0 tabular-nums"
          {...form.register(path)}
        />
      </div>
      {error && (
        <p id={`${id}-error`} role="alert" className="text-right text-sm text-destructive">
          {error}
        </p>
      )}
    </li>
  );
}
