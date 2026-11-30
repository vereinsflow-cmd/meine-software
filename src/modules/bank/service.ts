import { createHash } from "node:crypto";
import type { FinanceAccountKind } from "@/generated/prisma/enums";
import {
  formatCalendarDate,
  formatEuroFromCents,
  toDateInputValue,
  todayCalendarDate,
} from "@/lib/dates";
import { centsToInput } from "@/lib/money";
import { parseInput, toActionError } from "@/server/action";
import { recordAudit } from "@/server/audit/audit";
import { lockUntilCommit, type TenantDb, type TenantTx } from "@/server/db/tenant";
import { env } from "@/server/env";
import { conflict, notFound, validationFailed } from "@/server/errors";
import { auditActor, type TenantContext } from "@/server/tenancy/context-core";
import { assertFinance, canFinance } from "@/modules/finance/access";
import { LONG_TX, createEntryInTx } from "@/modules/finance/ledger";
import { entryNumber } from "@/modules/finance/ledger-format";
import { entrySchema } from "@/modules/finance/ledger-schemas";
import { creditByPayer } from "@/modules/fees/credit";
import { lockCharges } from "@/modules/fees/ledger-hooks";
import { bookFeePaymentInTx } from "@/modules/fees/payments";
import {
  bookDebitCreditInTx,
  bookDebitReturnInTx,
  pendingDebitCredits,
  returnCandidates,
} from "@/modules/sepa/debits";
import { chargeNumber } from "@/modules/fees/run";
import type { StatementFile } from "./files";
import { hashIban } from "./iban";
import {
  nameKey,
  returnReasonText,
  suggestAll,
  type LearnedCategory,
  type MatchContext,
  type Suggestion,
} from "./match";
import {
  bankBookSchema,
  bankIgnoreSchema,
  bankReopenSchema,
  bankUndoImportSchema,
} from "./schemas";
import { dedupeKeys, parseStatementFiles } from "./statement";
import { StatementError, maskIban, type ParsedStatement } from "./statement-types";

/**
 * Kontoauszug (Etappe 9–10, docs/adr/0015-kontoauszug.md): einlesen (erst Vorschau, dann übernehmen), Umsätze mit
 * Vorschlägen prüfen und buchen – als Zahlung auf Beiträge, als Einnahme/Ausgabe, als bezahlte Rechnung oder durch
 * Verknüpfen mit einer schon vorhandenen Buchung –, ignorieren, wieder öffnen. Lesen braucht `finance:read`, alles andere
 * `finance:manage`.
 */

type Db = TenantDb | TenantTx;

const MAX_FILES = 400;
const PAGE_SIZE = 50;

const iso = (date: Date) => toDateInputValue(date);

// ---------------------------------------------------------------------------------------------
// Einlesen
// ---------------------------------------------------------------------------------------------

export interface ImportSummary {
  format: "CAMT053" | "CSV";
  fileName: string;
  accountName: string;
  ibanMasked: string | null;
  /** Die Datei gehört offenbar zu einem anderen Konto (Text) – dann wird nicht eingelesen. */
  mismatch: string | null;
  /** Konto, zu dem die Datei passt (nach früheren Auszügen). */
  suggestedAccountId: string | null;
  fromDate: string | null;
  toDate: string | null;
  rowCount: number;
  newCount: number;
  duplicateCount: number;
  /** Vor dem Beginn des Kassenbuchs bzw. mit einem Tag in der Zukunft – nicht übernommen. */
  skippedCount: number;
  balance: { cents: number; date: string } | null;
  warnings: string[];
}

function filesName(files: StatementFile[]): string {
  if (files.length === 1) return files[0]!.name.trim().slice(0, 200) || "Kontoauszug";
  return `${files.length} Dateien`;
}

function filesHash(files: StatementFile[]): string {
  const hash = createHash("sha256");
  for (const file of files) hash.update(file.name).update("\0").update(file.bytes);
  return hash.digest("hex");
}

function checkFiles(files: StatementFile[]): void {
  if (files.length === 0) throw validationFailed({ file: ["Bitte wähle eine Datei aus."] });
  if (files.length > MAX_FILES)
    throw validationFailed({ file: [`Höchstens ${MAX_FILES} Dateien auf einmal.`] });
  const total = files.reduce((sum, file) => sum + file.bytes.length, 0);
  if (total > env.MAX_UPLOAD_MB * 1024 * 1024)
    throw validationFailed({
      file: [`Die Dateien sind zu groß (höchstens ${env.MAX_UPLOAD_MB} MB).`],
    });
}

async function analyze(ctx: TenantContext, db: Db, accountId: string, files: StatementFile[]) {
  checkFiles(files);
  const settings = await db.financeSettings.findUnique({ where: { clubId: ctx.clubId } });
  if (!settings) throw conflict("Bitte richte zuerst das Kassenbuch ein.");
  const account = await db.financeAccount.findFirst({
    where: { id: accountId, archivedAt: null },
    select: { id: true, name: true, kind: true },
  });
  if (!account) throw validationFailed({ accountId: ["Bitte wähle ein Konto."] });
  if (account.kind === "CASH")
    throw validationFailed({
      accountId: ["Kontoauszüge gehören zu einem Bankkonto, nicht zur Barkasse."],
    });
  let statement: ParsedStatement;
  try {
    statement = parseStatementFiles(files);
  } catch (error) {
    if (error instanceof StatementError) throw validationFailed({ file: [error.message] });
    throw error;
  }
  const today = iso(todayCalendarDate());
  const start = iso(settings.ledgerStartDate);
  const keys = dedupeKeys(statement.rows);
  const rows = statement.rows.map((row, index) => ({ row, key: keys[index]! }));
  const usable = rows.filter(({ row }) => row.bookingDate >= start && row.bookingDate <= today);
  const existing = new Set(
    (
      await db.bankTransaction.findMany({
        where: { accountId, dedupeKey: { in: usable.map((r) => r.key) } },
        select: { dedupeKey: true },
      })
    ).map((r) => r.dedupeKey),
  );
  const fresh = usable.filter((r) => !existing.has(r.key));
  const warnings = [...statement.warnings];
  const beforeStart = rows.filter(({ row }) => row.bookingDate < start).length;
  const future = rows.filter(({ row }) => row.bookingDate > today).length;
  if (beforeStart > 0)
    warnings.push(
      `${beforeStart} ${beforeStart === 1 ? "Umsatz liegt" : "Umsätze liegen"} vor dem Beginn des Kassenbuchs (${formatCalendarDate(settings.ledgerStartDate)}) und ${beforeStart === 1 ? "bleibt" : "bleiben"} draußen.`,
    );
  if (future > 0)
    warnings.push(
      `${future} ${future === 1 ? "Umsatz" : "Umsätze"} mit einem Tag in der Zukunft übersprungen.`,
    );

  // Gehört die Datei zu diesem Konto? Vergleich mit dem letzten Auszug, der eine IBAN hatte.
  const ibanHash = statement.iban ? hashIban(ctx.clubId, statement.iban) : null;
  let mismatch: string | null = null;
  let suggestedAccountId: string | null = null;
  if (ibanHash && statement.iban) {
    const last = await db.bankImport.findFirst({
      where: { accountId, ibanHash: { not: null } },
      orderBy: { createdAt: "desc" },
      select: { ibanHash: true, ibanMasked: true },
    });
    if (last && last.ibanHash !== ibanHash) {
      const other = await db.bankImport.findFirst({
        where: { ibanHash, accountId: { not: accountId }, account: { archivedAt: null } },
        orderBy: { createdAt: "desc" },
        select: { account: { select: { id: true, name: true } } },
      });
      suggestedAccountId = other?.account.id ?? null;
      mismatch = `Die Datei gehört zum Konto ${maskIban(statement.iban)} – für „${account.name}“ wurden bisher Auszüge von ${last.ibanMasked} eingelesen.${other ? ` Sie passt zu „${other.account.name}“.` : " Bitte das richtige Konto wählen."}`;
    }
  }
  const dates = rows.map(({ row }) => row.bookingDate).sort();
  const summary: ImportSummary = {
    format: statement.format,
    fileName: filesName(files),
    accountName: account.name,
    ibanMasked: statement.iban ? maskIban(statement.iban) : null,
    mismatch,
    suggestedAccountId,
    fromDate: dates[0] ?? null,
    toDate: dates.at(-1) ?? null,
    rowCount: rows.length,
    newCount: fresh.length,
    duplicateCount: usable.length - fresh.length,
    skippedCount: beforeStart + future,
    balance: statement.balance ?? null,
    warnings,
  };
  return { summary, fresh, statement, ibanHash, account };
}

/** Vorschau: was ein Auszug bringen würde (nichts wird gespeichert). */
export async function previewBankImport(
  ctx: TenantContext,
  input: { accountId: string; files: StatementFile[] },
): Promise<ImportSummary> {
  assertFinance(ctx, "finance:manage");
  return (await analyze(ctx, ctx.db, input.accountId, input.files)).summary;
}

/** Übernehmen: neue Umsätze speichern (schon bekannte bleiben, wie sie sind). */
export async function importBankStatement(
  ctx: TenantContext,
  input: { accountId: string; files: StatementFile[] },
): Promise<ImportSummary & { importId: string | null }> {
  assertFinance(ctx, "finance:manage");
  return ctx.db.$transaction(async (tx) => {
    await lockUntilCommit(tx, ctx.clubId, `bank-import:${input.accountId}`);
    const { summary, fresh, statement, ibanHash, account } = await analyze(
      ctx,
      tx,
      input.accountId,
      input.files,
    );
    if (summary.mismatch) throw conflict(summary.mismatch);
    if (fresh.length === 0) return { ...summary, importId: null };
    const fromDate = summary.fromDate ? new Date(`${summary.fromDate}T00:00:00Z`) : null;
    const toDate = summary.toDate ? new Date(`${summary.toDate}T00:00:00Z`) : null;
    const created = await tx.bankImport.create({
      data: {
        clubId: ctx.clubId,
        accountId: account.id,
        format: statement.format,
        fileName: summary.fileName,
        fileHash: filesHash(input.files),
        ibanMasked: summary.ibanMasked,
        ibanHash,
        fromDate,
        toDate,
        balanceCents: summary.balance?.cents ?? null,
        balanceDate: summary.balance ? new Date(`${summary.balance.date}T00:00:00Z`) : null,
        rowCount: summary.rowCount,
        newCount: summary.newCount,
        duplicateCount: summary.duplicateCount,
        skippedCount: summary.skippedCount,
        createdById: ctx.userId,
      },
      select: { id: true },
    });
    await tx.bankTransaction.createMany({
      data: fresh.map(({ row, key }) => ({
        clubId: ctx.clubId,
        accountId: account.id,
        importId: created.id,
        dedupeKey: key,
        bookingDate: new Date(`${row.bookingDate}T00:00:00Z`),
        valueDate: row.valueDate ? new Date(`${row.valueDate}T00:00:00Z`) : null,
        amountCents: row.amountCents,
        counterpartyName: row.name ?? null,
        counterpartyIbanMasked: row.iban ? maskIban(row.iban) : null,
        counterpartyIbanHash: row.iban ? hashIban(ctx.clubId, row.iban) : null,
        purpose: row.purpose ?? null,
        bankText: row.bankText ?? null,
        endToEndId: row.endToEndId ?? null,
        mandateReference: row.mandateReference ?? null,
        creditorId: row.creditorId ?? null,
        returnReason: row.returnReason ?? null,
      })),
      skipDuplicates: true,
    });
    await recordAudit(tx, auditActor(ctx), {
      action: "finance.bank_imported",
      entityType: "BankImport",
      entityId: created.id,
      summary: `Kontoauszug „${summary.fileName}“ für ${account.name} eingelesen: ${summary.newCount} neue Umsätze${summary.fromDate ? ` (${formatCalendarDate(summary.fromDate)} bis ${formatCalendarDate(summary.toDate!)})` : ""}`,
    });
    return { ...summary, importId: created.id };
  }, LONG_TX);
}

/** Einen eingelesenen Auszug zurücknehmen – nur, solange keiner seiner Umsätze gebucht ist (die Datenbank sichert das). */
export async function undoBankImport(ctx: TenantContext, input: unknown): Promise<void> {
  assertFinance(ctx, "finance:manage");
  const { importId } = parseInput(bankUndoImportSchema, input);
  await ctx.db.$transaction(async (tx) => {
    const row = await tx.bankImport.findFirst({
      where: { id: importId },
      select: { id: true, accountId: true, fileName: true, account: { select: { name: true } } },
    });
    if (!row) throw notFound("Der Kontoauszug");
    await lockUntilCommit(tx, ctx.clubId, `bank-import:${row.accountId}`);
    const booked = await tx.bankTransaction.count({ where: { importId, status: "BOOKED" } });
    if (booked > 0)
      throw conflict(
        `Aus diesem Auszug ${booked === 1 ? "ist schon 1 Umsatz" : `sind schon ${booked} Umsätze`} gebucht – zurücknehmen geht nicht mehr.`,
      );
    await tx.bankImport.delete({ where: { id: importId } });
    await recordAudit(tx, auditActor(ctx), {
      action: "finance.bank_import_undone",
      entityType: "BankImport",
      entityId: importId,
      summary: `Kontoauszug „${row.fileName}“ (${row.account.name}) zurückgenommen`,
    });
  });
}

// ---------------------------------------------------------------------------------------------
// Vorschläge
// ---------------------------------------------------------------------------------------------

type OpenTx = {
  id: string;
  accountId: string;
  bookingDate: Date;
  amountCents: number;
  counterpartyName: string | null;
  counterpartyIbanHash: string | null;
  purpose: string | null;
  bankText: string | null;
  endToEndId: string | null;
  mandateReference: string | null;
  returnReason: string | null;
};

const targetOf = (line: { departmentId: string | null; eventId: string | null }) =>
  line.departmentId ? `a:${line.departmentId}` : line.eventId ? `v:${line.eventId}` : null;

/** Alles, was die Vorschläge brauchen – in wenigen Abfragen für alle offenen Umsätze. */
async function matchContext(db: Db, open: OpenTx[]): Promise<MatchContext> {
  const hashes = [
    ...new Set(open.map((t) => t.counterpartyIbanHash).filter((h): h is string => !!h)),
  ];
  const dates = open.map((t) => t.bookingDate.getTime());
  const from = new Date(Math.min(...dates) - 8 * 86_400_000);
  const to = new Date(Math.max(...dates) + 8 * 86_400_000);
  const accountIds = [...new Set(open.map((t) => t.accountId))];
  const [charges, booked, entries, invoices, categories, debits, returns] = await Promise.all([
    db.charge.findMany({
      where: { status: "OPEN" },
      select: {
        id: true,
        year: true,
        number: true,
        payerMemberId: true,
        payerName: true,
        debtorName: true,
        amountCents: true,
        paidCents: true,
        dueDate: true,
        payer: { select: { firstName: true, lastName: true } },
      },
    }),
    // Gelerntes aus gebuchten Umsätzen (die jüngsten zuerst): IBAN → Zahler, Gegenüber → Kategorie.
    db.bankTransaction.findMany({
      where: {
        status: "BOOKED",
        OR: [
          ...(hashes.length > 0 ? [{ counterpartyIbanHash: { in: hashes } }] : []),
          { counterpartyName: { not: null } },
        ],
      },
      orderBy: { bookingDate: "desc" },
      take: 3_000,
      select: {
        amountCents: true,
        counterpartyName: true,
        counterpartyIbanHash: true,
        entry: {
          select: {
            kind: true,
            feePayments: { select: { payerMemberId: true, reversedAt: true } },
            lines: {
              select: {
                categoryId: true,
                departmentId: true,
                eventId: true,
                category: { select: { name: true, archivedAt: true } },
              },
            },
          },
        },
      },
    }),
    db.ledgerEntry.findMany({
      where: {
        accountId: { in: accountIds },
        kind: { in: ["STANDARD", "TRANSFER"] },
        bookingDate: { gte: from, lte: to },
        reversedBy: { is: null },
        bankTransaction: { is: null },
      },
      select: {
        id: true,
        year: true,
        number: true,
        accountId: true,
        bookingDate: true,
        amountCents: true,
        description: true,
      },
    }),
    db.invoice.findMany({
      where: { status: "OPEN", amountCents: { not: null }, document: { is: { deletedAt: null } } },
      select: { id: true, amountCents: true, document: { select: { name: true } } },
    }),
    db.financeCategory.findMany({
      where: {
        archivedAt: null,
        OR: [
          { systemKey: { in: ["BANK_FEES", "DONATIONS"] } },
          { name: "Zinsen", direction: "INCOME" },
        ],
      },
      select: { id: true, name: true, systemKey: true },
    }),
    pendingDebitCredits(db),
    returnCandidates(db),
  ]);
  const ibanPayers = new Map<string, string>();
  const learned = new Map<string, LearnedCategory>();
  for (const row of booked) {
    const sign = row.amountCents > 0 ? "+" : "-";
    // Gelernt wird nur aus Zahlungen eines einzelnen Zahlers (nicht aus einer Lastschrift-Gutschrift).
    const payment = row.entry?.feePayments.length === 1 ? row.entry.feePayments[0] : undefined;
    const anyPayment = (row.entry?.feePayments.length ?? 0) > 0;
    if (
      row.counterpartyIbanHash &&
      payment &&
      !payment.reversedAt &&
      !ibanPayers.has(row.counterpartyIbanHash)
    )
      ibanPayers.set(row.counterpartyIbanHash, payment.payerMemberId);
    const line = row.entry?.lines.length === 1 ? row.entry.lines[0]! : null;
    if (!line || anyPayment || row.entry?.kind !== "STANDARD" || line.category.archivedAt) continue;
    const value = {
      categoryId: line.categoryId,
      target: targetOf(line),
      label: line.category.name,
    };
    const keys = [
      row.counterpartyIbanHash ? `iban:${row.counterpartyIbanHash}:${sign}` : null,
      row.counterpartyName ? `name:${nameKey(row.counterpartyName)}:${sign}` : null,
    ];
    for (const key of keys) if (key && !learned.has(key)) learned.set(key, value);
  }
  // Namen der gelernten Zahler, die gerade keine offenen Beiträge haben (ihr Geld würde Guthaben).
  const people = new Map(charges.map((c) => [c.payerMemberId, c.payer]));
  const missing = [...new Set(ibanPayers.values())].filter((id) => !people.has(id));
  if (missing.length > 0)
    for (const member of await db.member.findMany({
      where: { id: { in: missing } },
      select: { id: true, firstName: true, lastName: true },
    }))
      people.set(member.id, { firstName: member.firstName, lastName: member.lastName });
  const category = (key: string) => {
    const found = categories.find((c) => c.systemKey === key);
    return found ? { id: found.id, label: found.name } : undefined;
  };
  const interest = categories.find((c) => c.systemKey === null && c.name === "Zinsen");
  return {
    debits,
    returns,
    charges: charges.map((c) => ({
      id: c.id,
      number: chargeNumber(c.year, c.number),
      payerMemberId: c.payerMemberId,
      payerName: c.payerName,
      debtorName: c.debtorName,
      openCents: c.amountCents - c.paidCents,
      dueDate: iso(c.dueDate),
    })),
    people,
    ibanPayers,
    learned,
    entries: entries.map((e) => ({
      id: e.id,
      label: entryNumber(e.year, e.number),
      accountId: e.accountId,
      bookingDate: iso(e.bookingDate),
      amountCents: e.amountCents,
      description: e.description,
    })),
    invoices: invoices.map((i) => ({
      id: i.id,
      name: i.document.name,
      amountCents: i.amountCents!,
    })),
    categories: {
      bankFees: category("BANK_FEES"),
      donations: category("DONATIONS"),
      interest: interest ? { id: interest.id, label: interest.name } : undefined,
    },
  };
}

async function suggestionsFor(db: Db, open: OpenTx[]): Promise<Map<string, Suggestion>> {
  if (open.length === 0) return new Map();
  const context = await matchContext(db, open);
  return suggestAll(
    open.map((t) => ({
      id: t.id,
      accountId: t.accountId,
      bookingDate: iso(t.bookingDate),
      amountCents: t.amountCents,
      name: t.counterpartyName,
      ibanHash: t.counterpartyIbanHash,
      purpose: t.purpose,
      bankText: t.bankText,
      endToEndId: t.endToEndId,
      mandateReference: t.mandateReference,
      returnReason: t.returnReason,
    })),
    context,
  );
}

const openTxSelect = {
  id: true,
  accountId: true,
  bookingDate: true,
  amountCents: true,
  counterpartyName: true,
  counterpartyIbanHash: true,
  purpose: true,
  bankText: true,
  endToEndId: true,
  mandateReference: true,
  returnReason: true,
} as const;

// ---------------------------------------------------------------------------------------------
// Lesen: Seite „Bank“
// ---------------------------------------------------------------------------------------------

export type BankFilter = "offen" | "gebucht" | "ignoriert" | "alle";

export interface BankRow {
  id: string;
  account: { id: string; name: string };
  bookingDate: Date;
  amountCents: number;
  counterpartyName: string | null;
  ibanMasked: string | null;
  purpose: string | null;
  bankText: string | null;
  /** Rückbuchung mit Grund in Alltagssprache. */
  returnReason: string | null;
  status: "OPEN" | "BOOKED" | "IGNORED";
  entry: { id: string; label: string; description: string } | null;
  ignoredReason: string | null;
  suggestion: Suggestion | null;
}

export interface BankAccountState {
  id: string;
  name: string;
  kind: FinanceAccountKind;
  /** Stand laut Kassenbuch heute. */
  ledgerCents: number;
  /** Letzter Kontostand laut Bank (aus dem jüngsten Auszug mit Saldo). */
  bank: { cents: number; date: Date } | null;
  /** Stand laut Kassenbuch am Tag des Bank-Kontostands. */
  ledgerAtBankDateCents: number | null;
  /** Noch zu prüfende Umsätze bis zu diesem Tag. */
  openUntilBankDate: number;
}

export interface BankImportRow {
  id: string;
  accountName: string;
  fileName: string;
  format: "CAMT053" | "CSV";
  fromDate: Date | null;
  toDate: Date | null;
  newCount: number;
  duplicateCount: number;
  createdAt: Date;
  /** Noch nichts daraus gebucht – lässt sich zurücknehmen. */
  undoable: boolean;
}

export interface BankPage {
  setup: boolean;
  canManage: boolean;
  accounts: BankAccountState[];
  counts: Record<BankFilter, number>;
  /** Zu prüfen mit sicherem Vorschlag (lassen sich auf einmal buchen). */
  sureCount: number;
  withSuggestion: number;
  items: BankRow[];
  total: number;
  page: number;
  pageCount: number;
  imports: BankImportRow[];
}

const FILTER_STATUS: Record<BankFilter, ("OPEN" | "BOOKED" | "IGNORED")[]> = {
  offen: ["OPEN"],
  gebucht: ["BOOKED"],
  ignoriert: ["IGNORED"],
  alle: ["OPEN", "BOOKED", "IGNORED"],
};

export async function getBankPage(
  ctx: TenantContext,
  options: { filter?: BankFilter; page?: number; accountId?: string } = {},
): Promise<BankPage> {
  assertFinance(ctx, "finance:read");
  const canManage = canFinance(ctx, "finance:manage");
  const settings = await ctx.db.financeSettings.findUnique({ where: { clubId: ctx.clubId } });
  const empty: BankPage = {
    setup: false,
    canManage,
    accounts: [],
    counts: { offen: 0, gebucht: 0, ignoriert: 0, alle: 0 },
    sureCount: 0,
    withSuggestion: 0,
    items: [],
    total: 0,
    page: 1,
    pageCount: 1,
    imports: [],
  };
  if (!settings) return empty;
  const filter = options.filter ?? "offen";
  const accountFilter = options.accountId ? { accountId: options.accountId } : {};
  const [accounts, grouped, open, imports, balances] = await Promise.all([
    ctx.db.financeAccount.findMany({
      where: { archivedAt: null, kind: { not: "CASH" } },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true, kind: true },
    }),
    ctx.db.bankTransaction.groupBy({
      by: ["status"],
      where: accountFilter,
      _count: { _all: true },
    }),
    ctx.db.bankTransaction.findMany({
      where: { status: "OPEN", ...accountFilter },
      select: openTxSelect,
    }),
    ctx.db.bankImport.findMany({
      orderBy: { createdAt: "desc" },
      take: 10,
      select: {
        id: true,
        fileName: true,
        format: true,
        fromDate: true,
        toDate: true,
        newCount: true,
        duplicateCount: true,
        createdAt: true,
        account: { select: { name: true } },
        _count: { select: { transactions: { where: { status: "BOOKED" } } } },
      },
    }),
    ctx.db.ledgerEntry.groupBy({ by: ["accountId"], _sum: { amountCents: true } }),
  ]);
  const suggestions = await suggestionsFor(ctx.db, open);
  const countOf = (statuses: string[]) =>
    grouped.filter((g) => statuses.includes(g.status)).reduce((sum, g) => sum + g._count._all, 0);
  const where = { status: { in: FILTER_STATUS[filter] }, ...accountFilter };
  const total = countOf(FILTER_STATUS[filter]);
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(Math.max(options.page ?? 1, 1), pageCount);
  const rows = await ctx.db.bankTransaction.findMany({
    where,
    orderBy:
      filter === "offen"
        ? [{ bookingDate: "asc" }, { createdAt: "asc" }, { id: "asc" }]
        : [{ bookingDate: "desc" }, { createdAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
    select: {
      id: true,
      bookingDate: true,
      amountCents: true,
      counterpartyName: true,
      counterpartyIbanMasked: true,
      purpose: true,
      bankText: true,
      returnReason: true,
      status: true,
      ignoredReason: true,
      account: { select: { id: true, name: true } },
      entry: { select: { id: true, year: true, number: true, description: true } },
    },
  });

  // Abgleich je Konto: letzter Kontostand laut Bank gegen das Kassenbuch an diesem Tag.
  const latestBalances = await Promise.all(
    accounts.map((account) =>
      ctx.db.bankImport.findFirst({
        where: { accountId: account.id, balanceCents: { not: null } },
        orderBy: [{ balanceDate: "desc" }, { createdAt: "desc" }],
        select: { balanceCents: true, balanceDate: true },
      }),
    ),
  );
  const accountStates = await Promise.all(
    accounts.map(async (account, index) => {
      const latest = latestBalances[index];
      const bank =
        latest?.balanceCents != null && latest.balanceDate
          ? { cents: latest.balanceCents, date: latest.balanceDate }
          : null;
      const [atDate, openUntil] = bank
        ? await Promise.all([
            ctx.db.ledgerEntry.aggregate({
              where: { accountId: account.id, bookingDate: { lte: bank.date } },
              _sum: { amountCents: true },
            }),
            ctx.db.bankTransaction.count({
              where: { accountId: account.id, status: "OPEN", bookingDate: { lte: bank.date } },
            }),
          ])
        : [null, 0];
      return {
        id: account.id,
        name: account.name,
        kind: account.kind,
        ledgerCents: Number(
          balances.find((b) => b.accountId === account.id)?._sum.amountCents ?? 0,
        ),
        bank,
        ledgerAtBankDateCents: atDate ? Number(atDate._sum.amountCents ?? 0) : null,
        openUntilBankDate: openUntil,
      } satisfies BankAccountState;
    }),
  );
  const all = [...suggestions.values()];
  return {
    setup: true,
    canManage,
    accounts: accountStates,
    counts: {
      offen: countOf(["OPEN"]),
      gebucht: countOf(["BOOKED"]),
      ignoriert: countOf(["IGNORED"]),
      alle: countOf(["OPEN", "BOOKED", "IGNORED"]),
    },
    sureCount: all.filter((s) => s.sure).length,
    withSuggestion: all.length,
    items: rows.map((row) => ({
      id: row.id,
      account: row.account,
      bookingDate: row.bookingDate,
      amountCents: row.amountCents,
      counterpartyName: row.counterpartyName,
      ibanMasked: row.counterpartyIbanMasked,
      purpose: row.purpose,
      bankText: row.bankText,
      returnReason: returnReasonText(row.returnReason),
      status: row.status,
      entry: row.entry && {
        id: row.entry.id,
        label: entryNumber(row.entry.year, row.entry.number),
        description: row.entry.description,
      },
      ignoredReason: row.ignoredReason,
      suggestion: row.status === "OPEN" ? (suggestions.get(row.id) ?? null) : null,
    })),
    total,
    page,
    pageCount,
    imports: imports.map((row) => ({
      id: row.id,
      accountName: row.account.name,
      fileName: row.fileName,
      format: row.format,
      fromDate: row.fromDate,
      toDate: row.toDate,
      newCount: row.newCount,
      duplicateCount: row.duplicateCount,
      createdAt: row.createdAt,
      undoable: row._count.transactions === 0,
    })),
  };
}

/** Wie viele Umsätze noch zu prüfen sind (Leiste der Finanzen, „Das steht an“). */
export async function openBankCount(ctx: TenantContext): Promise<number> {
  if (!canFinance(ctx, "finance:read")) return 0;
  return ctx.db.bankTransaction.count({ where: { status: "OPEN" } });
}

// ---------------------------------------------------------------------------------------------
// Buchen, ignorieren, wieder öffnen
// ---------------------------------------------------------------------------------------------

/** Den Umsatz sperren und frisch lesen – zwei gleichzeitige Klicks buchen ihn nicht doppelt. */
async function lockOpen(tx: TenantTx, ctx: TenantContext, id: string) {
  await lockUntilCommit(tx, ctx.clubId, `bank-tx:${id}`);
  const row = await tx.bankTransaction.findFirst({
    where: { id },
    select: {
      id: true,
      accountId: true,
      bookingDate: true,
      amountCents: true,
      counterpartyName: true,
      purpose: true,
      bankText: true,
      returnReason: true,
      status: true,
    },
  });
  if (!row) throw notFound("Der Umsatz");
  if (row.status !== "OPEN")
    throw conflict("Dieser Umsatz ist schon erledigt – bitte lade die Seite neu.");
  return row;
}

/** Vorgeschlagene Beschreibung einer Einnahme/Ausgabe: Zweck, sonst Buchungstext, sonst Gegenüber. */
export function defaultDescription(row: {
  purpose: string | null;
  bankText: string | null;
  counterpartyName: string | null;
}): string {
  const text = row.purpose ?? row.bankText ?? row.counterpartyName ?? "Umsatz laut Kontoauszug";
  return text.length <= 200 ? text : `${text.slice(0, 199)}…`;
}

async function bookInTx(
  tx: TenantTx,
  ctx: TenantContext,
  data: ReturnType<typeof bankBookSchema.parse>,
): Promise<{ entryId: string; label: string }> {
  const row = await lockOpen(tx, ctx, data.id);
  if (data.mode === "link") {
    await lockUntilCommit(tx, ctx.clubId, `ledger-entry:${data.entryId}`);
    const entry = await tx.ledgerEntry.findFirst({
      where: { id: data.entryId },
      select: { id: true, year: true, number: true },
    });
    if (!entry) throw notFound("Die Buchung");
    await tx.bankTransaction.update({
      where: { id: row.id },
      data: { status: "BOOKED", entryId: entry.id, decidedAt: new Date(), decidedById: ctx.userId },
    });
    const label = entryNumber(entry.year, entry.number);
    await recordAudit(tx, auditActor(ctx), {
      action: "finance.bank_linked",
      entityType: "BankTransaction",
      entityId: row.id,
      summary: `Umsatz vom ${formatCalendarDate(row.bookingDate)} (${formatEuroFromCents(row.amountCents)}) mit Buchung ${label} verknüpft`,
    });
    return { entryId: entry.id, label };
  }
  let entryId: string;
  let label: string;
  if (data.mode === "return") {
    if (row.amountCents >= 0) throw conflict("Eine Rücklastschrift ist eine Belastung des Kontos.");
    await lockCharges(tx, ctx.clubId);
    const result = await bookDebitReturnInTx(tx, ctx, {
      itemId: data.itemId!,
      bookingDate: iso(row.bookingDate),
      amountCents: -row.amountCents,
      returnReason: row.returnReason ?? undefined,
      passOnFee: data.passOnFee ?? false,
      accountId: row.accountId,
    });
    entryId = result.entryId;
    label = result.label;
  } else if (data.mode === "debit") {
    if (row.amountCents <= 0) throw conflict("Eine Lastschrift-Gutschrift ist ein Geldeingang.");
    await lockCharges(tx, ctx.clubId);
    await lockUntilCommit(tx, ctx.clubId, `debit-batch:${data.batchId}`);
    const result = await bookDebitCreditInTx(tx, ctx, data.batchId!, {
      bookingDate: row.bookingDate,
      accountId: row.accountId,
      amountCents: row.amountCents,
    });
    entryId = result.entryId;
    label = result.label;
  } else if (data.mode === "fees") {
    if (row.amountCents <= 0)
      throw conflict("Nur ein Geldeingang kann eine Zahlung auf Beiträge sein.");
    await lockCharges(tx, ctx.clubId);
    const result = await bookFeePaymentInTx(tx, ctx, {
      payerMemberId: data.payerMemberId!,
      amountCents: row.amountCents,
      bookingDate: row.bookingDate,
      accountId: row.accountId,
      useCredit: data.useCredit ?? false,
    });
    entryId = result.entryId;
    label = result.entryLabel;
  } else {
    if (data.mode === "invoice" && row.amountCents >= 0)
      throw conflict("Eine Rechnung, die der Verein bezahlt, ist eine Ausgabe.");
    const entry = parseInput(entrySchema, {
      kind: row.amountCents > 0 ? "INCOME" : "EXPENSE",
      accountId: row.accountId,
      bookingDate: iso(row.bookingDate),
      description: data.description || defaultDescription(row),
      counterparty: row.counterpartyName?.slice(0, 140) ?? "",
      invoiceId: data.mode === "invoice" ? data.invoiceId : undefined,
      lines: [
        {
          categoryId: data.categoryId!,
          amount: centsToInput(Math.abs(row.amountCents)),
          target: data.target ?? "",
        },
      ],
    });
    const created = await createEntryInTx(tx, ctx, entry);
    entryId = created.id;
    label = created.label;
  }
  await tx.bankTransaction.update({
    where: { id: row.id },
    data: { status: "BOOKED", entryId, decidedAt: new Date(), decidedById: ctx.userId },
  });
  await recordAudit(tx, auditActor(ctx), {
    action: "finance.bank_booked",
    entityType: "BankTransaction",
    entityId: row.id,
    summary: `Umsatz vom ${formatCalendarDate(row.bookingDate)} (${formatEuroFromCents(row.amountCents)}) gebucht: Nr. ${label}`,
  });
  return { entryId, label };
}

/** „Buchen“ eines Umsatzes (siehe `bankBookSchema`). */
export async function bookBankTransaction(
  ctx: TenantContext,
  input: unknown,
): Promise<{ entryId: string; label: string }> {
  assertFinance(ctx, "finance:manage");
  const data = parseInput(bankBookSchema, input);
  return ctx.db.$transaction(async (tx) => bookInTx(tx, ctx, data), LONG_TX);
}

/** Alle sicheren Vorschläge buchen – jeder Umsatz einzeln (ein Fehler hält die übrigen nicht auf). */
export async function bookSureSuggestions(
  ctx: TenantContext,
): Promise<{ booked: number; failed: { date: Date; amountCents: number; message: string }[] }> {
  assertFinance(ctx, "finance:manage");
  const open = await ctx.db.bankTransaction.findMany({
    where: { status: "OPEN" },
    select: openTxSelect,
  });
  const suggestions = await suggestionsFor(ctx.db, open);
  let booked = 0;
  const failed: { date: Date; amountCents: number; message: string }[] = [];
  for (const row of [...open].sort((a, b) => a.bookingDate.getTime() - b.bookingDate.getTime())) {
    const suggestion = suggestions.get(row.id);
    if (!suggestion?.sure) continue;
    const input =
      suggestion.kind === "entry"
        ? { id: row.id, mode: "link" as const, entryId: suggestion.entryId }
        : suggestion.kind === "debit"
          ? { id: row.id, mode: "debit" as const, batchId: suggestion.batchId }
          : suggestion.kind === "return"
            ? { id: row.id, mode: "return" as const, itemId: suggestion.itemId, passOnFee: false }
            : suggestion.kind === "fees"
              ? {
                  id: row.id,
                  mode: "fees" as const,
                  payerMemberId: suggestion.payerMemberId,
                  useCredit: false,
                }
              : null;
    if (!input) continue;
    try {
      await ctx.db.$transaction(
        async (tx) => bookInTx(tx, ctx, parseInput(bankBookSchema, input)),
        LONG_TX,
      );
      booked += 1;
    } catch (error) {
      failed.push({
        date: row.bookingDate,
        amountCents: row.amountCents,
        message: toActionError(error, "bank-bulk").message,
      });
    }
  }
  return { booked, failed };
}

/** „Ignorieren“ mit Grund (z. B. schon anders gebucht). */
export async function ignoreBankTransaction(ctx: TenantContext, input: unknown): Promise<void> {
  assertFinance(ctx, "finance:manage");
  const data = parseInput(bankIgnoreSchema, input);
  await ctx.db.$transaction(async (tx) => {
    const row = await lockOpen(tx, ctx, data.id);
    await tx.bankTransaction.update({
      where: { id: row.id },
      data: {
        status: "IGNORED",
        ignoredReason: data.reason,
        decidedAt: new Date(),
        decidedById: ctx.userId,
      },
    });
    await recordAudit(tx, auditActor(ctx), {
      action: "finance.bank_ignored",
      entityType: "BankTransaction",
      entityId: row.id,
      summary: `Umsatz vom ${formatCalendarDate(row.bookingDate)} (${formatEuroFromCents(row.amountCents)}) ignoriert: ${data.reason}`,
    });
  });
}

/**
 * Wieder „zu prüfen“: ein ignorierter Umsatz – oder ein verknüpfter, dessen Verknüpfung nicht stimmt (die Buchung bleibt im
 * Kassenbuch; soll sie weg, storniert man sie dort – das öffnet den Umsatz ebenfalls).
 */
export async function reopenBankTransaction(ctx: TenantContext, input: unknown): Promise<void> {
  assertFinance(ctx, "finance:manage");
  const data = parseInput(bankReopenSchema, input);
  await ctx.db.$transaction(async (tx) => {
    await lockUntilCommit(tx, ctx.clubId, `bank-tx:${data.id}`);
    const row = await tx.bankTransaction.findFirst({
      where: { id: data.id },
      select: { id: true, status: true, bookingDate: true, amountCents: true },
    });
    if (!row) throw notFound("Der Umsatz");
    if (row.status === "OPEN") return;
    await tx.bankTransaction.update({
      where: { id: row.id },
      data: {
        status: "OPEN",
        entryId: null,
        ignoredReason: null,
        decidedAt: new Date(),
        decidedById: ctx.userId,
      },
    });
    await recordAudit(tx, auditActor(ctx), {
      action: "finance.bank_reopened",
      entityType: "BankTransaction",
      entityId: row.id,
      summary: `Umsatz vom ${formatCalendarDate(row.bookingDate)} (${formatEuroFromCents(row.amountCents)}) wieder zu prüfen${row.status === "BOOKED" ? " (Verknüpfung gelöst)" : ""}`,
    });
  });
}

// ---------------------------------------------------------------------------------------------
// Fenster „Umsatz buchen“
// ---------------------------------------------------------------------------------------------

export interface BankBookDialogData {
  transaction: {
    id: string;
    bookingDate: Date;
    amountCents: number;
    accountName: string;
    counterpartyName: string | null;
    ibanMasked: string | null;
    purpose: string | null;
    bankText: string | null;
    returnReason: string | null;
  };
  suggestion: Suggestion | null;
  defaultDescription: string;
  /** Zahler: mit offenen Beiträgen zuerst (Betrag offen, Guthaben). */
  payers: { value: string; label: string; openCents: number; creditCents: number }[];
  categories: { value: string; label: string }[];
  targets: { value: string; label: string; group: "Abteilung" | "Veranstaltung" }[];
  invoices: { value: string; label: string; amountCents: number }[];
  /** Buchungen, mit denen sich der Umsatz verknüpfen lässt (gleiches Konto, gleicher Betrag, 30 Tage daneben). */
  entries: { value: string; label: string }[];
}

/** Daten für das Fenster „Umsatz buchen“. */
export async function getBankBookDialogData(
  ctx: TenantContext,
  id: string,
): Promise<BankBookDialogData> {
  assertFinance(ctx, "finance:manage");
  const row = await ctx.db.bankTransaction.findFirst({
    where: { id },
    select: {
      ...openTxSelect,
      status: true,
      counterpartyIbanMasked: true,
      returnReason: true,
      account: { select: { name: true } },
    },
  });
  if (!row) throw notFound("Der Umsatz");
  if (row.status !== "OPEN") throw conflict("Dieser Umsatz ist schon erledigt.");
  const income = row.amountCents > 0;
  const today = todayCalendarDate();
  const [suggestions, members, open, credits, categories, departments, events, invoices, entries] =
    await Promise.all([
      suggestionsFor(ctx.db, [row]),
      income
        ? ctx.db.member.findMany({
            where: { deletedAt: null, anonymizedAt: null },
            orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
            select: { id: true, firstName: true, lastName: true },
          })
        : Promise.resolve([]),
      income
        ? ctx.db.charge.groupBy({
            by: ["payerMemberId"],
            where: { status: "OPEN" },
            _sum: { amountCents: true, paidCents: true },
          })
        : Promise.resolve([]),
      income ? creditByPayer(ctx.db) : Promise.resolve(new Map<string, number>()),
      ctx.db.financeCategory.findMany({
        where: {
          archivedAt: null,
          direction: { in: [income ? "INCOME" : "EXPENSE", "BOTH"] },
          systemKey: { notIn: ["TRANSFER", "OPENING"] },
        },
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        select: { id: true, name: true },
      }),
      ctx.db.department.findMany({
        where: { isActive: true },
        orderBy: { name: "asc" },
        select: { id: true, name: true },
      }),
      ctx.db.event.findMany({
        where: {
          deletedAt: null,
          startsAt: {
            gte: new Date(today.getTime() - 366 * 86_400_000),
            lte: new Date(today.getTime() + 366 * 86_400_000),
          },
        },
        orderBy: { startsAt: "desc" },
        take: 150,
        select: { id: true, title: true, startsAt: true },
      }),
      income
        ? Promise.resolve([])
        : ctx.db.invoice.findMany({
            where: {
              status: "OPEN",
              amountCents: { not: null },
              document: { is: { deletedAt: null } },
            },
            orderBy: { dueDate: "asc" },
            select: { id: true, amountCents: true, document: { select: { name: true } } },
          }),
      ctx.db.ledgerEntry.findMany({
        where: {
          accountId: row.accountId,
          amountCents: row.amountCents,
          kind: { in: ["STANDARD", "TRANSFER"] },
          reversedBy: { is: null },
          bankTransaction: { is: null },
          bookingDate: {
            gte: new Date(row.bookingDate.getTime() - 30 * 86_400_000),
            lte: new Date(row.bookingDate.getTime() + 30 * 86_400_000),
          },
        },
        orderBy: { bookingDate: "asc" },
        select: { id: true, year: true, number: true, bookingDate: true, description: true },
      }),
    ]);
  const openBy = new Map(
    open.map((g) => [g.payerMemberId, (g._sum.amountCents ?? 0) - (g._sum.paidCents ?? 0)]),
  );
  const payers = members
    .map((m) => ({
      value: m.id,
      label: `${m.firstName} ${m.lastName}`.trim(),
      openCents: openBy.get(m.id) ?? 0,
      creditCents: credits.get(m.id) ?? 0,
    }))
    .sort((a, b) => Number(b.openCents > 0) - Number(a.openCents > 0));
  return {
    transaction: {
      id: row.id,
      bookingDate: row.bookingDate,
      amountCents: row.amountCents,
      accountName: row.account.name,
      counterpartyName: row.counterpartyName,
      ibanMasked: row.counterpartyIbanMasked,
      purpose: row.purpose,
      bankText: row.bankText,
      returnReason: returnReasonText(row.returnReason),
    },
    suggestion: suggestions.get(row.id) ?? null,
    defaultDescription: defaultDescription(row),
    payers,
    categories: categories.map((c) => ({ value: c.id, label: c.name })),
    targets: [
      ...departments.map((d) => ({
        value: `a:${d.id}`,
        label: d.name,
        group: "Abteilung" as const,
      })),
      ...events.map((e) => ({
        value: `v:${e.id}`,
        label: `${e.title} (${formatCalendarDate(todayCalendarDate(e.startsAt))})`,
        group: "Veranstaltung" as const,
      })),
    ],
    invoices: invoices.map((i) => ({
      value: i.id,
      label: `${i.document.name} – ${formatEuroFromCents(i.amountCents!)}`,
      amountCents: i.amountCents!,
    })),
    entries: entries.map((e) => ({
      value: e.id,
      label: `Nr. ${entryNumber(e.year, e.number)} vom ${formatCalendarDate(e.bookingDate)}: ${e.description}`,
    })),
  };
}
