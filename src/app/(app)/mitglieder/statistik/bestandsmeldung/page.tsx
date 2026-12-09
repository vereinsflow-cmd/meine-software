import type { Metadata } from "next";
import Link from "next/link";
import { DownloadIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { BackLink } from "@/components/shared/back-link";
import { NoAccess } from "@/components/shared/no-access";
import { PageHeader } from "@/components/shared/page-header";
import { PageStack } from "@/components/shared/page-section";
import { PrintButton } from "@/components/shared/print-button";
import { formatCalendarDate, formatDateTime } from "@/lib/dates";
import { buildPrintPageStyle } from "@/lib/print";
import { param, type RawSearchParams } from "@/lib/search-params";
import {
  STOCK_AGE_KEYS,
  STOCK_AGE_LABEL,
  STOCK_GENDER_KEYS,
  STOCK_GENDER_LABEL,
  ageTotal,
  genderTotal,
  type StockMatrix,
} from "@/lib/stock-report";
import {
  canExportStockReport,
  canSeeStockReport,
  getStockReport,
  parseCutoff,
} from "@/modules/members/stock-report";
import { can } from "@/server/permissions/policy";
import { requirePageContext } from "@/server/tenancy/context";

export const metadata: Metadata = { title: "Bestandsmeldung" };

/** Tabelle Altersgruppe × Geschlecht mit Summen (Zahlen sichtbar, nicht nur Farbe – lesbar im Schwarzweiß-Druck). */
function MatrixTable({ caption, matrix }: { caption: string; matrix: StockMatrix }) {
  const total = STOCK_AGE_KEYS.reduce((sum, age) => sum + ageTotal(matrix, age), 0);
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[32rem] text-sm tabular-nums">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b text-left">
            <th scope="col" className="py-1.5 pr-3 font-medium">
              Altersgruppe
            </th>
            {STOCK_GENDER_KEYS.map((g) => (
              <th key={g} scope="col" className="px-2 py-1.5 text-right font-medium">
                {STOCK_GENDER_LABEL[g]}
              </th>
            ))}
            <th scope="col" className="py-1.5 pl-2 text-right font-semibold">
              Summe
            </th>
          </tr>
        </thead>
        <tbody>
          {STOCK_AGE_KEYS.map((age) => (
            <tr key={age} className="border-b last:border-0">
              <th scope="row" className="py-1.5 pr-3 text-left font-normal">
                {STOCK_AGE_LABEL[age]}
              </th>
              {STOCK_GENDER_KEYS.map((g) => (
                <td key={g} className="px-2 py-1.5 text-right">
                  {matrix[age][g]}
                </td>
              ))}
              <td className="py-1.5 pl-2 text-right font-semibold">{ageTotal(matrix, age)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t-2 font-semibold">
            <th scope="row" className="py-1.5 pr-3 text-left">
              Gesamt
            </th>
            {STOCK_GENDER_KEYS.map((g) => (
              <td key={g} className="px-2 py-1.5 text-right">
                {genderTotal(matrix, g)}
              </td>
            ))}
            <td className="py-1.5 pl-2 text-right">{total}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/**
 * Bestandsmeldung an Landessportbund/Fachverband (ADR-0028): Zahlen je Sportart × Altersgruppe × Geschlecht zum Stichtag,
 * dazu der Verein gesamt (jede Person einmal). Abteilungsleiter sehen nur ihre eigenen Abteilungen (ohne Verein gesamt).
 * Druckansicht über den Browser, CSV zum Übertragen ins Meldeportal.
 */
export default async function StockReportPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const [ctx, params] = await Promise.all([requirePageContext(), searchParams]);
  if (!can(ctx, "members:read") || !canSeeStockReport(ctx))
    return <NoAccess what="die Bestandsmeldung" />;

  const cutoff = parseCutoff(param(params, "stichtag"));
  const iso = cutoff.toISOString().slice(0, 10);
  const report = await getStockReport(ctx, cutoff);
  const day = formatCalendarDate(cutoff);
  const ownDepartments = report.scope === "DEPARTMENT";
  const pageStyle = buildPrintPageStyle({
    clubName: ctx.club.name,
    documentTitle: `Bestandsmeldung zum ${day}`,
    generatedAtLabel: `${formatDateTime(new Date())} Uhr`,
    orientation: "hoch",
  });

  return (
    <PageStack>
      <style>{pageStyle}</style>
      <div className="print:hidden">
        <BackLink href="/mitglieder/statistik">Mitgliederstatistik</BackLink>
      </div>
      <PageHeader
        title="Bestandsmeldung"
        description={
          ownDepartments
            ? `Mitgliederzahlen deiner Abteilungen zum Stichtag ${day} für den Fachverband.`
            : `Mitgliederzahlen zum Stichtag ${day} für Landessportbund und Fachverbände.`
        }
        actions={
          <div className="flex flex-wrap gap-2 print:hidden">
            <PrintButton />
            {canExportStockReport(ctx) && (
              <Button asChild variant="outline">
                <a href={`/mitglieder/statistik/bestandsmeldung/export?stichtag=${iso}`} download>
                  <DownloadIcon /> CSV
                </a>
              </Button>
            )}
          </div>
        }
      />

      <form
        method="get"
        className="flex flex-wrap items-end gap-3 print:hidden"
        aria-label="Stichtag wählen"
      >
        <div className="grid gap-1.5">
          <Label htmlFor="stichtag">Stichtag</Label>
          <Input id="stichtag" name="stichtag" type="date" defaultValue={iso} className="w-44" />
        </div>
        <Button type="submit" variant="outline">
          Anzeigen
        </Button>
      </form>

      <Card className="print:border-0 print:shadow-none">
        <CardContent className="grid gap-2 pt-6 text-sm text-muted-foreground">
          <p>
            Gezählt wird, wer am Stichtag Mitglied war (Eintritt spätestens am Stichtag, kein
            Austritt davor). Altersgruppen nach Geburtsjahrgang: Alter = Jahr des Stichtags minus
            Geburtsjahr.
          </p>
          <p>
            Die Regeln der Landessportbünde und Fachverbände unterscheiden sich. Bitte prüft vor dem
            Melden, was euer Verband verlangt.
          </p>
          {ownDepartments && (
            <p>
              Du siehst nur die Abteilungen, die du leitest. Die Zahl für den ganzen Verein sieht
              der Vorstand.
            </p>
          )}
          {report.archivedNotCounted > 0 && (
            <p>
              <strong className="font-medium text-foreground">
                {report.archivedNotCounted === 1
                  ? "1 archiviertes Mitglied nicht gezählt"
                  : `${report.archivedNotCounted} archivierte Mitglieder nicht gezählt`}
              </strong>
              , weil kein Austrittsdatum eingetragen ist. War jemand am Stichtag noch Mitglied,
              tragt das Austrittsdatum nach – dann zählt das Mitglied für frühere Stichtage wieder
              mit.
            </p>
          )}
        </CardContent>
      </Card>

      {report.club && (
        <Card>
          <CardHeader>
            <CardTitle role="heading" aria-level={2}>
              Verein gesamt: {report.club.total} Mitglieder
            </CardTitle>
            <CardDescription>Jede Person zählt genau einmal.</CardDescription>
          </CardHeader>
          <CardContent>
            <MatrixTable caption="Verein gesamt" matrix={report.club.matrix} />
          </CardContent>
        </Card>
      )}

      <section aria-labelledby="je-sportart" className="grid gap-4">
        <div>
          <h2 id="je-sportart" className="text-lg font-semibold">
            Je Sportart (Abteilung)
          </h2>
          <p className="text-sm text-muted-foreground">
            {ownDepartments ? "Summe deiner Abteilungen" : "Summe aller Sportarten"}:{" "}
            {report.departmentSum}.{" "}
            <strong className="font-medium text-foreground">
              Wer in mehreren Abteilungen ist, zählt hier mehrfach
            </strong>{" "}
            – deshalb kann die Summe größer sein als die Zahl der Mitglieder.
            {report.withoutDepartment > 0 &&
              ` ${report.withoutDepartment} Mitglieder sind keiner Abteilung zugeordnet.`}
          </p>
        </div>
        {report.departments.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {ownDepartments
              ? "In deinen Abteilungen waren am Stichtag keine Mitglieder."
              : "Keine Abteilungen mit Mitgliedern."}
          </p>
        ) : (
          report.departments.map((department) => (
            <Card key={department.id} className="break-inside-avoid">
              <CardHeader>
                <CardTitle role="heading" aria-level={3}>
                  {department.label}: {department.total}
                </CardTitle>
                {department.label !== department.name && (
                  <CardDescription>Abteilung {department.name}</CardDescription>
                )}
              </CardHeader>
              <CardContent>
                <MatrixTable caption={department.label} matrix={department.matrix} />
              </CardContent>
            </Card>
          ))
        )}
      </section>

      {report.incompleteTotal > 0 && (
        <Card className="print:hidden">
          <CardHeader>
            <CardTitle role="heading" aria-level={2}>
              Angaben fehlen bei {report.incompleteTotal} Mitgliedern
            </CardTitle>
            <CardDescription>
              Sie stehen oben unter „ohne Angabe“ bzw. „ohne Geburtsdatum“. Am besten vor dem Melden
              nachtragen.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="grid gap-1 text-sm sm:grid-cols-2">
              {report.incomplete.map((member) => (
                <li key={member.id}>
                  <Link
                    href={`/mitglieder/${member.id}/bearbeiten`}
                    className="text-primary underline underline-offset-4"
                  >
                    {member.name}
                  </Link>{" "}
                  <span className="text-muted-foreground">
                    – fehlt: {member.missing.join(", ")}
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </PageStack>
  );
}
