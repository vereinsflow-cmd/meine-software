import { createHash } from "node:crypto";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import type { DonationKind, DonationReceiptKind } from "@/generated/prisma/enums";
import { COUNTRY_OPTIONS } from "@/lib/countries";
import { formatEuroFromCents, todayCalendarDate } from "@/lib/dates";
import { trimmedIdString as id } from "@/lib/id-schema";
import { parseInput } from "@/server/action";
import { recordAudit } from "@/server/audit/audit";
import { lockUntilCommit } from "@/server/db/tenant";
import { conflict, notFound, validationFailed } from "@/server/errors";
import { auditActor, type TenantContext } from "@/server/tenancy/context-core";
import { assertFinance, canFinance } from "@/modules/finance/access";
import { LONG_TX, nextNumbers } from "@/modules/finance/ledger";
import { DONATION_KIND_LABEL, donorDisplayName } from "./format";
import { addressComplete } from "./receipt-status";
import {
  buildReceiptDocument,
  RECEIPT_KIND_LABEL,
  receiptLabel,
  type ReceiptDocumentInput,
} from "./receipt-document";
import { DONATIONS_LOCK, listDonations } from "./service";
import { canIssueReceipts, receiptTaxFrom, taxValidity, type TaxValidity } from "./tax-validity";

/**
 * Zuwendungsbestätigungen (Etappe 16, docs/adr/0018-zuwendungsbestaetigungen.md): je Spender eine Bestätigung über eine
 * Geld- bzw. Aufwandsspende, über eine Sachspende oder als Sammelbestätigung über alle offenen Geld- und Aufwandsspenden eines
 * Jahres. Nummer „ZB-2026-0007“ lückenlos je Ausstellungsjahr (Nummernkreis RECEIPT), ausgestellt heute, das Doppel als HTML
 * mit SHA-256. Die Datenbank hält alles fest (Trigger der Migration donation_receipts): Positionen genau wie die Spenden,
 * je Spende höchstens eine geltende Bestätigung, eine bestätigte Spende und ihre Buchung sind gesperrt, eine Bestätigung
 * lässt sich nur stornieren.
 *
 * Rechte: ansehen `finance:read`, erstellen, stornieren und Zweitschrift `finance:manage`. Sperre `finance:donations` (wie
 * alle Änderungen an Spenden) vor dem Nummernkreis RECEIPT – der wird sonst nirgends genommen.
 */

// ---------------------------------------------------------------------------------------------
// Seite „Bestätigungen“
// ---------------------------------------------------------------------------------------------

export interface ReceiptCandidateDonation {
  id: string;
  kind: DonationKind;
  kindLabel: string;
  receivedOn: Date;
  amountCents: number;
}

/** Was „Erstellen“ in einer Zeile ausstellen würde: einzeln, Sachspende oder Sammelbestätigung. */
export interface ReceiptCandidate {
  key: string;
  kind: DonationReceiptKind;
  donor: { id: string; name: string; typeLabel: string; editHref: string };
  donations: ReceiptCandidateDonation[];
  totalCents: number;
  /** Warum (noch) nicht – leer = kann erstellt werden. */
  blocker: string | null;
}

export interface IssuedReceiptRow {
  id: string;
  label: string;
  kind: DonationReceiptKind;
  kindLabel: string;
  donorName: string;
  issuedOn: Date;
  totalCents: number;
  count: number;
  voided: boolean;
}

export interface ReceiptsPage {
  year: number;
  tax: TaxValidity;
  /** Heute dürfen Bestätigungen ausgestellt werden (Finanzamt-Angaben vollständig, Bescheid gilt). */
  canIssue: boolean;
  /** Was dem Ausstellen im Weg steht (Finanzamt, Anschrift des Vereins) – als Sätze. */
  blockers: string[];
  candidates: ReceiptCandidate[];
  issued: IssuedReceiptRow[];
  canManage: boolean;
}

const issuedSelect = {
  id: true,
  year: true,
  number: true,
  kind: true,
  donorName: true,
  issuedOn: true,
  totalCents: true,
  voidedAt: true,
  _count: { select: { items: true } },
} satisfies Prisma.DonationReceiptSelect;

function issuedRow(row: Prisma.DonationReceiptGetPayload<{ select: typeof issuedSelect }>) {
  return {
    id: row.id,
    label: receiptLabel(row.year, row.number),
    kind: row.kind,
    kindLabel: RECEIPT_KIND_LABEL[row.kind],
    donorName: row.donorName,
    issuedOn: row.issuedOn,
    totalCents: row.totalCents,
    count: row._count.items,
    voided: row.voidedAt !== null,
  } satisfies IssuedReceiptRow;
}

/** Blocker, die für alle Bestätigungen gelten (Finanzamt, Anschrift des Vereins). */
function issueBlockers(
  tax: TaxValidity,
  club: { street: string | null; postalCode: string | null; city: string | null },
): string[] {
  const blockers: string[] = [];
  if (tax.state === "MISSING")
    blockers.push(
      "Trage zuerst die Finanzamt-Angaben ein (Finanzen → Einstellungen → Finanzamt): ohne sie keine Bestätigung.",
    );
  if (tax.state === "EXPIRED")
    blockers.push(
      "Der Bescheid des Finanzamts ist abgelaufen – Bestätigungen gibt es erst wieder mit einem neuen Bescheid.",
    );
  if (![club.street, club.postalCode, club.city].every((v) => (v ?? "").trim() !== ""))
    blockers.push(
      "Trage die Anschrift des Vereins ein (Einstellungen → Verein) – sie steht als Aussteller auf jeder Bestätigung.",
    );
  return blockers;
}

/**
 * Seite `/finanzen/spenden/bestaetigungen`: Wer wartet auf eine Bestätigung (aus den Spenden des Jahres mit Stand „nötig“
 * oder „Adresse fehlt“ – derselbe Status wie überall) und was im Jahr schon erstellt ist. Je Spender eine Zeile für seine
 * Geld- und Aufwandsspenden (ab zwei eine Sammelbestätigung) und eine je Sachspende.
 */
export async function getReceiptsPage(ctx: TenantContext, year: number): Promise<ReceiptsPage> {
  assertFinance(ctx, "finance:read");
  const today = todayCalendarDate();
  const [list, club, settings, issued] = await Promise.all([
    listDonations(ctx, { year, status: "noetig" }),
    ctx.db.club.findFirstOrThrow({ select: { street: true, postalCode: true, city: true } }),
    ctx.db.financeSettings.findUnique({ where: { clubId: ctx.clubId }, select: TAX_SELECT }),
    ctx.db.donationReceipt.findMany({
      where: {
        periodFrom: {
          gte: new Date(Date.UTC(year, 0, 1)),
          lte: new Date(Date.UTC(year, 11, 31)),
        },
      },
      orderBy: [{ year: "desc" }, { number: "desc" }],
      select: issuedSelect,
    }),
  ]);
  const tax = taxValidity(settings, today);
  const groups = new Map<string, ReceiptCandidate>();
  // Älteste zuerst – so steht es auch in der Anlage zur Sammelbestätigung.
  const rows = [...list.rows].sort(
    (a, b) =>
      a.receivedOn.getTime() - b.receivedOn.getTime() ||
      a.recordedAt.getTime() - b.recordedAt.getTime(),
  );
  for (const row of rows) {
    if (!row.donor || !row.donationId) continue;
    const inKind = row.kind === "IN_KIND";
    const key = inKind ? `s:${row.donationId}` : `g:${row.donor.id}`;
    const group =
      groups.get(key) ??
      ({
        key,
        kind: inKind ? "IN_KIND" : "MONEY",
        donor: {
          id: row.donor.id,
          name: row.donor.name,
          typeLabel: row.donor.typeLabel,
          editHref: row.donor.editHref,
        },
        donations: [],
        totalCents: 0,
        blocker: row.donor.addressComplete
          ? null
          : "Adresse fehlt – ohne Anschrift keine Bestätigung.",
      } satisfies ReceiptCandidate);
    group.donations.push({
      id: row.donationId,
      kind: row.kind,
      kindLabel: DONATION_KIND_LABEL[row.kind],
      receivedOn: row.receivedOn,
      amountCents: row.amountCents,
    });
    group.totalCents += row.amountCents;
    if (!inKind && group.donations.length > 1) group.kind = "COLLECTIVE";
    groups.set(key, group);
  }
  const candidates = [...groups.values()].sort(
    (a, b) =>
      a.donor.name.localeCompare(b.donor.name, "de", { sensitivity: "base" }) ||
      a.donations[0]!.receivedOn.getTime() - b.donations[0]!.receivedOn.getTime(),
  );
  return {
    year,
    tax,
    canIssue: canIssueReceipts(tax),
    blockers: issueBlockers(tax, club),
    candidates,
    issued: issued.map(issuedRow),
    canManage: canFinance(ctx, "finance:manage"),
  };
}

// ---------------------------------------------------------------------------------------------
// Erstellen
// ---------------------------------------------------------------------------------------------

const TAX_SELECT = {
  taxOffice: true,
  taxNumber: true,
  exemptionKind: true,
  exemptionDate: true,
  exemptionLastYear: true,
  taxPurposes: true,
  taxPurposesStatute: true,
  membershipFeesDeductible: true,
} satisfies Prisma.FinanceSettingsSelect;

const issueSchema = z.object({
  /** Die Spenden der Zeile: eine (einzeln) oder alle Geld- und Aufwandsspenden eines Spenders im Jahr (Sammelbestätigung). */
  donationIds: z.array(id).min(1).max(500),
});

const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

const countryLabel = (code: string | null) =>
  code && code !== "DE" ? (COUNTRY_OPTIONS.find((c) => c.value === code)?.label ?? code) : null;

/** Anschrift in Zeilen: Straße, „PLZ Ort“, Land (nur außerhalb Deutschlands). */
function addressLinesOf(a: {
  street: string | null;
  postalCode: string | null;
  city: string | null;
  country: string | null;
}): string[] {
  return [
    a.street?.trim() ?? "",
    [a.postalCode?.trim(), a.city?.trim()].filter(Boolean).join(" "),
    countryLabel(a.country) ?? "",
  ].filter((line) => line !== "");
}

/**
 * Bestätigung ausstellen – genau für diese Spenden (die Zeile der Seite). Eine Spende: einzeln (Sachspende auf dem Muster
 * für Sachzuwendungen); mehrere: Sammelbestätigung über Geld- und Aufwandsspenden desselben Spenders aus einem Kalenderjahr.
 * Geprüft wird am Ausstellungstag (heute): Finanzamt-Angaben vollständig und der Bescheid gilt, Anschrift von Verein und
 * Spender vollständig, Spender nicht gesperrt, keine Spende storniert oder schon bestätigt.
 */
export async function issueReceipt(
  ctx: TenantContext,
  input: unknown,
): Promise<{ id: string; label: string }> {
  assertFinance(ctx, "finance:manage");
  const data = parseInput(issueSchema, input);
  const ids = [...new Set(data.donationIds)];
  const today = todayCalendarDate();
  return ctx.db.$transaction(async (tx) => {
    await lockUntilCommit(tx, ctx.clubId, DONATIONS_LOCK);
    const [club, settings, donations] = await Promise.all([
      tx.club.findFirstOrThrow({
        select: { name: true, street: true, postalCode: true, city: true },
      }),
      tx.financeSettings.findUnique({ where: { clubId: ctx.clubId }, select: TAX_SELECT }),
      tx.donation.findMany({
        where: { id: { in: ids } },
        orderBy: [{ receivedOn: "asc" }, { createdAt: "asc" }],
        select: {
          id: true,
          kind: true,
          receivedOn: true,
          amountCents: true,
          voidedAt: true,
          itemDescription: true,
          inKindOrigin: true,
          valuationDocs: true,
          line: {
            select: { entry: { select: { kind: true, reversedBy: { select: { id: true } } } } },
          },
          receiptItems: {
            where: { active: true },
            select: { receipt: { select: { year: true, number: true } } },
          },
          donor: {
            select: {
              id: true,
              name: true,
              street: true,
              postalCode: true,
              city: true,
              country: true,
              restrictedAt: true,
              member: {
                select: {
                  firstName: true,
                  lastName: true,
                  street: true,
                  postalCode: true,
                  city: true,
                  country: true,
                },
              },
            },
          },
        },
      }),
    ]);
    if (donations.length !== ids.length) throw notFound("Die Spende");

    const tax = taxValidity(settings, today);
    const blockers = issueBlockers(tax, club);
    if (blockers.length > 0 || !settings || tax.state === "MISSING") throw conflict(blockers[0]!);

    const donor = donations[0]!.donor;
    if (!donor || donations.some((d) => d.donor?.id !== donor.id))
      throw validationFailed({
        donationIds: ["Eine Bestätigung gilt für die Spenden eines Spenders."],
      });
    if (donor.restrictedAt)
      throw conflict("Der Spender ist gesperrt – für ihn gibt es keine Bestätigungen mehr.");
    const own = donor.member === null || donor.name !== null;
    const address = own ? donor : donor.member!;
    const name = donorDisplayName(donor);
    if (!addressComplete({ name, ...address }))
      throw conflict(`Die Anschrift von ${name} fehlt – trage sie zuerst ein.`);

    for (const d of donations) {
      const reversed =
        d.line !== null && (d.line.entry.kind !== "STANDARD" || d.line.entry.reversedBy !== null);
      if (d.voidedAt || reversed)
        throw conflict("Eine der Spenden ist storniert – lade die Seite neu.");
      const existing = d.receiptItems[0]?.receipt;
      if (existing)
        throw conflict(
          `Für diese Spende gibt es schon die Bestätigung ${receiptLabel(existing.year, existing.number)}.`,
        );
    }

    const first = donations[0]!;
    let kind: DonationReceiptKind;
    if (donations.length === 1) kind = first.kind === "IN_KIND" ? "IN_KIND" : "MONEY";
    else {
      if (donations.some((d) => d.kind === "IN_KIND"))
        throw validationFailed({
          donationIds: ["Jede Sachspende bekommt eine eigene Bestätigung."],
        });
      const years = new Set(donations.map((d) => d.receivedOn.getUTCFullYear()));
      if (years.size > 1)
        throw validationFailed({
          donationIds: ["Eine Sammelbestätigung umfasst die Spenden eines Kalenderjahres."],
        });
      kind = "COLLECTIVE";
    }
    if (kind === "IN_KIND") {
      if (!first.itemDescription?.trim() || !first.inKindOrigin)
        throw conflict(
          "Für die Bestätigung fehlen Bezeichnung oder Herkunft der Sachspende – ändere die Spende zuerst.",
        );
      if (first.inKindOrigin !== "BUSINESS" && !first.valuationDocs)
        throw conflict(
          "Bei einer Sachspende aus dem Privatvermögen gehören die Unterlagen zur Wertermittlung (Rechnung, Gutachten) dazu – vermerke sie zuerst an der Spende.",
        );
    }

    const donationYear = first.receivedOn.getUTCFullYear();
    const period =
      kind === "COLLECTIVE"
        ? {
            from: new Date(Date.UTC(donationYear, 0, 1)),
            to: new Date(Math.min(Date.UTC(donationYear, 11, 31), today.getTime())),
          }
        : { from: first.receivedOn, to: first.receivedOn };
    const totalCents = donations.reduce((sum, d) => sum + d.amountCents, 0);
    const year = today.getUTCFullYear();
    const [number] = await nextNumbers(tx, ctx.clubId, "RECEIPT", year);
    const label = receiptLabel(year, number!);
    const document: ReceiptDocumentInput = {
      kind,
      label,
      issuer: { name: club.name.trim(), addressLines: addressLinesOf({ ...club, country: null }) },
      donor: { name, addressLines: addressLinesOf(address) },
      issuedOn: today,
      place: club.city!.trim(),
      tax: receiptTaxFrom(settings, tax),
      totalCents,
      receivedOn: first.receivedOn,
      waiver: first.kind === "EXPENSE_WAIVER",
      inKind:
        kind === "IN_KIND"
          ? {
              description: first.itemDescription!.trim(),
              origin: first.inKindOrigin!,
              valuationDocs: first.valuationDocs,
            }
          : undefined,
      period: kind === "COLLECTIVE" ? period : undefined,
      items:
        kind === "COLLECTIVE"
          ? donations.map((d) => ({
              receivedOn: d.receivedOn,
              amountCents: d.amountCents,
              waiver: d.kind === "EXPENSE_WAIVER",
            }))
          : undefined,
    };
    const html = buildReceiptDocument(document);
    const created = await tx.donationReceipt.create({
      data: {
        clubId: ctx.clubId,
        year,
        number: number!,
        kind,
        donorId: donor.id,
        issuedOn: today,
        periodFrom: period.from,
        periodTo: period.to,
        totalCents,
        donorName: name,
        html,
        sha256: sha256(html),
        issuedById: ctx.userId,
      },
      select: { id: true },
    });
    await tx.donationReceiptItem.createMany({
      data: donations.map((d) => ({
        clubId: ctx.clubId,
        receiptId: created.id,
        donationId: d.id,
        receivedOn: d.receivedOn,
        amountCents: d.amountCents,
        waiver: d.kind === "EXPENSE_WAIVER",
      })),
    });
    // Ohne Namen (K16): Das Protokoll bleibt länger als die Spenden-Aufzeichnungen.
    await recordAudit(tx, auditActor(ctx), {
      action: "finance.donation_receipt_issued",
      entityType: "DonationReceipt",
      entityId: created.id,
      summary: `Zuwendungsbestätigung ${label} erstellt (${RECEIPT_KIND_LABEL[kind]}${kind === "COLLECTIVE" ? `, ${donations.length} Spenden` : ""}, ${formatEuroFromCents(totalCents)})`,
    });
    return { id: created.id, label };
  }, LONG_TX);
}

// ---------------------------------------------------------------------------------------------
// Ansehen, stornieren, Zweitschrift
// ---------------------------------------------------------------------------------------------

export interface ReceiptDetail {
  id: string;
  label: string;
  kind: DonationReceiptKind;
  kindLabel: string;
  donorId: string;
  donorName: string;
  issuedOn: Date;
  totalCents: number;
  html: string;
  sha256: string;
  /** Prüfsumme stimmt mit dem gespeicherten Doppel überein. */
  intact: boolean;
  voidedAt: Date | null;
  voidReason: string | null;
  /** Spendenjahr (für den Rückweg). */
  donationYear: number;
  canManage: boolean;
}

export async function getReceipt(
  ctx: TenantContext,
  receiptId: string,
): Promise<ReceiptDetail | null> {
  assertFinance(ctx, "finance:read");
  const row = await ctx.db.donationReceipt.findFirst({ where: { id: receiptId } });
  if (!row) return null;
  return {
    id: row.id,
    label: receiptLabel(row.year, row.number),
    kind: row.kind,
    kindLabel: RECEIPT_KIND_LABEL[row.kind],
    donorId: row.donorId,
    donorName: row.donorName,
    issuedOn: row.issuedOn,
    totalCents: row.totalCents,
    html: row.html,
    sha256: row.sha256,
    intact: sha256(row.html) === row.sha256,
    voidedAt: row.voidedAt,
    voidReason: row.voidReason,
    donationYear: row.periodFrom.getUTCFullYear(),
    canManage: canFinance(ctx, "finance:manage"),
  };
}

const voidSchema = z.object({
  id,
  reason: z.string().trim().min(2, "Bitte gib kurz den Grund an.").max(300),
});

/**
 * Stornieren (mit Grund): Die Bestätigung gilt nicht mehr, ihr Doppel bleibt; die Spenden sind wieder frei – für eine
 * neue Bestätigung mit neuer Nummer oder zum Ändern. Das Original sollte der Verein vom Spender zurückbekommen.
 */
export async function voidReceipt(ctx: TenantContext, input: unknown): Promise<{ label: string }> {
  assertFinance(ctx, "finance:manage");
  const data = parseInput(voidSchema, input);
  return ctx.db.$transaction(async (tx) => {
    await lockUntilCommit(tx, ctx.clubId, DONATIONS_LOCK);
    const receipt = await tx.donationReceipt.findFirst({
      where: { id: data.id },
      select: { id: true, year: true, number: true, voidedAt: true },
    });
    if (!receipt) throw notFound("Die Bestätigung");
    const label = receiptLabel(receipt.year, receipt.number);
    if (receipt.voidedAt) throw conflict(`Die Bestätigung ${label} ist schon storniert.`);
    await tx.donationReceipt.update({
      where: { id: receipt.id },
      data: { voidedAt: new Date(), voidedById: ctx.userId, voidReason: data.reason },
    });
    await recordAudit(tx, auditActor(ctx), {
      action: "finance.donation_receipt_voided",
      entityType: "DonationReceipt",
      entityId: receipt.id,
      summary: `Zuwendungsbestätigung ${label} storniert: ${data.reason}`,
    });
    return { label };
  });
}

/** Eine Zweitschrift wird gedruckt (der Spender hat das Original verloren) – nur im Protokoll vermerkt. */
export async function recordReceiptCopy(ctx: TenantContext, input: unknown): Promise<void> {
  assertFinance(ctx, "finance:manage");
  const data = parseInput(z.object({ id }), input);
  await ctx.db.$transaction(async (tx) => {
    const receipt = await tx.donationReceipt.findFirst({
      where: { id: data.id },
      select: { id: true, year: true, number: true, voidedAt: true },
    });
    if (!receipt) throw notFound("Die Bestätigung");
    const label = receiptLabel(receipt.year, receipt.number);
    if (receipt.voidedAt)
      throw conflict(`Die Bestätigung ${label} ist storniert – davon gibt es keine Zweitschrift.`);
    await recordAudit(tx, auditActor(ctx), {
      action: "finance.donation_receipt_copy",
      entityType: "DonationReceipt",
      entityId: receipt.id,
      summary: `Zweitschrift der Zuwendungsbestätigung ${label} gedruckt`,
    });
  });
}
