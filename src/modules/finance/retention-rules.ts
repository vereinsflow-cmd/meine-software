import { z } from "zod";

/**
 * Aufbewahrung der Finanzen (Etappe 22, docs/adr/0022-aufbewahrung.md) – Regeln ohne Server, einzeln getestet.
 *
 * Bücher, Abschlüsse, Beiträge, Spenden und ihre Belege bleiben 10 Jahre ab Ende des Jahres ihrer letzten Änderung (§ 147
 * AO; Belege verlangt das Gesetz 8 Jahre – sie gehen mit dem Jahr, zu dessen Büchern sie gehören). Danach bereinigt die
 * Aufbewahrungsroutine (Hintergrundjob `retention`) von selbst, was so weit ist: Namen, Texte, Kontodaten und Belege
 * verschwinden, Beträge und Daten bleiben (Kontostände, Kassenberichte und die Abschlüsse der Folgejahre stimmen weiter). Ein
 * Jahr im Kassenbuch kommt erst dran, wenn auch seine Abschlüsse und Kassenstürze gehen dürfen – der Dezember-Abschluss vom
 * Januar zählt zum neuen Jahr.
 */

export const FINANCE_RETENTION_YEARS = 10;

/** Steht nach dem Bereinigen anstelle von Namen und Texten (Buchungstext, Zahler, Kontoinhaber, Gründe …). */
export const PURGED_TEXT = "Bereinigt";

/** Was ein Lauf in einem Jahr bereinigt hat (Anzahlen, keine Inhalte) – gespeichert in `FinancePurge.counts`. */
export interface PurgeCounts {
  /** Das Kassenbuch des Jahres ist bereinigt (Buchungstexte, Belege, Abschlüsse, Kassenstürze). */
  ledger: boolean;
  /** Buchungen ohne Text und Gegenüber. */
  entries: number;
  /** Belege an Buchungen (Dateien und Eigenbelege). */
  attachments: number;
  closes: number;
  cashCounts: number;
  donations: number;
  donationReceipts: number;
  donors: number;
  charges: number;
  payments: number;
  debits: number;
  mandates: number;
  feeRuns: number;
  bankTransactions: number;
  /** Dateien (Belege, Nachweise, gebuchte Rechnungen), die dabei endgültig gelöscht wurden. */
  documents: number;
}

export type PurgeCount = Exclude<keyof PurgeCounts, "ledger">;

export const EMPTY_PURGE_COUNTS: PurgeCounts = {
  ledger: false,
  entries: 0,
  attachments: 0,
  closes: 0,
  cashCounts: 0,
  donations: 0,
  donationReceipts: 0,
  donors: 0,
  charges: 0,
  payments: 0,
  debits: 0,
  mandates: 0,
  feeRuns: 0,
  bankTransactions: 0,
  documents: 0,
};

/** Reihenfolge und Wörter (Einzahl, Mehrzahl) für die Zusammenfassung. */
const COUNT_WORDS: readonly [PurgeCount, string, string][] = [
  ["entries", "Buchung", "Buchungen"],
  ["attachments", "Beleg", "Belege"],
  ["closes", "Monatsabschluss", "Monatsabschlüsse"],
  ["cashCounts", "Kassensturz", "Kassenstürze"],
  ["charges", "Beitrag", "Beiträge"],
  ["payments", "Zahlung", "Zahlungen"],
  ["debits", "Lastschrift", "Lastschriften"],
  ["mandates", "Mandat", "Mandate"],
  ["feeRuns", "Beitragslauf", "Beitragsläufe"],
  ["donations", "Spende", "Spenden"],
  ["donationReceipts", "Zuwendungsbestätigung", "Zuwendungsbestätigungen"],
  ["donors", "Spender", "Spender"],
  ["bankTransactions", "Umsatz vom Kontoauszug", "Umsätze vom Kontoauszug"],
  ["documents", "Datei", "Dateien"],
];

export function hasPurged(counts: PurgeCounts): boolean {
  return counts.ledger || COUNT_WORDS.some(([key]) => counts[key] > 0);
}

/** „120 Buchungen, 34 Belege, 12 Monatsabschlüsse“ – nur, was es gab. */
export function purgeSummary(counts: PurgeCounts): string {
  return COUNT_WORDS.filter(([key]) => counts[key] > 0)
    .map(([key, one, many]) => `${counts[key]} ${counts[key] === 1 ? one : many}`)
    .join(", ");
}

/** Liest gespeicherte Anzahlen; Unbekanntes fällt weg, Fehlendes ist 0. */
export function parsePurgeCounts(value: unknown): PurgeCounts {
  const record = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const counts: PurgeCounts = { ...EMPTY_PURGE_COUNTS, ledger: record.ledger === true };
  for (const [key] of COUNT_WORDS) {
    const number = record[key];
    counts[key] = typeof number === "number" && Number.isFinite(number) ? number : 0;
  }
  return counts;
}

export type RetentionStatus = "running" | "due" | "held" | "purged";

export interface RetentionYearRow {
  year: number;
  /** 31.12. des Jahres, bis zu dem das Kassenbuch dieses Jahres aufbewahrt wird (UTC-Mitternacht, Kalendertag). */
  retainUntil: Date;
  status: RetentionStatus;
  purgedAt: Date | null;
}

/**
 * Die Jahre des Kassenbuchs mit ihrer Frist, neueste zuerst. `lastActivity` je Jahr ist das späteste Jahr, in dem für dieses
 * Kassenbuch-Jahr noch etwas geschah (Eintragung, Abschluss, Kassensturz) – ab dessen Ende laufen die 10 Jahre.
 */
export function retentionYears(input: {
  firstYear: number;
  currentYear: number;
  lastActivity: ReadonlyMap<number, number>;
  purgedAt: ReadonlyMap<number, Date>;
  held: boolean;
}): RetentionYearRow[] {
  const rows: RetentionYearRow[] = [];
  for (let year = input.currentYear; year >= input.firstYear; year--) {
    const last = Math.max(year, input.lastActivity.get(year) ?? year);
    const endYear = last + FINANCE_RETENTION_YEARS;
    const purgedAt = input.purgedAt.get(year) ?? null;
    rows.push({
      year,
      retainUntil: new Date(Date.UTC(endYear, 11, 31)),
      status: purgedAt
        ? "purged"
        : endYear < input.currentYear
          ? input.held
            ? "held"
            : "due"
          : "running",
      purgedAt,
    });
  }
  return rows;
}

/** Grund zum Anhalten (Betriebsprüfung, Rechtsstreit …) – 3 bis 300 Zeichen. */
export const retentionHoldSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(3, "Bitte schreib kurz, warum (mindestens 3 Zeichen).")
    .max(300, "Höchstens 300 Zeichen."),
});
export type RetentionHoldInput = z.input<typeof retentionHoldSchema>;
