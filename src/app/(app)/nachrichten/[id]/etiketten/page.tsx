import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AddressLabels } from "@/components/shared/address-labels";
import { BackLink } from "@/components/shared/back-link";
import { NoAccess } from "@/components/shared/no-access";
import { PageHeader } from "@/components/shared/page-header";
import { PageStack } from "@/components/shared/page-section";
import { PrintButton } from "@/components/shared/print-button";
import { LABEL_FORMATS, LABEL_FORMAT_KEYS } from "@/lib/address-labels";
import { enumParam, param, type RawSearchParams } from "@/lib/search-params";
import { getCircularLetters } from "@/modules/messages/offline";
import { isAppError } from "@/server/errors";
import { requirePageContext } from "@/server/tenancy/context";

export const metadata: Metadata = { title: "Etiketten zum Rundschreiben" };

/** Adressetiketten für die Briefe einer Nachricht (ADR-0031) – dieselbe Komponente wie bei den Mitgliederlisten. */
export default async function CircularLabelsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<RawSearchParams>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const ctx = await requirePageContext();
  const data = await getCircularLetters(ctx, id, "labels").catch((error: unknown) => {
    if (isAppError(error) && (error.code === "NOT_FOUND" || error.code === "FORBIDDEN"))
      return error.code;
    throw error;
  });
  if (data === "NOT_FOUND") notFound();
  if (data === "FORBIDDEN") return <NoAccess what="die Etiketten" />;
  const formatKey = enumParam(query, "format", LABEL_FORMAT_KEYS) ?? "3x8";
  const format = LABEL_FORMATS[formatKey];
  const skipRaw = Number(param(query, "frei"));
  const skip = Number.isInteger(skipRaw) && skipRaw > 0 ? skipRaw : 0;
  return (
    <PageStack>
      <BackLink href={`/nachrichten/${id}/zustellung`} className="print:hidden">
        Zustellung
      </BackLink>
      <PageHeader
        title="Etiketten"
        description={`${format.label} · ${data.recipients.length} ${data.recipients.length === 1 ? "Brief" : "Briefe"}`}
        actions={
          <div className="print:hidden">
            <PrintButton label="Etiketten drucken" />
          </div>
        }
        className="print:hidden"
      />
      <nav aria-label="Etikettenformat" className="flex flex-wrap gap-3 text-sm print:hidden">
        {LABEL_FORMAT_KEYS.map((key) => (
          <Link
            key={key}
            href={`/nachrichten/${id}/etiketten?format=${key}`}
            aria-current={key === formatKey ? "page" : undefined}
            className="text-primary underline-offset-4 hover:underline aria-[current=page]:font-semibold aria-[current=page]:text-foreground"
          >
            {LABEL_FORMATS[key].label}
          </Link>
        ))}
      </nav>
      <AddressLabels recipients={data.recipients} format={format} skip={skip} />
    </PageStack>
  );
}
