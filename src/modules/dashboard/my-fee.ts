import { formatEuroFromCents } from "@/lib/dates";
import type { MyFees } from "@/modules/fees/my-fees";

/**
 * Karte „Mein Beitrag“ auf dem Dashboard (seit 09.12.2026, Rollen ohne Mitgliederzahlen): der eigene Stand in einer Zeile und
 * einem Satz – dieselben Zahlen und Worte wie oben auf der Seite „Mein Beitrag“ (`getMyFees`), nur knapper. Rein, ohne Server.
 *
 * - `good`: nichts offen – „Alles bezahlt“, darunter der eigene Beitrag im laufenden Zeitraum (oder Familie, beitragsfrei …).
 * - `open`: offen, aber nicht überfällig – Betrag und Anzahl.
 * - `overdue`: mindestens ein Beitrag überfällig – rot, mit Anzahl der überfälligen.
 */
export type MyFeeTone = "good" | "open" | "overdue";

export interface MyFeeSummary {
  tone: MyFeeTone;
  headline: string;
  detail: string;
}

const count = (n: number) => (n === 1 ? "1 Beitrag" : `${n} Beiträge`);

export function myFeeSummary(fees: MyFees): MyFeeSummary {
  if (fees.open.count > 0) {
    const overdue = fees.open.overdue > 0;
    return {
      tone: overdue ? "overdue" : "open",
      headline: `${formatEuroFromCents(fees.open.cents)} offen`,
      detail: overdue
        ? `${count(fees.open.count)}, davon ${fees.open.overdue} überfällig`
        : `${count(fees.open.count)} · Zahlweg: ${fees.paymentMethod}`,
    };
  }
  return { tone: "good", headline: "Alles bezahlt", detail: paidDetail(fees) };
}

/** Was im laufenden Zeitraum anfällt – in der Reihenfolge der Seite „Mein Beitrag“. */
function paidDetail(fees: MyFees): string {
  if (fees.own) {
    const amount = `${formatEuroFromCents(fees.own.amountCents)} für ${fees.period.label}`;
    return fees.own.paidByOther ? `${amount} – bezahlt von ${fees.own.payerName}` : amount;
  }
  const family = fees.families[0];
  if (family)
    return `Familienbeitrag ${formatEuroFromCents(family.amountCents)} für ${fees.period.label}`;
  if (fees.exempt) return `Beitragsfrei: ${fees.exempt}`;
  return "Keine offenen Beiträge";
}
