import { z } from "zod";
import { Gender } from "@/generated/prisma/enums";
import { COUNTRY_CODES } from "@/lib/countries";
import { ageOn, parseCalendarDate, todayCalendarDate } from "@/lib/dates";
import {
  ADULT_AGE,
  APPLICATION_LIMITS,
  JOIN_LIMIT_MAX,
  JOIN_NOTICE_MAX,
  safeHttpUrl,
} from "@/lib/membership-application";
import { normalizeIban } from "@/modules/bank/statement-types";
import { customValuesSchema } from "@/modules/members/custom-field-schemas";

/**
 * Eingaben rund um den Beitritt per QR-Code. Das Antragsformular ist öffentlich (ohne Anmeldung) – der Server prüft
 * deshalb alles noch einmal mit demselben Schema, die Prüfung im Browser dient nur dem Sofort-Feedback.
 */

/** Leere Felder („“) gelten als „nicht angegeben“. */
const optionalText = (max: number, message: string) =>
  z
    .string()
    .trim()
    .max(max, message)
    .optional()
    .transform((value) => (value ? value : undefined));

const name = (label: string, what: string) =>
  z
    .string()
    .trim()
    .min(1, `Bitte gib ${label} ein.`)
    .max(
      APPLICATION_LIMITS.name,
      `${what} ist zu lang (höchstens ${APPLICATION_LIMITS.name} Zeichen).`,
    );

/** Frühestes Geburtsjahr, das noch plausibel ist (wie beim Mitglied). */
const EARLIEST_BIRTH_YEAR = 1900;

/** Wie viele Anmeldungen der QR-Code zulässt – beim Einrichten, beim neuen Code und beim Ändern. */
export const joinLimitSchema = z.object({
  limit: z.coerce
    .number({ error: "Bitte gib eine Zahl ein." })
    .int("Bitte gib eine ganze Zahl ein.")
    .min(1, "Bitte gib mindestens 1 ein.")
    .max(JOIN_LIMIT_MAX, `Höchstens ${JOIN_LIMIT_MAX.toLocaleString("de-DE")} Anmeldungen.`),
});
export type JoinLimitFormInput = z.input<typeof joinLimitSchema>;

const phoneText = (message: string) =>
  z
    .string()
    .trim()
    .max(APPLICATION_LIMITS.phone, "Die Telefonnummer ist zu lang.")
    .optional()
    .refine((value) => !value || /^[0-9+()\-/.\s]+$/.test(value), message)
    .transform((value) => (value ? value : undefined));

const optionalEmail = z
  .string()
  .trim()
  .max(APPLICATION_LIMITS.email, "Die E-Mail-Adresse ist zu lang.")
  .optional()
  .refine(
    (value) => !value || z.email().safeParse(value).success,
    "Bitte gib eine gültige E-Mail-Adresse ein.",
  )
  .transform((value) => (value ? value.toLowerCase() : undefined));

const GENDER_VALUES = Object.values(Gender) as [Gender, ...Gender[]];

/** Ist die Person am Stichtag (heute) minderjährig? Ohne Geburtsdatum: nein (die Angabe ist freiwillig). */
export function isMinorApplicant(birthDate: string | undefined, today = todayCalendarDate()) {
  const birth = birthDate ? parseCalendarDate(birthDate) : null;
  return birth !== null && birth < today && ageOn(birth, today) < ADULT_AGE;
}

/** Was das Formular je nach Vereinseinstellung zusätzlich verlangt (im Browser; der Server prüft es im Dienst). */
export interface ApplicationSchemaOptions {
  addressRequired: boolean;
  bylawsRequired: boolean;
}

/**
 * Schema des Antragsformulars. Ohne Optionen (Server Action) gelten nur die Regeln, die nicht von der Vereinseinstellung
 * abhängen – die übrigen (Anschrift Pflicht, Satzung, angebotene Beitragsarten und Zahlwege) prüft `submitApplication`.
 */
export function buildApplicationFormSchema(
  options: ApplicationSchemaOptions = { addressRequired: false, bylawsRequired: false },
) {
  return z
    .object({
      token: z.string().min(10).max(200),
      firstName: name("deinen Vornamen", "Der Vorname"),
      lastName: name("deinen Nachnamen", "Der Nachname"),
      email: z
        .string()
        .trim()
        .min(1, "Bitte gib deine E-Mail-Adresse ein.")
        .max(APPLICATION_LIMITS.email, "Die E-Mail-Adresse ist zu lang.")
        .pipe(z.email("Bitte gib eine gültige E-Mail-Adresse ein."))
        .transform((value) => value.toLowerCase()),
      phone: phoneText(
        "Bitte gib eine gültige Telefonnummer ein (nur Ziffern, Leerzeichen und + ( ) - /).",
      ),
      street: optionalText(120, "Die Straße ist zu lang (höchstens 120 Zeichen)."),
      postalCode: optionalText(10, "Die Postleitzahl ist zu lang."),
      city: optionalText(100, "Der Ort ist zu lang (höchstens 100 Zeichen)."),
      country: z
        .string()
        .trim()
        .optional()
        .refine(
          (value) => !value || COUNTRY_CODES.has(value),
          "Bitte wähle ein Land aus der Liste.",
        )
        .transform((value) => (value ? value : undefined)),
      gender: z
        .union([z.enum(GENDER_VALUES, "Bitte wähle aus der Liste."), z.literal("")])
        .optional()
        .transform((value) => (value ? value : undefined)),
      feeTypeId: optionalText(64, "Bitte wähle eine Beitragsart aus der Liste."),
      paymentMethod: z
        .union([z.enum(["TRANSFER", "DIRECT_DEBIT"], "Bitte wähle einen Zahlweg."), z.literal("")])
        .optional()
        .transform((value) => (value ? value : undefined)),
      accountHolder: optionalText(70, "Der Name ist zu lang (höchstens 70 Zeichen)."),
      iban: optionalText(42, "Die IBAN ist zu lang."),
      mandateConsent: z.boolean().default(false),
      custom: customValuesSchema,
      guardian1Name: optionalText(120, "Der Name ist zu lang (höchstens 120 Zeichen)."),
      guardian1Email: optionalEmail,
      guardian1Phone: phoneText("Bitte gib eine gültige Telefonnummer ein."),
      guardian2Name: optionalText(120, "Der Name ist zu lang (höchstens 120 Zeichen)."),
      guardian2Email: optionalEmail,
      guardian2Phone: phoneText("Bitte gib eine gültige Telefonnummer ein."),
      guardianConsent: z.boolean().default(false),
      bylawsConfirmed: z.boolean().default(false),
      /** JJJJ-MM-TT aus `<input type="date">`; freiwillig. */
      birthDate: z
        .string()
        .trim()
        .optional()
        .refine(
          (value) => !value || parseCalendarDate(value) !== null,
          "Bitte gib ein gültiges Datum ein.",
        )
        .transform((value) => (value ? value : undefined)),
      departmentId: optionalText(64, "Bitte wähle eine Abteilung aus der Liste."),
      message: optionalText(
        APPLICATION_LIMITS.message,
        `Die Nachricht ist zu lang (höchstens ${APPLICATION_LIMITS.message} Zeichen).`,
      ),
      consent: z.boolean().refine((value) => value === true, {
        message: "Bitte stimme zu – sonst kann der Verein deinen Antrag nicht bearbeiten.",
      }),
      /**
       * Honigtopf gegen Formular-Roboter: für Menschen unsichtbar und leer. Bewusst OHNE Fehlermeldung – ein ausgefülltes
       * Feld wird auf dem Server still verworfen (Erfolg vorgetäuscht), damit der Roboter nichts daraus lernt.
       */
      website: z.string().max(10_000).optional().default(""),
    })
    .superRefine((data, ctx) => {
      const issue = (path: string, message: string) =>
        ctx.addIssue({ code: "custom", path: [path], message });
      if (options.addressRequired) {
        if (!data.street) issue("street", "Bitte gib Straße und Hausnummer ein.");
        if (!data.postalCode) issue("postalCode", "Bitte gib die Postleitzahl ein.");
        if (!data.city) issue("city", "Bitte gib den Ort ein.");
      }
      if (options.bylawsRequired && !data.bylawsConfirmed)
        issue("bylawsConfirmed", "Bitte bestätige, dass du die Satzung gelesen hast.");
      if (data.paymentMethod === "DIRECT_DEBIT") {
        if (!data.accountHolder) issue("accountHolder", "Bitte gib den Kontoinhaber ein.");
        if (!data.iban) issue("iban", "Bitte gib deine IBAN ein.");
        else if (normalizeIban(data.iban) === undefined)
          issue("iban", "Bitte prüfe die IBAN – die Prüfziffer stimmt nicht.");
        if (!data.mandateConsent) issue("mandateConsent", "Bitte stimme dem Lastschriftmandat zu.");
      }
      if (isMinorApplicant(data.birthDate)) {
        if (!data.guardian1Name) issue("guardian1Name", "Bitte gib den Namen ein.");
        if (!data.guardian1Email) issue("guardian1Email", "Bitte gib die E-Mail-Adresse ein.");
        if (!data.guardian1Phone) issue("guardian1Phone", "Bitte gib die Telefonnummer ein.");
        if ((data.guardian2Email || data.guardian2Phone) && !data.guardian2Name)
          issue("guardian2Name", "Bitte gib auch den Namen der zweiten Person ein.");
        if (!data.guardianConsent)
          issue("guardianConsent", "Bitte bestätige als erziehungsberechtigte Person.");
      }
      const birth = data.birthDate ? parseCalendarDate(data.birthDate) : null;
      if (!birth) return;
      if (birth >= todayCalendarDate()) {
        ctx.addIssue({
          code: "custom",
          path: ["birthDate"],
          message: "Das Geburtsdatum muss in der Vergangenheit liegen.",
        });
      } else if (birth.getUTCFullYear() < EARLIEST_BIRTH_YEAR) {
        ctx.addIssue({
          code: "custom",
          path: ["birthDate"],
          message: "Das Geburtsdatum ist nicht plausibel.",
        });
      }
    });
}

export const applicationFormSchema = buildApplicationFormSchema();

export type ApplicationFormInput = z.input<typeof applicationFormSchema>;
export type ApplicationInput = z.output<typeof applicationFormSchema>;

/** Hat ein Roboter den unsichtbaren Honigtopf ausgefüllt? */
export const isHoneypotFilled = (input: Pick<ApplicationInput, "website">): boolean =>
  input.website.trim() !== "";

export { idSchema } from "@/lib/id-schema";

/** Vereinseinstellung zum Antragsformular (Einstellungen → „Beitrittsantrag“). */
export const joinFormSettingsSchema = z.object({
  addressRequired: z.boolean(),
  offerDirectDebit: z.boolean(),
  notice: z
    .string()
    .trim()
    .max(JOIN_NOTICE_MAX, `Der Hinweis ist zu lang (höchstens ${JOIN_NOTICE_MAX} Zeichen).`)
    .default(""),
  bylawsUrl: z
    .string()
    .trim()
    .max(500, "Der Link ist zu lang.")
    .default("")
    .refine(
      (value) => value === "" || safeHttpUrl(value) !== null,
      "Bitte gib einen Link ein, der mit https:// beginnt.",
    ),
});
export type JoinFormSettingsInput = z.input<typeof joinFormSettingsSchema>;
