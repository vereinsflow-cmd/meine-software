import { conflict } from "@/server/errors";
import { lockUntilCommit, type TenantDb, type TenantTx } from "@/server/db/tenant";

/**
 * Verbindung von Kassenbuch und Beiträgen (ohne das Kassenbuch zu importieren – `ledger.ts` ruft hierher).
 */

/**
 * Sperre „Beiträge“ je Verein: Beitragslauf, Streichen, Zahlungen, Guthaben und das Storno einer Einnahme nehmen sie als
 * Erstes (vor dem Nummernkreis des Kassenbuchs) – so warten sie aufeinander, statt sich zu verklemmen.
 */
export const CHARGES_LOCK = "finance:fee-run";

export async function lockCharges(tx: TenantTx, clubId: string): Promise<void> {
  await lockUntilCommit(tx, clubId, CHARGES_LOCK);
}

/**
 * Vor dem Storno einer Buchung: Eine Einnahme kann eine Zahlung auf Beiträge sein – dann löst die Datenbank beim Storno ihre
 * Zuordnungen (die Beiträge sind wieder offen). Dafür erst die Sperre „Beiträge“, damit nicht gleichzeitig dieselbe
 * Einnahme Beiträgen zugeordnet wird.
 */
export async function beforeReversal(
  tx: TenantTx,
  clubId: string,
  entry: { kind: string; amountCents: number },
): Promise<void> {
  if (entry.kind === "STANDARD" && entry.amountCents > 0) await lockCharges(tx, clubId);
}

/**
 * „Korrigieren“ (Storno + neue Buchung) gibt es für Zahlungen auf Beiträge nicht: Die neue Buchung wüsste nichts von den
 * Beiträgen. Stattdessen stornieren und die Zahlung neu erfassen.
 */
export async function assertCorrectable(tx: TenantTx, entryId: string): Promise<void> {
  const payment = await tx.feePayment.findFirst({
    where: { entryId, reversedAt: null },
    select: { id: true },
  });
  if (payment)
    throw conflict(
      "Diese Einnahme ist eine Zahlung auf Beiträge. Storniere sie und erfasse die Zahlung neu – dann stimmen auch die Beiträge.",
    );
}

/** Kategorien, in denen Beiträge gebucht werden: „Mitgliedsbeiträge“, „Aufnahmegebühren“ und die der Beitragsarten. */
export async function feeCategoryIds(db: TenantDb | TenantTx): Promise<Set<string>> {
  const [system, types] = await Promise.all([
    db.financeCategory.findMany({
      where: { systemKey: { in: ["FEES", "ADMISSION"] } },
      select: { id: true },
    }),
    db.feeType.findMany({ where: { categoryId: { not: null } }, select: { categoryId: true } }),
  ]);
  return new Set([
    ...system.map((c) => c.id),
    ...types.map((t) => t.categoryId).filter((id): id is string => id !== null),
  ]);
}

/** Wie viel einer Buchung Beitragsgeld ist: ihre Zeilen in Beitrags-Kategorien. */
export function feeShareOf(
  lines: { categoryId: string; amountCents: number }[],
  feeCategories: Set<string>,
): number {
  return lines
    .filter((line) => feeCategories.has(line.categoryId) && line.amountCents > 0)
    .reduce((sum, line) => sum + line.amountCents, 0);
}
