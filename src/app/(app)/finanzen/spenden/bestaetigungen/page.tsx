import type { Metadata } from "next";
import Link from "next/link";
import { FileCheckIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { BackLink } from "@/components/shared/back-link";
import { EmptyState } from "@/components/shared/empty-state";
import { NoAccess } from "@/components/shared/no-access";
import { PageSection, PageStack } from "@/components/shared/page-section";
import { ToneBadge } from "@/components/shared/status-badge";
import { TableCard } from "@/components/shared/table-card";
import { formatCalendarDate, formatEuroFromCents, todayCalendarDate } from "@/lib/dates";
import { param, type RawSearchParams } from "@/lib/search-params";
import { IssueReceiptButton } from "@/modules/donations/components/receipt-controls";
import { donationYears, YearSwitch } from "@/modules/donations/components/year-switch";
import { getReceiptsPage } from "@/modules/donations/receipts";
import { canFinance } from "@/modules/finance/access";
import { FinanceHeader } from "@/modules/finance/components/finance-header";
import { getLedgerSetup } from "@/modules/finance/ledger";
import { financeTabCounts } from "@/modules/finance/overview";
import { requirePageContext } from "@/server/tenancy/context";

export const metadata: Metadata = { title: "Zuwendungsbestätigungen" };

const BASE = "/finanzen/spenden/bestaetigungen";

/**
 * Zuwendungsbestätigungen eines Spendenjahres (Etappe 16): oben, wer auf eine wartet – je Spender eine Zeile für Geld- und
 * Aufwandsspenden (ab zwei eine Sammelbestätigung) und eine je Sachspende –, darunter, was erstellt ist. Erstellen führt
 * zur Druckansicht. Ansehen mit `finance:read`, erstellen mit `finance:manage`.
 */
export default async function ReceiptsPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const params = await searchParams;
  const ctx = await requirePageContext();
  if (!canFinance(ctx, "finance:read")) return <NoAccess what="die Finanzen" />;
  const today = todayCalendarDate();
  const [setup, counts] = await Promise.all([getLedgerSetup(ctx), financeTabCounts(ctx)]);
  const { years, year } = donationYears(
    setup?.ledgerStartDate ?? null,
    today,
    param(params, "jahr"),
  );
  const page = await getReceiptsPage(ctx, year);
  const currentYear = year === today.getUTCFullYear();
  const yearHref = (target: number) =>
    target === today.getUTCFullYear() ? BASE : `${BASE}?jahr=${target}`;
  const canCreate = page.canManage && page.canIssue && page.blockers.length === 0;

  return (
    <PageStack>
      <BackLink href={currentYear ? "/finanzen/spenden" : `/finanzen/spenden?jahr=${year}`}>
        Spenden {year}
      </BackLink>
      <FinanceHeader
        description={`Zuwendungsbestätigungen für Spenden aus ${year}`}
        counts={counts}
        actions={
          years.length > 1 ? <YearSwitch years={years} current={year} href={yearHref} /> : undefined
        }
      />

      {page.blockers.length > 0 && (
        <Card className="max-w-3xl ring-amber-300 dark:ring-amber-400/40">
          <CardContent className="grid gap-3">
            <h2 className="font-semibold">Noch keine Bestätigungen möglich</h2>
            <ul className="grid gap-1 text-sm">
              {page.blockers.map((blocker) => (
                <li key={blocker}>{blocker}</li>
              ))}
            </ul>
            <Button asChild variant="outline" className="justify-self-start">
              <Link href="/finanzen/einstellungen#finanzamt">
                {page.canManage ? "Finanzamt-Angaben eintragen" : "Finanzamt-Angaben ansehen"}
              </Link>
            </Button>
          </CardContent>
        </Card>
      )}
      {page.tax.state === "EXPIRING" && (
        <p className="max-w-3xl text-sm text-amber-800 dark:text-amber-300">
          Der Bescheid des Finanzamts gilt nur noch bis {formatCalendarDate(page.tax.validUntil)} –
          bis dahin lassen sich Bestätigungen ausstellen.
        </p>
      )}

      <PageSection
        title="Zu erstellen"
        description="Spenden, für die eine Zuwendungsbestätigung nötig ist. Mehrere Geld- und Aufwandsspenden eines Spenders kommen auf eine Sammelbestätigung, jede Sachspende auf eine eigene."
      >
        {page.candidates.length === 0 ? (
          <EmptyState
            icon={<FileCheckIcon />}
            title="Keine Bestätigung offen"
            description={`Für die Spenden aus ${year} ist keine Zuwendungsbestätigung mehr nötig.`}
          />
        ) : (
          <TableCard>
            <Table stack>
              <caption className="sr-only">
                Spenden aus {year}, die auf eine Bestätigung warten
              </caption>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">Spender</TableHead>
                  <TableHead scope="col">Spenden</TableHead>
                  <TableHead scope="col" className="text-right">
                    Betrag
                  </TableHead>
                  {page.canManage && (
                    <TableHead scope="col">
                      <span className="sr-only">Aktion</span>
                    </TableHead>
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {page.candidates.map((candidate) => (
                  <TableRow key={candidate.key}>
                    <TableCell className="align-top whitespace-normal">
                      <p className="font-medium break-words">{candidate.donor.name}</p>
                      <p className="text-xs text-muted-foreground">{candidate.donor.typeLabel}</p>
                    </TableCell>
                    <TableCell label="Spenden" className="align-top whitespace-normal">
                      <ul className="grid gap-0.5 text-sm">
                        {candidate.donations.map((donation) => (
                          <li key={donation.id} className="tabular-nums">
                            {formatCalendarDate(donation.receivedOn)} · {donation.kindLabel} ·{" "}
                            {formatEuroFromCents(donation.amountCents)}
                          </li>
                        ))}
                      </ul>
                    </TableCell>
                    <TableCell
                      label="Betrag"
                      className="text-right align-top font-semibold whitespace-nowrap tabular-nums"
                    >
                      {formatEuroFromCents(candidate.totalCents)}
                    </TableCell>
                    {page.canManage && (
                      <TableCell className="text-right align-top max-md:mt-1">
                        {candidate.blocker ? (
                          <span className="grid justify-items-end gap-1 text-sm max-md:justify-items-start">
                            <span className="text-amber-800 dark:text-amber-300">
                              {candidate.blocker}
                            </span>
                            <Link
                              href={candidate.donor.editHref}
                              className="font-medium text-primary underline-offset-4 hover:underline"
                            >
                              Adresse eintragen
                            </Link>
                          </span>
                        ) : canCreate ? (
                          <IssueReceiptButton
                            donationIds={candidate.donations.map((d) => d.id)}
                            kind={candidate.kind}
                            donorName={candidate.donor.name}
                            amountText={formatEuroFromCents(candidate.totalCents)}
                            count={candidate.donations.length}
                          />
                        ) : null}
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableCard>
        )}
      </PageSection>

      <PageSection
        title="Erstellt"
        description="Jede Bestätigung hat eine feste Nummer; ihr Doppel ist gespeichert. Stornieren geht in der Ansicht der Bestätigung."
      >
        {page.issued.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Für Spenden aus {year} ist noch keine Bestätigung erstellt.
          </p>
        ) : (
          <TableCard>
            <Table stack>
              <caption className="sr-only">Erstellte Zuwendungsbestätigungen für {year}</caption>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">Nummer</TableHead>
                  <TableHead scope="col">Spender</TableHead>
                  <TableHead scope="col">Art</TableHead>
                  <TableHead scope="col">Ausgestellt</TableHead>
                  <TableHead scope="col" className="text-right">
                    Betrag
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {page.issued.map((receipt) => (
                  <TableRow
                    key={receipt.id}
                    className={receipt.voided ? "text-muted-foreground" : undefined}
                  >
                    <TableCell className="align-top">
                      <Link
                        href={`${BASE}/${receipt.id}`}
                        className="font-medium text-primary tabular-nums underline-offset-4 hover:underline"
                      >
                        {receipt.label}
                      </Link>
                      {receipt.voided && (
                        <ToneBadge tone="neutral" className="ml-2">
                          storniert
                        </ToneBadge>
                      )}
                    </TableCell>
                    <TableCell label="Spender" className="align-top break-words whitespace-normal">
                      {receipt.donorName}
                    </TableCell>
                    <TableCell label="Art" className="align-top">
                      {receipt.kindLabel}
                      {receipt.count > 1 && (
                        <span className="text-muted-foreground"> · {receipt.count} Spenden</span>
                      )}
                    </TableCell>
                    <TableCell label="Ausgestellt" className="align-top tabular-nums">
                      {formatCalendarDate(receipt.issuedOn)}
                    </TableCell>
                    <TableCell
                      label="Betrag"
                      className="text-right align-top whitespace-nowrap tabular-nums"
                    >
                      {formatEuroFromCents(receipt.totalCents)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableCard>
        )}
      </PageSection>
      <p className="max-w-3xl text-sm text-muted-foreground">
        Ausgestellt wird nach den amtlichen Mustern; der Bescheid muss am Tag der Ausstellung
        gelten. Unterschreiben darf, wer für den Verein Zahlungen annehmen darf. Im Zweifel den
        Steuerberater fragen.
      </p>
    </PageStack>
  );
}
