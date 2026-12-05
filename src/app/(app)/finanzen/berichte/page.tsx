import type { Metadata } from "next";
import Link from "next/link";
import { DownloadIcon, FileBarChartIcon, PrinterIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { EmptyState } from "@/components/shared/empty-state";
import { NoAccess } from "@/components/shared/no-access";
import { PageSection, PageStack } from "@/components/shared/page-section";
import { TableCard } from "@/components/shared/table-card";
import { formatCalendarDate, formatEuroFromCents, todayCalendarDate } from "@/lib/dates";
import { param, type RawSearchParams } from "@/lib/search-params";
import { cn } from "@/lib/utils";
import { donationYears, YearSwitch } from "@/modules/donations/components/year-switch";
import { canFinance } from "@/modules/finance/access";
import { FinanceHeader } from "@/modules/finance/components/finance-header";
import {
  DATEV_SETTINGS_HREF,
  getDatevStatus,
  isDatevYear,
  type DatevStatus,
} from "@/modules/finance/datev";
import { getLedgerSetup } from "@/modules/finance/ledger";
import { formatSignedEuro } from "@/modules/finance/ledger-format";
import { financeTabCounts } from "@/modules/finance/overview";
import { MemoList } from "@/modules/finance/components/report-memo";
import { getCashReport, type CashReport, type CashReportRow } from "@/modules/finance/report";
import { requirePageContext } from "@/server/tenancy/context";

export const metadata: Metadata = { title: "Berichte" };

const BASE = "/finanzen/berichte";

/**
 * Berichte (Etappe 17–18): der Kassenbericht des gewählten Jahres – Konten, Einnahmen und Ausgaben je Kategorie, je
 * steuerlichem Bereich, je Abteilung und Veranstaltung, dazu nachrichtlich, was nicht im Kassenbuch steht. „Kassenbericht
 * drucken“ führt zur schlichten Druckansicht für die Mitgliederversammlung, „Buchungsjournal (CSV)“ lädt alle Buchungen des
 * Jahres herunter (nur mit `finance:export`). Ansehen mit `finance:read` – auch für Kassenprüfer.
 */
export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const params = await searchParams;
  const ctx = await requirePageContext();
  if (!canFinance(ctx, "finance:read")) return <NoAccess what="die Finanzen" />;
  const today = todayCalendarDate();
  const [setup, counts] = await Promise.all([getLedgerSetup(ctx), financeTabCounts(ctx)]);
  if (!setup) {
    return (
      <PageStack>
        <FinanceHeader description="Kassenbericht und Export" counts={counts} />
        <EmptyState
          icon={<FileBarChartIcon />}
          title="Erst das Kassenbuch einrichten"
          description="Der Kassenbericht entsteht aus den Buchungen."
          action={
            <Button asChild>
              <Link href="/finanzen/kassenbuch">Zum Kassenbuch</Link>
            </Button>
          }
        />
      </PageStack>
    );
  }
  const { years, year } = donationYears(setup.ledgerStartDate, today, param(params, "jahr"));
  const report = (await getCashReport(ctx, year))!;
  const canExport = canFinance(ctx, "finance:export");
  // Das Kassenbuch kann vor 2000 beginnen, der DATEV-Export nicht – der Kassenbericht bleibt dann trotzdem erreichbar.
  const datev = canExport && isDatevYear(year) ? await getDatevStatus(ctx, year) : null;
  const datevReady = datev !== null && datev.problems.length === 0 && datev.rowCount > 0;
  const yearHref = (target: number) =>
    target === today.getUTCFullYear() ? BASE : `${BASE}?jahr=${target}`;

  return (
    <PageStack>
      <FinanceHeader
        description={`Kassenbericht ${year} · ${formatCalendarDate(report.from)} bis ${formatCalendarDate(report.to)}`}
        counts={counts}
        actions={
          <div className="flex flex-wrap gap-2">
            <YearSwitch years={years} current={year} href={yearHref} />
            <Button asChild>
              <Link href={`${BASE}/kassenbericht?jahr=${year}`}>
                <PrinterIcon /> Kassenbericht drucken
              </Link>
            </Button>
            {canExport && (
              <Button asChild variant="outline">
                <a href={`/api/finanzen/export?jahr=${year}`} download>
                  <DownloadIcon /> Buchungsjournal (CSV)
                </a>
              </Button>
            )}
            {datevReady && (
              <Button asChild variant="outline">
                <a href={`/api/finanzen/export/datev?jahr=${year}`} download>
                  <DownloadIcon /> DATEV-Export
                </a>
              </Button>
            )}
          </div>
        }
      />
      <StatusNote report={report} />

      <section aria-label="Zahlen des Jahres" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Kpi label="Einnahmen" value={formatEuroFromCents(report.incomeCents)} />
        <Kpi label="Ausgaben" value={formatEuroFromCents(report.expenseCents)} />
        <Kpi
          label={report.resultCents >= 0 ? "Überschuss" : "Fehlbetrag"}
          value={formatEuroFromCents(Math.abs(report.resultCents))}
          tone={report.resultCents >= 0 ? "good" : "bad"}
        />
        <Kpi
          label={`Bestand am ${formatCalendarDate(report.to)}`}
          value={formatEuroFromCents(report.totals.closingCents)}
        />
      </section>

      <PageSection
        title="Konten"
        description="Anfangsbestand plus Einnahmen, minus Ausgaben, plus Umbuchungen ergibt den Endbestand."
      >
        <TableCard>
          <Table stack>
            <caption className="sr-only">Kontenentwicklung {year}</caption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Konto</TableHead>
                <TableHead scope="col" className="text-right">
                  Anfangsbestand
                </TableHead>
                <TableHead scope="col" className="text-right">
                  Einnahmen
                </TableHead>
                <TableHead scope="col" className="text-right">
                  Ausgaben
                </TableHead>
                <TableHead scope="col" className="text-right">
                  Umbuchungen
                </TableHead>
                <TableHead scope="col" className="text-right">
                  Endbestand
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {report.accounts.map((account) => (
                <TableRow key={account.id}>
                  <TableCell className="align-top whitespace-normal">
                    <p className="font-medium break-words">{account.name}</p>
                    <p className="text-xs text-muted-foreground">{account.kindLabel}</p>
                  </TableCell>
                  <Money label="Anfangsbestand" cents={account.openingCents} />
                  <Money label="Einnahmen" cents={account.incomeCents} />
                  <Money label="Ausgaben" cents={account.expenseCents} />
                  <Money label="Umbuchungen" cents={account.transferCents} signed />
                  <Money label="Endbestand" cents={account.closingCents} strong />
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableHead scope="row">Zusammen</TableHead>
                <Money label="Anfangsbestand" cents={report.totals.openingCents} strong />
                <Money label="Einnahmen" cents={report.totals.incomeCents} strong />
                <Money label="Ausgaben" cents={report.totals.expenseCents} strong />
                <Money label="Umbuchungen" cents={report.totals.transferCents} signed strong />
                <Money label="Endbestand" cents={report.totals.closingCents} strong />
              </TableRow>
            </TableFooter>
          </Table>
        </TableCard>
      </PageSection>

      <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
        <CategoryTable
          title="Einnahmen"
          rows={report.income}
          totalCents={report.incomeCents}
          year={year}
        />
        <CategoryTable
          title="Ausgaben"
          rows={report.expense}
          totalCents={report.expenseCents}
          year={year}
        />
      </div>

      <PageSection
        title="Nach Bereichen"
        description="Die vier steuerlichen Bereiche eines gemeinnützigen Vereins – zugeordnet über die Kategorien. Für die Steuererklärung des Vereins."
      >
        <ResultTable
          rows={report.spheres}
          caption={`Ergebnis je Bereich ${year}`}
          first="Bereich"
        />
        <p
          className={cn(
            "mt-2 text-sm",
            report.commercial.exceeded ? "font-medium text-destructive" : "text-muted-foreground",
          )}
        >
          Einnahmen im wirtschaftlichen Geschäftsbetrieb:{" "}
          {formatEuroFromCents(report.commercial.incomeCents)} von{" "}
          {formatEuroFromCents(report.commercial.limitCents)} Freigrenze (§ 64 Abs. 3 AO, mit
          Umsatzsteuer).
          {report.commercial.exceeded &&
            " Überschritten – hier fallen Körperschaft- und Gewerbesteuer an. Bitte den Steuerberater fragen."}
        </p>
      </PageSection>

      {report.departments.length > 0 && (
        <PageSection title="Nach Abteilungen">
          <ResultTable
            rows={report.departments}
            caption={`Ergebnis je Abteilung ${year}`}
            first="Abteilung"
          />
        </PageSection>
      )}
      {report.events.length > 0 && (
        <PageSection title="Nach Veranstaltungen">
          <ResultTable
            rows={report.events.map((e) => ({
              ...e,
              name: `${e.name} (${formatCalendarDate(e.startsAt)})`,
            }))}
            caption={`Ergebnis je Veranstaltung ${year}`}
            first="Veranstaltung"
          />
        </PageSection>
      )}

      <PageSection
        title="Nachrichtlich"
        description="Steht nicht im Kassenbuch und zählt nicht zu Einnahmen und Ausgaben."
      >
        <Card className="max-w-3xl">
          <CardContent>
            <MemoList report={report} />
          </CardContent>
        </Card>
      </PageSection>

      {datev ? (
        <DatevCard
          status={datev}
          year={year}
          ready={datevReady}
          canManage={canFinance(ctx, "finance:manage")}
        />
      ) : (
        canExport && (
          <PageSection title="Für den Steuerberater (DATEV)">
            <p className="text-sm text-muted-foreground">Für {year} gibt es keinen DATEV-Export.</p>
          </PageSection>
        )
      )}
    </PageStack>
  );
}

/**
 * „Für den Steuerberater (DATEV)“ – nur mit `finance:export`: entweder der Hinweis zur Datei oder die Liste dessen, was für
 * den Export noch fehlt (dann gibt es oben auch keinen Knopf).
 */
function DatevCard({
  status,
  year,
  ready,
  canManage,
}: {
  status: DatevStatus;
  year: number;
  ready: boolean;
  canManage: boolean;
}) {
  return (
    <PageSection
      title="Für den Steuerberater (DATEV)"
      description={`Die Buchungen ${year} als DATEV-Buchungsstapel für die Kanzlei.`}
    >
      <Card className="max-w-3xl">
        <CardContent className="grid gap-2 text-sm">
          {ready ? (
            <>
              <p>
                „DATEV-Export“ oben lädt {status.rowCount}{" "}
                {status.rowCount === 1 ? "Buchungssatz" : "Buchungssätze"} herunter. Die Datei nicht
                in Excel öffnen und speichern – DATEV erkennt sie sonst nicht mehr.
              </p>
              {status.hints.map((hint) => (
                <p key={hint} className="text-amber-800 dark:text-amber-300">
                  {hint}
                </p>
              ))}
            </>
          ) : status.problems.length === 0 ? (
            <p className="text-muted-foreground">
              In {year} gibt es keine Buchungen für den Export.
            </p>
          ) : (
            <>
              <p>Der Export ist noch nicht eingerichtet. Es fehlt:</p>
              <ul className="grid list-disc gap-1 pl-5">
                {status.problems.map((problem) => (
                  <li key={problem.text}>{problem.text}</li>
                ))}
              </ul>
              {canManage ? (
                <p>
                  <Link
                    href={DATEV_SETTINGS_HREF}
                    className="font-medium text-primary underline-offset-4 hover:underline"
                  >
                    DATEV-Export einrichten
                  </Link>
                </p>
              ) : (
                <p className="text-muted-foreground">
                  Das richtet der Kassenwart unter „Konten und Kategorien“ ein.
                </p>
              )}
            </>
          )}
        </CardContent>
      </Card>
    </PageSection>
  );
}

function StatusNote({ report }: { report: CashReport }) {
  if (report.final)
    return (
      <p className="text-sm text-muted-foreground">
        Alle Monate des Jahres sind abgeschlossen – der Kassenbericht ist endgültig.
      </p>
    );
  return (
    <p className="max-w-3xl text-sm text-amber-800 dark:text-amber-300">
      Vorläufig:{" "}
      {report.closedThrough
        ? `abgeschlossen bis ${formatCalendarDate(report.closedThrough)}`
        : "noch kein Monat abgeschlossen"}
      {report.running ? ", das Jahr läuft noch" : ""}. Endgültig wird der Bericht mit dem Abschluss
      des Dezembers.
    </p>
  );
}

function Kpi({ label, value, tone }: { label: string; value: string; tone?: "good" | "bad" }) {
  return (
    <Card>
      <CardContent className="grid gap-1">
        <p className="text-sm text-muted-foreground">{label}</p>
        <p
          className={cn(
            "text-xl font-semibold tabular-nums sm:text-2xl",
            tone === "good" && "text-emerald-700 dark:text-emerald-400",
            tone === "bad" && "text-destructive",
          )}
        >
          {value}
        </p>
      </CardContent>
    </Card>
  );
}

function Money({
  label,
  cents,
  signed = false,
  strong = false,
}: {
  label: string;
  cents: number;
  signed?: boolean;
  strong?: boolean;
}) {
  return (
    <TableCell
      label={label}
      className={cn(
        "text-right align-top whitespace-nowrap tabular-nums",
        strong && "font-semibold",
      )}
    >
      {signed ? formatSignedEuro(cents) : formatEuroFromCents(cents)}
    </TableCell>
  );
}

function CategoryTable({
  title,
  rows,
  totalCents,
  year,
}: {
  title: string;
  rows: { id: string; name: string; cents: number }[];
  totalCents: number;
  year: number;
}) {
  return (
    <PageSection title={title}>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Keine {title} in {year}.
        </p>
      ) : (
        <TableCard>
          <Table>
            <caption className="sr-only">
              {title} {year} je Kategorie
            </caption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Kategorie</TableHead>
                <TableHead scope="col" className="text-right">
                  Betrag
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="break-words whitespace-normal">{r.name}</TableCell>
                  <TableCell className="text-right whitespace-nowrap tabular-nums">
                    {formatEuroFromCents(r.cents)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableHead scope="row">Zusammen</TableHead>
                <TableCell className="text-right font-semibold whitespace-nowrap tabular-nums">
                  {formatEuroFromCents(totalCents)}
                </TableCell>
              </TableRow>
            </TableFooter>
          </Table>
        </TableCard>
      )}
    </PageSection>
  );
}

function ResultTable({
  rows,
  caption,
  first,
}: {
  rows: CashReportRow[];
  caption: string;
  first: string;
}) {
  return (
    <TableCard>
      <Table stack>
        <caption className="sr-only">{caption}</caption>
        <TableHeader>
          <TableRow>
            <TableHead scope="col">{first}</TableHead>
            <TableHead scope="col" className="text-right">
              Einnahmen
            </TableHead>
            <TableHead scope="col" className="text-right">
              Ausgaben
            </TableHead>
            <TableHead scope="col" className="text-right">
              Ergebnis
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.id}>
              <TableCell className="align-top font-medium break-words whitespace-normal">
                {r.name}
              </TableCell>
              <Money label="Einnahmen" cents={r.incomeCents} />
              <Money label="Ausgaben" cents={r.expenseCents} />
              <Money label="Ergebnis" cents={r.resultCents} signed strong />
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableCard>
  );
}
