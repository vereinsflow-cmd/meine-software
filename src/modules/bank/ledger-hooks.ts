import type { TenantTx } from "@/server/db/tenant";
import type { TenantContext } from "@/server/tenancy/context-core";

/**
 * Verbindung von Kassenbuch und Kontoauszug (ohne das Kassenbuch zu importieren – `ledger.ts` ruft hierher).
 */

/** Der Umsatz vom Kontoauszug, zu dem eine Buchung gehört (vor ihrem Storno abzufragen – das Storno löst ihn). */
export async function bankTransactionOf(tx: TenantTx, entryId: string): Promise<string | null> {
  const row = await tx.bankTransaction.findFirst({ where: { entryId }, select: { id: true } });
  return row?.id ?? null;
}

/**
 * „Korrigieren“: Der Umsatz, den das Storno wieder geöffnet hat, gehört zur korrigierten Buchung – wenn Konto und Betrag
 * gleich geblieben sind. Sonst bleibt er „zu prüfen“ (der Kontoauszug zeigt dann etwas anderes als die neue Buchung).
 */
export async function relinkBankTransaction(
  tx: TenantTx,
  ctx: TenantContext,
  bankTransactionId: string,
  newEntryId: string,
): Promise<void> {
  const [transaction, entry] = await Promise.all([
    tx.bankTransaction.findFirst({
      where: { id: bankTransactionId, status: "OPEN" },
      select: { accountId: true, amountCents: true },
    }),
    tx.ledgerEntry.findFirst({
      where: { id: newEntryId },
      select: { accountId: true, amountCents: true },
    }),
  ]);
  if (
    !transaction ||
    !entry ||
    transaction.accountId !== entry.accountId ||
    transaction.amountCents !== entry.amountCents
  )
    return;
  await tx.bankTransaction.update({
    where: { id: bankTransactionId },
    data: { status: "BOOKED", entryId: newEntryId, decidedAt: new Date(), decidedById: ctx.userId },
  });
}
