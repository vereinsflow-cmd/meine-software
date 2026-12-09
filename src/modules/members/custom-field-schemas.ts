import { z } from "zod";
import { CustomFieldType, CustomFieldVisibility } from "@/generated/prisma/enums";
import { CUSTOM_FIELD_TEXT_MAX, cleanOptions } from "@/lib/custom-fields";
import { idString } from "@/lib/id-schema";

const TYPES = Object.values(CustomFieldType) as [CustomFieldType, ...CustomFieldType[]];
const VISIBILITIES = Object.values(CustomFieldVisibility) as [
  CustomFieldVisibility,
  ...CustomFieldVisibility[],
];

/**
 * Definition eines vereinseigenen Felds. Optionen kommen als Text (eine Option je Zeile) aus dem Formular.
 * Der Typ lässt sich nach dem Anlegen nicht mehr ändern (vorhandene Werte würden sonst ungültig).
 */
export const customFieldFormSchema = z
  .object({
    label: z
      .string()
      .trim()
      .min(1, "Bitte gib einen Namen für das Feld ein.")
      .max(60, "Der Name ist zu lang (höchstens 60 Zeichen)."),
    type: z.enum(TYPES, "Bitte wähle einen Typ."),
    optionsText: z.string().max(5000, "Zu viele Auswahlmöglichkeiten.").default(""),
    required: z.boolean().default(false),
    visibility: z.enum(VISIBILITIES, "Bitte wähle, wer das Feld sieht."),
    askOnApplication: z.boolean().default(false),
  })
  .superRefine((data, ctx) => {
    if (data.type !== "SELECT") return;
    const options = fieldOptions(data);
    if (options.length === 0)
      ctx.addIssue({
        code: "custom",
        path: ["optionsText"],
        message: "Bitte gib mindestens eine Auswahlmöglichkeit ein (eine je Zeile).",
      });
    if (options.length > 50)
      ctx.addIssue({
        code: "custom",
        path: ["optionsText"],
        message: "Höchstens 50 Auswahlmöglichkeiten.",
      });
    if (options.some((o) => o.length > 100))
      ctx.addIssue({
        code: "custom",
        path: ["optionsText"],
        message: "Eine Auswahlmöglichkeit ist zu lang (höchstens 100 Zeichen).",
      });
  });

/**
 * Auswahlmöglichkeiten aus dem Textfeld (eine je Zeile), bereinigt; leer bei anderen Typen. Bewusst keine Umwandlung im
 * Schema: Die Server Action prüft die Werte des Formulars noch einmal mit demselben Schema.
 */
export function fieldOptions(input: { type: string; optionsText?: string }): string[] {
  return input.type === "SELECT" ? cleanOptions((input.optionsText ?? "").split(/\r?\n/)) : [];
}

export type CustomFieldFormInput = z.input<typeof customFieldFormSchema>;
export type CustomFieldInput = z.output<typeof customFieldFormSchema>;

export const emptyCustomField: CustomFieldFormInput = {
  label: "",
  type: "TEXT",
  optionsText: "",
  required: false,
  visibility: "ADMIN_ONLY",
  askOnApplication: false,
};

export const customFieldUpdateSchema = z.object({ id: idString, values: customFieldFormSchema });
export const customFieldMoveSchema = z.object({
  id: idString,
  direction: z.enum(["up", "down"]),
});

/** Werte der eigenen Felder im Mitgliederformular: Feld-ID → Rohwert (Prüfung nach Typ im Dienst). */
export const customValuesSchema = z
  .record(idString, z.string().max(CUSTOM_FIELD_TEXT_MAX + 50, "Der Wert ist zu lang."))
  .optional();
