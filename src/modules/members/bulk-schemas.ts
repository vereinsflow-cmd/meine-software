import { z } from "zod";
import { parseCalendarDate } from "@/lib/dates";
import { idString } from "@/lib/id-schema";
import { MEMBER_STATUS_VALUES } from "./schemas";

/**
 * Eingaben der Sammelbearbeitung (ADR-0029): Auswahl (einzelne Mitglieder oder alle Treffer eines Filters) und Aktion.
 * Gemeinsam für Browser und Dienst; die Rechte prüft der Dienst je Mitglied.
 */

/** Höchstens so viele Mitglieder je Aufruf – größere Mengen in mehreren Schritten (z. B. je Abteilung). */
export const BULK_MAX = 500;

/** Status, die die Sammelbearbeitung setzen darf. Austritt und Sperre sperren den Zugang und gehen nur einzeln. */
export const BULK_STATUS_VALUES = ["ACTIVE", "PASSIVE", "HONORARY"] as const;

export const bulkSelectionSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("ids"),
    ids: z
      .array(idString)
      .min(1, "Bitte wähle mindestens ein Mitglied aus.")
      .max(BULK_MAX, `Höchstens ${BULK_MAX} Mitglieder auf einmal.`),
  }),
  z.object({
    mode: z.literal("filter"),
    q: z.string().trim().max(200).optional(),
    status: z.enum(MEMBER_STATUS_VALUES).optional(),
    departmentId: idString.optional(),
    custom: z.object({ fieldId: idString, value: z.string().max(200) }).optional(),
  }),
]);
export type BulkSelection = z.output<typeof bulkSelectionSchema>;

export const bulkActionSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("department_add"), departmentId: idString }),
  z.object({ kind: z.literal("department_remove"), departmentId: idString }),
  z.object({ kind: z.literal("status"), status: z.enum(BULK_STATUS_VALUES) }),
  z.object({
    kind: z.literal("fee_type"),
    feeTypeId: idString,
    validFrom: z
      .string()
      .trim()
      .refine((value) => parseCalendarDate(value) !== null, "Bitte gib ein gültiges Datum ein."),
  }),
  z.object({ kind: z.literal("custom_field"), fieldId: idString, value: z.string().max(200) }),
  z.object({ kind: z.literal("invite"), roleId: idString }),
]);
export type BulkAction = z.output<typeof bulkActionSchema>;
export type BulkActionKind = BulkAction["kind"];

export const bulkRequestSchema = z.object({
  selection: bulkSelectionSchema,
  action: bulkActionSchema,
});
export type BulkRequest = z.input<typeof bulkRequestSchema>;

export const BULK_ACTION_LABEL: Record<BulkActionKind, string> = {
  department_add: "Abteilung zuordnen",
  department_remove: "Aus Abteilung entfernen",
  status: "Status ändern",
  fee_type: "Beitragsart setzen",
  custom_field: "Eigenes Feld setzen",
  invite: "Einladung senden",
};

export interface BulkEntry {
  id: string;
  name: string;
}
export interface BulkSkip extends BulkEntry {
  reason: string;
}

/** Vorschau vor dem Ausführen: wie viele geändert würden und wer mit welchem Grund übersprungen wird. */
export interface BulkPreview {
  total: number;
  apply: number;
  skipped: BulkSkip[];
  /** Kurzbeschreibung der Aktion, z. B. „Abteilung „Fußball“ zuordnen“. */
  description: string;
}

/** Bericht nach dem Ausführen. */
export interface BulkReport {
  description: string;
  changed: BulkEntry[];
  skipped: BulkSkip[];
}

/** „23 Mitglieder, davon 4 übersprungen: keine E-Mail-Adresse (3), hat schon ein Konto (1)“ */
export function summarizeSkips(skipped: readonly BulkSkip[]): string {
  const counts = new Map<string, number>();
  for (const skip of skipped) counts.set(skip.reason, (counts.get(skip.reason) ?? 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "de"))
    .map(([reason, count]) => `${reason} (${count})`)
    .join(", ");
}

export function previewSentence(preview: Pick<BulkPreview, "total" | "skipped">): string {
  const members = `${preview.total} ${preview.total === 1 ? "Mitglied" : "Mitglieder"}`;
  if (preview.skipped.length === 0) return `${members}, keines wird übersprungen.`;
  return `${members}, davon ${preview.skipped.length} übersprungen: ${summarizeSkips(preview.skipped)}.`;
}
