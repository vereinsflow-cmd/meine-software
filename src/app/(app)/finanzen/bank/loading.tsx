import { TableSkeleton } from "@/components/shared/page-skeletons";
import { FilterRowSkeleton, FinanceLoading } from "@/modules/finance/components/finance-skeletons";

/** Ladezustand der Seite „Bank“: Abgleich, Einlesen, Stände, Umsätze. */
export default function BankLoading() {
  return (
    <FinanceLoading label="Kontoauszug wird geladen …">
      <FilterRowSkeleton wide />
      <TableSkeleton rows={8} columns={4} />
    </FinanceLoading>
  );
}
