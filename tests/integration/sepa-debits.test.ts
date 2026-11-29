import { describe, expect, it } from "vitest";
import { toDateInputValue, todayCalendarDate } from "@/lib/dates";
import { prisma } from "@/server/db/client";
import { toActionError } from "@/server/action";
import { listAccounts, reverseEntry, setupLedger, yearSummary } from "@/modules/finance/ledger";
import { createFeeType } from "@/modules/fees/service";
import { analyzeFeeRun, executeFeeRun, getCharge } from "@/modules/fees/run";
import { periodFor } from "@/modules/fees/periods";
import { recordPayment, payerBalance } from "@/modules/fees/payments";
import { bookBankTransaction, getBankPage, importBankStatement } from "@/modules/bank/service";
import { createMandate, updateSepaSettings } from "@/modules/sepa/service";
import {
  bookDebitCredit,
  bookDebitReturn,
  cancelDebitBatch,
  createDebitBatch,
  debitFile,
  getDebitBatch,
  planDebits,
  sendPrenotifications,
  submitDebitBatch,
} from "@/modules/sepa/debits";
import { parseXml, childrenOf, textAt, at } from "@/modules/bank/xml";
import { addUserToClub, contextFor, createClub } from "../helpers/factories";

/**
 * Lastschrift-Einzug (Etappe 12) gegen die echte Datenbank: Plan mit Gründen, Einzug genau nach Plan, SEPA-Datei
 * (pain.008, IBANs aus den Mandaten), Vorabankündigung, eingereicht/verworfen, Gutschrift von Hand und über den Kontoauszug
 * (eine Einnahme, eine Zahlung je Lastschrift), Storno der Gutschrift.
 */

const CLUB_IBAN = "DE89370400440532013000";
const ANNA_IBAN = "DE02120300000000202051";
const BERT_IBAN = "DE02500105170137075030";

const today = () => todayCalendarDate();
const iso = (date: Date) => toDateInputValue(date);
const lastYear = () => today().getUTCFullYear() - 1;
const Q4 = periodFor("QUARTERLY", new Date(Date.UTC(lastYear(), 9, 1)));

async function failure(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    const result = toActionError(error);
    return [result.message, ...Object.values(result.fieldErrors ?? {}).flat()].join(" | ");
  }
  throw new Error("Es wurde ein Fehler erwartet.");
}

async function setup(name = "Einzugsverein") {
  const club = await createClub(name);
  const board = await addUserToClub(club, "BOARD");
  const ctx = await contextFor(board.user.id, club.id);
  await setupLedger(ctx, {
    ledgerStartDate: `${lastYear()}-01-01`,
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
    validFrom: `${lastYear() - 1}-01-01`,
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
  const person = async (
    firstName: string,
    email: string | null,
    method: "DIRECT_DEBIT" | "TRANSFER",
  ) => {
    const member = await prisma.member.create({
      data: {
        clubId: club.id,
        firstName,
        lastName: "Test",
        email,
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
  const anna = await person("Anna", "anna@example.org", "DIRECT_DEBIT");
  const bert = await person("Bert", null, "DIRECT_DEBIT");
  const carla = await person("Carla", null, "DIRECT_DEBIT");
  const dora = await person("Dora", null, "TRANSFER");
  await createMandate(ctx, {
    memberId: anna.id,
    iban: ANNA_IBAN,
    accountHolder: "Anna Test",
    signedOn: "2025-01-10",
  });
  await createMandate(ctx, {
    memberId: bert.id,
    iban: BERT_IBAN,
    accountHolder: "Bert Test",
    signedOn: "2025-01-10",
  });
  const analysis = await analyzeFeeRun(ctx, { period: Q4 });
  await executeFeeRun(ctx, {
    periodStart: iso(Q4.start),
    dueDate: iso(analysis.dueDate),
    inputHash: analysis.inputHash,
  });
  const charges = await prisma.charge.findMany({
    where: { clubId: club.id },
    orderBy: { number: "asc" },
  });
  const chargeOf = (memberId: string) => charges.find((c) => c.memberId === memberId)!;
  return { club, ctx, bank, anna, bert, carla, dora, chargeOf };
}

describe("Lastschrift-Einzug", () => {
  it("Plan: mit Mandat dabei, ohne Mandat bzw. Überweisung nicht; Einzug genau nach Plan; Datei pain.008", async () => {
    const { ctx, anna, bert, carla, chargeOf } = await setup();
    const plan = (await planDebits(ctx))!;
    expect(plan.ready).toBe(true);
    expect(plan.items.map((i) => [i.payerName, i.amountCents, i.sequence])).toEqual([
      ["Anna Test", 3_600, "FRST"],
      ["Bert Test", 3_600, "FRST"],
    ]);
    expect(plan.problems.map((p) => [p.payerName, p.text])).toEqual([
      ["Carla Test", "kein Mandat"],
    ]);

    expect(
      await failure(
        createDebitBatch(ctx, { collectionDate: plan.collectionDate, inputHash: "0".repeat(64) }),
      ),
    ).toMatch(/Plan hat sich inzwischen geändert/);
    const batch = await createDebitBatch(ctx, {
      collectionDate: plan.collectionDate,
      inputHash: plan.inputHash,
    });
    expect(batch.label).toMatch(/^L-\d{4}-0001$/);
    // Schon im Einzug: ein zweiter Plan hat nichts mehr.
    expect((await planDebits(ctx, plan.collectionDate))!.items).toEqual([]);

    const { fileName, xml } = await debitFile(ctx, batch.id);
    expect(fileName).toBe(`Lastschrift-${batch.label}.xml`);
    const doc = parseXml(xml);
    expect(textAt(doc, "CstmrDrctDbtInitn/GrpHdr/NbOfTxs")).toBe("2");
    expect(textAt(doc, "CstmrDrctDbtInitn/GrpHdr/CtrlSum")).toBe("72.00");
    const pmtInf = at(doc, "CstmrDrctDbtInitn/PmtInf")!;
    expect(textAt(pmtInf, "PmtTpInf/SeqTp")).toBe("FRST");
    expect(textAt(pmtInf, "PmtTpInf/LclInstrm/Cd")).toBe("CORE");
    expect(textAt(pmtInf, "ReqdColltnDt")).toBe(plan.collectionDate);
    expect(textAt(pmtInf, "Cdtr/Nm")).toBe("TSV Muessighausen");
    expect(textAt(pmtInf, "CdtrAcct/Id/IBAN")).toBe(CLUB_IBAN);
    expect(textAt(pmtInf, "CdtrSchmeId/Id/PrvtId/Othr/Id")).toBe("DE98ZZZ09999999999");
    const txs = childrenOf(pmtInf, "DrctDbtTxInf");
    expect(txs.map((t) => textAt(t, "DbtrAcct/Id/IBAN"))).toEqual([ANNA_IBAN, BERT_IBAN]);
    expect(txs.map((t) => textAt(t, "PmtId/EndToEndId"))).toEqual([
      `B-${lastYear()}-${String(chargeOf(anna.id).number).padStart(4, "0")}`,
      `B-${lastYear()}-${String(chargeOf(bert.id).number).padStart(4, "0")}`,
    ]);
    expect(txs[0] && textAt(txs[0], "DrctDbtTx/MndtRltdInf/DtOfSgntr")).toBe("2025-01-10");
    // Immer dieselbe Datei.
    expect((await debitFile(ctx, batch.id)).xml).toBe(xml);
    expect(carla).toBeDefined();
  });

  it("Vorabankündigung, eingereicht (Mandate genutzt), Gutschrift von Hand: eine Einnahme, je Lastschrift eine Zahlung", async () => {
    const { club, ctx, bank, anna, bert, chargeOf } = await setup();
    const plan = (await planDebits(ctx))!;
    const batch = await createDebitBatch(ctx, {
      collectionDate: plan.collectionDate,
      inputHash: plan.inputHash,
    });
    expect(await failure(submitDebitBatch(ctx, { id: batch.id }))).toMatch(/zuerst die SEPA-Datei/);
    expect(await sendPrenotifications(ctx, { id: batch.id })).toEqual({
      sent: 1,
      withoutEmail: ["Bert Test"],
    });
    await debitFile(ctx, batch.id);
    await submitDebitBatch(ctx, { id: batch.id });
    expect(await failure(cancelDebitBatch(ctx, { id: batch.id, reason: "zu spät" }))).toMatch(
      /nicht mehr verwerfen/,
    );
    const mandate = await prisma.sepaMandate.findFirstOrThrow({
      where: { clubId: club.id, memberId: anna.id },
    });
    expect(iso(mandate.firstCollectedOn!)).toBe(plan.collectionDate);
    // Nächster Plan: Folgelastschrift.
    // Bert hat inzwischen überwiesen – seine Lastschrift wird Guthaben.
    await recordPayment(ctx, {
      payerMemberId: bert.id,
      chargeId: chargeOf(bert.id).id,
      amount: "36,00",
      bookingDate: iso(today()),
      accountId: bank.id,
      useCredit: false,
    });
    const credit = await bookDebitCredit(ctx, { id: batch.id, bookingDate: iso(today()) });
    expect(credit.count).toBe(2);
    const entry = await prisma.ledgerEntry.findUniqueOrThrow({
      where: { id: credit.entryId },
      include: { feePayments: true, lines: true },
    });
    expect(entry.amountCents).toBe(7_200);
    expect(entry.feePayments.map((p) => p.amountCents)).toEqual([3_600, 3_600]);
    expect((await getCharge(ctx, chargeOf(anna.id).id))!.status).toBe("PAID");
    expect((await payerBalance(ctx, bert.id)).creditCents).toBe(3_600);
    const detail = (await getDebitBatch(ctx, batch.id))!;
    expect(detail.items.map((i) => i.status)).toEqual(["COLLECTED", "COLLECTED"]);
    expect(detail.pendingCents).toBe(0);
    expect(
      await failure(bookDebitCredit(ctx, { id: batch.id, bookingDate: iso(today()) })),
    ).toMatch(/schon gebucht/);

    // Storno der Gutschrift: beide Zahlungen aufgehoben, Annas Beitrag wieder offen.
    await reverseEntry(ctx, { id: credit.entryId, reason: "falscher Tag" });
    expect((await getCharge(ctx, chargeOf(anna.id).id))!.status).toBe("OPEN");
    expect((await payerBalance(ctx, bert.id)).creditCents).toBe(0);
  });

  it("Gutschrift über den Kontoauszug: sicherer Vorschlag, Umsatz verknüpft; verwerfen vor dem Einreichen gibt frei", async () => {
    const { ctx, bank, anna, chargeOf } = await setup();
    const plan = (await planDebits(ctx))!;
    const first = await createDebitBatch(ctx, {
      collectionDate: plan.collectionDate,
      inputHash: plan.inputHash,
    });
    await cancelDebitBatch(ctx, { id: first.id, reason: "falscher Tag" });
    const again = (await planDebits(ctx))!;
    expect(again.items).toHaveLength(2);
    const batch = await createDebitBatch(ctx, {
      collectionDate: again.collectionDate,
      inputHash: again.inputHash,
    });
    await debitFile(ctx, batch.id);
    await submitDebitBatch(ctx, { id: batch.id });
    const day = iso(today());
    const xml = `<?xml version="1.0"?><Document><BkToCstmrStmt><Stmt><Acct><Id><IBAN>${CLUB_IBAN}</IBAN></Id></Acct><Ntry><Amt Ccy="EUR">72.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><BookgDt><Dt>${day}</Dt></BookgDt><AddtlNtryInf>SEPA-SAMMLER-GUTSCHRIFT</AddtlNtryInf></Ntry></Stmt></BkToCstmrStmt></Document>`;
    await importBankStatement(ctx, {
      accountId: bank.id,
      files: [{ name: "a.xml", bytes: new TextEncoder().encode(xml) }],
    });
    const page = await getBankPage(ctx);
    const [row] = page.items;
    expect(row!.suggestion).toMatchObject({
      kind: "debit",
      sure: true,
      batchId: batch.id,
      count: 2,
    });
    await bookBankTransaction(ctx, { id: row!.id, mode: "debit", batchId: batch.id });
    expect((await getCharge(ctx, chargeOf(anna.id).id))!.status).toBe("PAID");
    expect((await getBankPage(ctx)).counts.offen).toBe(0);
  });

  it("Rücklastschrift: Beitrag wieder offen und angehalten, Gebühr gebucht und berechnet, Mandat bei „Konto aufgelöst“ widerrufen", async () => {
    const { club, ctx, bank, anna, bert, chargeOf } = await setup();
    const plan = (await planDebits(ctx))!;
    const batch = await createDebitBatch(ctx, {
      collectionDate: plan.collectionDate,
      inputHash: plan.inputHash,
    });
    await debitFile(ctx, batch.id);
    await submitDebitBatch(ctx, { id: batch.id });
    const credit = await bookDebitCredit(ctx, { id: batch.id, bookingDate: iso(today()) });
    const items = (await getDebitBatch(ctx, batch.id))!.items;
    const annaItem = items.find((i) => i.payerMemberId === anna.id)!;
    const before = await yearSummary(ctx, today().getUTCFullYear());

    // Von Hand: Konto aufgelöst, 3 € Gebühr, weiterberechnen.
    const result = await bookDebitReturn(ctx, {
      itemId: annaItem.id,
      bookingDate: iso(today()),
      amountCents: 3_900,
      returnReason: "AC04",
      passOnFee: true,
    });
    expect(result.feeChargeNumber).toMatch(/^B-\d{4}-\d{4}$/);
    const charge = (await getCharge(ctx, chargeOf(anna.id).id))!;
    expect(charge.status).toBe("OPEN");
    expect(
      (await prisma.charge.findUniqueOrThrow({ where: { id: charge.id } })).collectionHold,
    ).toBe(true);
    expect(
      (await prisma.sepaMandate.findFirstOrThrow({ where: { clubId: club.id, memberId: anna.id } }))
        .status,
    ).toBe("REVOKED");
    const feeCharge = await prisma.charge.findFirstOrThrow({
      where: { clubId: club.id, kind: "MANUAL" },
    });
    expect(feeCharge).toMatchObject({ amountCents: 300, memberId: anna.id, status: "OPEN" });
    expect((await payerBalance(ctx, anna.id)).creditCents).toBe(0);
    // Einnahmen um 36 € gemindert, 3 € Bankgebühr als Ausgabe.
    const after = await yearSummary(ctx, today().getUTCFullYear());
    expect(after.incomeCents - before.incomeCents).toBe(-3_600);
    expect(after.expenseCents - before.expenseCents).toBe(300);
    // Nicht im nächsten Plan (angehalten).
    expect((await planDebits(ctx))!.problems.map((p) => p.text)).toContain(
      "nicht einziehen (angehalten)",
    );
    expect(
      await failure(
        bookDebitReturn(ctx, {
          itemId: annaItem.id,
          bookingDate: iso(today()),
          amountCents: 3_600,
        }),
      ),
    ).toMatch(/eingegangene/);

    // Storno der Rücklastschrift: das Geld wird Guthaben.
    await reverseEntry(ctx, { id: result.entryId, reason: "Bank hat zurückgebucht" });
    expect((await payerBalance(ctx, anna.id)).creditCents).toBe(3_600);

    // Über den Kontoauszug: Kennung der Lastschrift und Grund MD06 → sicherer Vorschlag; Mandat bleibt.
    const bertItem = items.find((i) => i.payerMemberId === bert.id)!;
    const endToEnd = (
      await prisma.directDebitItem.findUniqueOrThrow({ where: { id: bertItem.id } })
    ).endToEndId;
    const day = iso(today());
    const xml = `<?xml version="1.0"?><Document><BkToCstmrStmt><Stmt><Acct><Id><IBAN>${CLUB_IBAN}</IBAN></Id></Acct><Ntry><Amt Ccy="EUR">36.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><BookgDt><Dt>${day}</Dt></BookgDt><NtryDtls><TxDtls><Refs><EndToEndId>${endToEnd}</EndToEndId></Refs><RltdPties><Cdtr><Nm>Bert Test</Nm></Cdtr></RltdPties><RtrInf><Rsn><Cd>MD06</Cd></Rsn></RtrInf></TxDtls></NtryDtls><AddtlNtryInf>RUECKLASTSCHRIFT</AddtlNtryInf></Ntry></Stmt></BkToCstmrStmt></Document>`;
    await importBankStatement(ctx, {
      accountId: bank.id,
      files: [{ name: "r.xml", bytes: new TextEncoder().encode(xml) }],
    });
    const row = (await getBankPage(ctx)).items.find((i) => i.amountCents === -3_600)!;
    expect(row.suggestion).toMatchObject({
      kind: "return",
      sure: true,
      itemId: bertItem.id,
      feeCents: 0,
    });
    await bookBankTransaction(ctx, {
      id: row.id,
      mode: "return",
      itemId: bertItem.id,
      passOnFee: false,
    });
    expect((await getCharge(ctx, chargeOf(bert.id).id))!.status).toBe("OPEN");
    expect(
      (await prisma.sepaMandate.findFirstOrThrow({ where: { clubId: club.id, memberId: bert.id } }))
        .status,
    ).toBe("ACTIVE");
    expect(credit.entryId).toBeDefined();
  });
});
