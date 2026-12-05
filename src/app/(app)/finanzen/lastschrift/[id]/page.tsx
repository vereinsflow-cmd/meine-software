import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DownloadIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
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
import { TableCard } from "@/components/shared/table-card";
import {
  formatCalendarDate,
  formatDate,
  formatEuroFromCents,
  toDateInputValue,
  todayCalendarDate,
} from "@/lib/dates";
import { canFinance } from "@/modules/finance/access";
import { FinanceHeader } from "@/modules/finance/components/finance-header";
import { financeTabCounts } from "@/modules/finance/overview";
import {
  BookCreditDialog,
  CancelBatchDialog,
  PrenotifyButton,
  ReturnDialog,
  SubmitBatchButton,
} from "@/modules/sepa/components/debit-controls";
import { getDebitBatch } from "@/modules/sepa/debits";
import { MemberLink } from "@/modules/finance/components/member-link";
import { scopeOf } from "@/server/permissions/policy";
import { requirePageContext } from "@/server/tenancy/context";

export const metadata: Metadata = { title: "Lastschrift-Einzug" };

const STATUS_TEXT = {
  CREATED: "erstellt",
  SUBMITTED: "bei der Bank eingereicht",
  CANCELLED: "verworfen",
} as const;
const ITEM_TEXT = {
  PENDING: "offen",
  COLLECTED: "eingegangen",
  RETURNED: "zurückgegeben",
  CANCELLED: "verworfen",
} as const;

/** Ein Lastschrift-Einzug: Schritte (Datei, Vorabankündigung, eingereicht, Gutschrift) und die Lastschriften. */
export default async function DebitBatchPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requirePageContext();
  if (!canFinance(ctx, "finance:read")) return <NoAccess what="die Finanzen" />;
  // Links zur Mitgliederseite nur für den, der sie öffnen darf (der Kassenprüfer sieht die Namen ohne Link).
  const memberLinks = scopeOf(ctx, "members:read") === "CLUB";
  const canManage = canFinance(ctx, "finance:manage");
  const [batch, counts] = await Promise.all([getDebitBatch(ctx, id), financeTabCounts(ctx)]);
  if (!batch) notFound();
  const today = todayCalendarDate();
  const creditDate =
    batch.collectionDate.getTime() > today.getTime() ? today : batch.collectionDate;
  return (
    <PageStack>
      <BackLink href="/finanzen/lastschrift">Lastschrift</BackLink>
      <FinanceHeader description={`Lastschrift-Einzug ${batch.label}`} counts={counts} />
      <div className="grid max-w-4xl gap-6">
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
            <div className="grid gap-1">
              <CardTitle role="heading" aria-level={2}>
                Einzug am {formatCalendarDate(batch.collectionDate)}
              </CardTitle>
              <p className="text-sm text-muted-foreground">
                {batch.label} · {STATUS_TEXT[batch.status]} · {batch.itemCount}{" "}
                {batch.itemCount === 1 ? "Lastschrift" : "Lastschriften"}
              </p>
            </div>
            <p className="text-2xl font-bold tabular-nums">
              {formatEuroFromCents(batch.totalCents)}
            </p>
          </CardHeader>
          <CardContent className="grid gap-4 text-sm">
            <p className="text-muted-foreground">
              Gläubiger-ID {batch.creditorId} · {batch.creditorName} · auf{" "}
              {batch.creditorIbanMasked}
            </p>
            {batch.status === "CANCELLED" ? (
              <p>
                Verworfen am {formatDate(batch.cancelledAt!)}: {batch.cancelReason}
              </p>
            ) : (
              <ol className="grid gap-3">
                <li>
                  <p className="font-medium">
                    1. SEPA-Datei herunterladen und im Online-Banking hochladen
                  </p>
                  {canManage && (
                    <Button
                      asChild
                      variant={batch.fileDownloaded ? "outline" : "default"}
                      className="mt-1.5"
                    >
                      <a href={`/api/finanzen/lastschrift/${batch.id}/datei`}>
                        <DownloadIcon /> SEPA-Datei (pain.008)
                      </a>
                    </Button>
                  )}
                </li>
                <li>
                  <p className="font-medium">2. Vorabankündigung</p>
                  <p className="text-muted-foreground">
                    {batch.prenotifiedAt
                      ? `Per E-Mail an ${batch.prenotifiedCount} Zahler am ${formatDate(batch.prenotifiedAt)}.`
                      : "Noch nicht verschickt."}{" "}
                    {batch.items.some((i) => !i.hasEmail) &&
                      `Ohne E-Mail-Adresse: ${batch.items
                        .filter((i) => !i.hasEmail)
                        .map((i) => i.payerName)
                        .join(", ")} – bitte selbst informieren.`}
                  </p>
                  {canManage && (
                    <div className="mt-1.5">
                      <PrenotifyButton id={batch.id} again={batch.prenotifiedAt !== null} />
                    </div>
                  )}
                </li>
                <li>
                  <p className="font-medium">3. Bei der Bank eingereicht</p>
                  {batch.status === "SUBMITTED" ? (
                    <p className="text-muted-foreground">Am {formatDate(batch.submittedAt!)}.</p>
                  ) : (
                    canManage && (
                      <div className="mt-1.5 flex flex-wrap gap-2">
                        <SubmitBatchButton id={batch.id} />
                        <CancelBatchDialog id={batch.id} label={batch.label} />
                      </div>
                    )
                  )}
                </li>
                <li>
                  <p className="font-medium">4. Gutschrift im Kassenbuch</p>
                  {batch.status !== "SUBMITTED" ? (
                    <p className="text-muted-foreground">Nach dem Einreichen.</p>
                  ) : batch.pendingCents === 0 ? (
                    <p className="text-muted-foreground">Gebucht.</p>
                  ) : (
                    <div className="mt-1.5 grid gap-1.5">
                      <p className="text-muted-foreground">
                        Erwartet: {formatEuroFromCents(batch.pendingCents)}. Am einfachsten über{" "}
                        <Link
                          href="/finanzen/bank"
                          className="text-primary underline-offset-4 hover:underline"
                        >
                          Bank
                        </Link>{" "}
                        (Kontoauszug einlesen) – oder hier von Hand.
                      </p>
                      {canManage && (
                        <div>
                          <BookCreditDialog
                            id={batch.id}
                            label={batch.label}
                            totalText={formatEuroFromCents(batch.pendingCents)}
                            defaultDate={toDateInputValue(creditDate)}
                          />
                        </div>
                      )}
                    </div>
                  )}
                </li>
              </ol>
            )}
          </CardContent>
        </Card>

        <TableCard>
          <Table>
            <caption className="sr-only">Lastschriften des Einzugs {batch.label}</caption>
            <TableHeader>
              <TableRow>
                <TableHead>Zahler</TableHead>
                <TableHead className="hidden sm:table-cell">Beitrag</TableHead>
                <TableHead className="hidden md:table-cell">Mandat</TableHead>
                <TableHead className="text-right">Betrag</TableHead>
                <TableHead className="hidden sm:table-cell">Stand</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {batch.items.map((item) => (
                <TableRow key={item.id}>
                  <TableCell className="whitespace-normal">
                    <MemberLink
                      memberId={item.payerMemberId}
                      linked={memberLinks}
                      className="font-medium underline-offset-4 hover:underline"
                    >
                      {item.payerName}
                    </MemberLink>
                    <span className="block text-sm text-muted-foreground sm:hidden">
                      {item.number} · {ITEM_TEXT[item.status]}
                    </span>
                  </TableCell>
                  <TableCell className="hidden sm:table-cell">
                    <Link
                      href={`/finanzen/beitraege/${item.chargeId}`}
                      className="tabular-nums underline-offset-4 hover:underline"
                    >
                      {item.number}
                    </Link>
                  </TableCell>
                  <TableCell className="hidden md:table-cell">
                    {item.mandateReference}
                    <span className="block text-sm text-muted-foreground">
                      {item.sequence === "FRST" ? "Erstlastschrift" : "Folgelastschrift"}
                    </span>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatEuroFromCents(item.amountCents)}
                  </TableCell>
                  <TableCell className="hidden whitespace-normal sm:table-cell">
                    {ITEM_TEXT[item.status]}
                    {item.chargePaid && (
                      <span className="block text-sm text-amber-700 dark:text-amber-400">
                        Beitrag schon anders bezahlt – die Lastschrift wird Guthaben
                      </span>
                    )}
                    {item.returnReason && (
                      <span className="block text-sm text-muted-foreground">
                        {item.returnReason}
                      </span>
                    )}
                    {canManage && item.status === "COLLECTED" && (
                      <ReturnDialog
                        itemId={item.id}
                        number={item.number}
                        payerName={item.payerName}
                        amountCents={item.amountCents}
                        today={toDateInputValue(today)}
                      />
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableCard>
      </div>
    </PageStack>
  );
}
