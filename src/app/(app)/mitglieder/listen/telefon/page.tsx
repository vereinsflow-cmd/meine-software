import type { Metadata } from "next";
import { DownloadIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BackLink } from "@/components/shared/back-link";
import { NoAccess } from "@/components/shared/no-access";
import { PageHeader } from "@/components/shared/page-header";
import { PageStack } from "@/components/shared/page-section";
import { PrintButton } from "@/components/shared/print-button";
import { MEMBER_STATUS_LABEL } from "@/lib/labels";
import { buildQuery, type RawSearchParams } from "@/lib/search-params";
import { canPrintContactLists, listFilterFromParams, phoneList } from "@/modules/members/lists";
import { listDepartmentOptions } from "@/modules/members/service";
import { requirePageContext } from "@/server/tenancy/context";

export const metadata: Metadata = { title: "Telefonliste" };

/** Telefonliste zum Drucken (ADR-0026) – nur Mitglieder, deren Kontaktdaten man sehen darf. Abruf wird protokolliert. */
export default async function PhoneListPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const params = await searchParams;
  const ctx = await requirePageContext();
  if (!canPrintContactLists(ctx)) return <NoAccess what="die Telefonliste" />;
  const filter = listFilterFromParams(params);
  const [rows, departments] = await Promise.all([
    phoneList(ctx, filter),
    listDepartmentOptions(ctx, "members:update"),
  ]);
  const scope = [
    filter.departmentId
      ? (departments.find((d) => d.id === filter.departmentId)?.name ?? "Abteilung")
      : "Ganzer Verein",
    filter.status ? MEMBER_STATUS_LABEL[filter.status] : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <PageStack>
      <BackLink href="/mitglieder/listen" className="print:hidden">
        Drucken & Exportieren
      </BackLink>
      <PageHeader
        title="Telefonliste"
        description={`${scope} · ${rows.length} ${rows.length === 1 ? "Eintrag" : "Einträge"}`}
        actions={
          <div className="flex flex-wrap gap-2 print:hidden">
            <PrintButton label="Drucken" />
            <Button asChild variant="outline">
              <a
                href={`/api/members/telefonliste${buildQuery({}, { abteilung: filter.departmentId, status: filter.status })}`}
              >
                <DownloadIcon /> Als CSV
              </a>
            </Button>
          </div>
        }
      />
      <table className="w-full max-w-5xl border-collapse font-print text-sm print:text-[10pt]">
        <caption className="sr-only">Telefonliste, {scope}</caption>
        <thead>
          <tr className="border-b text-left">
            <th scope="col" className="py-2 pr-3">
              Name
            </th>
            <th scope="col" className="py-2 pr-3">
              Telefon
            </th>
            <th scope="col" className="py-2 pr-3">
              E-Mail
            </th>
            <th scope="col" className="py-2">
              Abteilungen
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="break-inside-avoid border-b align-top">
              <td className="py-1.5 pr-3 font-medium">{row.name}</td>
              <td className="py-1.5 pr-3 whitespace-nowrap tabular-nums">{row.phone ?? "–"}</td>
              <td className="py-1.5 pr-3 break-all">{row.email ?? "–"}</td>
              <td className="py-1.5">{row.departments || "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </PageStack>
  );
}
