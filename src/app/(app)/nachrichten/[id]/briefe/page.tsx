import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BackLink } from "@/components/shared/back-link";
import { NoAccess } from "@/components/shared/no-access";
import { PageHeader } from "@/components/shared/page-header";
import { PageStack } from "@/components/shared/page-section";
import { PrintButton } from "@/components/shared/print-button";
import { clubLogoUrl } from "@/lib/club-logo";
import { formatDate } from "@/lib/dates";
import { CircularLetter } from "@/modules/messages/components/circular-letter";
import { getCircularLetters } from "@/modules/messages/offline";
import { isAppError } from "@/server/errors";
import { requirePageContext } from "@/server/tenancy/context";

export const metadata: Metadata = { title: "Serienbrief" };

/** Serienbrief einer Nachricht (ADR-0031): je Empfänger „per Brief“ eine A4-Seite nach DIN 5008 Form B. */
export default async function CircularLettersPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requirePageContext();
  const data = await getCircularLetters(ctx, id, "letters").catch((error: unknown) => {
    if (isAppError(error) && (error.code === "NOT_FOUND" || error.code === "FORBIDDEN"))
      return error.code;
    throw error;
  });
  if (data === "NOT_FOUND") notFound();
  if (data === "FORBIDDEN") return <NoAccess what="den Serienbrief" />;
  const logoUrl = clubLogoUrl(ctx.clubId, ctx.club.logoSha256);
  const dateLabel = formatDate(data.message.sentAt ?? new Date());
  return (
    <PageStack>
      <BackLink href={`/nachrichten/${id}/zustellung`} className="print:hidden">
        Zustellung
      </BackLink>
      <PageHeader
        title="Serienbrief"
        description={`${data.recipients.length} ${data.recipients.length === 1 ? "Brief" : "Briefe"} · für Fensterumschläge DL (DIN 5008 Form B)`}
        actions={data.recipients.length > 0 ? <PrintButton label="Briefe drucken" /> : undefined}
        className="print:hidden"
      />
      <p className="text-sm text-muted-foreground print:hidden">
        Tipp: Im Druckfenster „Tatsächliche Größe“ (100 %) und keine Kopf- und Fußzeilen wählen;
        erst einen Probedruck machen.
      </p>
      <style>{"@page { size: A4 portrait; margin: 0; }"}</style>
      {data.recipients.length === 0 ? (
        <p className="text-sm text-muted-foreground">Für diese Nachricht ist kein Brief dran.</p>
      ) : (
        <div className="overflow-x-auto print:overflow-visible">
          {data.recipients.map((recipient) => (
            <CircularLetter
              key={recipient.id}
              recipient={recipient}
              club={data.club}
              logoUrl={logoUrl}
              dateLabel={dateLabel}
              subject={data.message.subject}
              body={data.message.body}
            />
          ))}
        </div>
      )}
    </PageStack>
  );
}
