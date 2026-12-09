import type { Metadata } from "next";
import { BackLink } from "@/components/shared/back-link";
import { NoAccess } from "@/components/shared/no-access";
import { PageHeader } from "@/components/shared/page-header";
import { PageStack } from "@/components/shared/page-section";
import { PrintButton } from "@/components/shared/print-button";
import { param, type RawSearchParams } from "@/lib/search-params";
import { todayCalendarDate } from "@/lib/dates";
import { birthdayList, monthName, monthsBetween } from "@/modules/members/lists";
import { canSeeBirthdays } from "@/modules/members/service";
import { requirePageContext } from "@/server/tenancy/context";

export const metadata: Metadata = { title: "Geburtstagsliste" };

const monthParam = (params: RawSearchParams, key: string, fallback: number) => {
  const value = Number(param(params, key));
  return Number.isInteger(value) && value >= 1 && value <= 12 ? value : fallback;
};

/** Geburtstagsliste zum Drucken (ADR-0026): Tag und Monat, Alter nur bei runden Geburtstagen. Abruf wird protokolliert. */
export default async function BirthdayListPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const params = await searchParams;
  const ctx = await requirePageContext();
  if (!canSeeBirthdays(ctx)) return <NoAccess what="die Geburtstagsliste" />;
  const thisMonth = todayCalendarDate().getUTCMonth() + 1;
  const fromMonth = monthParam(params, "von", thisMonth);
  const toMonth = monthParam(params, "bis", fromMonth);
  const rows = await birthdayList(ctx, {
    fromMonth,
    toMonth,
    departmentId: param(params, "abteilung") || undefined,
  });
  const months = monthsBetween(fromMonth, toMonth);
  const range =
    months.length === 1
      ? monthName(fromMonth)
      : `${monthName(fromMonth)} bis ${monthName(toMonth)}`;
  return (
    <PageStack>
      <BackLink href="/mitglieder/listen" className="print:hidden">
        Drucken & Exportieren
      </BackLink>
      <PageHeader
        title={`Geburtstage ${range}`}
        description={`${rows.length} ${rows.length === 1 ? "Geburtstag" : "Geburtstage"}`}
        actions={
          <div className="print:hidden">
            <PrintButton label="Drucken" />
          </div>
        }
      />
      {months.map((month) => {
        const ofMonth = rows.filter((row) => row.month === month);
        if (ofMonth.length === 0) return null;
        return (
          <section key={month} aria-labelledby={`monat-${month}`} className="break-inside-avoid">
            <h2 id={`monat-${month}`} className="mb-2 text-lg font-semibold">
              {monthName(month)}
            </h2>
            <ul className="grid max-w-3xl gap-1 font-print text-sm print:text-[11pt]">
              {ofMonth.map((row) => (
                <li key={row.id} className="flex gap-3 border-b py-1">
                  <span className="w-16 shrink-0 tabular-nums">
                    {String(row.day).padStart(2, "0")}.{String(row.month).padStart(2, "0")}.
                  </span>
                  <span className="font-medium">{row.name}</span>
                  {row.roundAge !== null && (
                    <span className="text-muted-foreground print:text-neutral-700">
                      wird {row.roundAge}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      {rows.length === 0 && (
        <p className="text-sm text-muted-foreground">In diesem Zeitraum hat niemand Geburtstag.</p>
      )}
    </PageStack>
  );
}
