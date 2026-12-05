import type { Metadata } from "next";
import Link from "next/link";
import { AREA_ICON } from "@/components/shared/area-icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { EmptyState } from "@/components/shared/empty-state";
import { NoAccess } from "@/components/shared/no-access";
import { PageSection, PageStack } from "@/components/shared/page-section";
import { TableCard } from "@/components/shared/table-card";
import { formatCalendarDate, formatEuroFromCents } from "@/lib/dates";
import { param, type RawSearchParams } from "@/lib/search-params";
import { canFinance } from "@/modules/finance/access";
import { FinanceHeader } from "@/modules/finance/components/finance-header";
import { financeTabCounts } from "@/modules/finance/overview";
import { CreateBatchButton } from "@/modules/sepa/components/debit-controls";
import { listDebitBatches, planDebits } from "@/modules/sepa/debits";
import { MemberLink } from "@/modules/finance/components/member-link";
import { scopeOf } from "@/server/permissions/policy";
import { requirePageContext } from "@/server/tenancy/context";

export const metadata: Metadata = { title: "Lastschrift" };

const STATUS_TEXT = {
  CREATED: "erstellt",
  SUBMITTED: "eingereicht",
  CANCELLED: "verworfen",
} as const;

/**
 * Lastschrift (Etappe 12): Plan für einen Einzugstag (offene Beiträge mit Zahlweg Lastschrift, geltendem Mandat und
 * erreichter Vorabankündigung), was nicht geht und warum, „Einzug erstellen“ und die bisherigen Einzüge.
 */
export default async function DirectDebitPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const params = await searchParams;
  const ctx = await requirePageContext();
  if (!canFinance(ctx, "finance:read")) return <NoAccess what="die Finanzen" />;
  // Links zur Mitgliederseite nur für den, der sie öffnen darf (der Kassenprüfer sieht die Namen ohne Link).
  const memberLinks = scopeOf(ctx, "members:read") === "CLUB";
  const canManage = canFinance(ctx, "finance:manage");
  const [plan, batches, counts] = await Promise.all([
    planDebits(ctx, param(params, "am")),
    listDebitBatches(ctx),
    financeTabCounts(ctx),
  ]);
  return (
    <PageStack>
      <FinanceHeader description="Beiträge per SEPA-Lastschrift einziehen" counts={counts} />
      {!plan ? (
        <EmptyState
          icon={<AREA_ICON.finanzen />}
          title="Erst das Kassenbuch einrichten"
          description="Die Gutschrift der Lastschriften kommt ins Kassenbuch."
          action={
            <Button asChild>
              <Link href="/finanzen/kassenbuch">Zum Kassenbuch</Link>
            </Button>
          }
        />
      ) : !plan.ready ? (
        <EmptyState
          icon={<AREA_ICON.finanzen />}
          title="Lastschrift einrichten"
          description="Gläubiger-ID und das Konto, auf das eingezogen wird – einmal unter Einstellungen eintragen. Mandate legst du auf der Seite des Mitglieds an (Karte „Beitrag“)."
          action={
            <Button asChild>
              <Link href="/finanzen/einstellungen#lastschrift">Zu den Einstellungen</Link>
            </Button>
          }
        />
      ) : (
        <>
          <PageSection
            id="neuer-einzug"
            title="Neuer Einzug"
            description={`Frühestens am ${formatCalendarDate(plan.earliestDate)} – so erreicht die Vorabankündigung die Zahler rechtzeitig. Eingezogen wird, was bis zu diesem Tag fällig ist.`}
          >
            <form method="get" className="flex flex-wrap items-end gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="einzug-am">Einzug am</Label>
                <Input
                  id="einzug-am"
                  type="date"
                  name="am"
                  defaultValue={plan.collectionDate}
                  min={plan.earliestDate}
                  className="w-44"
                />
              </div>
              <Button type="submit" variant="outline">
                Anzeigen
              </Button>
            </form>
            {plan.items.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Am {formatCalendarDate(plan.collectionDate)} gibt es nichts einzuziehen.
              </p>
            ) : (
              <div className="grid gap-3">
                <TableCard>
                  <Table>
                    <caption className="sr-only">
                      Lastschriften am {formatCalendarDate(plan.collectionDate)}
                    </caption>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Zahler</TableHead>
                        <TableHead className="hidden sm:table-cell">Beitrag</TableHead>
                        <TableHead className="hidden md:table-cell">Mandat</TableHead>
                        <TableHead className="text-right">Betrag</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {plan.items.map((item) => (
                        <TableRow key={item.chargeId}>
                          <TableCell className="whitespace-normal">
                            <MemberLink
                              memberId={item.payerMemberId}
                              linked={memberLinks}
                              className="font-medium underline-offset-4 hover:underline"
                            >
                              {item.payerName}
                            </MemberLink>
                            <span className="block text-sm text-muted-foreground sm:hidden">
                              {item.number}
                            </span>
                          </TableCell>
                          <TableCell className="hidden whitespace-normal sm:table-cell">
                            <Link
                              href={`/finanzen/beitraege/${item.chargeId}`}
                              className="tabular-nums underline-offset-4 hover:underline"
                            >
                              {item.number}
                            </Link>
                            <span className="block text-sm text-muted-foreground">
                              {item.title}
                            </span>
                          </TableCell>
                          <TableCell className="hidden md:table-cell">
                            {item.mandateReference}
                            <span className="block text-sm text-muted-foreground">
                              {item.sequence === "FRST" ? "Erstlastschrift" : "Folgelastschrift"}
                            </span>
                          </TableCell>
                          <TableCell className="text-right font-medium tabular-nums">
                            {formatEuroFromCents(item.amountCents)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableCard>
                {canManage && (
                  <div>
                    <CreateBatchButton
                      collectionDate={plan.collectionDate}
                      dateText={formatCalendarDate(plan.collectionDate)}
                      inputHash={plan.inputHash}
                      count={plan.items.length}
                      totalText={formatEuroFromCents(plan.totalCents)}
                    />
                  </div>
                )}
              </div>
            )}
            {plan.problems.length > 0 && (
              <div className="grid gap-1.5 text-sm">
                <p className="font-medium">Nicht dabei</p>
                <ul className="grid gap-1">
                  {plan.problems.map((problem) => (
                    <li key={problem.chargeId}>
                      <MemberLink
                        memberId={problem.payerMemberId}
                        linked={memberLinks}
                        className="underline-offset-4 hover:underline"
                      >
                        {problem.payerName}
                      </MemberLink>{" "}
                      <span className="text-muted-foreground">
                        · {problem.number} · {formatEuroFromCents(problem.amountCents)} –
                      </span>{" "}
                      <span className="text-amber-700 dark:text-amber-400">{problem.text}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </PageSection>

          {batches.length > 0 && (
            <PageSection id="einzuege" title="Einzüge">
              <ul className="grid gap-2 text-sm">
                {batches.map((batch) => (
                  <li
                    key={batch.id}
                    className="flex flex-wrap items-baseline justify-between gap-2 border-b pb-2 last:border-b-0"
                  >
                    <span>
                      <Link
                        href={`/finanzen/lastschrift/${batch.id}`}
                        className="font-medium tabular-nums underline-offset-4 hover:underline"
                      >
                        {batch.label}
                      </Link>{" "}
                      <span className="text-muted-foreground">
                        · am {formatCalendarDate(batch.collectionDate)} · {batch.itemCount}{" "}
                        {batch.itemCount === 1 ? "Lastschrift" : "Lastschriften"} ·{" "}
                        {STATUS_TEXT[batch.status]}
                        {batch.collected > 0 && ` · ${batch.collected} eingegangen`}
                        {batch.returned > 0 && ` · ${batch.returned} zurück`}
                      </span>
                    </span>
                    <span className="font-medium tabular-nums">
                      {formatEuroFromCents(batch.totalCents)}
                    </span>
                  </li>
                ))}
              </ul>
            </PageSection>
          )}
        </>
      )}
    </PageStack>
  );
}
