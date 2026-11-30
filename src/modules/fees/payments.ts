import type { FinanceAccountKind } from "@/generated/prisma/enums";
import {
  formatCalendarDate,
  formatEuroFromCents,
  parseCalendarDate,
  toDateInputValue,
  todayCalendarDate,
} from "@/lib/dates";
import { parseEuroToCents } from "@/lib/money";
import { parseInput } from "@/server/action";
import { recordAudit } from "@/server/audit/audit";
import type { TenantDb, TenantTx } from "@/server/db/tenant";
import { conflict, notFound, validationFailed } from "@/server/errors";
import { auditActor, type TenantContext } from "@/server/tenancy/context-core";
import { assertFinance } from "@/modules/finance/access";
import { LONG_TX, insertEntry, systemCategoryId } from "@/modules/finance/ledger";
import { entryNumber } from "@/modules/finance/ledger-format";
import { creditByPayer } from "./credit";
import { feeCategoryIds, feeShareOf, lockCharges } from "./ledger-hooks";
import {
  paymentDescription,
  paymentParts,
  planPayment,
  type ChargeLineRef,
  type CreditRef,
  type PaymentPlan,
} from "./payment-plan";
import { chargeNumber } from "./run";
import {
  allocationReleaseSchema,
  creditApplySchema,
  entryPaymentSchema,
  paymentRecordSchema,
} from "./schemas";

/**
 * Zahlungen auf Beiträge (Etappe 8, docs/adr/0014-zahlungen.md).
 *
 *  - „Zahlung erfassen“: Das Geld wird als Einnahme gebucht (Kategorien aus den Zeilen der bezahlten Beiträge, ein Rest als
 *    „Mitgliedsbeiträge – Guthaben“) und den offenen Beiträgen des Zahlers zugeordnet; der gewählte Beitrag zuerst, dann nach
 *    Fälligkeit. Was übrig bleibt, ist Guthaben.
 *  - „Guthaben verrechnen“: Guthaben geht an offene Beiträge desselben Zahlers – ohne neue Buchung (das Geld steht schon im
 *    Kassenbuch).
 *  - „Zahlung lösen“: Eine Zuordnung gilt nicht mehr; der Beitrag ist wieder offen, das Geld Guthaben.
 *  - „Beiträgen zuordnen“: Eine schon gebuchte Einnahme (Kategorie Mitgliedsbeiträge o. ä.) wird zur Zahlung eines Zahlers.
 *  - Storno der Buchung im Kassenbuch: Die Datenbank hebt die Zahlung auf, die Beiträge sind wieder offen.
 *
 * Zahlungsstand und Status der Beiträge setzt allein die Datenbank aus den Zuordnungen (Trigger der Migration
 * `fee_payments`). Alles, was Zuordnungen ändert, nimmt zuerst die Sperre „Beiträge“ (`lockCharges`).
 */

// ---------------------------------------------------------------------------------------------
// Bausteine
// ---------------------------------------------------------------------------------------------

type Db = TenantDb | TenantTx;

interface OpenCharge {
  id: string;
  number: string;
  title: string;
  debtorName: string;
  dueDate: Date;
  amountCents: number;
  paidCents: number;
  lines: ChargeLineRef[];
}

/** Offene Beiträge eines Zahlers in der Reihenfolge, in der sie bezahlt werden: der gewählte zuerst, dann nach Fälligkeit. */
async function openChargesOf(db: Db, payerMemberId: string, firstId?: string) {
  const rows = await db.charge.findMany({
    where: { payerMemberId, status: "OPEN" },
    select: {
      id: true,
      year: true,
      number: true,
      title: true,
      debtorName: true,
      dueDate: true,
      amountCents: true,
      paidCents: true,
      lines: {
        orderBy: { position: "asc" },
        select: { categoryId: true, departmentId: true, amountCents: true },
      },
    },
    orderBy: [{ dueDate: "asc" }, { year: "asc" }, { number: "asc" }],
  });
  const charges: OpenCharge[] = rows.map((row) => ({
    id: row.id,
    number: chargeNumber(row.year, row.number),
    title: row.title,
    debtorName: row.debtorName,
    dueDate: row.dueDate,
    amountCents: row.amountCents,
    paidCents: row.paidCents,
    lines: row.lines,
  }));
  if (!firstId) return charges;
  const first = charges.find((c) => c.id === firstId);
  return first ? [first, ...charges.filter((c) => c.id !== firstId)] : charges;
}

/** Guthaben eines Zahlers je Zahlung (nicht zugeordneter Teil), älteste zuerst. */
async function creditsOf(db: Db, payerMemberId: string): Promise<CreditRef[]> {
  const payments = await db.feePayment.findMany({
    where: { payerMemberId, reversedAt: null },
    select: {
      id: true,
      amountCents: true,
      allocations: { where: { releasedAt: null }, select: { amountCents: true } },
    },
    orderBy: [{ receivedOn: "asc" }, { createdAt: "asc" }],
  });
  return payments
    .map((payment) => ({
      paymentId: payment.id,
      freeCents:
        payment.amountCents - payment.allocations.reduce((sum, a) => sum + a.amountCents, 0),
    }))
    .filter((credit) => credit.freeCents > 0);
}

const memberName = (member: { firstName: string; lastName: string }) =>
  `${member.firstName} ${member.lastName}`.trim();

/** Eigenbeleg der Buchung: Die Beiträge stehen mit Nummer im Programm; der Zahlungsnachweis je nach Konto. */
function receiptNote(kind: FinanceAccountKind, numbers: string[]): string {
  const what =
    numbers.length === 0
      ? "Vorauszahlung auf Beiträge (Guthaben)"
      : numbers.length <= 6
        ? `Zahlung auf ${numbers.length === 1 ? "Beitrag" : "Beiträge"} ${numbers.join(", ")}`
        : `Zahlung auf ${numbers.length} Beiträge (${numbers[0]} bis ${numbers[numbers.length - 1]})`;
  const proof =
    kind === "BANK"
      ? "Zahlungseingang laut Kontoauszug"
      : kind === "CASH"
        ? "bar erhalten"
        : "Zahlungseingang laut Kontoübersicht";
  return `${what} – Forderung im Programm, ${proof}.`;
}

/** Zuordnungen eines Plans anlegen (Guthaben zuerst). Die Datenbank prüft Zahler, offenen Betrag und Zahlung. */
async function allocate(
  tx: TenantTx,
  ctx: TenantContext,
  plan: PaymentPlan,
  newPaymentId: string | null,
): Promise<void> {
  const data = [
    ...plan.fromCredit.map((part) => ({
      clubId: ctx.clubId,
      paymentId: part.paymentId,
      chargeId: part.chargeId,
      amountCents: part.cents,
      fromCredit: true,
      createdById: ctx.userId,
    })),
    ...(newPaymentId
      ? plan.fromPayment.map((part) => ({
          clubId: ctx.clubId,
          paymentId: newPaymentId,
          chargeId: part.chargeId,
          amountCents: part.cents,
          fromCredit: false,
          createdById: ctx.userId,
        }))
      : []),
  ];
  if (data.length > 0) await tx.chargeAllocation.createMany({ data });
}

// ---------------------------------------------------------------------------------------------
// Zahlung erfassen
// ---------------------------------------------------------------------------------------------

export interface RecordedPayment {
  entryId: string;
  entryLabel: string;
  /** Beiträge, die jetzt ganz bezahlt sind. */
  paidNumbers: string[];
  /** Beiträge, die (noch) teilweise offen sind. */
  partNumbers: string[];
  /** Neues Guthaben aus dieser Zahlung. */
  restCents: number;
  creditUsedCents: number;
}

/**
 * Geld eines Zahlers kam an: buchen, den offenen Beiträgen zuordnen, Rest als Guthaben. Mit `useCredit` wird vorhandenes
 * Guthaben zuerst verrechnet. Eine Transaktion: Buchung, Eigenbeleg, Zahlung, Zuordnungen – oder nichts.
 */
export async function recordPayment(ctx: TenantContext, input: unknown): Promise<RecordedPayment> {
  assertFinance(ctx, "finance:manage");
  const data = parseInput(paymentRecordSchema, input);
  return ctx.db.$transaction(async (tx) => {
    await lockCharges(tx, ctx.clubId);
    return bookFeePaymentInTx(tx, ctx, {
      payerMemberId: data.payerMemberId,
      chargeId: data.chargeId,
      amountCents: parseEuroToCents(data.amount)!,
      bookingDate: parseCalendarDate(data.bookingDate)!,
      accountId: data.accountId,
      useCredit: data.useCredit,
    });
  }, LONG_TX);
}

/**
 * Kern von „Zahlung erfassen“ in einer offenen Transaktion (auch für Umsätze vom Kontoauszug, Etappe 9). Wer das aufruft,
 * hat die Sperre „Beiträge“ (`lockCharges`) schon genommen.
 */
export async function bookFeePaymentInTx(
  tx: TenantTx,
  ctx: TenantContext,
  data: {
    payerMemberId: string;
    chargeId?: string;
    amountCents: number;
    bookingDate: Date;
    accountId: string;
    useCredit: boolean;
  },
): Promise<RecordedPayment> {
  const { amountCents, bookingDate } = data;
  const payer = await tx.member.findFirst({
    where: { id: data.payerMemberId },
    select: { id: true, firstName: true, lastName: true },
  });
  if (!payer) throw notFound("Der Zahler");
  const account = await tx.financeAccount.findFirst({
    where: { id: data.accountId, archivedAt: null },
    select: { id: true, kind: true },
  });
  if (!account) throw validationFailed({ accountId: ["Bitte wähle ein Konto."] });
  const charges = await openChargesOf(tx, payer.id, data.chargeId);
  if (data.chargeId && charges[0]?.id !== data.chargeId)
    throw conflict("Dieser Beitrag ist nicht mehr offen – bitte lade die Seite neu.");
  const credits = data.useCredit ? await creditsOf(tx, payer.id) : [];
  const plan = planPayment({
    charges: charges.map((c) => ({ id: c.id, openCents: c.amountCents - c.paidCents })),
    credits,
    useCredit: data.useCredit,
    amountCents,
  });

  // Kategorien der Buchung: je Beitrag aus seinen Zeilen (Teilzahlungen der Reihe nach), ein Rest als Guthaben.
  const byId = new Map(charges.map((c) => [c.id, c]));
  const paidBefore = new Map(charges.map((c) => [c.id, c.paidCents]));
  for (const part of plan.fromCredit)
    paidBefore.set(part.chargeId, paidBefore.get(part.chargeId)! + part.cents);
  const fees = await systemCategoryId(tx, "FEES");
  const lines: {
    categoryId: string;
    departmentId: string | null;
    amountCents: number;
    note: string;
  }[] = [];
  for (const part of plan.fromPayment) {
    const charge = byId.get(part.chargeId)!;
    const parts = paymentParts(charge.lines, paidBefore.get(charge.id)!, part.cents);
    const covered = parts.reduce((sum, p) => sum + p.cents, 0);
    for (const p of parts)
      lines.push({
        categoryId: p.categoryId,
        departmentId: p.departmentId,
        amountCents: p.cents,
        note: charge.number,
      });
    // Sicherheitsnetz: Die Zeilen ergeben immer den Betrag (sonst der Rest als Mitgliedsbeitrag).
    if (covered < part.cents)
      lines.push({
        categoryId: fees,
        departmentId: null,
        amountCents: part.cents - covered,
        note: charge.number,
      });
  }
  if (plan.restCents > 0)
    lines.push({
      categoryId: fees,
      departmentId: null,
      amountCents: plan.restCents,
      note: "Guthaben",
    });

  const payerName = memberName(payer);
  const paidCharges = plan.fromPayment.map((part) => byId.get(part.chargeId)!);
  const entry = await insertEntry(tx, ctx, {
    accountId: account.id,
    bookingDate,
    kind: "STANDARD",
    description: paymentDescription(paidCharges, plan.restCents),
    counterpartyName: payerName.slice(0, 140),
    counterpartyMemberId: payer.id,
    lines,
  });
  const entryLabel = entryNumber(entry.year, entry.number);
  await tx.ledgerAttachment.create({
    data: {
      clubId: ctx.clubId,
      entryId: entry.id,
      note: receiptNote(
        account.kind,
        paidCharges.map((c) => c.number),
      ),
      attachedById: ctx.userId,
    },
  });
  const payment = await tx.feePayment.create({
    data: {
      clubId: ctx.clubId,
      entryId: entry.id,
      payerMemberId: payer.id,
      payerName,
      amountCents,
      receivedOn: bookingDate,
      createdById: ctx.userId,
    },
    select: { id: true },
  });
  await allocate(tx, ctx, plan, payment.id);

  // Stand danach: ganz bezahlt bzw. noch teilweise offen (aus dem Plan – die Datenbank hat ihn eben bestätigt).
  const touched = new Map<string, number>();
  for (const part of [...plan.fromCredit, ...plan.fromPayment])
    touched.set(part.chargeId, (touched.get(part.chargeId) ?? 0) + part.cents);
  const paidNumbers: string[] = [];
  const partNumbers: string[] = [];
  for (const [id, cents] of touched) {
    const charge = byId.get(id)!;
    (charge.paidCents + cents === charge.amountCents ? paidNumbers : partNumbers).push(
      charge.number,
    );
  }
  const summary = [
    `${formatEuroFromCents(amountCents)} von ${payerName} am ${formatCalendarDate(bookingDate)} (Buchung ${entryLabel})`,
    paidNumbers.length > 0 ? `bezahlt: ${paidNumbers.join(", ")}` : null,
    partNumbers.length > 0 ? `teilweise: ${partNumbers.join(", ")}` : null,
    plan.creditUsedCents > 0
      ? `Guthaben verrechnet: ${formatEuroFromCents(plan.creditUsedCents)}`
      : null,
    plan.restCents > 0 ? `neues Guthaben: ${formatEuroFromCents(plan.restCents)}` : null,
  ]
    .filter(Boolean)
    .join("; ");
  await recordAudit(tx, auditActor(ctx), {
    action: "finance.payment_recorded",
    entityType: "FeePayment",
    entityId: payment.id,
    summary: `Zahlung erfasst: ${summary}`.slice(0, 500),
  });
  return {
    entryId: entry.id,
    entryLabel,
    paidNumbers,
    partNumbers,
    restCents: plan.restCents,
    creditUsedCents: plan.creditUsedCents,
  };
}

// ---------------------------------------------------------------------------------------------
// Guthaben verrechnen, Zahlung lösen
// ---------------------------------------------------------------------------------------------

/** Guthaben eines Zahlers mit seinen offenen Beiträgen verrechnen (in der Transaktion). Liefert die verrechneten Cent. */
async function applyCreditOf(
  tx: TenantTx,
  ctx: TenantContext,
  payerMemberId: string,
): Promise<{ cents: number; numbers: string[] }> {
  const [charges, credits] = await Promise.all([
    openChargesOf(tx, payerMemberId),
    creditsOf(tx, payerMemberId),
  ]);
  if (charges.length === 0 || credits.length === 0) return { cents: 0, numbers: [] };
  const plan = planPayment({
    charges: charges.map((c) => ({ id: c.id, openCents: c.amountCents - c.paidCents })),
    credits,
    useCredit: true,
    amountCents: 0,
  });
  if (plan.creditUsedCents === 0) return { cents: 0, numbers: [] };
  await allocate(tx, ctx, plan, null);
  const numbers = [...new Set(plan.fromCredit.map((p) => p.chargeId))].map(
    (id) => charges.find((c) => c.id === id)!.number,
  );
  return { cents: plan.creditUsedCents, numbers };
}

/**
 * „Guthaben verrechnen“: für einen Zahler oder für alle, die Guthaben und offene Beiträge haben. Ohne neue Buchung.
 */
export async function applyCredit(
  ctx: TenantContext,
  input: unknown,
): Promise<{ payers: number; cents: number }> {
  assertFinance(ctx, "finance:manage");
  const data = parseInput(creditApplySchema, input);
  return ctx.db.$transaction(async (tx) => {
    await lockCharges(tx, ctx.clubId);
    const credit = await creditByPayer(tx, data.payerMemberId ? [data.payerMemberId] : undefined);
    const payerIds = [...credit.keys()].sort();
    let payers = 0;
    let cents = 0;
    for (const payerMemberId of payerIds) {
      const result = await applyCreditOf(tx, ctx, payerMemberId);
      if (result.cents === 0) continue;
      payers += 1;
      cents += result.cents;
      await recordAudit(tx, auditActor(ctx), {
        action: "finance.credit_applied",
        entityType: "Member",
        entityId: payerMemberId,
        summary: `Guthaben verrechnet: ${formatEuroFromCents(result.cents)} mit ${result.numbers.join(", ")}`,
      });
    }
    if (data.payerMemberId && payers === 0)
      throw conflict(
        "Hier gibt es nichts zu verrechnen – kein Guthaben oder kein offener Beitrag.",
      );
    return { payers, cents };
  }, LONG_TX);
}

/** „Zahlung lösen“: Die Zuordnung gilt nicht mehr (mit Grund); der Beitrag ist wieder offen, das Geld Guthaben. */
export async function releaseAllocation(ctx: TenantContext, input: unknown): Promise<void> {
  assertFinance(ctx, "finance:manage");
  const data = parseInput(allocationReleaseSchema, input);
  await ctx.db.$transaction(async (tx) => {
    await lockCharges(tx, ctx.clubId);
    const allocation = await tx.chargeAllocation.findFirst({
      where: { id: data.id },
      select: {
        id: true,
        amountCents: true,
        releasedAt: true,
        charge: { select: { year: true, number: true, payerName: true, status: true } },
      },
    });
    if (!allocation) throw notFound("Die Zahlung");
    if (allocation.releasedAt) throw conflict("Diese Zahlung ist schon gelöst.");
    await tx.chargeAllocation.update({
      where: { id: allocation.id },
      data: { releasedAt: new Date(), releasedById: ctx.userId, releaseReason: data.reason },
    });
    const number = chargeNumber(allocation.charge.year, allocation.charge.number);
    await recordAudit(tx, auditActor(ctx), {
      action: "finance.allocation_released",
      entityType: "ChargeAllocation",
      entityId: allocation.id,
      summary: `Zahlung über ${formatEuroFromCents(allocation.amountCents)} von Beitrag ${number} gelöst – wird Guthaben von ${allocation.charge.payerName}: ${data.reason}`,
    });
  });
}

// ---------------------------------------------------------------------------------------------
// Schon gebuchte Einnahme als Zahlung
// ---------------------------------------------------------------------------------------------

/**
 * Kassenbuch „⋯“ → „Beiträgen zuordnen“: Eine schon gebuchte Einnahme (z. B. eine Überweisung, als „Mitgliedsbeiträge“
 * gebucht) wird zur Zahlung des gewählten Zahlers – sein Beitragsteil bezahlt die offenen Beiträge nach Fälligkeit, der Rest
 * wird Guthaben. Gebucht wird nichts (geht deshalb auch in abgeschlossenen Monaten).
 */
export async function assignEntryAsPayment(
  ctx: TenantContext,
  input: unknown,
): Promise<{ paidNumbers: string[]; restCents: number }> {
  assertFinance(ctx, "finance:manage");
  const data = parseInput(entryPaymentSchema, input);
  return ctx.db.$transaction(async (tx) => {
    await lockCharges(tx, ctx.clubId);
    const entry = await tx.ledgerEntry.findFirst({
      where: { id: data.entryId },
      select: {
        id: true,
        year: true,
        number: true,
        kind: true,
        amountCents: true,
        bookingDate: true,
        reversedBy: { select: { id: true } },
        feePayments: { where: { reversedAt: null }, select: { id: true } },
        lines: { select: { categoryId: true, amountCents: true } },
      },
    });
    if (!entry) throw notFound("Die Buchung");
    if (entry.kind !== "STANDARD" || entry.amountCents <= 0 || entry.reversedBy)
      throw conflict("Nur eine geltende Einnahme lässt sich Beiträgen zuordnen.");
    if (entry.feePayments.length > 0)
      throw conflict("Diese Einnahme ist schon eine Zahlung auf Beiträge.");
    const share = feeShareOf(entry.lines, await feeCategoryIds(tx));
    if (share === 0)
      throw conflict(
        "In dieser Einnahme ist kein Beitragsgeld (Kategorie „Mitgliedsbeiträge“ oder die einer Beitragsart).",
      );
    const payer = await tx.member.findFirst({
      where: { id: data.payerMemberId },
      select: { id: true, firstName: true, lastName: true },
    });
    if (!payer) throw validationFailed({ payerMemberId: ["Bitte wähle, wer gezahlt hat."] });
    const charges = await openChargesOf(tx, payer.id);
    const plan = planPayment({
      charges: charges.map((c) => ({ id: c.id, openCents: c.amountCents - c.paidCents })),
      credits: [],
      useCredit: false,
      amountCents: share,
    });
    const payerName = memberName(payer);
    const payment = await tx.feePayment.create({
      data: {
        clubId: ctx.clubId,
        entryId: entry.id,
        payerMemberId: payer.id,
        payerName,
        amountCents: share,
        receivedOn: entry.bookingDate,
        createdById: ctx.userId,
      },
      select: { id: true },
    });
    await allocate(tx, ctx, plan, payment.id);
    const paidNumbers = plan.fromPayment.map(
      (part) => charges.find((c) => c.id === part.chargeId)!.number,
    );
    const label = entryNumber(entry.year, entry.number);
    await recordAudit(tx, auditActor(ctx), {
      action: "finance.payment_recorded",
      entityType: "FeePayment",
      entityId: payment.id,
      summary:
        `Buchung ${label} als Zahlung von ${payerName} zugeordnet (${formatEuroFromCents(share)})${paidNumbers.length > 0 ? `: ${paidNumbers.join(", ")}` : ""}${plan.restCents > 0 ? `; Guthaben ${formatEuroFromCents(plan.restCents)}` : ""}`.slice(
          0,
          500,
        ),
    });
    return { paidNumbers, restCents: plan.restCents };
  }, LONG_TX);
}

// ---------------------------------------------------------------------------------------------
// Lesen
// ---------------------------------------------------------------------------------------------

export interface PaymentDialogData {
  payer: { id: string; name: string };
  /** Offene Beiträge des Zahlers in Zahlreihenfolge (der gewählte zuerst). */
  charges: {
    id: string;
    number: string;
    title: string;
    debtorName: string;
    dueDate: string;
    openCents: number;
  }[];
  credits: CreditRef[];
  creditCents: number;
  accounts: { value: string; label: string; kind: FinanceAccountKind }[];
  defaultAccountId: string;
  today: string;
  /** Frühestes Buchungsdatum („JJJJ-MM-TT“): Beginn des Kassenbuchs bzw. Tag nach dem letzten Abschluss. */
  minDate: string;
  /** Betrag, der vorgeschlagen wird: der offene Betrag des gewählten Beitrags (sonst aller offenen). */
  suggestedCents: number;
}

/**
 * Daten für „Zahlung erfassen“ – zu einem Beitrag (sein Zahler) oder zu einem Zahler. `null`, solange das Kassenbuch nicht
 * eingerichtet ist.
 */
export async function getPaymentDialogData(
  ctx: TenantContext,
  target: { chargeId?: string; payerMemberId?: string },
): Promise<PaymentDialogData | null> {
  assertFinance(ctx, "finance:manage");
  const settings = await ctx.db.financeSettings.findUnique({ where: { clubId: ctx.clubId } });
  if (!settings) return null;
  let payerId = target.payerMemberId;
  let method: string | null = null;
  if (target.chargeId) {
    const charge = await ctx.db.charge.findFirst({
      where: { id: target.chargeId },
      select: { payerMemberId: true, status: true, paymentMethod: true },
    });
    if (!charge) throw notFound("Der Beitrag");
    if (charge.status !== "OPEN") throw conflict("Dieser Beitrag ist nicht mehr offen.");
    payerId = charge.payerMemberId;
    method = charge.paymentMethod;
  }
  if (!payerId) throw notFound("Der Zahler");
  const [payer, charges, credits, accounts] = await Promise.all([
    ctx.db.member.findFirst({
      where: { id: payerId },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        finance: { select: { paymentMethod: true } },
      },
    }),
    openChargesOf(ctx.db, payerId, target.chargeId),
    creditsOf(ctx.db, payerId),
    ctx.db.financeAccount.findMany({
      where: { archivedAt: null },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true, kind: true, isDefault: true },
    }),
  ]);
  if (!payer) throw notFound("Der Zahler");
  method ??= payer.finance?.paymentMethod ?? "TRANSFER";
  const preferred =
    (method === "CASH" ? accounts.find((a) => a.kind === "CASH") : undefined) ??
    accounts.find((a) => a.isDefault) ??
    accounts[0];
  if (!preferred) throw conflict("Im Kassenbuch gibt es kein aktives Konto.");
  const today = todayCalendarDate();
  const minDate = settings.closedThrough
    ? new Date(settings.closedThrough.getTime() + 86_400_000)
    : settings.ledgerStartDate;
  const open = charges.map((c) => ({
    id: c.id,
    number: c.number,
    title: c.title,
    debtorName: c.debtorName,
    dueDate: toDateInputValue(c.dueDate),
    openCents: c.amountCents - c.paidCents,
  }));
  return {
    payer: { id: payer.id, name: memberName(payer) },
    charges: open,
    credits,
    creditCents: credits.reduce((sum, c) => sum + c.freeCents, 0),
    accounts: accounts.map((a) => ({ value: a.id, label: a.name, kind: a.kind })),
    defaultAccountId: preferred.id,
    today: toDateInputValue(today),
    minDate: toDateInputValue(minDate),
    suggestedCents: target.chargeId
      ? (open[0]?.openCents ?? 0)
      : open.reduce((sum, c) => sum + c.openCents, 0),
  };
}

export interface ChargePaymentRow {
  id: string;
  amountCents: number;
  /** Tag des Geldeingangs. */
  receivedOn: Date;
  /** Später aus Guthaben verrechnet (am `createdAt`). */
  fromCredit: boolean;
  createdAt: Date;
  entry: { id: string; label: string; accountName: string };
  releasedAt: Date | null;
  releaseReason: string | null;
}

/** Zahlungen eines Beitrags (auch gelöste), älteste zuerst – für die Seite des Beitrags. */
export async function listChargePayments(
  ctx: TenantContext,
  chargeId: string,
): Promise<ChargePaymentRow[]> {
  assertFinance(ctx, "finance:read");
  const rows = await ctx.db.chargeAllocation.findMany({
    where: { chargeId },
    // Guthaben und neues Geld derselben Zahlung entstehen im selben Augenblick – das Guthaben zuerst (so wurde verteilt).
    orderBy: [{ createdAt: "asc" }, { fromCredit: "desc" }, { id: "asc" }],
    select: {
      id: true,
      amountCents: true,
      fromCredit: true,
      createdAt: true,
      releasedAt: true,
      releaseReason: true,
      payment: {
        select: {
          receivedOn: true,
          entry: {
            select: { id: true, year: true, number: true, account: { select: { name: true } } },
          },
        },
      },
    },
  });
  return rows.map((row) => ({
    id: row.id,
    amountCents: row.amountCents,
    receivedOn: row.payment.receivedOn,
    fromCredit: row.fromCredit,
    createdAt: row.createdAt,
    entry: {
      id: row.payment.entry.id,
      label: entryNumber(row.payment.entry.year, row.payment.entry.number),
      accountName: row.payment.entry.account.name,
    },
    releasedAt: row.releasedAt,
    releaseReason: row.releaseReason,
  }));
}

export interface PayerBalance {
  creditCents: number;
  openCount: number;
  openCents: number;
}

/** Guthaben und offene Beiträge eines Zahlers (Karte „Beitrag“, Seite des Beitrags). */
export async function payerBalance(
  ctx: TenantContext,
  payerMemberId: string,
): Promise<PayerBalance> {
  assertFinance(ctx, "finance:read");
  const [credit, open] = await Promise.all([
    creditByPayer(ctx.db, [payerMemberId]),
    ctx.db.charge.aggregate({
      where: { payerMemberId, status: "OPEN" },
      _count: { _all: true },
      _sum: { amountCents: true, paidCents: true },
    }),
  ]);
  return {
    creditCents: credit.get(payerMemberId) ?? 0,
    openCount: open._count._all,
    openCents: (open._sum.amountCents ?? 0) - (open._sum.paidCents ?? 0),
  };
}

/** Zahler, deren Guthaben sich mit offenen Beiträgen verrechnen lässt (Liste „Offene Beiträge“, „Das steht an“). */
export async function creditToApply(
  ctx: TenantContext,
): Promise<{ payers: number; cents: number; totalCreditCents: number }> {
  assertFinance(ctx, "finance:read");
  const credit = await creditByPayer(ctx.db);
  if (credit.size === 0) return { payers: 0, cents: 0, totalCreditCents: 0 };
  const open = await ctx.db.charge.groupBy({
    by: ["payerMemberId"],
    where: { status: "OPEN", payerMemberId: { in: [...credit.keys()] } },
    _sum: { amountCents: true, paidCents: true },
  });
  let payers = 0;
  let cents = 0;
  for (const row of open) {
    const openCents = (row._sum.amountCents ?? 0) - (row._sum.paidCents ?? 0);
    const usable = Math.min(openCents, credit.get(row.payerMemberId) ?? 0);
    if (usable <= 0) continue;
    payers += 1;
    cents += usable;
  }
  return {
    payers,
    cents,
    totalCreditCents: [...credit.values()].reduce((sum, c) => sum + c, 0),
  };
}

export interface EntryPaymentDialogData {
  entry: {
    id: string;
    label: string;
    description: string;
    bookingDate: Date;
    accountName: string;
    amountCents: number;
    /** Beitragsgeld in dieser Einnahme (Zeilen in Beitrags-Kategorien). */
    feeCents: number;
    counterpartyName: string | null;
  };
  /** Vorschlag: das Mitglied an der Buchung. */
  suggestedPayerId: string | null;
  /** Alle Mitglieder (ohne Ausgetretene vor Beginn des Kassenbuchs) mit ihren offenen Beiträgen. */
  payers: { value: string; label: string; openCents: number; openCount: number }[];
}

/** Daten für „Beiträgen zuordnen“ (Kassenbuch „⋯“). */
export async function getEntryPaymentDialogData(
  ctx: TenantContext,
  entryId: string,
): Promise<EntryPaymentDialogData> {
  assertFinance(ctx, "finance:manage");
  const entry = await ctx.db.ledgerEntry.findFirst({
    where: { id: entryId },
    select: {
      id: true,
      year: true,
      number: true,
      kind: true,
      description: true,
      bookingDate: true,
      amountCents: true,
      counterpartyName: true,
      counterpartyMemberId: true,
      account: { select: { name: true } },
      reversedBy: { select: { id: true } },
      feePayments: { where: { reversedAt: null }, select: { id: true } },
      lines: { select: { categoryId: true, amountCents: true } },
    },
  });
  if (!entry) throw notFound("Die Buchung");
  if (
    entry.kind !== "STANDARD" ||
    entry.amountCents <= 0 ||
    entry.reversedBy ||
    entry.feePayments.length > 0
  )
    throw conflict("Diese Buchung lässt sich nicht (mehr) Beiträgen zuordnen.");
  const [categories, members, open] = await Promise.all([
    feeCategoryIds(ctx.db),
    ctx.db.member.findMany({
      where: { deletedAt: null, anonymizedAt: null },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
      select: { id: true, firstName: true, lastName: true, status: true },
    }),
    ctx.db.charge.groupBy({
      by: ["payerMemberId"],
      where: { status: "OPEN" },
      _count: { _all: true },
      _sum: { amountCents: true, paidCents: true },
    }),
  ]);
  const openBy = new Map(
    open.map((row) => [
      row.payerMemberId,
      {
        cents: (row._sum.amountCents ?? 0) - (row._sum.paidCents ?? 0),
        count: row._count._all,
      },
    ]),
  );
  return {
    entry: {
      id: entry.id,
      label: entryNumber(entry.year, entry.number),
      description: entry.description,
      bookingDate: entry.bookingDate,
      accountName: entry.account.name,
      amountCents: entry.amountCents,
      feeCents: feeShareOf(entry.lines, categories),
      counterpartyName: entry.counterpartyName,
    },
    suggestedPayerId: entry.counterpartyMemberId,
    payers: members
      // Mit offenen Beiträgen zuerst – die übrigen danach (eine Vorauszahlung wird Guthaben).
      .map((m) => ({
        value: m.id,
        label: memberName(m),
        openCents: openBy.get(m.id)?.cents ?? 0,
        openCount: openBy.get(m.id)?.count ?? 0,
      })),
  };
}
