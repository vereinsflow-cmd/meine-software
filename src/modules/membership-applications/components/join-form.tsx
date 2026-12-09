"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useWatch } from "react-hook-form";
import { CircleCheckIcon } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ClubLogo } from "@/components/shared/club-logo";
import { IconCircle } from "@/components/shared/empty-state";
import {
  CheckboxField,
  FormError,
  SelectField,
  SubmitButton,
  TextareaField,
  TextField,
} from "@/components/shared/form-fields";
import { useActionForm } from "@/hooks/use-action-form";
import type { CustomFieldType } from "@/generated/prisma/enums";
import { COUNTRY_OPTIONS } from "@/lib/countries";
import { CUSTOM_FIELD_TEXT_MAX } from "@/lib/custom-fields";
import { GENDER_LABEL, options } from "@/lib/labels";
import { APPLICATION_CONSENT_TEXT, GUARDIAN_CONSENT_TEXT } from "@/lib/membership-application";
import { submitApplicationAction } from "../actions";
import { buildApplicationFormSchema, isMinorApplicant } from "../schemas";

export interface JoinFormOptions {
  feeTypes: { id: string; name: string }[];
  customFields: { id: string; label: string; type: CustomFieldType; options: string[] }[];
  addressRequired: boolean;
  notice: string | null;
  bylawsUrl: string | null;
  /** Lastschrift angeboten: Wortlaut des Mandats, sonst `null`. */
  mandateText: string | null;
}

/** Abschnittsüberschrift im Formular (Gruppe von Feldern). */
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="grid gap-4 border-t pt-4">
      <legend className="float-left mb-1 text-base font-semibold">{title}</legend>
      {children}
    </fieldset>
  );
}

/**
 * Öffentliches Antragsformular „Mitglied werden“ – geöffnet meist über den QR-Code am Handy. Deshalb: Felder
 * untereinander, 16-px-Schrift in den Feldern (sonst zoomt iOS beim Antippen), passende Tastaturen (E-Mail, Telefon),
 * Fehlertexte direkt am Feld. Allgemeine Fehler vom Server (Link inzwischen ungültig, zu viele Anträge) stehen direkt über
 * „Antrag senden“: Das Formular ist am Handy höher als der Bildschirm – oben stünde die Meldung außer Sicht und der Knopf
 * schiene nichts zu tun. Nach dem Absenden ersetzt die Bestätigung das Formular.
 */
export function JoinApplicationCard({
  token,
  clubName,
  logoUrl,
  departments,
  options: join,
}: {
  token: string;
  clubName: string;
  logoUrl: string | null;
  departments: { id: string; name: string }[];
  options: JoinFormOptions;
}) {
  const [sent, setSent] = useState(false);
  const confirmation = useRef<HTMLDivElement>(null);
  const schema = useMemo(
    () =>
      buildApplicationFormSchema({
        addressRequired: join.addressRequired,
        bylawsRequired: join.bylawsUrl !== null,
      }),
    [join.addressRequired, join.bylawsUrl],
  );
  const { form, onSubmit, isPending, formError } = useActionForm({
    schema,
    defaultValues: {
      token,
      firstName: "",
      lastName: "",
      email: "",
      phone: "",
      birthDate: "",
      departmentId: "",
      message: "",
      street: "",
      postalCode: "",
      city: "",
      country: "DE",
      gender: "",
      feeTypeId: "",
      paymentMethod: join.mandateText ? "TRANSFER" : "",
      accountHolder: "",
      iban: "",
      mandateConsent: false,
      custom: Object.fromEntries(join.customFields.map((field) => [field.id, ""])),
      guardian1Name: "",
      guardian1Email: "",
      guardian1Phone: "",
      guardian2Name: "",
      guardian2Email: "",
      guardian2Phone: "",
      guardianConsent: false,
      bylawsConfirmed: false,
      consent: false,
      website: "",
    },
    action: submitApplicationAction,
    onSuccess: () => setSent(true),
  });

  const [birthDate, paymentMethod] = useWatch({
    control: form.control,
    name: ["birthDate", "paymentMethod"],
  });
  const minor = isMinorApplicant(birthDate || undefined);
  const required = join.addressRequired;

  // Nach dem Absenden den Fokus auf die Bestätigung setzen – sonst stünde er auf dem verschwundenen Knopf.
  useEffect(() => {
    if (sent) confirmation.current?.focus();
  }, [sent]);

  return (
    <Card className="w-full">
      <CardHeader className="gap-3">
        <div className="flex items-center gap-3">
          <ClubLogo name={clubName} logoUrl={logoUrl} size="lg" />
          <p className="min-w-0 text-base font-semibold break-words">{clubName}</p>
        </div>
        <CardTitle role="heading" aria-level={1} className="text-2xl">
          Mitglied werden
        </CardTitle>
        {!sent && (
          <CardDescription className="text-base">
            Fülle das Formular aus – der Vorstand prüft deinen Antrag und schickt dir dann eine
            Einladung per E-Mail.
          </CardDescription>
        )}
        {!sent && join.notice && (
          <p className="rounded-md bg-muted px-3 py-2 text-sm break-words whitespace-pre-line">
            {join.notice}
          </p>
        )}
      </CardHeader>
      <CardContent>
        {sent ? (
          <div
            ref={confirmation}
            tabIndex={-1}
            role="status"
            className="grid justify-items-center gap-3 py-4 text-center outline-none"
          >
            {/* Grünes Häkchen in der runden Fläche wie bei leeren Listen und Fehlermeldungen (`IconCircle`). */}
            <IconCircle tone="emerald">
              <CircleCheckIcon />
            </IconCircle>
            <p className="text-lg font-semibold">Danke, dein Antrag ist beim Verein angekommen.</p>
            <p className="text-base text-muted-foreground">
              Sobald der Vorstand ihn bestätigt, bekommst du eine E-Mail mit deiner Einladung.
            </p>
          </div>
        ) : (
          <form method="post" onSubmit={onSubmit} noValidate className="relative grid gap-4">
            <p className="text-sm text-muted-foreground">
              Pflichtfelder sind mit <span aria-hidden="true">*</span>
              <span className="sr-only">Stern</span> markiert.
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                form={form}
                name="firstName"
                label="Vorname"
                autoComplete="given-name"
                required
              />
              <TextField
                form={form}
                name="lastName"
                label="Nachname"
                autoComplete="family-name"
                required
              />
            </div>
            <TextField
              form={form}
              name="email"
              label="E-Mail-Adresse"
              type="email"
              inputMode="email"
              autoComplete="email"
              hint="Hierhin schickt der Verein deine Einladung."
              required
            />
            <TextField
              form={form}
              name="phone"
              label="Telefon"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              hint="Freiwillig – für Rückfragen des Vereins."
            />
            <TextField
              form={form}
              name="birthDate"
              label="Geburtsdatum"
              type="date"
              autoComplete="bday"
              hint="Freiwillig."
              inputClassName="sm:max-w-48"
            />
            <SelectField
              form={form}
              name="gender"
              label="Geschlecht"
              placeholder="Keine Angabe"
              hint="Freiwillig – manche Sportverbände fragen danach."
              options={options(GENDER_LABEL)}
            />
            <Section title="Anschrift">
              <TextField
                form={form}
                name="street"
                label="Straße und Hausnummer"
                autoComplete="street-address"
                required={required}
                hint={required ? undefined : "Freiwillig."}
              />
              <div className="grid gap-4 sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)]">
                <TextField
                  form={form}
                  name="postalCode"
                  label="PLZ"
                  inputMode="numeric"
                  autoComplete="postal-code"
                  required={required}
                />
                <TextField
                  form={form}
                  name="city"
                  label="Ort"
                  autoComplete="address-level2"
                  required={required}
                />
              </div>
              <SelectField
                form={form}
                name="country"
                label="Land"
                placeholder="Bitte wählen"
                options={COUNTRY_OPTIONS}
              />
            </Section>
            {minor && (
              <Section title="Erziehungsberechtigte">
                <p className="text-sm text-muted-foreground">
                  Du bist unter 18 – bitte trage eine erziehungsberechtigte Person ein. Sie
                  bestätigt den Antrag unten.
                </p>
                <TextField
                  form={form}
                  name="guardian1Name"
                  label="Name der erziehungsberechtigten Person"
                  required
                />
                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField
                    form={form}
                    name="guardian1Email"
                    label="Ihre E-Mail-Adresse"
                    type="email"
                    inputMode="email"
                    required
                  />
                  <TextField
                    form={form}
                    name="guardian1Phone"
                    label="Ihre Telefonnummer"
                    type="tel"
                    inputMode="tel"
                    required
                  />
                </div>
                <TextField
                  form={form}
                  name="guardian2Name"
                  label="Zweite erziehungsberechtigte Person (Name)"
                  hint="Freiwillig."
                />
                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField
                    form={form}
                    name="guardian2Email"
                    label="E-Mail der zweiten Person"
                    type="email"
                    inputMode="email"
                  />
                  <TextField
                    form={form}
                    name="guardian2Phone"
                    label="Telefon der zweiten Person"
                    type="tel"
                    inputMode="tel"
                  />
                </div>
                <CheckboxField
                  form={form}
                  name="guardianConsent"
                  required
                  label={GUARDIAN_CONSENT_TEXT}
                />
              </Section>
            )}
            {(join.feeTypes.length > 0 || join.mandateText) && (
              <Section title="Beitrag">
                {join.feeTypes.length > 0 && (
                  <SelectField
                    form={form}
                    name="feeTypeId"
                    label="Beitragsart"
                    placeholder="Weiß ich noch nicht"
                    hint="Freiwillig – der Verein prüft die Angabe."
                    options={join.feeTypes.map((type) => ({ value: type.id, label: type.name }))}
                  />
                )}
                {join.mandateText && (
                  <SelectField
                    form={form}
                    name="paymentMethod"
                    label="Wie möchtest du zahlen?"
                    options={[
                      { value: "TRANSFER", label: "Überweisung" },
                      { value: "DIRECT_DEBIT", label: "Lastschrift" },
                    ]}
                  />
                )}
                {join.mandateText && paymentMethod === "DIRECT_DEBIT" && (
                  <>
                    <TextField
                      form={form}
                      name="accountHolder"
                      label="Kontoinhaber"
                      autoComplete="cc-name"
                      required
                    />
                    <TextField form={form} name="iban" label="IBAN" autoComplete="off" required />
                    <CheckboxField
                      form={form}
                      name="mandateConsent"
                      required
                      label={<span>{join.mandateText}</span>}
                    />
                  </>
                )}
              </Section>
            )}
            {join.customFields.length > 0 && (
              <Section title="Weitere Angaben">
                {join.customFields.map((field) => {
                  const name = `custom.${field.id}` as const;
                  if (field.type === "SELECT" || field.type === "BOOLEAN")
                    return (
                      <SelectField
                        key={field.id}
                        form={form}
                        name={name}
                        label={field.label}
                        placeholder="Keine Angabe"
                        options={
                          field.type === "SELECT"
                            ? field.options.map((o) => ({ value: o, label: o }))
                            : [
                                { value: "true", label: "Ja" },
                                { value: "false", label: "Nein" },
                              ]
                        }
                      />
                    );
                  return (
                    <TextField
                      key={field.id}
                      form={form}
                      name={name}
                      label={field.label}
                      type={field.type === "DATE" ? "date" : "text"}
                      inputMode={field.type === "NUMBER" ? "decimal" : undefined}
                      hint={
                        field.type === "TEXT"
                          ? `Freiwillig, höchstens ${CUSTOM_FIELD_TEXT_MAX} Zeichen.`
                          : "Freiwillig."
                      }
                    />
                  );
                })}
              </Section>
            )}
            {departments.length > 0 && (
              <SelectField
                form={form}
                name="departmentId"
                label="Abteilung"
                placeholder="Keine Angabe"
                hint="Freiwillig – wofür interessierst du dich?"
                options={departments.map((department) => ({
                  value: department.id,
                  label: department.name,
                }))}
              />
            )}
            <TextareaField
              form={form}
              name="message"
              label="Nachricht an den Verein"
              hint="Freiwillig, höchstens 1000 Zeichen."
              rows={3}
            />
            {join.bylawsUrl && (
              <CheckboxField
                form={form}
                name="bylawsConfirmed"
                required
                label={
                  <span>
                    Ich habe die{" "}
                    <a
                      href={join.bylawsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary underline underline-offset-4"
                    >
                      Satzung
                    </a>{" "}
                    gelesen.
                  </span>
                }
              />
            )}
            <CheckboxField
              form={form}
              name="consent"
              required
              label={
                // Eine Hülle um Text und Link: Die Beschriftung ist ein Flex-Container – ohne Hülle stünde der Link als
                // eigene Spalte neben dem Satz.
                <span>
                  {APPLICATION_CONSENT_TEXT} Mehr dazu in der{" "}
                  <Link
                    href="/datenschutzerklaerung"
                    target="_blank"
                    className="text-primary underline underline-offset-4"
                  >
                    Datenschutzerklärung
                  </Link>
                  .
                </span>
              }
            />
            {/* Honigtopf gegen Formular-Roboter: außerhalb des sichtbaren Bereichs, für Screenreader ausgeblendet und nicht
                per Tabulator erreichbar. Menschen lassen das Feld leer; ist es gefüllt, verwirft der Server den Antrag still. */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -left-[10000px] size-px overflow-hidden opacity-0"
            >
              <label htmlFor="beitritt-website">Website</label>
              <input
                id="beitritt-website"
                type="text"
                tabIndex={-1}
                autoComplete="off"
                {...form.register("website")}
              />
            </div>
            <FormError message={formError} />
            <SubmitButton pending={isPending} pendingLabel="Wird gesendet …" className="w-full">
              Antrag senden
            </SubmitButton>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
