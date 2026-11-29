import { describe, expect, it } from "vitest";
import { toDateInputValue, todayCalendarDate } from "@/lib/dates";
import { prisma } from "@/server/db/client";
import { toActionError } from "@/server/action";
import {
  correctEntry,
  createEntry,
  createTransfer,
  listAccounts,
  reverseEntry,
  setupLedger,
} from "@/modules/finance/ledger";
import { createAccount } from "@/modules/finance/settings";
import { createFeeType } from "@/modules/fees/service";
import { analyzeFeeRun, executeFeeRun, getCharge } from "@/modules/fees/run";
import { periodFor } from "@/modules/fees/periods";
import {
  bookBankTransaction,
  bookSureSuggestions,
  getBankBookDialogData,
  getBankPage,
  ignoreBankTransaction,
  importBankStatement,
  previewBankImport,
  reopenBankTransaction,
  undoBankImport,
} from "@/modules/bank/service";
import { addUserToClub, contextFor, createClub } from "../helpers/factories";

/**
 * Kontoauszug (Etappe 9–10) gegen die echte Datenbank: Vorschau ohne Speichern, Einlesen ohne Doppelte, falsches Konto,
 * Vorschläge (Beitragsnummer, gelernte IBAN, vorhandene Buchung, Kategorie), buchen auf alle Arten, sichere Vorschläge auf
 * einmal, ignorieren und wieder öffnen, Storno und Korrigieren, Schutz in der Datenbank, Rechte und Mandanten.
 */

const OWN = "DE89370400440532013000";
const OTHER_OWN = "DE75512108001245126199";
const ANNA_IBAN = "DE02120300000000202051";
const HALL_IBAN = "DE02500105170137075030";

const today = () => todayCalendarDate();
const iso = (date: Date) => toDateInputValue(date);
const lastYear = () => today().getUTCFullYear() - 1;
const Q4 = periodFor("QUARTERLY", new Date(Date.UTC(lastYear(), 9, 1)));
const day = (month: number, d: number) =>
  `${lastYear()}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

async function failure(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    const result = toActionError(error);
    return [result.message, ...Object.values(result.fieldErrors ?? {}).flat()].join(" | ");
  }
  throw new Error("Es wurde ein Fehler erwartet.");
}

interface Row {
  date: string;
  cents: number;
  name?: string;
  iban?: string;
  purpose?: string;
  text?: string;
}

function camt(
  rows: Row[],
  options: { iban?: string; balance?: { cents: number; date: string } } = {},
) {
  const entry = (row: Row) => `<Ntry>
    <Amt Ccy="EUR">${(Math.abs(row.cents) / 100).toFixed(2)}</Amt><CdtDbtInd>${row.cents > 0 ? "CRDT" : "DBIT"}</CdtDbtInd>
    <Sts><Cd>BOOK</Cd></Sts><BookgDt><Dt>${row.date}</Dt></BookgDt><ValDt><Dt>${row.date}</Dt></ValDt>
    <NtryDtls><TxDtls>
      <RltdPties>${row.cents > 0 ? `<Dbtr><Nm>${row.name ?? ""}</Nm></Dbtr>${row.iban ? `<DbtrAcct><Id><IBAN>${row.iban}</IBAN></Id></DbtrAcct>` : ""}` : `<Cdtr><Nm>${row.name ?? ""}</Nm></Cdtr>${row.iban ? `<CdtrAcct><Id><IBAN>${row.iban}</IBAN></Id></CdtrAcct>` : ""}`}</RltdPties>
      <RmtInf><Ustrd>${row.purpose ?? ""}</Ustrd></RmtInf>
    </TxDtls></NtryDtls>
    <AddtlNtryInf>${row.text ?? (row.cents > 0 ? "GUTSCHRIFT" : "UEBERWEISUNG")}</AddtlNtryInf>
  </Ntry>`;
  const balance = options.balance
    ? `<Bal><Tp><CdOrPrtry><Cd>CLBD</Cd></CdOrPrtry></Tp><Amt Ccy="EUR">${(options.balance.cents / 100).toFixed(2)}</Amt><CdtDbtInd>CRDT</CdtDbtInd><Dt><Dt>${options.balance.date}</Dt></Dt></Bal>`
    : "";
  const xml = `<?xml version="1.0" encoding="UTF-8"?><Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02"><BkToCstmrStmt><Stmt><Acct><Id><IBAN>${options.iban ?? OWN}</IBAN></Id></Acct>${balance}${rows.map(entry).join("")}</Stmt></BkToCstmrStmt></Document>`;
  return [{ name: "auszug.xml", bytes: new TextEncoder().encode(xml) }];
}

async function setup(name = "Bankverein") {
  const club = await createClub(name);
  const board = await addUserToClub(club, "BOARD");
  const member = await addUserToClub(club, "MEMBER");
  const ctx = {
    board: await contextFor(board.user.id, club.id),
    member: await contextFor(member.user.id, club.id),
  };
  await setupLedger(ctx.board, {
    ledgerStartDate: `${lastYear()}-01-01`,
    bankName: "Girokonto",
    bankInstitute: "Sparkasse",
    bankOpening: "1.000,00",
    withCash: true,
    cashName: "Barkasse",
    cashOpening: "50,00",
  });
  await createFeeType(ctx.board, {
    kind: "BASE",
    name: "Erwachsene",
    statuses: [],
    amount: "12,00",
    interval: "MONTHLY",
    validFrom: `${lastYear() - 1}-01-01`,
  });
  for (const user of [board, member])
    await prisma.memberFeeAssignment.create({
      data: {
        clubId: club.id,
        memberId: user.member.id,
        kind: "EXEMPT",
        validFrom: new Date(Date.UTC(2000, 0, 1)),
        reason: "Testkonto",
      },
    });
  const anna = await prisma.member.create({
    data: {
      clubId: club.id,
      firstName: "Anna",
      lastName: "Müller",
      joinedAt: new Date(Date.UTC(2010, 0, 1)),
      birthDate: new Date(Date.UTC(1980, 4, 5)),
      status: "ACTIVE",
    },
  });
  const analysis = await analyzeFeeRun(ctx.board, { period: Q4 });
  await executeFeeRun(ctx.board, {
    periodStart: iso(Q4.start),
    dueDate: iso(analysis.dueDate),
    inputHash: analysis.inputHash,
  });
  const charge = await prisma.charge.findFirstOrThrow({
    where: { clubId: club.id, memberId: anna.id },
  });
  const accounts = await listAccounts(ctx.board);
  const bank = accounts.find((a) => a.kind === "BANK")!;
  const cash = accounts.find((a) => a.kind === "CASH")!;
  const categories = await prisma.financeCategory.findMany({ where: { clubId: club.id } });
  const category = (key: string) => categories.find((c) => c.systemKey === key || c.name === key)!;
  return { club, ctx, anna, charge, bank, cash, category };
}

const number = (charge: { year: number; number: number }) =>
  `B-${charge.year}-${String(charge.number).padStart(4, "0")}`;

describe("Kontoauszug", () => {
  it("Vorschau speichert nichts; Einlesen ohne Doppelte; vor Beginn des Kassenbuchs bleibt draußen", async () => {
    const { ctx, bank, club } = await setup();
    const files = camt(
      [
        {
          date: day(10, 2),
          cents: 3_600,
          name: "Anna Müller",
          iban: ANNA_IBAN,
          purpose: "Beitrag",
        },
        { date: day(10, 31), cents: -490, text: "ENTGELTABSCHLUSS" },
        { date: `${lastYear() - 1}-12-30`, cents: 100, purpose: "alt" },
      ],
      { balance: { cents: 104_110, date: day(10, 31) } },
    );
    const preview = await previewBankImport(ctx.board, { accountId: bank.id, files });
    expect(preview).toMatchObject({
      format: "CAMT053",
      ibanMasked: "DE89 •••• 3000",
      mismatch: null,
      rowCount: 3,
      newCount: 2,
      duplicateCount: 0,
      skippedCount: 1,
      balance: { cents: 104_110, date: day(10, 31) },
    });
    expect(preview.warnings[0]).toMatch(/vor dem Beginn des Kassenbuchs/);
    expect(await prisma.bankTransaction.count({ where: { clubId: club.id } })).toBe(0);

    const first = await importBankStatement(ctx.board, { accountId: bank.id, files });
    expect(first.importId).not.toBeNull();
    expect(first.newCount).toBe(2);
    const second = await importBankStatement(ctx.board, { accountId: bank.id, files });
    expect(second).toMatchObject({ importId: null, newCount: 0, duplicateCount: 2 });
    const stored = await prisma.bankTransaction.findMany({ where: { clubId: club.id } });
    expect(stored.map((t) => t.counterpartyIbanMasked).filter(Boolean)).toEqual(["DE02 •••• 2051"]);
    // Die IBAN des Gegenübers steht nirgends im Klartext.
    expect(JSON.stringify(stored)).not.toContain(ANNA_IBAN);

    // Abgleich: Kontostand laut Bank gegen das Kassenbuch.
    const page = await getBankPage(ctx.board);
    const state = page.accounts.find((a) => a.id === bank.id)!;
    expect(state.bank).toEqual({ cents: 104_110, date: new Date(`${day(10, 31)}T00:00:00Z`) });
    expect(state.ledgerAtBankDateCents).toBe(100_000);
    expect(state.openUntilBankDate).toBe(2);
  });

  it("falsches Konto: erkannt an der IBAN früherer Auszüge; Barkasse geht nicht", async () => {
    const { ctx, bank, cash } = await setup();
    await importBankStatement(ctx.board, {
      accountId: bank.id,
      files: camt([{ date: day(10, 2), cents: 100, purpose: "a" }]),
    });
    const savings = await createAccount(ctx.board, {
      kind: "BANK",
      name: "Tagesgeld",
      bankName: "",
    });
    await importBankStatement(ctx.board, {
      accountId: savings.id,
      files: camt([{ date: day(10, 3), cents: 200, purpose: "b" }], { iban: OTHER_OWN }),
    });
    const wrong = await previewBankImport(ctx.board, {
      accountId: bank.id,
      files: camt([{ date: day(10, 4), cents: 300, purpose: "c" }], { iban: OTHER_OWN }),
    });
    expect(wrong.mismatch).toMatch(/passt zu „Tagesgeld“/);
    expect(wrong.suggestedAccountId).toBe(savings.id);
    expect(
      await failure(
        importBankStatement(ctx.board, {
          accountId: bank.id,
          files: camt([{ date: day(10, 4), cents: 300, purpose: "c" }], { iban: OTHER_OWN }),
        }),
      ),
    ).toMatch(/Tagesgeld/);
    expect(
      await failure(previewBankImport(ctx.board, { accountId: cash.id, files: camt([]) })),
    ).toMatch(/nicht zur Barkasse/);
    expect(
      await failure(
        previewBankImport(ctx.board, {
          accountId: bank.id,
          files: [{ name: "x.txt", bytes: new TextEncoder().encode("hallo") }],
        }),
      ),
    ).toMatch(/Buchungstag und Betrag/);
  });

  it("sichere Vorschläge auf einmal: Beitragsnummer → Zahlung; vorhandene Buchung → verknüpft; Rest bleibt", async () => {
    const { ctx, bank, cash, charge, category, club } = await setup();
    // Schon von Hand gebucht: Bargeld zur Bank gebracht.
    await createTransfer(ctx.board, {
      fromAccountId: cash.id,
      toAccountId: bank.id,
      bookingDate: day(10, 5),
      amount: "40,00",
    });
    await importBankStatement(ctx.board, {
      accountId: bank.id,
      files: camt([
        {
          date: day(10, 2),
          cents: 3_600,
          name: "Anna Müller",
          iban: ANNA_IBAN,
          purpose: `Beitrag ${number(charge)}`,
        },
        { date: day(10, 6), cents: 4_000, name: "TSV", purpose: "Bareinzahlung" },
        {
          date: day(10, 9),
          cents: -120_000,
          name: "Hallenbetrieb GmbH",
          iban: HALL_IBAN,
          purpose: "Miete Oktober",
        },
        { date: day(10, 31), cents: -490, text: "ENTGELTABSCHLUSS" },
      ]),
    });
    const page = await getBankPage(ctx.board);
    expect(page.counts.offen).toBe(4);
    expect(page.sureCount).toBe(2);
    const kinds = page.items.map((i) => [
      i.amountCents,
      i.suggestion?.kind ?? null,
      i.suggestion?.sure ?? null,
    ]);
    expect(kinds).toEqual([
      [3_600, "fees", true],
      [4_000, "entry", true],
      [-120_000, null, null],
      [-490, "category", false],
    ]);

    expect(await bookSureSuggestions(ctx.board)).toEqual({ booked: 2, failed: [] });
    expect((await getCharge(ctx.board, charge.id))!.status).toBe("PAID");
    const after = await getBankPage(ctx.board);
    expect(after.counts).toMatchObject({ offen: 2, gebucht: 2 });
    const booked = await getBankPage(ctx.board, { filter: "gebucht" });
    expect(booked.items.map((i) => i.entry?.description)).toEqual([
      expect.stringMatching(/Umbuchung/),
      expect.stringMatching(/^Beitrag B-/),
    ]);

    // Miete von Hand als Ausgabe mit Kategorie und Abteilung; das lernt der nächste Auszug.
    const rent = after.items.find((i) => i.amountCents === -120_000)!;
    const hall = await prisma.financeCategory.findFirstOrThrow({
      where: { clubId: club.id, name: "Hallen- und Platzmiete" },
    });
    await bookBankTransaction(ctx.board, {
      id: rent.id,
      mode: "entry",
      categoryId: hall.id,
      description: "Hallenmiete Oktober",
    });
    const entry = await prisma.ledgerEntry.findFirstOrThrow({
      where: { clubId: club.id, description: "Hallenmiete Oktober" },
      include: { lines: true },
    });
    expect(entry).toMatchObject({
      amountCents: -120_000,
      accountId: bank.id,
      counterpartyName: "Hallenbetrieb GmbH",
    });
    expect(entry.bookingDate).toEqual(new Date(`${day(10, 9)}T00:00:00Z`));
    // Entgelt: Vorschlag Bankgebühren übernehmen.
    const fee = after.items.find((i) => i.amountCents === -490)!;
    expect(fee.suggestion).toMatchObject({
      kind: "category",
      categoryId: category("BANK_FEES").id,
    });
    await bookBankTransaction(ctx.board, {
      id: fee.id,
      mode: "entry",
      categoryId: category("BANK_FEES").id,
      description: "Kontoführung",
    });

    // Nächster Monat: dieselbe Halle und Anna mit bekannter IBAN.
    await importBankStatement(ctx.board, {
      accountId: bank.id,
      files: camt([
        {
          date: day(11, 9),
          cents: -120_000,
          name: "Irgendein Name",
          iban: HALL_IBAN,
          purpose: "Miete November",
        },
        { date: day(11, 10), cents: 1_000, name: "A. Mueller", iban: ANNA_IBAN, purpose: "Trikot" },
      ]),
    });
    const next = await getBankPage(ctx.board);
    expect(next.items.find((i) => i.amountCents === -120_000)!.suggestion).toMatchObject({
      kind: "category",
      categoryId: hall.id,
      reason: "wie beim letzten Mal",
    });
    expect(next.items.find((i) => i.amountCents === 1_000)!.suggestion).toMatchObject({
      kind: "fees",
      payerMemberId: charge.payerMemberId,
      reason: expect.stringMatching(/bekannte IBAN/),
      sure: false,
    });
  });

  it("Rechnung bezahlt, ignorieren und wieder öffnen, Verknüpfung lösen", async () => {
    const { ctx, bank, club } = await setup();
    const document = await prisma.document.create({
      data: {
        clubId: club.id,
        name: "Rechnung Sporthaus",
        category: "Rechnungen",
        mimeType: "application/pdf",
        sizeBytes: 10,
        sha256: "0".repeat(64),
        storageKey: `test/${club.id}/rechnung.pdf`,
        access: "BOARD",
      },
    });
    const invoice = await prisma.invoice.create({
      data: {
        clubId: club.id,
        documentId: document.id,
        invoiceDate: new Date(`${day(10, 1)}T00:00:00Z`),
        amountCents: 8_990,
        status: "OPEN",
      },
    });
    await importBankStatement(ctx.board, {
      accountId: bank.id,
      files: camt([
        { date: day(10, 12), cents: -8_990, name: "Sporthaus", purpose: "RE 4711" },
        { date: day(10, 13), cents: -2_500, name: "Privat", purpose: "Fehlbuchung" },
      ]),
    });
    const page = await getBankPage(ctx.board);
    const paid = page.items.find((i) => i.amountCents === -8_990)!;
    expect(paid.suggestion).toMatchObject({ kind: "invoice", invoiceId: invoice.id });
    const dialog = await getBankBookDialogData(ctx.board, paid.id);
    expect(dialog.invoices.map((i) => i.value)).toEqual([invoice.id]);
    const material = await prisma.financeCategory.findFirstOrThrow({
      where: { clubId: club.id, name: "Sportmaterial" },
    });
    await bookBankTransaction(ctx.board, {
      id: paid.id,
      mode: "invoice",
      invoiceId: invoice.id,
      categoryId: material.id,
    });
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).status).toBe(
      "PAID",
    );

    const wrong = page.items.find((i) => i.amountCents === -2_500)!;
    await ignoreBankTransaction(ctx.board, { id: wrong.id, reason: "Fehlbuchung der Bank" });
    expect(
      await failure(
        bookBankTransaction(ctx.board, {
          id: wrong.id,
          mode: "entry",
          categoryId: material.id,
          description: "x",
        }),
      ),
    ).toMatch(/schon erledigt/);
    await reopenBankTransaction(ctx.board, { id: wrong.id });
    expect(
      (await prisma.bankTransaction.findUniqueOrThrow({ where: { id: wrong.id } })).status,
    ).toBe("OPEN");

    // Verknüpfung lösen: die Buchung bleibt, der Umsatz ist wieder zu prüfen – und wird wieder vorgeschlagen.
    await reopenBankTransaction(ctx.board, { id: paid.id });
    const again = await getBankPage(ctx.board);
    expect(again.items.find((i) => i.id === paid.id)!.suggestion).toMatchObject({
      kind: "entry",
      sure: true,
    });
  });

  it("Storno der Buchung öffnet den Umsatz; Korrigieren behält ihn; Auszug zurücknehmen erst ohne Gebuchtes", async () => {
    const { ctx, bank, club, category } = await setup();
    const result = await importBankStatement(ctx.board, {
      accountId: bank.id,
      files: camt([
        { date: day(10, 20), cents: 2_000, name: "Erika", purpose: "Spende Sommerfest" },
      ]),
    });
    const [row] = (await getBankPage(ctx.board)).items;
    expect(row!.suggestion).toMatchObject({
      kind: "category",
      categoryId: category("DONATIONS").id,
    });
    const { entryId } = await bookBankTransaction(ctx.board, {
      id: row!.id,
      mode: "entry",
      categoryId: category("DONATIONS").id,
      description: "Spende Sommerfest",
    });
    expect(await failure(undoBankImport(ctx.board, { importId: result.importId }))).toMatch(
      /schon 1 Umsatz gebucht/,
    );
    const other = category("OTHER_INCOME");
    const corrected = await correctEntry(ctx.board, {
      id: entryId,
      reason: "Kategorie falsch",
      entry: {
        kind: "INCOME",
        accountId: bank.id,
        bookingDate: day(10, 20),
        description: "Sonstiges",
        lines: [{ categoryId: other.id, amount: "20,00" }],
      },
    });
    const linked = await prisma.bankTransaction.findUniqueOrThrow({ where: { id: row!.id } });
    expect(linked).toMatchObject({ status: "BOOKED", entryId: corrected.id });
    await reverseEntry(ctx.board, { id: corrected.id, reason: "doch nicht" });
    expect(
      await prisma.bankTransaction.findUniqueOrThrow({ where: { id: row!.id } }),
    ).toMatchObject({
      status: "OPEN",
      entryId: null,
    });
    await undoBankImport(ctx.board, { importId: result.importId });
    expect(await prisma.bankTransaction.count({ where: { clubId: club.id } })).toBe(0);
  });

  it("die Datenbank sichert: Bankangaben fest, gebucht nur mit passender Buchung, Gebuchtes nie gelöscht", async () => {
    const { ctx, bank, cash, club, category } = await setup();
    await importBankStatement(ctx.board, {
      accountId: bank.id,
      files: camt([{ date: day(10, 20), cents: 2_000, name: "Erika", purpose: "Spende" }]),
    });
    const tx = await prisma.bankTransaction.findFirstOrThrow({ where: { clubId: club.id } });
    expect(
      await failure(
        prisma.bankTransaction.update({ where: { id: tx.id }, data: { amountCents: 1 } }),
      ),
    ).toMatch(/nicht ändern/);
    const cashEntry = await createEntry(ctx.board, {
      kind: "INCOME",
      accountId: cash.id,
      bookingDate: day(10, 20),
      description: "bar",
      lines: [{ categoryId: category("DONATIONS").id, amount: "20,00" }],
    });
    expect(
      await failure(
        bookBankTransaction(ctx.board, { id: tx.id, mode: "link", entryId: cashEntry.id }),
      ),
    ).toMatch(/passt nicht zum Umsatz/);
    const bankEntry = await createEntry(ctx.board, {
      kind: "INCOME",
      accountId: bank.id,
      bookingDate: day(10, 21),
      description: "Spende Erika",
      lines: [{ categoryId: category("DONATIONS").id, amount: "20,00" }],
    });
    await bookBankTransaction(ctx.board, { id: tx.id, mode: "link", entryId: bankEntry.id });
    expect(await failure(prisma.bankTransaction.delete({ where: { id: tx.id } }))).toMatch(
      /bleibt erhalten/,
    );
    await expect(
      prisma.bankTransaction.update({ where: { id: tx.id }, data: { entryId: null } }),
    ).rejects.toThrow(/BankTransaction_status_chk/);
    expect(
      await failure(
        prisma.bankImport.update({ where: { id: tx.importId }, data: { fileName: "x" } }),
      ),
    ).toMatch(/nicht ändern/);
  });

  it("Rechte und Mandanten", async () => {
    const { ctx, bank } = await setup();
    const files = camt([{ date: day(10, 2), cents: 100, purpose: "x" }]);
    expect(await failure(previewBankImport(ctx.member, { accountId: bank.id, files }))).toMatch(
      /Berechtigung/,
    );
    expect(await failure(getBankPage(ctx.member))).toMatch(/Berechtigung/);
    await importBankStatement(ctx.board, { accountId: bank.id, files });
    const [row] = (await getBankPage(ctx.board)).items;
    const other = await setup("Fremdverein");
    expect(
      await failure(previewBankImport(other.ctx.board, { accountId: bank.id, files })),
    ).toMatch(/Konto/);
    expect((await getBankPage(other.ctx.board)).counts.alle).toBe(0);
    expect(
      await failure(
        bookBankTransaction(other.ctx.board, { id: row!.id, mode: "link", entryId: "x" }),
      ),
    ).toMatch(/nicht gefunden/i);
  });
});
