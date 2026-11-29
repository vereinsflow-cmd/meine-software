import { z } from "zod";
import { parseEuroToCents } from "@/lib/money";

/** Einstellungen der Erinnerungen (Browser und Server). */
export const reminderSettingsSchema = z.object({
  afterDays: z
    .string()
    .trim()
    .refine(
      (v) => /^\d{1,3}$/.test(v) && Number(v) >= 1 && Number(v) <= 365,
      "Bitte 1 bis 365 Tage.",
    ),
  intervalDays: z
    .string()
    .trim()
    .refine(
      (v) => /^\d{1,3}$/.test(v) && Number(v) >= 1 && Number(v) <= 365,
      "Bitte 1 bis 365 Tage.",
    ),
  dunningFee: z
    .string()
    .trim()
    .max(20)
    .refine(
      (v) =>
        v === "" || ((parseEuroToCents(v) ?? -1) >= 0 && (parseEuroToCents(v) ?? 0) <= 100_000),
      "Bitte einen Betrag bis 1.000 €.",
    ),
});
export type ReminderSettingsInput = z.input<typeof reminderSettingsSchema>;
