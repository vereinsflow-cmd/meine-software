import { z } from "zod";
import { trimmedIdString as id, trimmedOptionalIdString as optionalId } from "@/lib/id-schema";

/**
 * Eingaben rund um den Kontoauszug (Browser und Server, ohne Server-Code).
 */

export const BANK_BOOK_MODES = ["fees", "entry", "invoice", "link", "debit", "return"] as const;
export type BankBookMode = (typeof BANK_BOOK_MODES)[number];

/**
 * „Umsatz buchen“: als Zahlung auf Beiträge (Zahler), als Einnahme/Ausgabe (Kategorie, optional Abteilung oder
 * Veranstaltung, Beschreibung), als bezahlte Rechnung (Rechnung und Kategorie) oder mit einer schon vorhandenen Buchung
 * verknüpfen. Betrag, Tag und Konto kommen immer aus dem Umsatz.
 */
export const bankBookSchema = z
  .object({
    id,
    mode: z.enum(BANK_BOOK_MODES),
    payerMemberId: optionalId,
    useCredit: z.boolean().optional(),
    categoryId: optionalId,
    /** Abteilung oder Veranstaltung („a:<id>“ bzw. „v:<id>“). */
    target: z.string().trim().max(80).optional(),
    description: z.string().trim().max(200).optional(),
    invoiceId: optionalId,
    entryId: optionalId,
    /** Lastschrift-Einzug, dessen Gutschrift das ist (Etappe 12). */
    batchId: optionalId,
    /** Rücklastschrift: die zurückgegebene Lastschrift und ob die Gebühr dem Zahler berechnet wird (Etappe 13). */
    itemId: optionalId,
    passOnFee: z.boolean().optional(),
  })
  .superRefine((data, ctx) => {
    const need = (field: keyof typeof data, message: string) => {
      if (!data[field]) ctx.addIssue({ code: "custom", path: [field], message });
    };
    if (data.mode === "fees") need("payerMemberId", "Bitte wähle, wer gezahlt hat.");
    if (data.mode === "entry") {
      need("categoryId", "Bitte wähle eine Kategorie.");
      need("description", "Bitte gib eine Beschreibung ein.");
    }
    if (data.mode === "invoice") {
      need("invoiceId", "Bitte wähle die Rechnung.");
      need("categoryId", "Bitte wähle eine Kategorie.");
    }
    if (data.mode === "link") need("entryId", "Bitte wähle die Buchung.");
    if (data.mode === "debit") need("batchId", "Bitte wähle den Lastschrift-Einzug.");
    if (data.mode === "return") need("itemId", "Bitte wähle die Lastschrift.");
  });
export type BankBookInput = z.input<typeof bankBookSchema>;

/** „Ignorieren“ (z. B. schon von Hand gebucht, private Fehlbuchung der Bank) – mit Grund. */
export const bankIgnoreSchema = z.object({
  id,
  reason: z
    .string()
    .trim()
    .min(2, "Bitte gib kurz den Grund an.")
    .max(300, "Bitte höchstens 300 Zeichen."),
});

/** Wieder „zu prüfen“: ignoriert zurücknehmen bzw. die Verknüpfung mit einer Buchung lösen. */
export const bankReopenSchema = z.object({ id });

/** Eingelesenen Kontoauszug zurücknehmen (nur, solange nichts davon gebucht ist). */
export const bankUndoImportSchema = z.object({ importId: id });
