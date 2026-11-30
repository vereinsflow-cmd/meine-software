import { z } from "zod";
import { trimmedIdString } from "@/lib/id-schema";
import { parseEuroToCents } from "@/lib/money";

/**
 * Töpfe (Etappe 19, docs/adr/0020-toepfe.md) – reine Rechnung und Eingaben (Browser und Server), einzeln getestet
 * (`tests/unit/budget-status.test.ts`). Ein Topf ist ein Plan für Ausgaben; verbraucht wird er durch die Ausgaben der
 * Buchungen mit seiner Abteilung bzw. Veranstaltung. Mit „Einnahmen füllen auf“ zählen deren Einnahmen dazu.
 */

/** Ab so viel Prozent Verbrauch warnt die App („fast leer“). */
export const POT_WARN_PERCENT = 90;

export type PotState = "NONE" | "OK" | "WARN" | "OVER";

export interface PotFigures {
  /** Geplanter Betrag – `null` = kein Topf. */
  budgetCents: number | null;
  includeIncome: boolean;
  expenseCents: number;
  incomeCents: number;
}

export interface PotStatus {
  /** Topf plus (falls gewählt) Einnahmen. */
  availableCents: number | null;
  /** Noch übrig (negativ = überschritten). */
  remainingCents: number | null;
  /** Verbraucht in Prozent (abgerundet, auch über 100). */
  usedPercent: number | null;
  state: PotState;
}

export function potStatus(figures: PotFigures): PotStatus {
  if (figures.budgetCents === null)
    return { availableCents: null, remainingCents: null, usedPercent: null, state: "NONE" };
  const available =
    figures.budgetCents + (figures.includeIncome ? Math.max(0, figures.incomeCents) : 0);
  const spent = Math.max(0, figures.expenseCents);
  const remaining = available - spent;
  // Abgerundet: „90 % verbraucht“ heißt wirklich mindestens 90 % – genau ab dann „fast leer“.
  const usedPercent = available > 0 ? Math.floor((spent / available) * 100) : spent > 0 ? 100 : 0;
  const state: PotState =
    remaining < 0 ? "OVER" : spent > 0 && usedPercent >= POT_WARN_PERCENT ? "WARN" : "OK";
  return { availableCents: available, remainingCents: remaining, usedPercent, state };
}

/** Eingabe „Topf festlegen“: Ziel „a:<Abteilung>“ (mit Jahr) oder „v:<Veranstaltung>“. */
export const budgetSchema = z.object({
  target: z
    .string()
    .trim()
    .regex(/^[av]:[0-9A-Za-z-]{1,64}$/, "Bitte wähle eine Abteilung oder Veranstaltung."),
  year: z
    .string()
    .trim()
    .regex(/^\d{4}$/, "Bitte ein Jahr."),
  amount: z
    .string()
    .trim()
    .max(20)
    .refine(
      (v) => (parseEuroToCents(v) ?? -1) >= 0 && (parseEuroToCents(v) ?? 0) <= 100_000_000,
      "Bitte einen Betrag bis 1.000.000 €.",
    ),
  includeIncome: z.boolean().default(false),
  note: z.string().trim().max(300).default(""),
});
export type BudgetInput = z.input<typeof budgetSchema>;

export const budgetIdSchema = z.object({ id: trimmedIdString });
