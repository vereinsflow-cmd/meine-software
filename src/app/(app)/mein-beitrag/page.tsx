import type { Metadata } from "next";
import Link from "next/link";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { AREA_ICON } from "@/components/shared/area-icons";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { PageSection, PageStack } from "@/components/shared/page-section";
import { ToneBadge, type Tone } from "@/components/shared/status-badge";
import { TableCard } from "@/components/shared/table-card";
import { formatCalendarDate, formatEuroFromCents } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { GiroCode } from "@/modules/fees/components/giro-code";
import { getMyFees, type MyCharge } from "@/modules/fees/my-fees";
import { requirePageContext } from "@/server/tenancy/context";

export const metadata: Metadata = { title: "Mein Beitrag" };

/**
 * „Mein Beitrag“ (Etappe 21): Was das angemeldete Mitglied über seinen eigenen Beitrag wissen soll – Beitrag im laufenden
 * Zeitraum, offene und bezahlte Beiträge, Guthaben, Zahlweg und Lastschriftmandat, und wie es überweist. Für jedes Mitglied
 * (kein Finanzrecht nötig) – es gibt ausschließlich die eigenen Daten (`getMyFees`).
 */
export default async function MyFeesPage() {
  const ctx = await requirePageContext();
  const fees = await getMyFees(ctx);

  if (!fees)
    return (
      <PageStack>
        <PageHeader title="Mein Beitrag" />
        <EmptyState
          icon={<AREA_ICON.beitrag />}
          title="Kein Mitglied verknüpft"
          description="Dein Zugang ist mit keinem Mitglied des Vereins verbunden – deshalb gibt es hier keine Beiträge. Bei Fragen hilft der Vorstand."
        />
      </PageStack>
    );
  if (!fees.active)
    return (
      <PageStack>
        <PageHeader title="Mein Beitrag" description={fees.memberName} />
        <EmptyState
          icon={<AREA_ICON.beitrag />}
          title="Noch keine Beiträge"
          description="Dein Verein führt die Mitgliedsbeiträge (noch) nicht in VereinsFlow. Fragen zum Beitrag beantwortet der Vorstand."
        />
      </PageStack>
    );

  const debitCount = fees.charges.filter((c) => c.byDebit).length;
  return (
    <PageStack>
      <PageHeader
        title="Mein Beitrag"
        description={`${fees.memberName} · Zahlweg: ${fees.paymentMethod}`}
      />

      <section aria-label="Auf einen Blick" className="grid gap-3 sm:grid-cols-3">
        <Figure
          label="Offen"
          value={formatEuroFromCents(fees.open.cents)}
          detail={
            fees.open.count === 0
              ? "Alles bezahlt – danke!"
              : `${fees.open.count === 1 ? "1 Beitrag" : `${fees.open.count} Beiträge`}${fees.open.overdue > 0 ? `, davon ${fees.open.overdue} überfällig` : ""}`
          }
          tone={fees.open.overdue > 0 ? "bad" : fees.open.count === 0 ? "good" : undefined}
        />
        <Figure
          label="Guthaben"
          value={formatEuroFromCents(fees.creditCents)}
          detail={
            fees.creditCents > 0 ? "Wird mit dem nächsten Beitrag verrechnet." : "Kein Guthaben"
          }
        />
        <Figure
          label="Lastschrift"
          value={fees.mandate ? fees.mandate.ibanMasked : "kein Mandat"}
          detail={
            fees.mandate
              ? `Mandat ${fees.mandate.reference} vom ${formatCalendarDate(fees.mandate.signedOn)}${fees.mandate.expired ? " – abgelaufen, bitte neu unterschreiben" : ""}`
              : "Ein Lastschriftmandat bekommst du beim Vorstand."
          }
        />
      </section>

      <PageSection title={`Dein Beitrag ${fees.period.label}`}>
        <Card className="max-w-3xl">
          <CardContent className="grid gap-2 text-sm">
            {fees.own && (
              <div className="grid gap-0.5">
                <p>
                  <span className="text-lg font-semibold tabular-nums">
                    {formatEuroFromCents(fees.own.amountCents)}
                  </span>{" "}
                  für {fees.period.label}
                  {fees.own.paidByOther && ` – bezahlt von ${fees.own.payerName}`}
                </p>
                <p className="text-muted-foreground">So gerechnet: {fees.own.explanation}</p>
              </div>
            )}
            {fees.families.map((family) => (
              <p key={family.name}>
                Familienbeitrag „{family.name}“:{" "}
                <span className="font-semibold tabular-nums">
                  {formatEuroFromCents(family.amountCents)}
                </span>{" "}
                – {family.paidByMe ? "zahlst du" : `zahlt ${family.payerName}`}.
              </p>
            ))}
            {fees.exempt && <p>Beitragsfrei: {fees.exempt}.</p>}
            {fees.payer && !fees.own?.paidByOther && <p>Deine Beiträge zahlt {fees.payer}.</p>}
            {!fees.own && fees.families.length === 0 && !fees.exempt && (
              <p className="text-muted-foreground">
                Für diesen Zeitraum ist für dich kein Beitrag berechnet.
              </p>
            )}
          </CardContent>
        </Card>
      </PageSection>

      {(fees.transfer || debitCount > 0) && (
        <PageSection title="So zahlst du">
          <Card className="max-w-3xl">
            <CardContent className="grid gap-2 text-sm">
              {fees.transfer && (
                <>
                  <p>Bitte überweise den offenen Betrag:</p>
                  <dl className="grid gap-1 sm:grid-cols-[auto_1fr] sm:gap-x-4">
                    <dt className="text-muted-foreground">Empfänger</dt>
                    <dd className="font-medium break-words">{fees.transfer.recipient}</dd>
                    <dt className="text-muted-foreground">IBAN</dt>
                    <dd className="font-medium tabular-nums">
                      {fees.transfer.iban ?? "bekommst du beim Vorstand"}
                    </dd>
                    <dt className="text-muted-foreground">Verwendungszweck</dt>
                    <dd className="font-medium break-words tabular-nums">
                      {fees.transfer.reference}
                    </dd>
                  </dl>
                  <GiroCode
                    payload={fees.transfer.giroCode}
                    amountLabel={formatEuroFromCents(fees.transfer.amountCents)}
                    className="mt-2"
                  />
                </>
              )}
              {debitCount > 0 && (
                <p>
                  {debitCount === 1 ? "1 Beitrag wird" : `${debitCount} Beiträge werden`} per
                  Lastschrift von {fees.mandate?.ibanMasked} eingezogen – du musst nichts tun.
                </p>
              )}
            </CardContent>
          </Card>
        </PageSection>
      )}

      <PageSection title="Deine Beiträge" description="Die du zahlst – neueste zuerst.">
        {fees.charges.length === 0 ? (
          <p className="text-sm text-muted-foreground">Noch keine Beiträge.</p>
        ) : (
          <TableCard>
            <Table stack>
              <caption className="sr-only">Deine Beiträge, neueste zuerst</caption>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">Beitrag</TableHead>
                  <TableHead scope="col">Fällig</TableHead>
                  <TableHead scope="col" className="text-right">
                    Betrag
                  </TableHead>
                  <TableHead scope="col">Stand</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {fees.charges.map((charge) => (
                  <TableRow key={charge.id}>
                    <TableCell className="align-top whitespace-normal">
                      <p className="font-medium break-words">{charge.title}</p>
                      <p className="text-xs text-muted-foreground tabular-nums">{charge.number}</p>
                    </TableCell>
                    <TableCell label="Fällig" className="align-top tabular-nums">
                      {formatCalendarDate(charge.dueDate)}
                    </TableCell>
                    <TableCell
                      label="Betrag"
                      className="text-right align-top whitespace-nowrap tabular-nums"
                    >
                      {formatEuroFromCents(charge.amountCents)}
                      {charge.status === "OPEN" && charge.openCents !== charge.amountCents && (
                        <span className="block text-xs text-muted-foreground">
                          offen {formatEuroFromCents(charge.openCents)}
                        </span>
                      )}
                    </TableCell>
                    <TableCell label="Stand" className="align-top whitespace-normal">
                      <ChargeState charge={charge} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableCard>
        )}
      </PageSection>
      <p className="max-w-3xl text-sm text-muted-foreground">
        Stimmt etwas nicht? Wende dich an den Vorstand – oder schreib über{" "}
        <Link href="/hilfe" className="font-medium text-primary underline-offset-4 hover:underline">
          Hilfe &amp; Support
        </Link>
        .
      </p>
    </PageStack>
  );
}

function Figure({
  label,
  value,
  detail,
  tone,
}: {
  label: string;
  value: string;
  detail: string;
  tone?: "good" | "bad";
}) {
  return (
    <Card>
      <CardContent className="grid gap-1">
        <p className="text-sm text-muted-foreground">{label}</p>
        <p
          className={cn(
            "text-2xl font-semibold tabular-nums",
            tone === "good" && "text-emerald-700 dark:text-emerald-400",
            tone === "bad" && "text-destructive",
          )}
        >
          {value}
        </p>
        <p className="text-sm text-muted-foreground">{detail}</p>
      </CardContent>
    </Card>
  );
}

function ChargeState({ charge }: { charge: MyCharge }) {
  const paidOn = charge.payments.at(-1)?.receivedOn ?? null;
  const [label, tone]: [string, Tone] =
    charge.status === "PAID"
      ? [paidOn ? `bezahlt am ${formatCalendarDate(paidOn)}` : "bezahlt", "success"]
      : charge.status === "WRITTEN_OFF"
        ? ["ausgebucht", "neutral"]
        : charge.byDebit
          ? ["per Lastschrift", "neutral"]
          : charge.overdue
            ? ["überfällig", "danger"]
            : ["offen", "warning"];
  return <ToneBadge tone={tone}>{label}</ToneBadge>;
}
