import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Card, CardContent } from "@/components/ui/card";
import { BackLink } from "@/components/shared/back-link";
import { NoAccess } from "@/components/shared/no-access";
import { PageHeader } from "@/components/shared/page-header";
import { PageStack } from "@/components/shared/page-section";
import { PrintButton } from "@/components/shared/print-button";
import {
  formatCalendarDate,
  formatDate,
  formatEuroFromCents,
  todayCalendarDate,
} from "@/lib/dates";
import { cn } from "@/lib/utils";
import {
  CopyPrintButton,
  VoidReceiptDialog,
} from "@/modules/donations/components/receipt-controls";
import { getReceipt } from "@/modules/donations/receipts";
import { RECEIPT_SHEET_STYLE } from "@/modules/donations/receipt-style";
import { canFinance } from "@/modules/finance/access";
import { requirePageContext } from "@/server/tenancy/context";

export const metadata: Metadata = { title: "Zuwendungsbestätigung" };

/**
 * Eine Zuwendungsbestätigung (Etappe 16): das gespeicherte Doppel als A4-Blatt – drucken, von Hand unterschreiben, dem
 * Spender geben. Zweitschrift (mit Vermerk, im Protokoll) und Stornieren mit `finance:manage`. Storniert: Vermerk und quer
 * „Storniert“ über dem Blatt, keine Druckknöpfe. Das Doppel ist HTML aus `receipt-document.ts` (alle Werte maskiert) – hier
 * unverändert eingesetzt; die Prüfsumme zeigt, ob es noch dasselbe ist.
 */
export default async function ReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requirePageContext();
  if (!canFinance(ctx, "finance:read")) return <NoAccess what="die Finanzen" />;
  const receipt = await getReceipt(ctx, id);
  if (!receipt) notFound();
  const voided = receipt.voidedAt !== null;
  const back =
    receipt.donationYear === todayCalendarDate().getUTCFullYear()
      ? "/finanzen/spenden/bestaetigungen"
      : `/finanzen/spenden/bestaetigungen?jahr=${receipt.donationYear}`;

  return (
    <PageStack className="mx-auto max-w-3xl">
      <BackLink href={back} className="print:hidden">
        Zuwendungsbestätigungen
      </BackLink>
      <PageHeader
        title={`Zuwendungsbestätigung ${receipt.label}`}
        description={`${receipt.kindLabel} für ${receipt.donorName} · ${formatEuroFromCents(receipt.totalCents)} · ausgestellt am ${formatCalendarDate(receipt.issuedOn)}`}
        actions={
          voided ? undefined : (
            <div className="flex flex-wrap gap-2">
              <PrintButton label="Drucken" />
              {receipt.canManage && <CopyPrintButton id={receipt.id} />}
              {receipt.canManage && <VoidReceiptDialog id={receipt.id} label={receipt.label} />}
            </div>
          )
        }
        className="print:hidden"
      />
      {voided ? (
        <Card className="ring-amber-300 dark:ring-amber-400/40 print:hidden">
          <CardContent className="grid gap-1 text-sm">
            <p className="font-semibold">Storniert am {formatDate(receipt.voidedAt!)}</p>
            <p>{receipt.voidReason}</p>
            <p className="text-muted-foreground">
              Das Doppel bleibt zur Aufbewahrung. Die Spenden sind wieder frei für eine neue
              Bestätigung.
            </p>
          </CardContent>
        </Card>
      ) : (
        <p className="max-w-2xl text-sm text-muted-foreground print:hidden">
          Ausdrucken, von Hand unterschreiben (wer für den Verein Zahlungen annehmen darf) und dem
          Spender geben. Das Doppel ist gespeichert. Hat der Spender das Original verloren:
          „Zweitschrift drucken“.
        </p>
      )}
      {!receipt.intact && (
        <p role="alert" className="text-sm font-medium text-destructive print:hidden">
          Die Prüfsumme des gespeicherten Doppels stimmt nicht – bitte melde das dem Support.
        </p>
      )}
      <article
        aria-label={`Zuwendungsbestätigung ${receipt.label}`}
        className={cn(
          "zb-sheet mx-auto w-full max-w-[210mm] rounded-xl bg-white px-6 py-10 font-print text-neutral-950 shadow-sm ring-1 ring-foreground/10 sm:px-12 print:max-w-none print:rounded-none print:p-0 print:shadow-none print:ring-0",
          voided && "zb-voided",
        )}
      >
        <style>{RECEIPT_SHEET_STYLE}</style>
        <p id="zb-zweitschrift" hidden className="zb-copy">
          Zweitschrift
        </p>
        <div dangerouslySetInnerHTML={{ __html: receipt.html }} />
      </article>
    </PageStack>
  );
}
