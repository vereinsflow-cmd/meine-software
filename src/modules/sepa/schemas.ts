import { z } from "zod";
import { parseCalendarDate } from "@/lib/dates";
import { trimmedIdString as id } from "@/lib/id-schema";
import { normalizeIban } from "@/modules/bank/statement-types";
import { bicValid, compactId, creditorIdValid, referenceValid } from "./format";

/**
 * Eingaben rund um die Lastschrift (Browser und Server, ohne Server-Code).
 */

const optionalBic = z
  .string()
  .trim()
  .max(20)
  .optional()
  .transform((value) => (value ? compactId(value) : undefined))
  .refine(
    (value) => value === undefined || bicValid(value),
    "Bitte eine gültige BIC (8 oder 11 Zeichen).",
  );

const iban = z
  .string()
  .trim()
  .max(50)
  .refine(
    (value) => normalizeIban(value) !== undefined,
    "Bitte prüfe die IBAN – die Prüfziffer stimmt nicht.",
  );

/** Einstellungen „Lastschrift“: Gläubiger-ID, Name, Einzugskonto mit IBAN (leer = bisherige behalten), Vorlauf. */
export const sepaSettingsSchema = z.object({
  creditorId: z
    .string()
    .trim()
    .max(40)
    .refine(
      (value) => creditorIdValid(value),
      "Bitte prüfe die Gläubiger-ID (z. B. DE98ZZZ09999999999).",
    ),
  creditorName: z.string().trim().min(2, "Bitte den Namen des Vereins angeben.").max(70),
  accountId: id,
  iban: z
    .string()
    .trim()
    .max(50)
    .optional()
    .refine(
      (value) => !value || normalizeIban(value) !== undefined,
      "Bitte prüfe die IBAN – die Prüfziffer stimmt nicht.",
    ),
  bic: optionalBic,
  prenotificationDays: z
    .string()
    .trim()
    .refine(
      (value) => /^\d{1,2}$/.test(value) && Number(value) >= 1 && Number(value) <= 30,
      "Bitte zwischen 1 und 30 Tagen.",
    ),
});
export type SepaSettingsInput = z.input<typeof sepaSettingsSchema>;

/** Neues Mandat (Papier oder unterschriebenes PDF liegt vor). Referenz leer = automatisch. */
export const mandateCreateSchema = z.object({
  memberId: id,
  iban,
  accountHolder: z.string().trim().min(2, "Bitte den Kontoinhaber angeben.").max(70),
  signedOn: z
    .string()
    .trim()
    .refine((value) => parseCalendarDate(value) !== null, "Bitte gib ein gültiges Datum ein."),
  reference: z
    .string()
    .trim()
    .max(35)
    .optional()
    .refine(
      (value) => !value || referenceValid(value),
      "Höchstens 35 Zeichen: Buchstaben, Ziffern und + ? / - : ( ) . , ' – ohne Leerzeichen.",
    ),
  bic: optionalBic,
});
export type MandateCreateInput = z.input<typeof mandateCreateSchema>;

/** Mandat widerrufen (Zahler hat widerrufen, Konto aufgelöst …). */
export const mandateRevokeSchema = z.object({
  id,
  reason: z.string().trim().min(2, "Bitte gib kurz den Grund an.").max(300),
});
