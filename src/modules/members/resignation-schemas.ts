import { z } from "zod";
import {
  NOTICE_AMOUNT_MAX,
  NOTICE_UNITS,
  RESIGNATION_EFFECTIVE,
  RESIGNATION_NOTE_MAX,
  RESIGNATION_REASON_MAX,
} from "@/lib/resignation";

/** Austritt selbst erklären (ADR-0026): Formulare für Verein (Einstellung) und Mitglied (Erklärung). */

export const resignationSettingsSchema = z.object({
  enabled: z.boolean(),
  effective: z.enum(RESIGNATION_EFFECTIVE, { error: "Bitte wähle, zu wann der Austritt gilt." }),
  noticeAmount: z.coerce
    .number({ error: "Frist: Bitte gib eine Zahl ein." })
    .int("Frist: Bitte gib eine ganze Zahl ein.")
    .min(0, "Frist: mindestens 0.")
    .max(NOTICE_AMOUNT_MAX, `Frist: höchstens ${NOTICE_AMOUNT_MAX}.`),
  noticeUnit: z.enum(NOTICE_UNITS, { error: "Bitte wähle Wochen oder Monate." }),
  note: z
    .string()
    .trim()
    .max(
      RESIGNATION_NOTE_MAX,
      `Der Hinweis ist zu lang (höchstens ${RESIGNATION_NOTE_MAX} Zeichen).`,
    )
    .optional()
    .transform((value) => (value ? value : null)),
});
export type ResignationSettingsInput = z.output<typeof resignationSettingsSchema>;

export const declareResignationSchema = z.object({
  confirm: z.literal(true, { error: "Bitte bestätige, dass du austreten möchtest." }),
  reason: z
    .string()
    .trim()
    .max(
      RESIGNATION_REASON_MAX,
      `Bitte fasse dich kürzer (höchstens ${RESIGNATION_REASON_MAX} Zeichen).`,
    )
    .optional()
    .transform((value) => (value ? value : null)),
});
export type DeclareResignationInput = z.output<typeof declareResignationSchema>;
