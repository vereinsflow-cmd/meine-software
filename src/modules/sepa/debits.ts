import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import {
  formatCalendarDate,
  formatEuroFromCents,
  parseCalendarDate,
  toDateInputValue,
  todayCalendarDate,
} from "@/lib/dates";
import { trimmedIdString as id } from "@/lib/id-schema";
import { parseInput } from "@/server/action";
import { recordAudit } from "@/server/audit/audit";
import { lockUntilCommit, type TenantDb, type TenantTx } from "@/server/db/tenant";
import { conflict, notFound, validationFailed } from "@/server/errors";
import { sendMailDeferred } from "@/server/mail";
import { auditActor, type TenantContext } from "@/server/tenancy/context-core";
import { assertFinance, canFinance } from "@/modules/finance/access";
import { LONG_TX, insertEntry, nextNumbers, systemCategoryId } from "@/modules/finance/ledger";
import { entryNumber } from "@/modules/finance/ledger-format";
import { lockCharges } from "@/modules/fees/ledger-hooks";
import { paymentParts } from "@/modules/fees/payment-plan";
import { chargeNumber } from "@/modules/fees/run";
import { PURGED_TEXT } from "@/modules/finance/retention-rules";
import { earliestCollection, isBusinessDay } from "./business-days";
import { mandateExpired } from "./format";
import { buildPain008 } from "./pain008";
import { creditorIban, getSepaSettings, mandateIban } from "./service";

/**
 * Lastschrift-Einzug, Etappe 12 (docs/adr/0016-lastschrift.md): Plan (welche offenen Beiträge mit Lastschrift sich an
 * einem Tag einziehen lassen – und warum andere nicht), Einzug erstellen (genau der Plan, unter der Sperre „Beiträge“),
 * SEPA-Datei, Vorabankündigung per E-Mail, eingereicht, verworfen, Gutschrift buchen (eine Einnahme mit einer Zahlung je
 * Lastschrift).
 */

type Db = TenantDb | TenantTx;
const iso = (date: Date) => toDateInputValue(date);

/** „L-2026-0003“ */
export const batchLabel = (year: number, number: number) =>
  `L-${year}-${String(number).padStart(4, "0")}`;

export interface DebitPlanItem {
  chargeId: string;
  number: string;
  title: string;
  debtorName: string;
  payerMemberId: string;
  payerName: string;
  amountCents: number;
  mandateId: string;
  mandateReference: string;
  sequence: "FRST" | "RCUR";
  endToEndId: string;
}

export interface DebitProblem {
  chargeId: string;
  number: string;
  payerMemberId: string;
  payerName: string;
  amountCents: number;
  text: string;
}

export interface DebitPlan {
  ready: boolean;
  /** Frühester Tag (Vorabankündigung + nächster Bankarbeitstag). */
  earliestDate: string;
  collectionDate: string;
  items: DebitPlanItem[];
  problems: DebitProblem[];
  totalCents: number;
  /** Prüfwert: Erstellt wird nur genau dieser Plan. */
  inputHash: string;
}

async function computePlan(db: Db, collectionDate: Date) {
  const settings = await db.financeSettings.findFirst({
    select: { minDebitCents: true, sepaPrenotificationDays: true },
  });
  const charges = await db.charge.findMany({
    where: { status: "OPEN", paymentMethod: "DIRECT_DEBIT", dueDate: { lte: collectionDate } },
    orderBy: [{ payerName: "asc" }, { year: "asc" }, { number: "asc" }],
    select: {
      id: true,
      year: true,
      number: true,
      title: true,
      debtorName: true,
      payerMemberId: true,
      payerName: true,
      amountCents: true,
      paidCents: true,
      collectionHold: true,
      directDebits: { select: { status: true } },
    },
  });
  const mandates = await db.sepaMandate.findMany({
    where: {
      status: "ACTIVE",
      memberId: { in: [...new Set(charges.map((c) => c.payerMemberId))] },
    },
    select: {
      id: true,
      memberId: true,
      reference: true,
      signedOn: true,
      firstCollectedOn: true,
      lastCollectedOn: true,
    },
  });
  const mandateOf = new Map(mandates.map((m) => [m.memberId, m]));
  const today = todayCalendarDate();
  const items: DebitPlanItem[] = [];
  const problems: DebitProblem[] = [];
  for (const charge of charges) {
    const number = chargeNumber(charge.year, charge.number);
    const open = charge.amountCents - charge.paidCents;
    const base = {
      chargeId: charge.id,
      number,
      payerMemberId: charge.payerMemberId,
      payerName: charge.payerName,
      amountCents: open,
    };
    if (charge.directDebits.some((d) => d.status === "PENDING")) continue; // schon in einem Einzug
    const mandate = mandateOf.get(charge.payerMemberId);
    if (charge.collectionHold) problems.push({ ...base, text: "nicht einziehen (angehalten)" });
    else if (!mandate) problems.push({ ...base, text: "kein Mandat" });
    else if (mandateExpired(mandate, today))
      problems.push({
        ...base,
        text: `Mandat ${mandate.reference} verfallen (36 Monate ohne Einzug)`,
      });
    else if (open < (settings?.minDebitCents ?? 0))
      problems.push({
        ...base,
        text: `unter ${formatEuroFromCents(settings?.minDebitCents ?? 0)} – lohnt keine Lastschrift`,
      });
    else {
      const earlier = charge.directDebits.length;
      items.push({
        ...base,
        title: charge.title,
        debtorName: charge.debtorName,
        mandateId: mandate.id,
        mandateReference: mandate.reference,
        sequence: mandate.firstCollectedOn ? "RCUR" : "FRST",
        endToEndId: earlier > 0 ? `${number}-${earlier + 1}` : number,
      });
    }
  }
  return { items, problems, prenotificationDays: settings?.sepaPrenotificationDays ?? 14 };
}

function planHash(collectionDate: string, items: DebitPlanItem[]): string {
  return createHash("sha256")
    .update(
      JSON.stringify([
        collectionDate,
        items.map((i) => [i.chargeId, i.mandateId, i.amountCents, i.sequence, i.endToEndId]),
      ]),
    )
    .digest("hex");
}

/** Plan für einen Einzugstag (ohne Angabe: frühester möglicher). */
export async function planDebits(
  ctx: TenantContext,
  collectionDate?: string,
): Promise<DebitPlan | null> {
  assertFinance(ctx, "finance:read");
  const sepa = await getSepaSettings(ctx);
  if (!sepa) return null;
  const earliest = earliestCollection(todayCalendarDate(), sepa.prenotificationDays);
  const requested = collectionDate ? parseCalendarDate(collectionDate) : null;
  const date =
    requested && requested.getTime() >= earliest.getTime() && isBusinessDay(requested)
      ? requested
      : earliest;
  const { items, problems } = await computePlan(ctx.db, date);
  return {
    ready: sepa.ready,
    earliestDate: iso(earliest),
    collectionDate: iso(date),
    items,
    problems,
    totalCents: items.reduce((sum, i) => sum + i.amountCents, 0),
    inputHash: planHash(iso(date), items),
  };
}

const createSchema = z.object({
  collectionDate: z
    .string()
    .trim()
    .refine((v) => parseCalendarDate(v) !== null, "Bitte gib ein gültiges Datum ein."),
  inputHash: z.string().regex(/^[0-9a-f]{64}$/),
});

/** „Einzug erstellen“ – genau der Plan mit diesem Prüfwert. */
export async function createDebitBatch(
  ctx: TenantContext,
  input: unknown,
): Promise<{ id: string; label: string }> {
  assertFinance(ctx, "finance:manage");
  const data = parseInput(createSchema, input);
  const date = parseCalendarDate(data.collectionDate)!;
  const sepa = await getSepaSettings(ctx);
  if (!sepa?.ready || !sepa.creditorId || !sepa.accountId || !sepa.ibanMasked)
    throw conflict("Bitte richte zuerst die Lastschrift ein (Finanzen → Einstellungen).");
  const earliest = earliestCollection(todayCalendarDate(), sepa.prenotificationDays);
  if (date.getTime() < earliest.getTime() || !isBusinessDay(date))
    throw validationFailed({
      collectionDate: [
        `Frühestens am ${formatCalendarDate(earliest)} und nur an einem Bankarbeitstag.`,
      ],
    });
  return ctx.db.$transaction(async (tx) => {
    await lockCharges(tx, ctx.clubId);
    const { items } = await computePlan(tx, date);
    if (planHash(data.collectionDate, items) !== data.inputHash)
      throw conflict("Der Plan hat sich inzwischen geändert – bitte noch einmal ansehen.");
    if (items.length === 0) throw conflict("Für diesen Tag ist nichts einzuziehen.");
    const year = date.getUTCFullYear();
    const [number] = await nextNumbers(tx, ctx.clubId, "SEPA_BATCH", year);
    const label = batchLabel(year, number!);
    const total = items.reduce((sum, i) => sum + i.amountCents, 0);
    const batch = await tx.directDebitBatch.create({
      data: {
        clubId: ctx.clubId,
        year,
        number: number!,
        accountId: sepa.accountId!,
        collectionDate: date,
        messageId: `VF-${label}-${randomBytes(4).toString("hex")}`,
        creditorId: sepa.creditorId!,
        creditorName: sepa.creditorName,
        creditorIbanMasked: sepa.ibanMasked!,
        creditorBic: sepa.bic,
        itemCount: items.length,
        totalCents: total,
        createdById: ctx.userId,
      },
      select: { id: true },
    });
    await tx.directDebitItem.createMany({
      data: items.map((item) => ({
        clubId: ctx.clubId,
        batchId: batch.id,
        chargeId: item.chargeId,
        mandateId: item.mandateId,
        memberId: item.payerMemberId,
        amountCents: item.amountCents,
        sequence: item.sequence,
        endToEndId: item.endToEndId,
        debtorName: item.payerName.slice(0, 70),
        remittance: `${item.title} ${item.number}`.slice(0, 140),
      })),
    });
    await recordAudit(tx, auditActor(ctx), {
      action: "finance.debit_batch_created",
      entityType: "DirectDebitBatch",
      entityId: batch.id,
      summary: `Lastschrift-Einzug ${label} am ${formatCalendarDate(date)}: ${items.length} Lastschriften über ${formatEuroFromCents(total)}`,
    });
    return { id: batch.id, label };
  }, LONG_TX);
}

// ---------------------------------------------------------------------------------------------
// Ein Einzug
// ---------------------------------------------------------------------------------------------

export interface DebitBatchDetail {
  id: string;
  label: string;
  status: "CREATED" | "SUBMITTED" | "CANCELLED";
  collectionDate: Date;
  creditorId: string;
  creditorName: string;
  creditorIbanMasked: string;
  itemCount: number;
  totalCents: number;
  fileDownloaded: boolean;
  prenotifiedAt: Date | null;
  prenotifiedCount: number;
  submittedAt: Date | null;
  cancelledAt: Date | null;
  cancelReason: string | null;
  createdAt: Date;
  /** Noch nicht gebuchte Lastschriften (Betrag der erwarteten Gutschrift). */
  pendingCents: number;
  items: {
    id: string;
    chargeId: string;
    number: string;
    payerMemberId: string;
    payerName: string;
    amountCents: number;
    sequence: "FRST" | "RCUR";
    mandateReference: string;
    status: "PENDING" | "COLLECTED" | "RETURNED" | "CANCELLED";
    /** Beitrag ist inzwischen anders bezahlt (z. B. überwiesen). */
    chargePaid: boolean;
    returnReason: string | null;
    hasEmail: boolean;
  }[];
}

export async function getDebitBatch(
  ctx: TenantContext,
  batchId: string,
): Promise<DebitBatchDetail | null> {
  assertFinance(ctx, "finance:read");
  const batch = await ctx.db.directDebitBatch.findFirst({
    where: { id: batchId },
    include: {
      items: {
        orderBy: [{ debtorName: "asc" }],
        include: {
          charge: { select: { year: true, number: true, status: true, payerName: true } },
          mandate: { select: { reference: true } },
          member: { select: { email: true } },
        },
      },
    },
  });
  if (!batch) return null;
  return {
    id: batch.id,
    label: batchLabel(batch.year, batch.number),
    status: batch.status,
    collectionDate: batch.collectionDate,
    creditorId: batch.creditorId,
    creditorName: batch.creditorName,
    creditorIbanMasked: batch.creditorIbanMasked,
    itemCount: batch.itemCount,
    totalCents: batch.totalCents,
    fileDownloaded: batch.fileHash !== null,
    prenotifiedAt: batch.prenotifiedAt,
    prenotifiedCount: batch.prenotifiedCount,
    submittedAt: batch.submittedAt,
    cancelledAt: batch.cancelledAt,
    cancelReason: batch.cancelReason,
    createdAt: batch.createdAt,
    pendingCents: batch.items
      .filter((i) => i.status === "PENDING")
      .reduce((s, i) => s + i.amountCents, 0),
    items: batch.items.map((item) => ({
      id: item.id,
      chargeId: item.chargeId,
      number: chargeNumber(item.charge.year, item.charge.number),
      payerMemberId: item.memberId,
      payerName: item.charge.payerName,
      amountCents: item.amountCents,
      sequence: item.sequence,
      mandateReference: item.mandate.reference,
      status: item.status,
      chargePaid: item.status === "PENDING" && item.charge.status === "PAID",
      returnReason: item.returnReason,
      hasEmail: Boolean(item.member.email),
    })),
  };
}

export async function listDebitBatches(ctx: TenantContext) {
  assertFinance(ctx, "finance:read");
  const rows = await ctx.db.directDebitBatch.findMany({
    orderBy: [{ collectionDate: "desc" }, { createdAt: "desc" }],
    take: 50,
    select: {
      id: true,
      year: true,
      number: true,
      status: true,
      collectionDate: true,
      itemCount: true,
      totalCents: true,
      items: { select: { status: true } },
    },
  });
  return rows.map((row) => ({
    id: row.id,
    label: batchLabel(row.year, row.number),
    status: row.status,
    collectionDate: row.collectionDate,
    itemCount: row.itemCount,
    totalCents: row.totalCents,
    collected: row.items.filter((i) => i.status === "COLLECTED").length,
    returned: row.items.filter((i) => i.status === "RETURNED").length,
  }));
}

/** Die SEPA-Datei – IBANs aus den Mandaten (verschlüsselt gespeichert), jedes Mal genau gleich (Prüfsumme). */
export async function debitFile(
  ctx: TenantContext,
  batchId: string,
): Promise<{ fileName: string; xml: string }> {
  assertFinance(ctx, "finance:manage");
  return ctx.db.$transaction(async (tx) => {
    const batch = await tx.directDebitBatch.findFirst({
      where: { id: batchId },
      include: {
        items: {
          where: { status: { not: "CANCELLED" } },
          orderBy: [{ endToEndId: "asc" }],
          include: { mandate: true },
        },
      },
    });
    if (!batch) throw notFound("Der Einzug");
    if (batch.status === "CANCELLED") throw conflict("Dieser Einzug ist verworfen.");
    const iban = await creditorIban(tx, ctx.clubId);
    if (!iban)
      throw conflict(
        "Die IBAN des Vereinskontos fehlt – bitte unter Einstellungen → Lastschrift eintragen.",
      );
    const items = batch.items.map((item) => {
      // Nach Ablauf der Aufbewahrungsfrist bereinigt (Etappe 22): Die Kontodaten sind weg, die Datei lässt sich nicht mehr bauen.
      if (item.mandate.accountHolder === PURGED_TEXT)
        throw conflict(
          `Die Kontodaten zum Mandat ${item.mandate.reference} sind nach Ablauf der Aufbewahrungsfrist bereinigt – die SEPA-Datei dieses Einzugs lässt sich nicht mehr erstellen.`,
        );
      const debtorIban = mandateIban(ctx.clubId, item.mandate);
      if (!debtorIban)
        throw conflict(
          `Die IBAN zum Mandat ${item.mandate.reference} lässt sich nicht lesen (APP_SECRET geändert?).`,
        );
      return {
        endToEndId: item.endToEndId,
        amountCents: item.amountCents,
        sequence: item.sequence,
        mandateReference: item.mandate.reference,
        mandateSignedOn: iso(item.mandate.signedOn),
        debtorName: item.mandate.accountHolder,
        debtorIban,
        debtorBic: item.mandate.bic,
        remittance: item.remittance,
      };
    });
    const xml = buildPain008({
      messageId: batch.messageId,
      createdAt: batch.createdAt,
      collectionDate: iso(batch.collectionDate),
      creditor: {
        name: batch.creditorName,
        iban,
        bic: batch.creditorBic,
        creditorId: batch.creditorId,
      },
      items,
    });
    const hash = createHash("sha256").update(xml).digest("hex");
    if (batch.fileHash && batch.fileHash !== hash && batch.status === "SUBMITTED")
      throw conflict("Die Datei weicht von der eingereichten ab – bitte an den Support wenden.");
    if (!batch.fileHash)
      await tx.directDebitBatch.update({ where: { id: batch.id }, data: { fileHash: hash } });
    const label = batchLabel(batch.year, batch.number);
    await recordAudit(tx, auditActor(ctx), {
      action: "finance.debit_file_downloaded",
      entityType: "DirectDebitBatch",
      entityId: batch.id,
      summary: `SEPA-Datei zum Einzug ${label} heruntergeladen (${items.length} Lastschriften)`,
    });
    return { fileName: `Lastschrift-${label}.xml`, xml };
  });
}

const batchIdSchema = z.object({ id });

/** Vorabankündigung per E-Mail an alle Zahler mit Adresse – die übrigen informiert der Verein selbst. */
export async function sendPrenotifications(
  ctx: TenantContext,
  input: unknown,
): Promise<{ sent: number; withoutEmail: string[] }> {
  assertFinance(ctx, "finance:manage");
  const { id: batchId } = parseInput(batchIdSchema, input);
  return ctx.db.$transaction(async (tx) => {
    const batch = await tx.directDebitBatch.findFirst({
      where: { id: batchId },
      include: {
        items: {
          where: { status: "PENDING" },
          include: {
            member: { select: { email: true, firstName: true, lastName: true } },
            mandate: { select: { reference: true, ibanMasked: true } },
          },
        },
      },
    });
    if (!batch) throw notFound("Der Einzug");
    if (batch.status === "CANCELLED") throw conflict("Dieser Einzug ist verworfen.");
    const byPayer = new Map<string, typeof batch.items>();
    for (const item of batch.items)
      byPayer.set(item.memberId, [...(byPayer.get(item.memberId) ?? []), item]);
    let sent = 0;
    const withoutEmail: string[] = [];
    const date = formatCalendarDate(batch.collectionDate);
    for (const items of byPayer.values()) {
      const { member, mandate } = items[0]!;
      const name = `${member.firstName} ${member.lastName}`.trim();
      if (!member.email) {
        withoutEmail.push(name);
        continue;
      }
      const total = items.reduce((sum, i) => sum + i.amountCents, 0);
      await sendMailDeferred({
        to: member.email,
        subject: `Vorabankündigung: Lastschrift am ${date}`,
        text: [
          `Guten Tag ${name},`,
          "",
          `am ${date} ziehen wir per SEPA-Lastschrift ${formatEuroFromCents(total)} von Ihrem Konto ${mandate.ibanMasked} ein:`,
          ...items.map((i) => `- ${i.remittance}: ${formatEuroFromCents(i.amountCents)}`),
          "",
          `Mandatsreferenz: ${mandate.reference}`,
          `Gläubiger-ID: ${batch.creditorId}`,
          "",
          "Bitte sorgen Sie für ausreichende Deckung. Bei Fragen wenden Sie sich bitte an den Vorstand.",
          "",
          batch.creditorName,
        ].join("\n"),
      });
      sent += 1;
    }
    await tx.directDebitBatch.update({
      where: { id: batch.id },
      data: { prenotifiedAt: new Date(), prenotifiedCount: sent },
    });
    await recordAudit(tx, auditActor(ctx), {
      action: "finance.debit_prenotified",
      entityType: "DirectDebitBatch",
      entityId: batch.id,
      summary: `Vorabankündigung zum Einzug ${batchLabel(batch.year, batch.number)} per E-Mail an ${sent} Zahler${withoutEmail.length > 0 ? `; ohne E-Mail: ${withoutEmail.length}` : ""}`,
    });
    return { sent, withoutEmail };
  });
}

/** „Bei der Bank eingereicht“: Danach lässt sich der Einzug nicht mehr verwerfen; die Mandate gelten als genutzt. */
export async function submitDebitBatch(ctx: TenantContext, input: unknown): Promise<void> {
  assertFinance(ctx, "finance:manage");
  const { id: batchId } = parseInput(batchIdSchema, input);
  await ctx.db.$transaction(async (tx) => {
    const batch = await tx.directDebitBatch.findFirst({
      where: { id: batchId },
      include: { items: { where: { status: "PENDING" }, select: { mandateId: true } } },
    });
    if (!batch) throw notFound("Der Einzug");
    if (batch.status !== "CREATED")
      throw conflict("Dieser Einzug ist schon eingereicht oder verworfen.");
    if (!batch.fileHash)
      throw conflict("Bitte zuerst die SEPA-Datei herunterladen und bei der Bank hochladen.");
    await tx.directDebitBatch.update({
      where: { id: batch.id },
      data: { status: "SUBMITTED", submittedAt: new Date(), submittedById: ctx.userId },
    });
    const mandateIds = [...new Set(batch.items.map((i) => i.mandateId))];
    await tx.sepaMandate.updateMany({
      where: { id: { in: mandateIds }, firstCollectedOn: null },
      data: { firstCollectedOn: batch.collectionDate },
    });
    await tx.sepaMandate.updateMany({
      where: { id: { in: mandateIds } },
      data: { lastCollectedOn: batch.collectionDate },
    });
    await recordAudit(tx, auditActor(ctx), {
      action: "finance.debit_batch_submitted",
      entityType: "DirectDebitBatch",
      entityId: batch.id,
      summary: `Lastschrift-Einzug ${batchLabel(batch.year, batch.number)} bei der Bank eingereicht`,
    });
  });
}

/** Verwerfen (nur vor dem Einreichen): Die Beiträge sind wieder frei für einen anderen Einzug. */
export async function cancelDebitBatch(ctx: TenantContext, input: unknown): Promise<void> {
  assertFinance(ctx, "finance:manage");
  const data = parseInput(
    z.object({ id, reason: z.string().trim().min(2, "Bitte gib kurz den Grund an.").max(300) }),
    input,
  );
  await ctx.db.$transaction(async (tx) => {
    await lockCharges(tx, ctx.clubId);
    const batch = await tx.directDebitBatch.findFirst({ where: { id: data.id } });
    if (!batch) throw notFound("Der Einzug");
    if (batch.status !== "CREATED")
      throw conflict("Ein eingereichter Einzug lässt sich nicht mehr verwerfen.");
    await tx.directDebitItem.updateMany({
      where: { batchId: batch.id, status: "PENDING" },
      data: { status: "CANCELLED" },
    });
    await tx.directDebitBatch.update({
      where: { id: batch.id },
      data: {
        status: "CANCELLED",
        cancelledAt: new Date(),
        cancelReason: data.reason,
        cancelledById: ctx.userId,
      },
    });
    await recordAudit(tx, auditActor(ctx), {
      action: "finance.debit_batch_cancelled",
      entityType: "DirectDebitBatch",
      entityId: batch.id,
      summary: `Lastschrift-Einzug ${batchLabel(batch.year, batch.number)} verworfen: ${data.reason}`,
    });
  });
}

// ---------------------------------------------------------------------------------------------
// Gutschrift buchen
// ---------------------------------------------------------------------------------------------

/**
 * Die Gutschrift der Bank: eine Einnahme über alle noch offenen Lastschriften des Einzugs, je Lastschrift eine Zahlung des
 * Zahlers, zugeordnet zu ihrem Beitrag (ist er inzwischen anders bezahlt, wird das Geld Guthaben). Kategorien aus den
 * Zeilen der Beiträge. Wer aufruft, hat die Sperre „Beiträge“ genommen.
 */
export async function bookDebitCreditInTx(
  tx: TenantTx,
  ctx: TenantContext,
  batchId: string,
  options: { bookingDate: Date; accountId?: string; amountCents?: number },
): Promise<{ entryId: string; label: string; count: number }> {
  const batch = await tx.directDebitBatch.findFirst({
    where: { id: batchId },
    include: {
      items: {
        where: { status: "PENDING" },
        include: {
          charge: {
            select: {
              id: true,
              status: true,
              amountCents: true,
              paidCents: true,
              payerName: true,
              year: true,
              number: true,
              lines: {
                orderBy: { position: "asc" },
                select: { categoryId: true, departmentId: true, amountCents: true },
              },
            },
          },
        },
      },
    },
  });
  if (!batch) throw notFound("Der Einzug");
  if (batch.status !== "SUBMITTED")
    throw conflict("Gutschriften gibt es nur zu einem eingereichten Einzug.");
  if (batch.items.length === 0) throw conflict("Die Gutschrift dieses Einzugs ist schon gebucht.");
  if (options.accountId && options.accountId !== batch.accountId)
    throw conflict("Die Gutschrift gehört auf das Konto, auf das eingezogen wurde.");
  const total = batch.items.reduce((sum, item) => sum + item.amountCents, 0);
  if (options.amountCents !== undefined && options.amountCents !== total)
    throw conflict(
      `Die Gutschrift (${formatEuroFromCents(options.amountCents)}) passt nicht zu den offenen Lastschriften (${formatEuroFromCents(total)}).`,
    );
  const fees = await systemCategoryId(tx, "FEES");
  const label = batchLabel(batch.year, batch.number);
  const lines: {
    categoryId: string;
    departmentId: string | null;
    amountCents: number;
    note: string;
  }[] = [];
  const allocations: { itemId: string; chargeId: string; cents: number }[] = [];
  for (const item of batch.items) {
    const charge = item.charge;
    const number = chargeNumber(charge.year, charge.number);
    const open = charge.status === "OPEN" ? charge.amountCents - charge.paidCents : 0;
    const cents = Math.min(open, item.amountCents);
    if (cents > 0) {
      const parts = paymentParts(charge.lines, charge.paidCents, cents);
      for (const part of parts)
        lines.push({
          categoryId: part.categoryId,
          departmentId: part.departmentId,
          amountCents: part.cents,
          note: number,
        });
      const covered = parts.reduce((sum, p) => sum + p.cents, 0);
      if (covered < cents)
        lines.push({
          categoryId: fees,
          departmentId: null,
          amountCents: cents - covered,
          note: number,
        });
      allocations.push({ itemId: item.id, chargeId: charge.id, cents });
    }
    if (item.amountCents > cents)
      lines.push({
        categoryId: fees,
        departmentId: null,
        amountCents: item.amountCents - cents,
        note: `Guthaben ${number}`,
      });
  }
  const entry = await insertEntry(tx, ctx, {
    accountId: batch.accountId,
    bookingDate: options.bookingDate,
    kind: "STANDARD",
    description: `Lastschrift-Einzug ${label} (${batch.items.length} ${batch.items.length === 1 ? "Lastschrift" : "Lastschriften"})`,
    lines,
  });
  const entryLabel = entryNumber(entry.year, entry.number);
  await tx.ledgerAttachment.create({
    data: {
      clubId: ctx.clubId,
      entryId: entry.id,
      note: `Lastschrift-Einzug ${label} – Beiträge und SEPA-Datei im Programm, Gutschrift laut Kontoauszug.`,
      attachedById: ctx.userId,
    },
  });
  for (const item of batch.items) {
    const payment = await tx.feePayment.create({
      data: {
        clubId: ctx.clubId,
        entryId: entry.id,
        payerMemberId: item.memberId,
        payerName: item.charge.payerName,
        amountCents: item.amountCents,
        receivedOn: options.bookingDate,
        createdById: ctx.userId,
      },
      select: { id: true },
    });
    const allocation = allocations.find((a) => a.itemId === item.id);
    if (allocation)
      await tx.chargeAllocation.create({
        data: {
          clubId: ctx.clubId,
          paymentId: payment.id,
          chargeId: allocation.chargeId,
          amountCents: allocation.cents,
          createdById: ctx.userId,
        },
      });
    await tx.directDebitItem.update({
      where: { id: item.id },
      data: { status: "COLLECTED", paymentId: payment.id },
    });
  }
  await recordAudit(tx, auditActor(ctx), {
    action: "finance.debit_credit_booked",
    entityType: "DirectDebitBatch",
    entityId: batch.id,
    summary: `Gutschrift zum Einzug ${label} gebucht: ${formatEuroFromCents(total)} (Buchung ${entryLabel})`,
  });
  return { entryId: entry.id, label: entryLabel, count: batch.items.length };
}

/** „Gutschrift buchen“ von Hand (ohne Kontoauszug): am Tag des Einzugs bzw. dem gewählten Tag. */
export async function bookDebitCredit(ctx: TenantContext, input: unknown) {
  assertFinance(ctx, "finance:manage");
  const data = parseInput(
    z.object({
      id,
      bookingDate: z
        .string()
        .trim()
        .refine((v) => parseCalendarDate(v) !== null, "Bitte gib ein gültiges Datum ein."),
    }),
    input,
  );
  return ctx.db.$transaction(async (tx) => {
    await lockCharges(tx, ctx.clubId);
    await lockUntilCommit(tx, ctx.clubId, `debit-batch:${data.id}`);
    return bookDebitCreditInTx(tx, ctx, data.id, {
      bookingDate: parseCalendarDate(data.bookingDate)!,
    });
  }, LONG_TX);
}

/** Eingereichte Einzüge, deren Gutschrift noch aussteht (für die Vorschläge der Bank-Seite). */
export async function pendingDebitCredits(db: Db) {
  const batches = await db.directDebitBatch.findMany({
    where: { status: "SUBMITTED", items: { some: { status: "PENDING" } } },
    select: {
      id: true,
      year: true,
      number: true,
      accountId: true,
      collectionDate: true,
      items: { where: { status: "PENDING" }, select: { amountCents: true } },
    },
  });
  return batches.map((b) => ({
    batchId: b.id,
    label: batchLabel(b.year, b.number),
    accountId: b.accountId,
    collectionDate: iso(b.collectionDate),
    amountCents: b.items.reduce((sum, i) => sum + i.amountCents, 0),
    count: b.items.length,
  }));
}

export const canManageDebits = (ctx: TenantContext) => canFinance(ctx, "finance:manage");

// ---------------------------------------------------------------------------------------------
// Rücklastschrift (Etappe 13)
// ---------------------------------------------------------------------------------------------

/** Gründe, nach denen das Mandat nicht mehr taugt (Konto falsch/aufgelöst/gesperrt, kein Mandat, verstorben …). */
const MANDATE_ENDING_REASONS = new Set([
  "AC01",
  "AC04",
  "AC06",
  "AC13",
  "AG01",
  "BE05",
  "MD01",
  "MD07",
]);

export const returnSchema = z.object({
  itemId: id,
  bookingDate: z
    .string()
    .trim()
    .refine((v) => parseCalendarDate(v) !== null, "Bitte gib ein gültiges Datum ein."),
  /** Belastung laut Kontoauszug in Cent (Lastschrift + Gebühr der Bank). */
  amountCents: z.number().int().positive().max(1_000_000_000),
  returnReason: z.string().trim().max(70).optional(),
  passOnFee: z.boolean().optional(),
});

/**
 * Rücklastschrift buchen: Ausgabe auf dem Einzugskonto (die Lastschrift mindert die Kategorien ihres Beitrags, eine
 * Gebühr der Bank geht an „Bankgebühren“), die Zahlung gilt nicht mehr (Trigger – der Beitrag ist wieder offen) und der
 * Beitrag wird nicht automatisch neu eingezogen. Bei Gründen wie „Konto aufgelöst“ wird das Mandat widerrufen. Auf Wunsch
 * wird die Gebühr dem Zahler als eigener Beitrag berechnet.
 */
export async function bookDebitReturnInTx(
  tx: TenantTx,
  ctx: TenantContext,
  input: z.output<typeof returnSchema> & { accountId?: string },
): Promise<{ entryId: string; label: string; feeChargeNumber: string | null }> {
  const item = await tx.directDebitItem.findFirst({
    where: { id: input.itemId },
    include: {
      batch: { select: { accountId: true, year: true, number: true } },
      mandate: { select: { id: true, reference: true, status: true } },
      charge: {
        select: {
          id: true,
          year: true,
          number: true,
          payerName: true,
          lines: {
            orderBy: { position: "asc" },
            select: { categoryId: true, departmentId: true, amountCents: true },
          },
        },
      },
    },
  });
  if (!item) throw notFound("Die Lastschrift");
  if (item.status !== "COLLECTED")
    throw conflict("Zurückgeben lässt sich nur eine eingegangene (gebuchte) Lastschrift.");
  if (input.accountId && input.accountId !== item.batch.accountId)
    throw conflict("Die Rücklastschrift gehört auf das Konto, auf das eingezogen wurde.");
  if (input.amountCents < item.amountCents)
    throw validationFailed({
      amountCents: [
        `Mindestens der Betrag der Lastschrift (${formatEuroFromCents(item.amountCents)}).`,
      ],
    });
  const number = chargeNumber(item.charge.year, item.charge.number);
  const fee = input.amountCents - item.amountCents;
  const reason = input.returnReason?.toUpperCase() || null;
  const bankFees = await systemCategoryId(tx, "BANK_FEES");
  const parts = paymentParts(item.charge.lines, 0, item.amountCents);
  const lines = parts.map((p) => ({
    categoryId: p.categoryId,
    departmentId: p.departmentId,
    amountCents: -p.cents,
    note: `Rücklastschrift ${number}`,
  }));
  const covered = parts.reduce((sum, p) => sum + p.cents, 0);
  if (covered < item.amountCents)
    lines.push({
      categoryId: await systemCategoryId(tx, "FEES"),
      departmentId: null,
      amountCents: -(item.amountCents - covered),
      note: `Rücklastschrift ${number}`,
    });
  if (fee > 0)
    lines.push({
      categoryId: bankFees,
      departmentId: null,
      amountCents: -fee,
      note: "Gebühr der Bank",
    });
  const entry = await insertEntry(tx, ctx, {
    accountId: item.batch.accountId,
    bookingDate: parseCalendarDate(input.bookingDate)!,
    kind: "STANDARD",
    description:
      `Rücklastschrift ${number} (${item.charge.payerName})${reason ? ` – Grund ${reason}` : ""}`.slice(
        0,
        200,
      ),
    counterpartyName: item.charge.payerName.slice(0, 140),
    counterpartyMemberId: item.memberId,
    lines,
  });
  const label = entryNumber(entry.year, entry.number);
  await tx.ledgerAttachment.create({
    data: {
      clubId: ctx.clubId,
      entryId: entry.id,
      note: `Rücklastschrift zu ${number} aus Einzug ${batchLabel(item.batch.year, item.batch.number)} – Belastung laut Kontoauszug${reason ? `, Grund ${reason}` : ""}.`,
      attachedById: ctx.userId,
    },
  });
  await tx.directDebitItem.update({
    where: { id: item.id },
    data: {
      status: "RETURNED",
      returnedAt: new Date(),
      returnReason: reason,
      returnEntryId: entry.id,
    },
  });
  // Nicht noch einmal automatisch einziehen – der Kassenwart klärt das mit dem Zahler.
  await tx.charge.update({ where: { id: item.charge.id }, data: { collectionHold: true } });
  if (reason && MANDATE_ENDING_REASONS.has(reason) && item.mandate.status === "ACTIVE")
    await tx.sepaMandate.update({
      where: { id: item.mandate.id },
      data: {
        status: "REVOKED",
        revokedAt: new Date(),
        revokedReason: `Rücklastschrift ${number}, Grund ${reason}`,
        revokedById: ctx.userId,
      },
    });
  let feeChargeNumber: string | null = null;
  if (input.passOnFee && fee > 0) {
    const year = todayCalendarDate().getUTCFullYear();
    const [feeNumber] = await nextNumbers(tx, ctx.clubId, "CHARGE", year);
    feeChargeNumber = chargeNumber(year, feeNumber!);
    const due = new Date(todayCalendarDate().getTime() + 14 * 86_400_000);
    const other = await systemCategoryId(tx, "OTHER_INCOME");
    const feeCharge = await tx.charge.create({
      data: {
        clubId: ctx.clubId,
        year,
        number: feeNumber!,
        kind: "MANUAL",
        title: `Rücklastschriftgebühr zu ${number}`,
        memberId: item.memberId,
        payerMemberId: item.memberId,
        dueDate: due,
        amountCents: fee,
        paymentMethod: "TRANSFER",
        calculation: { returnOf: number, feeCents: fee },
        explanation: `Gebühr der Bank für die Rücklastschrift zu ${number}`,
        debtorName: item.charge.payerName,
        payerName: item.charge.payerName,
        createdById: ctx.userId,
      },
      select: { id: true },
    });
    await tx.chargeLine.create({
      data: {
        clubId: ctx.clubId,
        chargeId: feeCharge.id,
        position: 0,
        amountCents: fee,
        categoryId: other,
        text: `Rücklastschriftgebühr zu ${number}`,
      },
    });
  }
  await recordAudit(tx, auditActor(ctx), {
    action: "finance.debit_returned",
    entityType: "DirectDebitItem",
    entityId: item.id,
    summary: `Rücklastschrift ${number} (${item.charge.payerName}, ${formatEuroFromCents(item.amountCents)}${fee > 0 ? ` + Gebühr ${formatEuroFromCents(fee)}` : ""})${reason ? `, Grund ${reason}` : ""} – Buchung ${label}${feeChargeNumber ? `, Gebühr berechnet als ${feeChargeNumber}` : ""}`,
  });
  return { entryId: entry.id, label, feeChargeNumber };
}

/** „Rücklastschrift erfassen“ von Hand (ohne Kontoauszug) auf der Seite des Einzugs. */
export async function bookDebitReturn(ctx: TenantContext, input: unknown) {
  assertFinance(ctx, "finance:manage");
  const data = parseInput(returnSchema, input);
  return ctx.db.$transaction(async (tx) => {
    await lockCharges(tx, ctx.clubId);
    return bookDebitReturnInTx(tx, ctx, data);
  }, LONG_TX);
}

/** Eingegangene Lastschriften der letzten 13 Monate – Kandidaten für Rücklastschriften auf der Bank-Seite. */
export async function returnCandidates(db: Db) {
  const since = new Date(todayCalendarDate().getTime() - 400 * 86_400_000);
  const items = await db.directDebitItem.findMany({
    where: { status: "COLLECTED", batch: { collectionDate: { gte: since } } },
    select: {
      id: true,
      amountCents: true,
      endToEndId: true,
      charge: { select: { year: true, number: true, payerName: true } },
      mandate: { select: { reference: true, ibanHash: true } },
      batch: { select: { accountId: true } },
    },
  });
  return items.map((item) => ({
    itemId: item.id,
    number: chargeNumber(item.charge.year, item.charge.number),
    payerName: item.charge.payerName,
    accountId: item.batch.accountId,
    amountCents: item.amountCents,
    endToEndId: item.endToEndId,
    mandateReference: item.mandate.reference,
    ibanHash: item.mandate.ibanHash,
  }));
}
