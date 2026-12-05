import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { BackLink } from "@/components/shared/back-link";
import { NoAccess } from "@/components/shared/no-access";
import { PageStack } from "@/components/shared/page-section";
import { formatCalendarDate, formatDate, formatEuroFromCents } from "@/lib/dates";
import { canFinance } from "@/modules/finance/access";
import { FinanceHeader } from "@/modules/finance/components/finance-header";
import { financeTabCounts } from "@/modules/finance/overview";
import { chargeStatusText } from "@/modules/fees/components/charges-table";
import {
  ApplyCreditButton,
  PaymentButton,
  ReleaseAllocationButton,
} from "@/modules/fees/components/payment-dialogs";
import { VoidChargeDialog } from "@/modules/fees/components/run-actions";
import { PAYMENT_METHOD_LABEL } from "@/modules/fees/schemas";
import { getCharge } from "@/modules/fees/run";
import { listChargePayments, payerBalance } from "@/modules/fees/payments";
import { WriteOffDialog } from "@/modules/fees/components/reminder-controls";
import { REMINDER_LEVEL_LABEL } from "@/modules/fees/reminder-text";
import { listChargeReminders } from "@/modules/fees/reminders";
import { MemberLink } from "@/modules/finance/components/member-link";
import { scopeOf } from "@/server/permissions/policy";
import { requirePageContext } from "@/server/tenancy/context";

export const metadata: Metadata = { title: "Beitrag" };

/** Ein Beitrag: wer, für welchen Zeitraum, wie gerechnet (Zeilen), Stand der Zahlung; streichen, solange offen. */
export default async function ChargePage({ params }: { params: Promise<{ chargeId: string }> }) {
  const { chargeId } = await params;
  const ctx = await requirePageContext();
  if (!canFinance(ctx, "finance:read")) return <NoAccess what="die Finanzen" />;
  // Links zur Mitgliederseite nur für den, der sie öffnen darf (der Kassenprüfer sieht die Namen ohne Link).
  const memberLinks = scopeOf(ctx, "members:read") === "CLUB";
  const canManage = canFinance(ctx, "finance:manage");
  const [charge, counts, payments, reminders] = await Promise.all([
    getCharge(ctx, chargeId),
    financeTabCounts(ctx),
    listChargePayments(ctx, chargeId),
    listChargeReminders(ctx, chargeId),
  ]);
  if (!charge) notFound();
  const balance = await payerBalance(ctx, charge.payerMemberId);
  // Guthaben lässt sich verrechnen, solange dieser (oder ein anderer) Beitrag des Zahlers offen ist.
  const creditUsable = Math.min(balance.creditCents, balance.openCents);
  const facts: [string, React.ReactNode][] = [
    [
      charge.familyId ? "Familie" : "Mitglied",
      charge.familyId ? (
        <Link
          href={`/finanzen/beitraege/familien#familie-${charge.familyId}`}
          className="underline-offset-4 hover:underline"
        >
          {charge.debtorName}
        </Link>
      ) : (
        <MemberLink
          memberId={charge.memberId}
          linked={memberLinks}
          className="underline-offset-4 hover:underline"
        >
          {charge.debtorName}
        </MemberLink>
      ),
    ],
    [
      "Zahler",
      <MemberLink
        key="payer"
        memberId={charge.payerMemberId}
        linked={memberLinks}
        className="underline-offset-4 hover:underline"
      >
        {charge.payerName}
      </MemberLink>,
    ],
    [
      "Zeitraum",
      charge.periodStart && charge.periodEnd
        ? `${charge.periodLabel ?? ""} (${formatCalendarDate(charge.periodStart)} bis ${formatCalendarDate(charge.periodEnd)})`
        : "–",
    ],
    ["Fällig am", formatCalendarDate(charge.dueDate)],
    ["Zahlweg", PAYMENT_METHOD_LABEL[charge.paymentMethod]],
    ["Status", chargeStatusText(charge)],
    ["Bezahlt", formatEuroFromCents(charge.paidCents)],
    ["Offen", charge.status === "OPEN" ? formatEuroFromCents(charge.openCents) : "–"],
  ];

  return (
    <PageStack>
      <BackLink href="/finanzen/beitraege/offen">Offene Beiträge</BackLink>
      <FinanceHeader description={`Beitrag ${charge.number}`} counts={counts} />
      <div className="grid max-w-4xl gap-6">
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
            <div className="grid min-w-0 gap-1 break-words">
              <CardTitle role="heading" aria-level={2}>
                {charge.title}
              </CardTitle>
              <p className="text-sm text-muted-foreground tabular-nums">{charge.number}</p>
            </div>
            <p className="shrink-0 text-2xl font-bold whitespace-nowrap tabular-nums">
              {formatEuroFromCents(charge.amountCents)}
            </p>
          </CardHeader>
          <CardContent className="grid gap-4 text-sm">
            <p className="text-muted-foreground">{charge.explanation}</p>
            <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
              {facts.map(([label, value]) => (
                <div key={label} className="flex justify-between gap-3 sm:block">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="text-right sm:text-left">{value}</dd>
                </div>
              ))}
            </dl>
            {reminders.length > 0 && (
              <ul className="grid gap-0.5" aria-label="Erinnerungen">
                {reminders.map((reminder) => (
                  <li key={reminder.id}>
                    {REMINDER_LEVEL_LABEL[reminder.level]} am {formatDate(reminder.sentAt)} (
                    {reminder.channel === "EMAIL" ? "E-Mail" : "Brief"}, Frist{" "}
                    {formatCalendarDate(reminder.deadline)})
                  </li>
                ))}
              </ul>
            )}
            {charge.status === "VOID" && (
              <p>
                Gestrichen am {formatCalendarDate(charge.voidedAt!)}: {charge.voidReason}
              </p>
            )}
            {charge.status === "WRITTEN_OFF" && charge.writtenOffAt && (
              <p>
                Ausgebucht am {formatDate(charge.writtenOffAt)} (
                {formatEuroFromCents(charge.writtenOffCents)} nicht mehr zu bekommen):{" "}
                {charge.writtenOffReason}
              </p>
            )}
            {charge.feeRun && (
              <p>
                Aus dem{" "}
                <Link
                  href={`/finanzen/beitraege/laeufe/${charge.feeRun.id}`}
                  className="font-medium text-primary underline-offset-4 hover:underline"
                >
                  Beitragslauf {charge.feeRun.label}
                </Link>
                , erstellt am {formatCalendarDate(charge.createdAt)}.
              </p>
            )}
            {canManage && charge.status === "OPEN" && (
              <div className="flex flex-wrap gap-2">
                <PaymentButton target={{ chargeId: charge.id }} />
                <WriteOffDialog
                  id={charge.id}
                  number={charge.number}
                  openText={formatEuroFromCents(charge.openCents)}
                />
                {charge.paidCents === 0 && (
                  <VoidChargeDialog id={charge.id} number={charge.number} />
                )}
              </div>
            )}
            {canManage && charge.status === "OPEN" && creditUsable > 0 && (
              <div className="grid gap-2 rounded-xl border bg-muted/40 p-3 sm:flex sm:items-center sm:justify-between">
                <p>
                  {charge.payerName} hat {formatEuroFromCents(balance.creditCents)} Guthaben aus
                  früheren Zahlungen.
                </p>
                <ApplyCreditButton
                  payerMemberId={charge.payerMemberId}
                  centsText={formatEuroFromCents(creditUsable)}
                  who={charge.payerName}
                />
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle role="heading" aria-level={2}>
              Zahlungen
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm">
            {payments.length === 0 ? (
              <p className="text-muted-foreground">
                {charge.status === "OPEN"
                  ? "Noch keine Zahlung. Kam das Geld an, erfasse es mit „Zahlung erfassen“ – es kommt dann auch ins Kassenbuch."
                  : "Keine Zahlung."}
              </p>
            ) : (
              <ul className="grid gap-3" aria-label={`Zahlungen zu Beitrag ${charge.number}`}>
                {payments.map((payment) => (
                  <li
                    key={payment.id}
                    className="flex items-start justify-between gap-3 border-b pb-3 last:border-b-0 last:pb-0"
                  >
                    <span className="min-w-0">
                      <span
                        className={
                          payment.releasedAt
                            ? "block text-muted-foreground line-through"
                            : "block font-medium"
                        }
                      >
                        {formatEuroFromCents(payment.amountCents)}{" "}
                        {payment.fromCredit ? "aus Guthaben" : "eingegangen"} am{" "}
                        {payment.fromCredit
                          ? formatDate(payment.createdAt)
                          : formatCalendarDate(payment.receivedOn)}
                      </span>
                      <span className="block text-muted-foreground">
                        {payment.fromCredit
                          ? `Zahlung vom ${formatCalendarDate(payment.receivedOn)}, `
                          : ""}
                        <Link
                          href={`/finanzen/kassenbuch?q=${encodeURIComponent(payment.entry.label)}`}
                          className="underline-offset-4 hover:underline"
                        >
                          Buchung {payment.entry.label}
                        </Link>{" "}
                        · {payment.entry.accountName}
                      </span>
                      {payment.releasedAt && (
                        <span className="block text-muted-foreground">
                          Gelöst am {formatDate(payment.releasedAt)}: {payment.releaseReason}
                        </span>
                      )}
                    </span>
                    {canManage && !payment.releasedAt && charge.status !== "WRITTEN_OFF" && (
                      <ReleaseAllocationButton
                        id={payment.id}
                        amountText={formatEuroFromCents(payment.amountCents)}
                        chargeNumber={charge.number}
                        payerName={charge.payerName}
                      />
                    )}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle role="heading" aria-level={2}>
              So wird gerechnet
            </CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <caption className="sr-only">Zeilen des Beitrags {charge.number}</caption>
              <TableHeader>
                <TableRow>
                  <TableHead>Zeile</TableHead>
                  <TableHead className="hidden sm:table-cell">Kategorie</TableHead>
                  <TableHead className="text-right">Betrag</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {charge.lines.map((line) => (
                  <TableRow key={line.id}>
                    <TableCell className="whitespace-normal">
                      {line.text}
                      <span className="block text-sm text-muted-foreground sm:hidden">
                        {line.category}
                      </span>
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">{line.category}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatEuroFromCents(line.amountCents)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    </PageStack>
  );
}
