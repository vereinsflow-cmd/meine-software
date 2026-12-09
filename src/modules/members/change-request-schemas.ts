import { z } from "zod";
import { idString } from "@/lib/id-schema";
import { normalizeIban } from "@/modules/bank/statement-types";
import { customValuesSchema } from "./custom-field-schemas";
import { memberFormSchema } from "./schemas";

/** Selbstpflege mit Freigabe (ADR-0029): Formulare für Mitglied (Antrag), Verwaltung (Ablehnen) und Verein (Einstellung). */

const memberFields = memberFormSchema.shape;

/** Kontaktdaten wie im Mitgliederformular geprüft; leer = Wert entfernen. */
export const contactRequestSchema = z.object({
  street: memberFields.street,
  postalCode: memberFields.postalCode,
  city: memberFields.city,
  phone: memberFields.phone,
  email: memberFields.email,
  gender: memberFields.gender,
  custom: customValuesSchema,
});
export type ContactRequestInput = z.input<typeof contactRequestSchema>;

export const bankRequestSchema = z.object({
  accountHolder: z
    .string()
    .trim()
    .min(1, "Bitte gib den Kontoinhaber ein.")
    .max(70, "Der Name ist zu lang (höchstens 70 Zeichen)."),
  iban: z
    .string()
    .trim()
    .min(1, "Bitte gib die neue IBAN ein.")
    .max(42)
    .refine(
      (value) => normalizeIban(value) !== undefined,
      "Bitte prüfe die IBAN – die Prüfziffer stimmt nicht.",
    ),
  consent: z.literal(true, { error: "Bitte stimme dem neuen Lastschriftmandat zu." }),
});
export type BankRequestInput = z.input<typeof bankRequestSchema>;

export const rejectChangeRequestSchema = z.object({
  id: idString,
  reason: z
    .string()
    .trim()
    .min(1, "Bitte nenne kurz den Grund – das Mitglied bekommt ihn mitgeteilt.")
    .max(500, "Bitte fasse dich kürzer (höchstens 500 Zeichen)."),
});

export const selfServiceSettingsSchema = z.object({ autoApplyContact: z.boolean() });
