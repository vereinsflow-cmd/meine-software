import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DownloadIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BackLink } from "@/components/shared/back-link";
import { NoAccess } from "@/components/shared/no-access";
import { PageHeader } from "@/components/shared/page-header";
import { PageStack } from "@/components/shared/page-section";
import { PrintButton } from "@/components/shared/print-button";
import { formatDateTime } from "@/lib/dates";
import { param, type RawSearchParams } from "@/lib/search-params";
import { eventParticipantList } from "@/modules/events/participant-list";
import { isAppError } from "@/server/errors";
import { requirePageContext } from "@/server/tenancy/context";

export const metadata: Metadata = { title: "Teilnehmerliste" };

/** Teilnehmerliste (Zusagen) zum Drucken, auf Wunsch mit leerer Spalte „Unterschrift“ (ADR-0026). */
export default async function ParticipantListPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<RawSearchParams>;
}) {
  const { id } = await params;
  const signature = param(await searchParams, "unterschrift") === "1";
  const ctx = await requirePageContext();
  const list = await eventParticipantList(ctx, id, "Druckansicht").catch((error: unknown) => {
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    if (isAppError(error) && error.code === "FORBIDDEN") return null;
    throw error;
  });
  if (!list) return <NoAccess what="die Teilnehmerliste" />;
  const { event, rows } = list;
  return (
    <PageStack>
      <BackLink href={`/veranstaltungen/${id}`} className="print:hidden">
        Zur Veranstaltung
      </BackLink>
      <PageHeader
        title={`Teilnehmerliste: ${event.title}`}
        description={`${formatDateTime(event.startsAt)} Uhr${event.location ? ` · ${event.location}` : ""} · ${rows.length} ${rows.length === 1 ? "Zusage" : "Zusagen"}`}
        actions={
          <div className="flex flex-wrap gap-2 print:hidden">
            <PrintButton label="Drucken" />
            <Button asChild variant="outline">
              <a
                href={`/api/veranstaltungen/${id}/teilnehmer${signature ? "?unterschrift=1" : ""}`}
              >
                <DownloadIcon /> Als CSV
              </a>
            </Button>
          </div>
        }
      />
      <form method="get" className="flex items-center gap-2 text-sm print:hidden">
        <input
          id="mit-unterschrift"
          type="checkbox"
          name="unterschrift"
          value="1"
          defaultChecked={signature}
          className="size-4 accent-primary"
        />
        <label htmlFor="mit-unterschrift">Mit Spalte „Unterschrift“</label>
        <Button type="submit" variant="outline" size="sm">
          Übernehmen
        </Button>
      </form>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">Noch keine Zusagen.</p>
      ) : (
        <table className="w-full max-w-4xl border-collapse font-print text-sm print:text-[11pt]">
          <caption className="sr-only">Zusagen zu {event.title}</caption>
          <thead>
            <tr className="border-b text-left">
              <th scope="col" className="w-10 py-2 pr-3">
                Nr.
              </th>
              <th scope="col" className="py-2 pr-3">
                Name
              </th>
              <th scope="col" className="py-2 pr-3">
                Notiz
              </th>
              {signature && (
                <th scope="col" className="w-56 py-2">
                  Unterschrift
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={row.memberId} className="break-inside-avoid border-b align-top">
                <td className="py-2 pr-3 tabular-nums">{index + 1}</td>
                <td className="py-2 pr-3 font-medium">{row.name}</td>
                <td className="py-2 pr-3 break-words">{row.note ?? ""}</td>
                {signature && <td className="h-10 py-2" />}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </PageStack>
  );
}
