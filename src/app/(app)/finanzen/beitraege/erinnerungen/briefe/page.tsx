import type { Metadata } from "next";
import { BackLink } from "@/components/shared/back-link";
import { NoAccess } from "@/components/shared/no-access";
import { PageHeader } from "@/components/shared/page-header";
import { PageStack } from "@/components/shared/page-section";
import { PrintButton } from "@/components/shared/print-button";
import { formatEuroFromCents } from "@/lib/dates";
import { buildPosterPageStyle } from "@/lib/print";
import { canFinance } from "@/modules/finance/access";
import { GiroCode } from "@/modules/fees/components/giro-code";
import { MarkLettersButton } from "@/modules/fees/components/reminder-controls";
import { reminderLetters } from "@/modules/fees/reminders";
import { requirePageContext } from "@/server/tenancy/context";

export const metadata: Metadata = { title: "Erinnerungen als Brief" };

/** Briefe für Zahler ohne E-Mail-Adresse – je Zahler eine A4-Seite. Erst drucken, dann als verschickt vermerken. */
export default async function ReminderLettersPage() {
  const ctx = await requirePageContext();
  if (!canFinance(ctx, "finance:manage")) return <NoAccess what="die Erinnerungen" />;
  const letters = (await reminderLetters(ctx, { all: false })) ?? [];
  return (
    <PageStack className="mx-auto max-w-3xl">
      <BackLink href="/finanzen/beitraege/erinnerungen" className="print:hidden">
        Erinnerungen
      </BackLink>
      <PageHeader
        title="Erinnerungen als Brief"
        description={
          letters.length > 0
            ? "Drucken, kuvertieren, dann als verschickt vermerken."
            : "Gerade ist kein Brief dran."
        }
        actions={
          letters.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              <PrintButton label="Briefe drucken" />
              <MarkLettersButton payerMemberIds={letters.map((l) => l.payer.payerMemberId)} />
            </div>
          ) : undefined
        }
        className="print:hidden"
      />
      <style>{buildPosterPageStyle()}</style>
      {letters.map(({ payer, subject, text, giroCode, totalCents }) => (
        <article
          key={payer.payerMemberId}
          aria-label={`Brief an ${payer.payerName}`}
          className="mx-auto w-full max-w-[210mm] break-after-page rounded-xl bg-white px-6 py-10 font-print text-[11pt] leading-relaxed text-neutral-950 shadow-sm ring-1 ring-foreground/10 sm:px-12 print:max-w-none print:rounded-none print:p-0 print:shadow-none print:ring-0"
        >
          <address className="mb-10 not-italic">
            {payer.payerName}
            {payer.address.street && <br />}
            {payer.address.street}
            {(payer.address.postalCode || payer.address.city) && <br />}
            {[payer.address.postalCode, payer.address.city].filter(Boolean).join(" ")}
          </address>
          <h2 className="mb-6 text-[13pt] font-bold">{subject}</h2>
          <div className="whitespace-pre-line">{text}</div>
          <GiroCode
            payload={giroCode}
            amountLabel={formatEuroFromCents(totalCents)}
            paper
            className="mt-8"
          />
        </article>
      ))}
    </PageStack>
  );
}
