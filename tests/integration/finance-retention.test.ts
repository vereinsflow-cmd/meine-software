import { describe, expect, it } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import { toDateInputValue, todayCalendarDate } from "@/lib/dates";
import { prisma } from "@/server/db/client";
import { toActionError } from "@/server/action";
import { purgeFinance } from "@/server/jobs/finance-retention";
import { applyRetention } from "@/server/jobs/retention";
import { openFile } from "@/server/storage/files";
import { uploadDocument } from "@/modules/documents/service";
import { attachDonationFile } from "@/modules/donations/evidence";
import { issueReceipt } from "@/modules/donations/receipts";
import { recordDonation, updateTaxSettings } from "@/modules/donations/service";
import { bookBankTransaction, getBankPage, importBankStatement } from "@/modules/bank/service";
import { countCash } from "@/modules/finance/cash-count";
import { closePeriod, verifyPeriodCloses } from "@/modules/finance/closing";
import {
  accountBalances,
  createEntry,
  listAccounts,
  listCategories,
  setupLedger,
} from "@/modules/finance/ledger";
import { attachReceiptFile, attachReceiptNote } from "@/modules/finance/receipts";
import { getRetentionOverview, holdRetention, resumeRetention } from "@/modules/finance/retention";
import { PURGED_TEXT, parsePurgeCounts } from "@/modules/finance/retention-rules";
import { createFeeType } from "@/modules/fees/service";
import { analyzeFeeRun, executeFeeRun } from "@/modules/fees/run";
import { periodFor } from "@/modules/fees/periods";
import { createMandate, updateSepaSettings } from "@/modules/sepa/service";
import { createDebitBatch, debitFile, planDebits, submitDebitBatch } from "@/modules/sepa/debits";
import { addUserToClub, contextFor, createClub, createMember } from "../helpers/factories";

/**
 * Aufbewahrung der Finanzen (Etappe 22) gegen die echte Datenbank: Vor Ablauf der Frist bleibt alles (auch die Trigger
 * verweigern es), danach bereinigt die Aufbewahrungsroutine Kassenbuch, Beiträge, Lastschrift, Kontoauszug und Spenden –
 * Beträge und Kontostände bleiben, Dateien verschwinden. Angehalten bleibt alles. Der Stichtag kommt als `now` (Jahre im
 * Voraus); alles in diesen Tests entsteht heute oder in den Tagen danach.
 */

const PDF = new TextEncoder().encode("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
const CLUB_IBAN = "DE89370400440532013000";
const ANNA_IBAN = "DE02120300000000202051";

const thisYear = () => todayCalendarDate().getUTCFullYear();
const iso = (date: Date) => toDateInputValue(date);
/** Mittags in Berlin – weit weg von jeder Datumsgrenze. */
const noon = (year: number, month: number, day: number) =>
  new Date(Date.UTC(year, month - 1, day, 11));
/** Noch in der Frist: Alles von heute ist frühestens am 31.12. in 10 Jahren durch. */
const tooEarly = () => noon(thisYear() + 10, 12, 31);
/** Sicher danach – auch für einen Einzug, der erst im neuen Jahr eingezogen wird. */
const due = () => noon(thisYear() + 12, 1, 15);

/** Erster Tag des Monats vor `back` Monaten und dessen Schlüssel („2026-08“). */
function monthAgo(back: number) {
  const today = todayCalendarDate();
  const first = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - back, 1));
  return {
    first: toDateInputValue(first),
    day: (n: number) =>
      toDateInputValue(new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), n))),
    key: `${first.getUTCFullYear()}-${String(first.getUTCMonth() + 1).padStart(2, "0")}`,
  };
}

async function failure(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    const result = toActionError(error);
    return [result.message, ...Object.values(result.fieldErrors ?? {}).flat()].join(" | ");
  }
  throw new Error("Es wurde ein Fehler erwartet.");
}

/** Im Bereinigungsmodus mit Stichtag – wie die Aufbewahrungsroutine, um die Trigger direkt zu prüfen. */
function asPurge(day: Date, work: (tx: Prisma.TransactionClient) => Promise<unknown>) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('vereinsflow.finance_purge', 'on', true),
                                set_config('vereinsflow.purge_today', ${iso(day)}, true)`;
    await work(tx);
  });
}

async function ledgerClub(name: string) {
  const club = await createClub(name);
  const board = await addUserToClub(club, "BOARD");
  const member = await addUserToClub(club, "MEMBER");
  const ctx = {
    board: await contextFor(board.user.id, club.id),
    member: await contextFor(member.user.id, club.id),
  };
  const twoBack = monthAgo(2);
  await setupLedger(ctx.board, {
    ledgerStartDate: twoBack.first,
    bankName: "Girokonto",
    bankOpening: "1.000,00",
    withCash: true,
    cashName: "Barkasse",
    cashOpening: "100,00",
  });
  const accounts = await listAccounts(ctx.board);
  const categories = await listCategories(ctx.board);
  const bank = accounts.find((a) => a.kind === "BANK")!;
  const cash = accounts.find((a) => a.kind === "CASH")!;
  const cat = (n: string) => categories.find((c) => c.name === n)!.id;
  return { club, board, ctx, bank, cash, cat, twoBack, oneBack: monthAgo(1) };
}

describe("Aufbewahrung: Kassenbuch", () => {
  it("vor Ablauf der Frist bleibt alles; danach Texte, Belege, Abschlüsse und Kassenstürze weg, Kontostände gleich", async () => {
    const { club, ctx, bank, cash, cat, twoBack, oneBack } = await ledgerClub("Kassenverein");
    const max = await createMember(club.id, { firstName: "Max", lastName: "Muster" });
    const shirts = await createEntry(ctx.board, {
      kind: "EXPENSE",
      accountId: bank.id,
      bookingDate: twoBack.day(5),
      description: "Auslagen Trikots Max Muster",
      counterparty: "Max Muster",
      counterpartyMemberId: max.id,
      lines: [{ categoryId: cat("Sportmaterial"), amount: "80,00", note: "Größe M für Max" }],
    });
    const receipt = await attachReceiptFile(ctx.board, {
      entryId: shirts.id,
      fileName: "quittung.pdf",
      bytes: PDF,
    });
    const invoiceDoc = await uploadDocument(ctx.board, {
      fileName: "rechnung.pdf",
      bytes: PDF,
      access: "BOARD",
      invoice: { status: "OPEN", amountCents: 24_990 },
    });
    const invoice = await prisma.invoice.findFirstOrThrow({ where: { documentId: invoiceDoc.id } });
    await createEntry(ctx.board, {
      kind: "EXPENSE",
      accountId: bank.id,
      bookingDate: oneBack.day(3),
      description: "Hallenmiete",
      invoiceId: invoice.id,
      lines: [{ categoryId: cat("Sportmaterial"), amount: "249,90" }],
    });
    const kiosk = await createEntry(ctx.board, {
      kind: "INCOME",
      accountId: cash.id,
      bookingDate: toDateInputValue(todayCalendarDate()),
      description: "Kiosk Sommerfest",
      lines: [{ categoryId: cat("Verkauf Speisen und Getränke"), amount: "35,00" }],
    });
    await attachReceiptNote(ctx.board, { entryId: kiosk.id, note: "Strichliste bei Erika" });
    await closePeriod(ctx.board, { month: twoBack.key });
    await closePeriod(ctx.board, { month: oneBack.key });
    await countCash(ctx.board, { accountId: cash.id, counted: "135,00" });
    const documents = await prisma.document.findMany({
      where: { clubId: club.id },
      select: { id: true, storageKey: true },
    });
    expect(documents.map((d) => d.id).sort()).toEqual([receipt.id, invoiceDoc.id].sort());
    const balances = await accountBalances(ctx.board);

    // Noch in der Frist: Die Routine lässt alles, die Trigger verweigern es – auch im Bereinigungsmodus.
    expect(await purgeFinance(club.id, tooEarly())).toEqual({ years: 0, documents: 0 });
    expect(
      (await prisma.ledgerEntry.findUniqueOrThrow({ where: { id: shirts.id } })).description,
    ).toBe("Auslagen Trikots Max Muster");
    await expect(
      prisma.ledgerEntry.update({ where: { id: shirts.id }, data: { description: PURGED_TEXT } }),
    ).rejects.toThrow(/FINANCE_IMMUTABLE/);
    await expect(
      asPurge(tooEarly(), (tx) =>
        tx.ledgerEntry.update({ where: { id: shirts.id }, data: { description: PURGED_TEXT } }),
      ),
    ).rejects.toThrow(/FINANCE_IMMUTABLE/);
    await expect(
      asPurge(tooEarly(), (tx) => tx.financePeriodClose.deleteMany({ where: { clubId: club.id } })),
    ).rejects.toThrow(/FINANCE_IMMUTABLE/);
    // Nach der Frist, aber eine Spalte, die bleibt: weiter gesperrt.
    await expect(
      asPurge(due(), (tx) =>
        tx.ledgerEntry.update({ where: { id: shirts.id }, data: { documentDate: new Date() } }),
      ),
    ).rejects.toThrow(/FINANCE_IMMUTABLE/);

    const result = await purgeFinance(club.id, due());
    expect(result.documents).toBe(2);
    expect(result.years).toBeGreaterThanOrEqual(1);

    const entries = await prisma.ledgerEntry.findMany({ where: { clubId: club.id } });
    expect(entries.length).toBeGreaterThanOrEqual(5);
    for (const entry of entries)
      expect([entry.description, entry.counterpartyName, entry.counterpartyMemberId]).toEqual([
        PURGED_TEXT,
        null,
        null,
      ]);
    const lines = await prisma.ledgerLine.findMany({ where: { clubId: club.id } });
    expect(lines.every((l) => l.note === null && l.invoiceId === null)).toBe(true);
    expect(await prisma.ledgerAttachment.count({ where: { clubId: club.id } })).toBe(0);
    expect(await prisma.financePeriodClose.count({ where: { clubId: club.id } })).toBe(0);
    expect(await prisma.cashCount.count({ where: { clubId: club.id } })).toBe(0);
    // Belege und gebuchte Rechnung: Datensatz und Datei weg.
    expect(await prisma.document.count({ where: { clubId: club.id } })).toBe(0);
    expect(await prisma.invoice.count({ where: { clubId: club.id } })).toBe(0);
    for (const document of documents)
      await expect(openFile(club.id, document.storageKey)).rejects.toThrow();
    // Beträge bleiben: gleiche Kontostände, Prüfsummen ohne Abschluss in Ordnung, Mitglied unberührt.
    expect(await accountBalances(ctx.board)).toEqual(balances);
    expect(await verifyPeriodCloses(ctx.board)).toEqual({ ok: true, checked: 0 });
    expect(await prisma.member.findUniqueOrThrow({ where: { id: max.id } })).toMatchObject({
      firstName: "Max",
    });

    // Protokoll: je Jahr ein Eintrag mit Anzahlen, im Änderungsprotokoll ohne Namen.
    const purges = await prisma.financePurge.findMany({ where: { clubId: club.id } });
    expect(purges.every((p) => parsePurgeCounts(p.counts).ledger)).toBe(true);
    const total = purges.map((p) => parsePurgeCounts(p.counts));
    expect(total.reduce((sum, c) => sum + c.entries, 0)).toBe(entries.length);
    expect(total.reduce((sum, c) => sum + c.attachments, 0)).toBe(3);
    expect(total.reduce((sum, c) => sum + c.closes, 0)).toBe(2);
    expect(total.reduce((sum, c) => sum + c.cashCounts, 0)).toBe(1);
    expect(total.reduce((sum, c) => sum + c.documents, 0)).toBe(2);
    const audit = await prisma.auditLog.findMany({
      where: { clubId: club.id, action: "finance.retention_purged" },
    });
    expect(audit).toHaveLength(purges.length);
    expect(audit.every((a) => a.actorType === "SYSTEM" && !a.summary?.includes("Max"))).toBe(true);
    await expect(prisma.financePurge.deleteMany({ where: { clubId: club.id } })).rejects.toThrow(
      /FINANCE_IMMUTABLE/,
    );

    // Noch einmal: nichts mehr zu tun. Die Seite zeigt das Jahr als bereinigt.
    expect(await purgeFinance(club.id, due())).toEqual({ years: 0, documents: 0 });
    const overview = (await getRetentionOverview(ctx.board))!;
    expect(overview.years.find((y) => y.year === thisYear())).toMatchObject({ status: "purged" });
    expect(overview.purges[0]).toMatchObject({ ledger: true });
  });
});

describe("Aufbewahrung: Beiträge, Lastschrift, Kontoauszug", () => {
  it("erledigte Beiträge, Zahlungen, Lastschriften und Mandate ohne Namen; offene bleiben; Umsätze gelöscht", async () => {
    const club = await createClub("Beitragsverein");
    const board = await addUserToClub(club, "BOARD");
    const ctx = await contextFor(board.user.id, club.id);
    const lastYear = thisYear() - 1;
    await setupLedger(ctx, {
      ledgerStartDate: `${lastYear}-01-01`,
      bankName: "Girokonto",
      bankInstitute: "",
      bankOpening: "100,00",
      withCash: false,
    });
    const bank = (await listAccounts(ctx))[0]!;
    await updateSepaSettings(ctx, {
      creditorId: "DE98ZZZ09999999999",
      creditorName: "TSV Müßighausen",
      accountId: bank.id,
      iban: CLUB_IBAN,
      prenotificationDays: "1",
    });
    await createFeeType(ctx, {
      kind: "BASE",
      name: "Erwachsene",
      statuses: [],
      amount: "12,00",
      interval: "MONTHLY",
      validFrom: `${lastYear - 1}-01-01`,
    });
    await prisma.memberFeeAssignment.create({
      data: {
        clubId: club.id,
        memberId: board.member.id,
        kind: "EXEMPT",
        validFrom: new Date(Date.UTC(2000, 0, 1)),
        reason: "Testkonto",
      },
    });
    const person = async (firstName: string, method: "DIRECT_DEBIT" | "TRANSFER") => {
      const member = await prisma.member.create({
        data: {
          clubId: club.id,
          firstName,
          lastName: "Test",
          joinedAt: new Date(Date.UTC(2010, 0, 1)),
          birthDate: new Date(Date.UTC(1980, 4, 5)),
          status: "ACTIVE",
        },
      });
      await prisma.memberFinance.create({
        data: { clubId: club.id, memberId: member.id, paymentMethod: method },
      });
      return member;
    };
    const anna = await person("Anna", "DIRECT_DEBIT");
    const dora = await person("Dora", "TRANSFER");
    await createMandate(ctx, {
      memberId: anna.id,
      iban: ANNA_IBAN,
      accountHolder: "Anna Test",
      signedOn: `${lastYear}-01-10`,
    });
    const Q4 = periodFor("QUARTERLY", new Date(Date.UTC(lastYear, 9, 1)));
    const analysis = await analyzeFeeRun(ctx, { period: Q4 });
    await executeFeeRun(ctx, {
      periodStart: iso(Q4.start),
      dueDate: iso(analysis.dueDate),
      inputHash: analysis.inputHash,
    });
    const plan = (await planDebits(ctx))!;
    const batch = await createDebitBatch(ctx, {
      collectionDate: plan.collectionDate,
      inputHash: plan.inputHash,
    });
    await debitFile(ctx, batch.id);
    await submitDebitBatch(ctx, { id: batch.id });
    const day = iso(todayCalendarDate());
    const xml = `<?xml version="1.0"?><Document><BkToCstmrStmt><Stmt><Acct><Id><IBAN>${CLUB_IBAN}</IBAN></Id></Acct><Ntry><Amt Ccy="EUR">36.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><BookgDt><Dt>${day}</Dt></BookgDt><AddtlNtryInf>SEPA-SAMMLER-GUTSCHRIFT Anna Test</AddtlNtryInf></Ntry></Stmt></BkToCstmrStmt></Document>`;
    await importBankStatement(ctx, {
      accountId: bank.id,
      files: [{ name: "auszug-anna.xml", bytes: new TextEncoder().encode(xml) }],
    });
    const [row] = (await getBankPage(ctx)).items;
    await bookBankTransaction(ctx, { id: row!.id, mode: "debit", batchId: batch.id });

    const charges = await prisma.charge.findMany({ where: { clubId: club.id } });
    const annaCharge = charges.find((c) => c.memberId === anna.id)!;
    const doraCharge = charges.find((c) => c.memberId === dora.id)!;
    expect([annaCharge.status, doraCharge.status]).toEqual(["PAID", "OPEN"]);
    const balances = await accountBalances(ctx);

    expect(await purgeFinance(club.id, tooEarly())).toEqual({ years: 0, documents: 0 });
    await expect(
      asPurge(tooEarly(), (tx) =>
        tx.charge.update({ where: { id: annaCharge.id }, data: { debtorName: PURGED_TEXT } }),
      ),
    ).rejects.toThrow(/CHARGE_LOCKED/);
    await expect(
      asPurge(due(), (tx) =>
        tx.sepaMandate.updateMany({ where: { clubId: club.id }, data: { reference: "NEU-1" } }),
      ),
    ).rejects.toThrow(/MANDATE_LOCKED/);

    const result = await purgeFinance(club.id, due());
    expect(result.years).toBeGreaterThanOrEqual(1);

    const paid = await prisma.charge.findUniqueOrThrow({
      where: { id: annaCharge.id },
      include: { lines: true },
    });
    expect(paid).toMatchObject({
      title: PURGED_TEXT,
      explanation: PURGED_TEXT,
      debtorName: PURGED_TEXT,
      payerName: PURGED_TEXT,
      calculation: {},
      amountCents: annaCharge.amountCents,
      paidCents: annaCharge.paidCents,
      status: "PAID",
    });
    expect(paid.lines.every((l) => l.text === PURGED_TEXT)).toBe(true);
    // Offen ist offen: Doras Beitrag bleibt, wie er ist.
    const open = await prisma.charge.findUniqueOrThrow({
      where: { id: doraCharge.id },
      include: { lines: true },
    });
    expect(open.debtorName).toBe("Dora Test");
    expect(open.lines.every((l) => l.text !== PURGED_TEXT)).toBe(true);
    expect(
      (await prisma.feePayment.findMany({ where: { clubId: club.id } })).map((p) => p.payerName),
    ).toEqual([PURGED_TEXT]);
    expect(
      (await prisma.directDebitItem.findMany({ where: { clubId: club.id } })).map((i) => [
        i.debtorName,
        i.remittance,
      ]),
    ).toEqual([[PURGED_TEXT, PURGED_TEXT]]);
    expect(await prisma.sepaMandate.findFirstOrThrow({ where: { clubId: club.id } })).toMatchObject(
      {
        accountHolder: PURGED_TEXT,
        ibanEncrypted: "",
        ibanMasked: "",
        ibanHash: "0".repeat(64),
        bic: null,
        status: "REVOKED",
        revokedReason: PURGED_TEXT,
      },
    );
    expect(
      (await prisma.feeRun.findMany({ where: { clubId: club.id } })).map((r) => r.warnings),
    ).toEqual([[]]);
    expect(await prisma.bankTransaction.count({ where: { clubId: club.id } })).toBe(0);
    expect(await prisma.bankImport.count({ where: { clubId: club.id } })).toBe(0);
    expect(await accountBalances(ctx)).toEqual(balances);
    // Die SEPA-Datei lässt sich ohne Kontodaten nicht mehr bauen – mit klarer Meldung.
    expect(await failure(debitFile(ctx, batch.id))).toMatch(
      /nach Ablauf der Aufbewahrungsfrist bereinigt/,
    );

    const counts = (await prisma.financePurge.findMany({ where: { clubId: club.id } })).map((p) =>
      parsePurgeCounts(p.counts),
    );
    const sum = (key: "charges" | "payments" | "debits" | "mandates" | "bankTransactions") =>
      counts.reduce((total, c) => total + c[key], 0);
    expect([
      sum("charges"),
      sum("payments"),
      sum("debits"),
      sum("mandates"),
      sum("bankTransactions"),
    ]).toEqual([1, 1, 1, 1, 1]);
  });
});

describe("Aufbewahrung: Spenden", () => {
  it("Spenden, Doppel der Bestätigungen, Nachweise und Spender werden gelöscht; die Buchung bleibt (ohne Text)", async () => {
    const { club, ctx, bank, cash } = await ledgerClub("Spendenverein");
    const year = thisYear();
    await updateTaxSettings(ctx.board, {
      taxOffice: "Musterstadt",
      taxNumber: "12/345/67890",
      exemptionKind: "EXEMPTION_NOTICE",
      exemptionDate: `${year - 1}-03-14`,
      exemptionLastYear: String(year - 3),
      taxPurposes: "des Sports",
      taxPurposesStatute: "",
      membershipFeesDeductible: false,
    });
    await prisma.club.update({
      where: { id: club.id },
      data: { street: "Sportplatzweg 1", postalCode: "12345", city: "Musterstadt" },
    });
    const marta = await createMember(club.id, { firstName: "Marta", lastName: "Wolff" });
    const today = toDateInputValue(todayCalendarDate());
    const transfer = await recordDonation(ctx.board, {
      kind: "MONEY",
      donorMode: "MEMBER",
      memberId: marta.id,
      amount: "350,00",
      receivedOn: today,
      accountId: bank.id,
      target: "frei",
    });
    const gift = await recordDonation(ctx.board, {
      kind: "MONEY",
      donorMode: "NEW",
      donorKind: "COMPANY",
      donorName: "Autohaus Brinkmann GmbH",
      street: "Industriestraße 4",
      postalCode: "12345",
      city: "Musterstadt",
      amount: "50,00",
      receivedOn: today,
      accountId: cash.id,
      paymentMethod: "CASH",
      target: "frei",
    });
    const evidence = await attachDonationFile(ctx.board, {
      donationId: transfer.donationId,
      fileName: "ueberweisung.pdf",
      bytes: PDF,
    });
    await issueReceipt(ctx.board, { donationIds: [gift.donationId] });
    expect(await prisma.donor.count({ where: { clubId: club.id } })).toBe(2);

    expect(await purgeFinance(club.id, tooEarly())).toEqual({ years: 0, documents: 0 });
    await expect(
      asPurge(tooEarly(), (tx) => tx.donationReceipt.deleteMany({ where: { clubId: club.id } })),
    ).rejects.toThrow(/RECEIPT_LOCKED/);

    const result = await purgeFinance(club.id, due());
    expect(result.documents).toBe(1);
    for (const model of [
      prisma.donation,
      prisma.donationReceipt,
      prisma.donationReceiptItem,
      prisma.donationAttachment,
      prisma.donor,
    ] as unknown as { count: (args: object) => Promise<number> }[])
      expect(await model.count({ where: { clubId: club.id } })).toBe(0);
    expect(await prisma.document.findUnique({ where: { id: evidence.id } })).toBeNull();
    // Die Buchungen der Spenden bleiben mit ihrem Betrag.
    const lines = await prisma.ledgerLine.findMany({
      where: { clubId: club.id, entryId: { in: [transfer.entryId!, gift.entryId!] } },
    });
    expect(lines.map((l) => l.amountCents).sort((a, b) => a - b)).toEqual([5_000, 35_000]);
    // Das Mitglied selbst bleibt (es gehört nicht zu den Finanzen).
    expect(await prisma.member.findUnique({ where: { id: marta.id } })).not.toBeNull();
    const counts = (await prisma.financePurge.findMany({ where: { clubId: club.id } })).map((p) =>
      parsePurgeCounts(p.counts),
    );
    expect(counts.reduce((total, c) => total + c.donations, 0)).toBe(2);
    expect(counts.reduce((total, c) => total + c.donationReceipts, 0)).toBe(1);
    expect(counts.reduce((total, c) => total + c.donors, 0)).toBe(2);
  });
});

describe("Aufbewahrung anhalten", () => {
  it("mit Grund, nur mit Finanzrecht; angehalten bleibt alles, fortgesetzt wird bereinigt", async () => {
    const { club, ctx, bank, cat } = await ledgerClub("Prüfungsverein");
    await createEntry(ctx.board, {
      kind: "EXPENSE",
      accountId: bank.id,
      bookingDate: toDateInputValue(todayCalendarDate()),
      description: "Schiedsrichter Herr Kaiser",
      lines: [{ categoryId: cat("Sportmaterial"), amount: "40,00" }],
    });

    expect(await failure(holdRetention(ctx.member, { reason: "Prüfung" }))).toMatch(/Berechtigung/);
    expect(await failure(holdRetention(ctx.board, { reason: "x" }))).toMatch(
      /mindestens 3 Zeichen/,
    );
    await holdRetention(ctx.board, { reason: "  Betriebsprüfung ab März  " });
    expect(await failure(holdRetention(ctx.board, { reason: "noch mal" }))).toMatch(
      /schon angehalten/,
    );
    const held = (await getRetentionOverview(ctx.board))!;
    expect(held.hold).toMatchObject({ reason: "Betriebsprüfung ab März" });
    expect(held.hold!.by).toBeTruthy();
    expect(held.years[0]).toMatchObject({
      year: thisYear(),
      retainUntil: new Date(Date.UTC(thisYear() + 10, 11, 31)),
      status: "running",
    });

    expect(await purgeFinance(club.id, due())).toEqual({ years: 0, documents: 0 });
    expect(
      await prisma.ledgerEntry.count({ where: { clubId: club.id, description: PURGED_TEXT } }),
    ).toBe(0);

    await resumeRetention(ctx.board);
    expect(await failure(resumeRetention(ctx.board))).toMatch(/nicht angehalten/);
    expect(
      (
        await prisma.auditLog.findMany({
          where: { clubId: club.id, action: { startsWith: "finance.retention" } },
          orderBy: { createdAt: "asc" },
        })
      ).map((a) => a.action),
    ).toEqual(["finance.retention_hold", "finance.retention_resumed"]);
    expect((await purgeFinance(club.id, due())).years).toBeGreaterThanOrEqual(1);
    expect(
      await prisma.ledgerEntry.count({ where: { clubId: club.id, description: PURGED_TEXT } }),
    ).toBeGreaterThan(0);
  });

  it("die Aufbewahrungsroutine bereinigt mit, lässt bei angehaltenem Bereinigen aber auch das Protokoll der Finanzen", async () => {
    const kept = await ledgerClub("Angehaltener Verein");
    const gone = await ledgerClub("Fortgesetzter Verein");
    await holdRetention(kept.ctx.board, { reason: "Rechtsstreit mit dem Hallenbetreiber" });
    const financeAudit = (clubId: string) =>
      prisma.auditLog.count({ where: { clubId, action: { startsWith: "finance." } } });
    expect(await financeAudit(kept.club.id)).toBeGreaterThan(0);

    const result = await applyRetention(due());
    expect(result.financeYearsPurged).toBeGreaterThanOrEqual(1);
    expect(await financeAudit(kept.club.id)).toBeGreaterThan(0);
    expect(
      await prisma.ledgerEntry.count({ where: { clubId: kept.club.id, description: PURGED_TEXT } }),
    ).toBe(0);
    expect(
      await prisma.ledgerEntry.count({
        where: { clubId: gone.club.id, description: { not: PURGED_TEXT } },
      }),
    ).toBe(0);
    // Beim fortgesetzten Verein bleibt nur, was die Bereinigung selbst protokolliert hat.
    expect(
      await prisma.auditLog.count({
        where: {
          clubId: gone.club.id,
          action: { startsWith: "finance." },
          NOT: { action: "finance.retention_purged" },
        },
      }),
    ).toBe(0);
  });
});
