import { todayCalendarDate } from "@/lib/dates";
import { buildGiroCode } from "@/lib/girocode";
import type { TenantContext } from "@/server/tenancy/context-core";
import { mandateExpired } from "@/modules/sepa/format";
import { creditorIban } from "@/modules/sepa/service";
import { creditByPayer } from "./credit";
import { chargeNumber } from "./run";
import { PAYMENT_METHOD_LABEL } from "./schemas";
import { billingPeriod, calculatePreview, loadFeeSettings } from "./service";

/**
 * „Mein Beitrag“ (Etappe 21, docs/adr/0021-mein-beitrag.md): Was ein Mitglied über seinen eigenen Beitrag wissen soll – was
 * es im laufenden Zeitraum zahlt (dieselbe Rechnung wie die Karte „Beitrag“ beim Mitglied), wer zahlt, welche Beiträge offen
 * und bezahlt sind, das Guthaben, sein Lastschriftmandat und wie es überweist. Ohne Finanzrecht: Es gibt ausschließlich das
 * eigene Mitglied des angemeldeten Kontos (`ctx.memberId`) – nie ein anderes, auch nicht über die Adresse. Offene und bezahlte
 * Beiträge sind die, die das Mitglied als Zahler hat (bei Familien also der Zahler der Familie).
 */

export interface MyCharge {
  id: string;
  number: string;
  title: string;
  dueDate: Date;
  amountCents: number;
  openCents: number;
  status: "OPEN" | "PAID" | "WRITTEN_OFF";
  overdue: boolean;
  /** Wird per Lastschrift eingezogen (Mandat gilt, nicht angehalten). */
  byDebit: boolean;
  payments: { receivedOn: Date; amountCents: number }[];
}

export interface MyFees {
  memberName: string;
  /** Der Verein führt Beiträge in VereinsFlow (Kassenbuch eingerichtet und Beitragsarten oder Beiträge vorhanden). */
  active: boolean;
  period: { label: string };
  /** Eigener Beitrag im laufenden Zeitraum (ohne Familie). */
  own: { amountCents: number; explanation: string; payerName: string; paidByOther: boolean } | null;
  /** Familienbeiträge, zu denen das Mitglied gehört. */
  families: { name: string; amountCents: number; payerName: string; paidByMe: boolean }[];
  /** Beitragsfrei (Grund). */
  exempt: string | null;
  /** Ein anderer zahlt die Beiträge dieses Mitglieds. */
  payer: string | null;
  paymentMethod: string;
  mandate: { reference: string; ibanMasked: string; signedOn: Date; expired: boolean } | null;
  open: { cents: number; count: number; overdue: number };
  creditCents: number;
  charges: MyCharge[];
  /** Für eine Überweisung: Empfänger, IBAN des Vereins (falls hinterlegt) und Verwendungszweck der offenen Beiträge. */
  transfer: {
    recipient: string;
    iban: string | null;
    reference: string;
    /** Offener Betrag aller Beiträge zum Überweisen (ohne Lastschrift-Fälle). */
    amountCents: number;
    /** Text des GiroCodes zum Scannen – nur mit IBAN und offenem Betrag. */
    giroCode: string | null;
  } | null;
}

const groupIban = (iban: string) => iban.replace(/(.{4})/g, "$1 ").trim();

function transferOf(
  recipient: string,
  iban: string | null,
  reference: string,
  amountCents: number,
) {
  return {
    recipient,
    iban: iban ? groupIban(iban) : null,
    reference,
    amountCents,
    giroCode:
      iban && amountCents > 0
        ? buildGiroCode({ name: recipient, iban, amountCents, reference })
        : null,
  };
}

export async function getMyFees(ctx: TenantContext): Promise<MyFees | null> {
  const memberId = ctx.memberId;
  if (!memberId) return null;
  const today = todayCalendarDate();
  const [member, settings, charges, credit, mandate, finance, club] = await Promise.all([
    ctx.db.member.findFirst({
      where: { id: memberId, deletedAt: null, anonymizedAt: null },
      select: {
        firstName: true,
        lastName: true,
        finance: {
          select: {
            paymentMethod: true,
            payer: { select: { firstName: true, lastName: true } },
          },
        },
      },
    }),
    loadFeeSettings(ctx.db, ctx.clubId),
    ctx.db.charge.findMany({
      where: { payerMemberId: memberId, status: { in: ["OPEN", "PAID", "WRITTEN_OFF"] } },
      orderBy: [{ dueDate: "desc" }, { year: "desc" }, { number: "desc" }],
      take: 40,
      select: {
        id: true,
        year: true,
        number: true,
        title: true,
        dueDate: true,
        amountCents: true,
        paidCents: true,
        writtenOffCents: true,
        status: true,
        paymentMethod: true,
        collectionHold: true,
        allocations: {
          where: { releasedAt: null },
          orderBy: { createdAt: "asc" },
          select: { amountCents: true, payment: { select: { receivedOn: true } } },
        },
      },
    }),
    creditByPayer(ctx.db, [memberId]),
    ctx.db.sepaMandate.findFirst({
      where: { memberId, status: "ACTIVE" },
      select: { reference: true, ibanMasked: true, signedOn: true, lastCollectedOn: true },
    }),
    ctx.db.financeSettings.findUnique({
      where: { clubId: ctx.clubId },
      select: { sepaCreditorName: true },
    }),
    ctx.db.club.findFirst({ select: { name: true } }),
  ]);
  if (!member) return null;

  const period = billingPeriod(settings.feeInterval, today);
  const { preview, feeTypeCount } = settings.stored
    ? await calculatePreview(ctx.db, settings, period, { memberId })
    : { preview: null, feeTypeCount: 0 };
  const own = preview?.charges.find((c) => c.family === null && c.memberId === memberId) ?? null;
  const families = (preview?.charges ?? []).filter((c) => c.family !== null);

  const mandateValid = mandate !== null && !mandateExpired(mandate, today);
  const rows: MyCharge[] = charges.map((c) => {
    const open = c.status === "OPEN" ? c.amountCents - c.paidCents - c.writtenOffCents : 0;
    return {
      id: c.id,
      number: chargeNumber(c.year, c.number),
      title: c.title,
      dueDate: c.dueDate,
      amountCents: c.amountCents,
      openCents: open,
      status: c.status as MyCharge["status"],
      overdue: c.status === "OPEN" && c.dueDate.getTime() < today.getTime(),
      byDebit:
        c.status === "OPEN" &&
        c.paymentMethod === "DIRECT_DEBIT" &&
        mandateValid &&
        !c.collectionHold,
      payments: c.allocations.map((a) => ({
        receivedOn: a.payment.receivedOn,
        amountCents: a.amountCents,
      })),
    };
  });
  const openRows = rows.filter((r) => r.status === "OPEN" && r.openCents > 0);
  const toTransfer = openRows.filter((r) => !r.byDebit);
  // IBAN des Vereins nur für eine Überweisung – sie ist die des Vereins, keine Angabe über das Mitglied.
  const iban =
    toTransfer.length > 0
      ? await ctx.db.$transaction(async (tx) => creditorIban(tx, ctx.clubId))
      : null;
  const name = `${member.firstName} ${member.lastName}`;
  return {
    memberName: name,
    active: settings.stored && (feeTypeCount > 0 || rows.length > 0),
    period: { label: period.label },
    own: own
      ? {
          amountCents: own.amountCents,
          explanation: own.explanation,
          payerName: own.payerName,
          paidByOther: own.payerMemberId !== memberId,
        }
      : null,
    families: families.map((f) => ({
      name: f.memberName,
      amountCents: f.amountCents,
      payerName: f.payerName,
      paidByMe: f.payerMemberId === memberId,
    })),
    exempt: preview?.exempt.find((e) => e.memberId === memberId)?.reason ?? null,
    payer: member.finance?.payer
      ? `${member.finance.payer.firstName} ${member.finance.payer.lastName}`
      : null,
    paymentMethod: PAYMENT_METHOD_LABEL[member.finance?.paymentMethod ?? "TRANSFER"],
    mandate: mandate
      ? {
          reference: mandate.reference,
          ibanMasked: mandate.ibanMasked,
          signedOn: mandate.signedOn,
          expired: !mandateValid,
        }
      : null,
    open: {
      cents: openRows.reduce((sum, r) => sum + r.openCents, 0),
      count: openRows.length,
      overdue: openRows.filter((r) => r.overdue).length,
    },
    creditCents: credit.get(memberId) ?? 0,
    charges: rows,
    transfer:
      toTransfer.length > 0
        ? transferOf(
            finance?.sepaCreditorName ?? club?.name ?? "",
            iban,
            toTransfer.map((r) => r.number).join(", "),
            toTransfer.reduce((sum, r) => sum + r.openCents, 0),
          )
        : null,
  };
}
