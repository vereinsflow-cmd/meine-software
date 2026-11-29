import type { TenantDb, TenantTx } from "@/server/db/tenant";

/** Guthaben der Zahler (Etappe 8) – eigene Datei, damit auch `service.ts` es nutzen kann (ohne Kreis über `payments.ts`). */

type Db = TenantDb | TenantTx;

/**
 * Guthaben je Zahler: Summe seiner geltenden Zahlungen minus alles, was seinen Beiträgen zugeordnet ist (Zuordnungen gibt
 * es nur zwischen Zahlung und Beitrag desselben Zahlers, und `paidCents` ist genau die Summe der geltenden).
 */
export async function creditByPayer(
  db: Db,
  payerMemberIds?: string[],
): Promise<Map<string, number>> {
  const filter = payerMemberIds ? { payerMemberId: { in: payerMemberIds } } : {};
  const [received, paid] = await Promise.all([
    db.feePayment.groupBy({
      by: ["payerMemberId"],
      where: { reversedAt: null, ...filter },
      _sum: { amountCents: true },
    }),
    db.charge.groupBy({ by: ["payerMemberId"], where: filter, _sum: { paidCents: true } }),
  ]);
  const paidBy = new Map(paid.map((row) => [row.payerMemberId, row._sum.paidCents ?? 0]));
  const credit = new Map<string, number>();
  for (const row of received) {
    const cents = (row._sum.amountCents ?? 0) - (paidBy.get(row.payerMemberId) ?? 0);
    if (cents > 0) credit.set(row.payerMemberId, cents);
  }
  return credit;
}
