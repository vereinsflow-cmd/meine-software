import { formatCalendarDate, parseCalendarDate, todayCalendarDate } from "@/lib/dates";
import { parseInput } from "@/server/action";
import { recordAudit } from "@/server/audit/audit";
import { bankForCode } from "@/server/banks/bank-codes";
import type { TenantTx } from "@/server/db/tenant";
import { conflict, notFound, validationFailed } from "@/server/errors";
import { openSecret, sealSecret } from "@/server/security/secret-box";
import { auditActor, type TenantContext } from "@/server/tenancy/context-core";
import { hashIban } from "@/modules/bank/iban";
import { maskIban, normalizeIban } from "@/modules/bank/statement-types";
import { assertFinance, canFinance } from "@/modules/finance/access";
import { nextNumbers } from "@/modules/finance/ledger";
import { compactId, mandateExpired, sepaText } from "./format";
import { mandateCreateSchema, mandateRevokeSchema, sepaSettingsSchema } from "./schemas";

/**
 * Lastschrift, Etappe 11 (docs/adr/0016-lastschrift.md): Einstellungen des Vereins (Gläubiger-ID, Name, Einzugskonto) und
 * Mandate der Zahler. IBANs stehen nur verschlüsselt in der Datenbank (AES-GCM, an Verein bzw. Mandat gebunden); zum
 * Anzeigen maskiert, zum Wiedererkennen auf dem Kontoauszug als HMAC.
 */

const creditorAad = (clubId: string) => `sepa-creditor:${clubId}`;
const mandateAad = (clubId: string, reference: string) => `sepa-mandate:${clubId}:${reference}`;

/** Bank und BIC aus einer deutschen IBAN (Bankleitzahl an Stelle 5–12). */
function bankOf(iban: string): { name: string; bic: string | null } | null {
  return iban.startsWith("DE") ? bankForCode(iban.slice(4, 12)) : null;
}

// ---------------------------------------------------------------------------------------------
// Einstellungen
// ---------------------------------------------------------------------------------------------

export interface SepaSettings {
  creditorId: string | null;
  creditorName: string;
  accountId: string | null;
  ibanMasked: string | null;
  bic: string | null;
  prenotificationDays: number;
  /** Alles da, was eine Lastschrift-Datei braucht. */
  ready: boolean;
  accounts: { value: string; label: string }[];
}

export async function getSepaSettings(ctx: TenantContext): Promise<SepaSettings | null> {
  assertFinance(ctx, "finance:read");
  const [settings, club, accounts] = await Promise.all([
    ctx.db.financeSettings.findUnique({ where: { clubId: ctx.clubId } }),
    ctx.db.club.findFirst({ select: { name: true } }),
    ctx.db.financeAccount.findMany({
      where: { archivedAt: null, kind: "BANK" },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true, isDefault: true },
    }),
  ]);
  if (!settings) return null;
  const accountId =
    settings.sepaAccountId ?? accounts.find((a) => a.isDefault)?.id ?? accounts[0]?.id ?? null;
  return {
    creditorId: settings.sepaCreditorId,
    creditorName: settings.sepaCreditorName ?? sepaText(club?.name ?? "", 70),
    accountId,
    ibanMasked: settings.sepaIbanMasked,
    bic: settings.sepaBic,
    prenotificationDays: settings.sepaPrenotificationDays,
    ready: Boolean(
      settings.sepaCreditorId &&
      settings.sepaCreditorName &&
      settings.sepaIbanEncrypted &&
      settings.sepaAccountId,
    ),
    accounts: accounts.map((a) => ({ value: a.id, label: a.name })),
  };
}

export async function updateSepaSettings(ctx: TenantContext, input: unknown): Promise<void> {
  assertFinance(ctx, "finance:manage");
  const data = parseInput(sepaSettingsSchema, input);
  await ctx.db.$transaction(async (tx) => {
    const settings = await tx.financeSettings.findUnique({ where: { clubId: ctx.clubId } });
    if (!settings) throw conflict("Bitte richte zuerst das Kassenbuch ein.");
    const account = await tx.financeAccount.findFirst({
      where: { id: data.accountId, archivedAt: null, kind: "BANK" },
      select: { id: true, name: true },
    });
    if (!account)
      throw validationFailed({ accountId: ["Bitte wähle das Bankkonto für den Einzug."] });
    const iban = data.iban ? normalizeIban(data.iban)! : null;
    if (!iban && !settings.sepaIbanEncrypted)
      throw validationFailed({ iban: ["Bitte gib die IBAN des Vereinskontos ein."] });
    const bic = data.bic ?? (iban ? (bankOf(iban)?.bic ?? null) : settings.sepaBic);
    await tx.financeSettings.update({
      where: { clubId: ctx.clubId },
      data: {
        sepaCreditorId: compactId(data.creditorId),
        sepaCreditorName: sepaText(data.creditorName, 70),
        sepaAccountId: account.id,
        ...(iban
          ? {
              sepaIbanEncrypted: sealSecret(iban, creditorAad(ctx.clubId)),
              sepaIbanMasked: maskIban(iban),
            }
          : {}),
        sepaBic: bic,
        sepaPrenotificationDays: Number(data.prenotificationDays),
        updatedById: ctx.userId,
      },
    });
    await recordAudit(tx, auditActor(ctx), {
      action: "finance.sepa_settings_updated",
      entityType: "FinanceSettings",
      entityId: ctx.clubId,
      summary: `Lastschrift-Einstellungen: Gläubiger-ID ${compactId(data.creditorId)}, Einzug auf ${account.name}${iban ? ` (${maskIban(iban)})` : ""}, Vorabankündigung ${data.prenotificationDays} Tage`,
    });
  });
}

/** IBAN des Einzugskontos im Klartext – nur für die Lastschrift-Datei. */
export async function creditorIban(tx: TenantTx, clubId: string): Promise<string | null> {
  const settings = await tx.financeSettings.findUnique({
    where: { clubId },
    select: { sepaIbanEncrypted: true },
  });
  return settings?.sepaIbanEncrypted
    ? openSecret(settings.sepaIbanEncrypted, creditorAad(clubId))
    : null;
}

/** IBAN eines Mandats im Klartext – nur für die Lastschrift-Datei. */
export function mandateIban(clubId: string, mandate: { reference: string; ibanEncrypted: string }) {
  return openSecret(mandate.ibanEncrypted, mandateAad(clubId, mandate.reference));
}

// ---------------------------------------------------------------------------------------------
// Mandate
// ---------------------------------------------------------------------------------------------

export interface MandateDto {
  id: string;
  reference: string;
  signedOn: Date;
  accountHolder: string;
  ibanMasked: string;
  bankName: string | null;
  bic: string | null;
  status: "ACTIVE" | "REVOKED";
  /** 36 Monate ohne Einzug – gilt nicht mehr (ein neues Mandat ist nötig). */
  expired: boolean;
  firstCollectedOn: Date | null;
  lastCollectedOn: Date | null;
  revokedAt: Date | null;
  revokedReason: string | null;
}

/** Mandate eines Zahlers, das geltende zuerst. */
export async function listMandates(ctx: TenantContext, memberId: string): Promise<MandateDto[]> {
  assertFinance(ctx, "finance:read");
  const rows = await ctx.db.sepaMandate.findMany({
    where: { memberId },
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
  });
  const today = todayCalendarDate();
  return rows.map((row) => ({
    id: row.id,
    reference: row.reference,
    signedOn: row.signedOn,
    accountHolder: row.accountHolder,
    ibanMasked: row.ibanMasked,
    bankName: row.bankName,
    bic: row.bic,
    status: row.status,
    expired: row.status === "ACTIVE" && mandateExpired(row, today),
    firstCollectedOn: row.firstCollectedOn,
    lastCollectedOn: row.lastCollectedOn,
    revokedAt: row.revokedAt,
    revokedReason: row.revokedReason,
  }));
}

/** Neues Mandat: IBAN geprüft und verschlüsselt, Referenz automatisch („M-2026-0012“) oder wie auf dem Papier. */
export async function createMandate(
  ctx: TenantContext,
  input: unknown,
): Promise<{ id: string; reference: string }> {
  assertFinance(ctx, "finance:manage");
  const data = parseInput(mandateCreateSchema, input);
  const iban = normalizeIban(data.iban)!;
  const signedOn = parseCalendarDate(data.signedOn)!;
  if (signedOn.getTime() > todayCalendarDate().getTime())
    throw validationFailed({ signedOn: ["Das Mandat muss schon unterschrieben sein."] });
  return ctx.db.$transaction(async (tx) => {
    const member = await tx.member.findFirst({
      where: { id: data.memberId },
      select: { id: true, firstName: true, lastName: true, deletedAt: true, anonymizedAt: true },
    });
    if (!member || member.deletedAt || member.anonymizedAt) throw notFound("Das Mitglied");
    const active = await tx.sepaMandate.findFirst({
      where: { memberId: member.id, status: "ACTIVE" },
      select: { reference: true },
    });
    if (active)
      throw conflict(
        `Für ${member.firstName} ${member.lastName} gilt schon das Mandat ${active.reference} – widerrufe es zuerst.`,
      );
    return insertMandate(tx, ctx, {
      member,
      reference: data.reference,
      signedOn,
      accountHolder: data.accountHolder,
      iban,
      bic: data.bic,
    });
  });
}

/**
 * Legt ein Mandat in einer laufenden Transaktion an (Referenz automatisch „M-2026-0012“, wenn keine angegeben), mit
 * Protokoll. Auch für den Kontowechsel aus einem Änderungsantrag (members/change-requests.ts). Die Prüfung „kein geltendes
 * Mandat“ und die Rechte macht der Aufrufer.
 */
export async function insertMandate(
  tx: TenantTx,
  ctx: TenantContext,
  input: {
    member: { id: string; firstName: string; lastName: string };
    reference?: string;
    signedOn: Date;
    accountHolder: string;
    iban: string;
    bic?: string;
    summarySuffix?: string;
  },
): Promise<{ id: string; reference: string }> {
  const { member, iban, signedOn } = input;
  let reference = input.reference;
  if (!reference) {
    const year = todayCalendarDate().getUTCFullYear();
    const [number] = await nextNumbers(tx, ctx.clubId, "MANDATE", year);
    reference = `M-${year}-${String(number).padStart(4, "0")}`;
  }
  const bank = bankOf(iban);
  const created = await tx.sepaMandate.create({
    data: {
      clubId: ctx.clubId,
      memberId: member.id,
      reference,
      signedOn,
      accountHolder: input.accountHolder,
      ibanEncrypted: sealSecret(iban, mandateAad(ctx.clubId, reference)),
      ibanMasked: maskIban(iban),
      ibanHash: hashIban(ctx.clubId, iban),
      bic: input.bic ?? bank?.bic ?? null,
      bankName: bank?.name ?? null,
      createdById: ctx.userId,
    },
    select: { id: true },
  });
  await recordAudit(tx, auditActor(ctx), {
    action: "finance.mandate_created",
    entityType: "SepaMandate",
    entityId: created.id,
    summary: `Lastschriftmandat ${reference} für ${member.firstName} ${member.lastName} (${maskIban(iban)}, unterschrieben am ${formatCalendarDate(signedOn)})${input.summarySuffix ?? ""}`,
  });
  return { id: created.id, reference };
}

export async function revokeMandate(ctx: TenantContext, input: unknown): Promise<void> {
  assertFinance(ctx, "finance:manage");
  const data = parseInput(mandateRevokeSchema, input);
  await ctx.db.$transaction(async (tx) => {
    const mandate = await tx.sepaMandate.findFirst({
      where: { id: data.id },
      select: { id: true, reference: true, status: true },
    });
    if (!mandate) throw notFound("Das Mandat");
    if (mandate.status === "REVOKED") throw conflict("Dieses Mandat ist schon widerrufen.");
    await tx.sepaMandate.update({
      where: { id: mandate.id },
      data: {
        status: "REVOKED",
        revokedAt: new Date(),
        revokedReason: data.reason,
        revokedById: ctx.userId,
      },
    });
    await recordAudit(tx, auditActor(ctx), {
      action: "finance.mandate_revoked",
      entityType: "SepaMandate",
      entityId: mandate.id,
      summary: `Lastschriftmandat ${mandate.reference} widerrufen: ${data.reason}`,
    });
  });
}

/** Für die Karte „Beitrag“: ob jemand mit Finanzrecht Mandate sehen darf. */
export const canSeeMandates = (ctx: TenantContext) => canFinance(ctx, "finance:read");
