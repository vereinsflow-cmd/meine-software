import { z } from "zod";
import { parseCalendarDate } from "@/lib/dates";
import { idString } from "@/lib/id-schema";

const optionalDate = z
  .string()
  .trim()
  .optional()
  .transform((value) => (value ? value : undefined))
  .refine(
    (value) => value === undefined || parseCalendarDate(value) !== null,
    "Bitte gib ein gültiges Datum ein.",
  );

export const officeFormSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, "Bitte gib das Amt ein.")
      .max(100, "Das Amt ist zu lang (höchstens 100 Zeichen)."),
    memberId: z.string().min(1, "Bitte wähle eine Person.").max(64),
    electedOn: optionalDate,
    termEndsOn: optionalDate,
  })
  .refine((v) => !v.electedOn || !v.termEndsOn || v.termEndsOn >= v.electedOn, {
    path: ["termEndsOn"],
    message: "Die Amtszeit kann nicht vor der Wahl enden.",
  });
export type OfficeFormInput = z.input<typeof officeFormSchema>;
export type OfficeInput = z.output<typeof officeFormSchema>;

/** Leeres Formular (bewusst hier und nicht in der Client-Datei: Server-Seiten rufen es auf). */
export const emptyOffice: OfficeFormInput = {
  title: "",
  memberId: "",
  electedOn: "",
  termEndsOn: "",
};

export const officeUpdateSchema = z.object({ id: idString, values: officeFormSchema });
