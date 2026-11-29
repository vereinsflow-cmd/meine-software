import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BackLink } from "@/components/shared/back-link";
import { NoAccess } from "@/components/shared/no-access";
import { PageHeader } from "@/components/shared/page-header";
import { PageStack } from "@/components/shared/page-section";
import { PrintButton } from "@/components/shared/print-button";
import { formatCalendarDate, formatEuroFromCents, todayCalendarDate } from "@/lib/dates";
import { param, type RawSearchParams } from "@/lib/search-params";
import { buildPosterPageStyle } from "@/lib/print";
import { donationYears } from "@/modules/donations/components/year-switch";
import { canFinance } from "@/modules/finance/access";
import { MemoList } from "@/modules/finance/components/report-memo";
import { getLedgerSetup } from "@/modules/finance/ledger";
import { formatSignedEuro } from "@/modules/finance/ledger-format";
import { getCashReport, type CashReportRow } from "@/modules/finance/report";
import { requirePageContext } from "@/server/tenancy/context";

export const metadata: Metadata = { title: "Kassenbericht" };

/**
 * Kassenbericht zum Drucken (Etappe 17) – für die Mitgliederversammlung und die Kassenprüfer: schlicht wie ein selbst
 * getipptes Blatt (Arial, Linien, keine Karten oder Symbole), A4 hoch. Bedienelemente `print:hidden`; auf dem Bildschirm ein
 * weißes Blatt, auch im Dunkeln. Am Ende Platz für die Unterschriften von Kassenwart und Kassenprüfern.
 */
export default async function CashReportPrintPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const params = await searchParams;
  const ctx = await requirePageContext();
  if (!canFinance(ctx, "finance:read")) return <NoAccess what="die Finanzen" />;
  const today = todayCalendarDate();
  const setup = await getLedgerSetup(ctx);
  if (!setup) notFound();
  const { year } = donationYears(setup.ledgerStartDate, today, param(params, "jahr"));
  const report = (await getCashReport(ctx, year))!;
  const back =
    year === today.getUTCFullYear() ? "/finanzen/berichte" : `/finanzen/berichte?jahr=${year}`;
  const status = report.final
    ? "endgültig (alle Monate abgeschlossen)"
    : `vorläufig (${report.closedThrough ? `abgeschlossen bis ${formatCalendarDate(report.closedThrough)}` : "noch kein Monat abgeschlossen"})`;

  return (
    <PageStack className="mx-auto max-w-3xl">
      <BackLink href={back} className="print:hidden">
        Berichte {year}
      </BackLink>
      <PageHeader
        title={`Kassenbericht ${year}`}
        description="Zum Drucken für die Mitgliederversammlung und die Kassenprüfer."
        actions={<PrintButton label="Drucken" />}
        className="print:hidden"
      />
      <article
        aria-label={`Kassenbericht ${year}`}
        className="mx-auto w-full max-w-[210mm] rounded-xl bg-white px-6 py-10 font-print text-[10pt] leading-snug text-neutral-950 shadow-sm ring-1 ring-foreground/10 sm:px-12 print:max-w-none print:rounded-none print:p-0 print:shadow-none print:ring-0"
      >
        <style>{buildPosterPageStyle()}</style>
        <header className="mb-4">
          <p className="font-bold">{report.club.name}</p>
          <h2 className="mt-3 text-[15pt] font-bold">Kassenbericht {year}</h2>
          <p>
            Zeitraum {formatCalendarDate(report.from)} bis {formatCalendarDate(report.to)} · Stand{" "}
            {formatCalendarDate(today)} · {status}
          </p>
        </header>

        <Heading>1. Konten</Heading>
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-b-2 border-neutral-900 text-left">
              <th scope="col" className="py-1 pr-2">
                Konto
              </th>
              <Th>Anfang</Th>
              <Th>Einnahmen</Th>
              <Th>Ausgaben</Th>
              <Th>Umbuchung</Th>
              <Th>Ende</Th>
            </tr>
          </thead>
          <tbody>
            {report.accounts.map((a) => (
              <tr key={a.id} className="border-b border-neutral-300">
                <td className="py-1 pr-2 break-words">{a.name}</td>
                <Td>{formatEuroFromCents(a.openingCents)}</Td>
                <Td>{formatEuroFromCents(a.incomeCents)}</Td>
                <Td>{formatEuroFromCents(a.expenseCents)}</Td>
                <Td>{formatSignedEuro(a.transferCents)}</Td>
                <Td>{formatEuroFromCents(a.closingCents)}</Td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-b-2 border-neutral-900 font-bold">
              <th scope="row" className="py-1 pr-2 text-left">
                Zusammen
              </th>
              <Td>{formatEuroFromCents(report.totals.openingCents)}</Td>
              <Td>{formatEuroFromCents(report.totals.incomeCents)}</Td>
              <Td>{formatEuroFromCents(report.totals.expenseCents)}</Td>
              <Td>{formatSignedEuro(report.totals.transferCents)}</Td>
              <Td>{formatEuroFromCents(report.totals.closingCents)}</Td>
            </tr>
          </tfoot>
        </table>

        <Heading>2. Einnahmen</Heading>
        <AmountList rows={report.income} totalCents={report.incomeCents} />
        <Heading>3. Ausgaben</Heading>
        <AmountList rows={report.expense} totalCents={report.expenseCents} />
        <p className="mt-3 font-bold">
          {report.resultCents >= 0 ? "Überschuss" : "Fehlbetrag"}:{" "}
          {formatEuroFromCents(Math.abs(report.resultCents))}
        </p>

        <Heading>4. Nach Bereichen</Heading>
        <ResultList rows={report.spheres} first="Bereich" />
        <p className="mt-1.5">
          Einnahmen im wirtschaftlichen Geschäftsbetrieb{" "}
          {formatEuroFromCents(report.commercial.incomeCents)} – Freigrenze{" "}
          {formatEuroFromCents(report.commercial.limitCents)} (§ 64 Abs. 3 AO)
          {report.commercial.exceeded ? " – überschritten." : " – nicht überschritten."}
        </p>

        {report.departments.length > 0 && (
          <>
            <Heading>5. Nach Abteilungen</Heading>
            <ResultList rows={report.departments} first="Abteilung" />
          </>
        )}
        {report.events.length > 0 && (
          <>
            <Heading>{report.departments.length > 0 ? "6." : "5."} Nach Veranstaltungen</Heading>
            <ResultList
              rows={report.events.map((e) => ({
                ...e,
                name: `${e.name} (${formatCalendarDate(e.startsAt)})`,
              }))}
              first="Veranstaltung"
            />
          </>
        )}

        <Heading>Nachrichtlich</Heading>
        <MemoList report={report} className="gap-0.5 text-[10pt]" />

        <div className="mt-10 grid break-inside-avoid gap-12 sm:grid-cols-2 print:grid-cols-2">
          <Signature caption="Ort, Datum, Unterschrift Kassenwart" />
          <Signature caption="Geprüft: Ort, Datum, Unterschrift Kassenprüfer" />
        </div>
      </article>
    </PageStack>
  );
}

function Heading({ children }: { children: React.ReactNode }) {
  return <h3 className="mt-4 mb-1 break-after-avoid text-[11.5pt] font-bold">{children}</h3>;
}

function Th({ children }: { children: React.ReactNode }) {
  return (
    <th scope="col" className="py-1 pl-2 text-right whitespace-nowrap">
      {children}
    </th>
  );
}

function Td({ children }: { children: React.ReactNode }) {
  return <td className="py-1 pl-2 text-right whitespace-nowrap tabular-nums">{children}</td>;
}

function AmountList({
  rows,
  totalCents,
}: {
  rows: { id: string; name: string; cents: number }[];
  totalCents: number;
}) {
  return (
    <table className="w-full border-collapse">
      <tbody>
        {rows.map((r) => (
          <tr key={r.id} className="border-b border-neutral-300">
            <td className="py-1 pr-2 break-words">{r.name}</td>
            <Td>{formatEuroFromCents(r.cents)}</Td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr className="border-b-2 border-neutral-900 font-bold">
          <th scope="row" className="py-1 pr-2 text-left">
            Zusammen
          </th>
          <Td>{formatEuroFromCents(totalCents)}</Td>
        </tr>
      </tfoot>
    </table>
  );
}

function ResultList({ rows, first }: { rows: CashReportRow[]; first: string }) {
  return (
    <table className="w-full border-collapse">
      <thead>
        <tr className="border-b-2 border-neutral-900 text-left">
          <th scope="col" className="py-1 pr-2">
            {first}
          </th>
          <Th>Einnahmen</Th>
          <Th>Ausgaben</Th>
          <Th>Ergebnis</Th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id} className="border-b border-neutral-300">
            <td className="py-1 pr-2 break-words">{r.name}</td>
            <Td>{formatEuroFromCents(r.incomeCents)}</Td>
            <Td>{formatEuroFromCents(r.expenseCents)}</Td>
            <Td>{formatSignedEuro(r.resultCents)}</Td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Signature({ caption }: { caption: string }) {
  return (
    <div>
      <div className="h-9 border-b border-neutral-900" />
      <p className="mt-1 text-[8.5pt]">{caption}</p>
    </div>
  );
}
