import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ArchiveIcon, CalculatorIcon, LockIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CARD_TITLE, Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { AREA_ICON } from "@/components/shared/area-icons";
import { CompactEmpty } from "@/components/shared/compact-empty";
import { EmptyState } from "@/components/shared/empty-state";
import { NoAccess } from "@/components/shared/no-access";
import { PageSection, PageStack } from "@/components/shared/page-section";
import { TableCard } from "@/components/shared/table-card";
import { formatCalendarDate, formatDate, formatEuroFromCents } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { canFinance } from "@/modules/finance/access";
import { listCashCounts } from "@/modules/finance/cash-count";
import {
  closePreview,
  listPeriodCloses,
  verifyPeriodCloses,
  type CloseCheck,
} from "@/modules/finance/closing";
import {
  CLOSE_FOCUS_ID,
  ClosePeriodButton,
} from "@/modules/finance/components/close-period-button";
import { FinanceHeader } from "@/modules/finance/components/finance-header";
import {
  HoldRetentionButton,
  ResumeRetentionButton,
} from "@/modules/finance/components/retention-hold";
import { formatSignedEuro } from "@/modules/finance/ledger-format";
import { financeTabCounts } from "@/modules/finance/overview";
import { getRetentionOverview, type RetentionOverview } from "@/modules/finance/retention";
import type { RetentionStatus } from "@/modules/finance/retention-rules";
import { requirePageContext, type TenantContext } from "@/server/tenancy/context";

export const metadata: Metadata = { title: "Monatsabschluss" };

/**
 * Monatsabschluss: der nächste offene Monat mit Checkliste (Belege, Kassensturz, bezahlte Rechnungen) und seinen Zahlen,
 * darunter die bisherigen Abschlüsse mit Prüfsumme, die letzten Kassenstürze und die Aufbewahrung (Etappe 22: bis wann jedes
 * Jahr bleibt, was schon bereinigt ist, Anhalten). Abschließen und Anhalten darf, wer die Finanzen bearbeitet; ansehen alle
 * mit Finanzrecht (z. B. Kassenprüfer).
 */
export default async function ClosingPage() {
  const ctx = await requirePageContext();
  if (!canFinance(ctx, "finance:read")) return <NoAccess what="die Finanzen" />;
  const canManage = canFinance(ctx, "finance:manage");
  const [preview, closes, cashCounts, counts, retention] = await Promise.all([
    closePreview(ctx),
    listPeriodCloses(ctx),
    listCashCounts(ctx, 5),
    financeTabCounts(ctx),
    getRetentionOverview(ctx),
  ]);

  if (!preview) {
    return (
      <PageStack>
        <FinanceHeader description="Monat für Monat festschreiben" counts={counts} />
        <EmptyState
          icon={<AREA_ICON.finanzen />}
          title="Erst das Kassenbuch einrichten"
          description="Danach schließt du hier die Monate ab."
          action={
            <Button asChild>
              <Link href="/finanzen/kassenbuch">Zum Kassenbuch</Link>
            </Button>
          }
        />
      </PageStack>
    );
  }

  const warnings = preview.checks.filter((check) => check.tone === "warning").length;
  const lastClose = closes[0];

  return (
    <PageStack>
      <FinanceHeader
        description={
          lastClose
            ? `Abgeschlossen bis ${formatCalendarDate(lastClose.closedThrough)}`
            : "Noch kein Monat abgeschlossen"
        }
        counts={counts}
      />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.85fr)_minmax(0,1fr)]">
        <Card>
          <CardContent className="grid gap-4">
            <div>
              <h2 className={CARD_TITLE}>{preview.label}</h2>
              <p className="text-sm text-muted-foreground">
                {preview.ended
                  ? "Als Nächstes abzuschließen. Danach ist der Monat festgeschrieben – Korrekturen landen im Folgemonat."
                  : `Läuft noch – abschließen geht ab dem ${formatCalendarDate(
                      new Date(preview.through.getTime() + 86_400_000),
                    )}.`}
              </p>
            </div>
            <ul className="grid">
              {preview.checks.map((check) => (
                <CheckRow key={check.key} check={check} withLink={preview.canManage} />
              ))}
            </ul>
            {canManage && preview.ended && (
              <div className="justify-self-start">
                <ClosePeriodButton
                  month={preview.month}
                  label={preview.label}
                  through={preview.through}
                  warnings={warnings}
                  firstClose={preview.firstClose}
                />
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="grid gap-3">
            <h2 className={CARD_TITLE}>Zahlen im {preview.label}</h2>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
              <dt className="text-muted-foreground">Einnahmen</dt>
              <dd className="text-right font-semibold tabular-nums">
                {formatEuroFromCents(preview.incomeCents)}
              </dd>
              <dt className="text-muted-foreground">Ausgaben</dt>
              <dd className="text-right font-semibold tabular-nums">
                {formatEuroFromCents(preview.expenseCents)}
              </dd>
              <dt className="text-muted-foreground">Buchungen</dt>
              <dd className="text-right font-semibold tabular-nums">{preview.entryCount}</dd>
            </dl>
            <h3 className="mt-2 text-sm font-semibold">
              Kontostände am {formatCalendarDate(preview.through)}
            </h3>
            <ul className="grid gap-1 text-sm">
              {preview.balances.map((balance) => (
                <li key={balance.accountId} className="flex justify-between gap-4">
                  <span className="min-w-0 break-words">{balance.name}</span>
                  <span
                    className={cn(
                      "shrink-0 font-semibold whitespace-nowrap tabular-nums",
                      balance.balanceCents < 0 && "text-red-700 dark:text-red-400",
                    )}
                  >
                    {formatEuroFromCents(balance.balanceCents)}
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>

      {/* focusTarget: Nach dem Abschluss landet der Fokus auf der Überschrift. */}
      <PageSection id={CLOSE_FOCUS_ID} focusTarget title="Bisherige Abschlüsse">
        {closes.length === 0 ? (
          <CompactEmpty card icon={<LockIcon />} accent="slate" title="Noch keine Abschlüsse">
            Jeder abgeschlossene Monat steht hier mit seiner Prüfsumme.
          </CompactEmpty>
        ) : (
          <>
            {/* Nachrechnen liest alle Buchungen – die Seite wartet nicht darauf. */}
            <Suspense
              fallback={
                <p className="text-sm text-muted-foreground">Prüfsummen werden nachgerechnet …</p>
              }
            >
              <VerificationNote ctx={ctx} />
            </Suspense>
            <TableCard>
              <Table>
                <caption className="sr-only">Bisherige Monatsabschlüsse, neueste zuerst</caption>
                <TableHeader>
                  <TableRow>
                    <TableHead>Monat</TableHead>
                    <TableHead className="hidden md:table-cell">Abgeschlossen</TableHead>
                    <TableHead className="text-right">Buchungen</TableHead>
                    <TableHead className="hidden text-right sm:table-cell">Bestand</TableHead>
                    <TableHead className="hidden lg:table-cell">Prüfsumme</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {closes.map((close) => (
                    <TableRow key={close.id}>
                      <TableCell className="align-top whitespace-normal">
                        <span className="block font-medium">
                          {close.label}
                          {close.kind === "YEAR" && " · Jahresabschluss"}
                        </span>
                        <span className="block text-sm text-muted-foreground md:hidden">
                          {formatDate(close.closedAt)}
                          {close.closedBy && ` · ${close.closedBy}`}
                        </span>
                        {close.note && (
                          <span className="block text-sm text-muted-foreground">{close.note}</span>
                        )}
                      </TableCell>
                      <TableCell className="hidden align-top text-sm md:table-cell">
                        {formatDate(close.closedAt)}
                        {close.closedBy && (
                          <span className="block text-muted-foreground">{close.closedBy}</span>
                        )}
                      </TableCell>
                      <TableCell className="text-right align-top tabular-nums">
                        {close.entryCount}
                        {close.lastNumber && (
                          <span className="block text-sm text-muted-foreground">
                            höchste Nr. {close.lastNumber}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="hidden text-right align-top font-semibold tabular-nums sm:table-cell">
                        {formatEuroFromCents(close.totalCents)}
                      </TableCell>
                      <TableCell className="hidden align-top font-mono text-xs text-muted-foreground lg:table-cell">
                        <span title={close.contentHash}>{close.contentHash.slice(0, 16)} …</span>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableCard>
          </>
        )}
      </PageSection>

      <PageSection id="kassenstuerze-titel" title="Letzte Kassenstürze">
        {cashCounts.length === 0 ? (
          <div className="max-w-3xl">
            <CompactEmpty
              card
              icon={<CalculatorIcon />}
              accent="slate"
              title="Noch kein Kassensturz"
            >
              {canManage
                ? "Im Kassenbuch unter „Weitere Aktionen“ → „Kassensturz“."
                : "Gezählte Kassenstände stehen hier, sobald jemand die Kasse zählt."}
            </CompactEmpty>
          </div>
        ) : (
          <ul className="grid max-w-3xl">
            {cashCounts.map((count) => (
              <li
                key={count.id}
                className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-t py-2.5 text-sm first:border-t-0"
              >
                <span>
                  {formatCalendarDate(count.countedOn)} · {count.accountName}:{" "}
                  <span className="font-semibold tabular-nums">
                    {formatEuroFromCents(count.countedCents)}
                  </span>
                </span>
                <span
                  className={cn(
                    count.differenceCents === 0
                      ? "text-muted-foreground"
                      : "text-amber-700 dark:text-amber-400",
                  )}
                >
                  {count.differenceCents === 0
                    ? "stimmt"
                    : `Differenz ${formatSignedEuro(count.differenceCents)} (Nr. ${count.entryLabel})`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </PageSection>

      {retention && <RetentionSection retention={retention} canManage={canManage} />}
    </PageStack>
  );
}

const RETENTION_STATUS: Record<Exclude<RetentionStatus, "purged">, string> = {
  running: "Frist läuft",
  due: "Frist abgelaufen – wird bereinigt",
  held: "Angehalten",
};

/**
 * Aufbewahrung (Etappe 22): je Jahr des Kassenbuchs, bis wann es bleibt und ob es schon bereinigt ist; das Anhalten mit Grund;
 * die letzten Bereinigungen mit ihren Anzahlen. Schlicht wie die Kassenstürze – eine Tabelle, kein Diagramm.
 */
function RetentionSection({
  retention,
  canManage,
}: {
  retention: RetentionOverview;
  canManage: boolean;
}) {
  const { hold } = retention;
  return (
    <PageSection id="aufbewahrung-titel" title="Aufbewahrung">
      <div className="grid max-w-3xl gap-4">
        <p className="text-sm text-muted-foreground">
          Bücher, Abschlüsse, Beiträge und Spenden bleiben 10 Jahre ab Ende des Jahres, in dem sie
          zuletzt geändert wurden – die Belege mit ihrem Jahr. Danach bereinigt VereinsFlow sie von
          selbst: Namen, Texte, Kontodaten und Belege werden entfernt, Spenden und Kontoauszüge
          gelöscht. Beträge bleiben, damit Kontostände und Kassenberichte weiter stimmen.
        </p>
        {hold ? (
          <div className="grid gap-2 border-l-2 border-amber-500 py-1 pl-3">
            <p className="font-medium">Bereinigen angehalten seit {formatDate(hold.since)}</p>
            <p className="text-sm break-words text-muted-foreground">
              {hold.reason}
              {hold.by && ` – ${hold.by}`}
            </p>
            {canManage && (
              <div>
                <ResumeRetentionButton />
              </div>
            )}
          </div>
        ) : (
          canManage && (
            <div>
              <HoldRetentionButton />
            </div>
          )
        )}
        {retention.years.length === 0 ? (
          <CompactEmpty card icon={<ArchiveIcon />} accent="slate" title="Noch keine Buchungen">
            Sobald gebucht wird, steht hier je Jahr, bis wann es aufbewahrt wird.
          </CompactEmpty>
        ) : (
          <TableCard>
            <Table>
              <caption className="sr-only">
                Aufbewahrung je Jahr des Kassenbuchs, neuestes zuerst
              </caption>
              <TableHeader>
                <TableRow>
                  <TableHead>Jahr</TableHead>
                  <TableHead>Aufbewahren bis</TableHead>
                  <TableHead>Stand</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {retention.years.map((row) => (
                  <TableRow key={row.year}>
                    <TableCell className="font-medium tabular-nums">{row.year}</TableCell>
                    <TableCell className="tabular-nums">
                      {formatCalendarDate(row.retainUntil)}
                    </TableCell>
                    <TableCell
                      className={cn(
                        "whitespace-normal",
                        row.status === "running"
                          ? "text-muted-foreground"
                          : row.status === "held" && "text-amber-700 dark:text-amber-400",
                      )}
                    >
                      {row.purgedAt
                        ? `Bereinigt am ${formatDate(row.purgedAt)}`
                        : RETENTION_STATUS[row.status === "purged" ? "running" : row.status]}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableCard>
        )}
        {retention.purges.length > 0 && (
          <div className="grid gap-1">
            <h3 className="text-sm font-semibold">Zuletzt bereinigt</h3>
            <ul className="grid">
              {retention.purges.map((purge) => (
                <li key={purge.id} className="border-t py-2.5 text-sm break-words first:border-t-0">
                  <span className="font-medium">
                    {formatDate(purge.purgedAt)} · {purge.year}
                    {purge.ledger && " · Kassenbuch"}
                  </span>
                  {purge.summary && (
                    <span className="block text-muted-foreground">{purge.summary}</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </PageSection>
  );
}

async function VerificationNote({ ctx }: { ctx: TenantContext }) {
  const verification = await verifyPeriodCloses(ctx);
  return (
    <p className="text-sm text-muted-foreground">
      {verification.ok
        ? "Prüfsummen nachgerechnet: Alle Abschlüsse stimmen mit den Buchungen überein."
        : "Achtung: Eine Prüfsumme stimmt nicht mehr – bitte den Support informieren."}
    </p>
  );
}

function CheckRow({ check, withLink }: { check: CloseCheck; withLink: boolean }) {
  return (
    <li
      className={cn(
        "grid gap-0.5 border-l-2 py-2 pl-3",
        check.tone === "ok" ? "border-emerald-600/60" : "border-amber-500",
      )}
    >
      <p className="font-medium">
        {check.title}
        <span className="sr-only">{check.tone === "ok" ? " (erledigt)" : " (offen)"}</span>
      </p>
      <p className="text-sm text-muted-foreground">{check.detail}</p>
      {withLink && check.href && (
        <Link
          href={check.href}
          className="justify-self-start text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          {check.linkLabel}
        </Link>
      )}
    </li>
  );
}
