import { formatEuroFromCents } from "@/lib/dates";
import { cn } from "@/lib/utils";
import type { CashReport } from "../report";

/** „Nachrichtlich“ im Kassenbericht (Bildschirm und Druck): was nicht im Kassenbuch steht. */
export function MemoList({ report, className }: { report: CashReport; className?: string }) {
  const { memo } = report;
  const count = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);
  return (
    <ul className={cn("grid gap-1.5 text-sm", className)}>
      <li>
        Sachspenden {report.year}: {formatEuroFromCents(memo.inKind.cents)} (
        {count(memo.inKind.count, "Spende", "Spenden")})
      </li>
      <li>
        Aufwandsspenden (Verzicht auf Erstattung) {report.year}:{" "}
        {formatEuroFromCents(memo.waiver.cents)} ({count(memo.waiver.count, "Spende", "Spenden")})
      </li>
      <li>
        Offene Beiträge, Stand heute: {formatEuroFromCents(memo.openCharges.cents)} (
        {count(memo.openCharges.count, "Beitrag", "Beiträge")})
      </li>
      <li>
        Offene Rechnungen, Stand heute: {formatEuroFromCents(memo.openInvoices.cents)} (
        {count(memo.openInvoices.count, "Rechnung", "Rechnungen")}
        {memo.openInvoices.withoutAmount > 0
          ? `, davon ${memo.openInvoices.withoutAmount} ohne Betrag`
          : ""}
        )
      </li>
    </ul>
  );
}
