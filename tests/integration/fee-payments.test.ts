import { describe, expect, it } from "vitest";
import { toDateInputValue, todayCalendarDate } from "@/lib/dates";
import { prisma } from "@/server/db/client";
import { toActionError } from "@/server/action";
import {
  correctEntry,
  createEntry,
  listAccounts,
  reverseEntry,
  setupLedger,
} from "@/modules/finance/ledger";
import { createFeeType } from "@/modules/fees/service";
import {
  analyzeFeeRun,
  executeFeeRun,
  getCharge,
  revertFeeRun,
  voidCharge,
} from "@/modules/fees/run";
import { periodFor, type FeePeriod } from "@/modules/fees/periods";
import {
  applyCredit,
  assignEntryAsPayment,
  creditToApply,
  getEntryPaymentDialogData,
  getPaymentDialogData,
  listChargePayments,
  payerBalance,
  recordPayment,
  releaseAllocation,
} from "@/modules/fees/payments";
import { addUserToClub, contextFor, createClub, createDepartment } from "../helpers/factories";

/**
 * Zahlungen auf Beiträge (Etappe 8) gegen die echte Datenbank: erfassen (genau, teilweise, zu viel → Guthaben), Guthaben
 * verrechnen, lösen, Storno im Kassenbuch, schon gebuchte Einnahmen zuordnen – und was die Datenbank selbst sichert
 * (kein Zahlungsstand von Hand, nie überzahlt, nur derselbe Zahler, nichts ändern oder löschen), Rechte, Mandanten,
 * gleichzeitige Zahlungen.
 */

const today = () => todayCalendarDate();
const iso = (date: Date) => toDateInputValue(date);
const lastYear = () => today().getUTCFullYear() - 1;
const Q3: FeePeriod = periodFor("QUARTERLY", new Date(Date.UTC(lastYear(), 6, 1)));
const Q4: FeePeriod = periodFor("QUARTERLY", new Date(Date.UTC(lastYear(), 9, 1)));

async function failure(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    const result = toActionError(error);
    return [result.message, ...Object.values(result.fieldErrors ?? {}).flat()].join(" | ");
  }
  throw new Error("Es wurde ein Fehler erwartet.");
}

async function setup(name = "Zahlverein") {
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
    bankInstitute: "Sparkasse Musterstadt",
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
  for (const user of [board, member]) {
    await prisma.memberFeeAssignment.create({
      data: {
        clubId: club.id,
        memberId: user.member.id,
        kind: "EXEMPT",
        validFrom: new Date(Date.UTC(2000, 0, 1)),
        reason: "Testkonto",
      },
    });
  }
  const person = (first: string) =>
    prisma.member.create({
      data: {
        clubId: club.id,
        firstName: first,
        lastName: "Test",
        joinedAt: new Date(Date.UTC(2010, 0, 1)),
        birthDate: new Date(Date.UTC(1980, 4, 5)),
        status: "ACTIVE",
      },
    });
  const accounts = await listAccounts(ctx.board);
  const bank = accounts.find((a) => a.kind === "BANK")!;
  const cash = accounts.find((a) => a.kind === "CASH")!;
  return { club, ctx, person, bank, cash };
}

type Ctx = Awaited<ReturnType<typeof setup>>["ctx"]["board"];

async function run(ctx: Ctx, period = Q4) {
  const analysis = await analyzeFeeRun(ctx, { period });
  return executeFeeRun(ctx, {
    periodStart: iso(period.start),
    dueDate: iso(analysis.dueDate),
    inputHash: analysis.inputHash,
  });
}

async function chargesOf(clubId: string) {
  return prisma.charge.findMany({
    where: { clubId },
    orderBy: [{ year: "asc" }, { number: "asc" }],
  });
}

/** Ein Tag im Vorjahr – im offenen Zeitraum des Kassenbuchs, nie in der Zukunft. */
const payDay = () => `${lastYear()}-12-20`;

describe("Zahlungen auf Beiträge", () => {
  it("genau bezahlt: Beitrag bezahlt, Einnahme mit Kategorie, Zahler, Eigenbeleg und Zahlung", async () => {
    const { club, ctx, person, bank } = await setup();
    const anna = await person("Anna");
    await run(ctx.board);
    const [charge] = await chargesOf(club.id);
    expect(charge!.amountCents).toBe(3_600);

    const dialog = (await getPaymentDialogData(ctx.board, { chargeId: charge!.id }))!;
    expect(dialog.payer).toEqual({ id: anna.id, name: "Anna Test" });
    expect(dialog.suggestedCents).toBe(3_600);
    expect(dialog.defaultAccountId).toBe(bank.id);

    const result = await recordPayment(ctx.board, {
      payerMemberId: anna.id,
      chargeId: charge!.id,
      amount: "36,00",
      bookingDate: payDay(),
      accountId: bank.id,
      useCredit: true,
    });
    expect(result.paidNumbers).toEqual([`B-${lastYear()}-0001`]);
    expect(result.restCents).toBe(0);

    const after = (await getCharge(ctx.board, charge!.id))!;
    expect(after.status).toBe("PAID");
    expect(after.paidCents).toBe(3_600);
    expect(after.openCents).toBe(0);

    const entry = await prisma.ledgerEntry.findUniqueOrThrow({
      where: { id: result.entryId },
      include: { lines: true, attachments: true },
    });
    expect(entry.amountCents).toBe(3_600);
    expect(entry.counterpartyMemberId).toBe(anna.id);
    expect(entry.description).toBe(`Beitrag B-${lastYear()}-0001 (Mitgliedsbeitrag ${Q4.label})`);
    expect(entry.lines.map((l) => [l.categoryName, l.amountCents, l.note])).toEqual([
      ["Mitgliedsbeiträge", 3_600, `B-${lastYear()}-0001`],
    ]);
    expect(entry.attachments[0]!.note).toMatch(/Kontoauszug/);

    const payments = await listChargePayments(ctx.board, charge!.id);
    expect(payments).toHaveLength(1);
    expect(payments[0]).toMatchObject({ amountCents: 3_600, fromCredit: false, releasedAt: null });
    expect(await payerBalance(ctx.board, anna.id)).toEqual({
      creditCents: 0,
      openCount: 0,
      openCents: 0,
    });
  });

  it("Teilzahlungen decken die Zeilen der Reihe nach – am Ende genau die Beträge je Abteilung", async () => {
    const { club, ctx, person, bank } = await setup();
    const football = await createDepartment(club.id, "Fußball");
    await createFeeType(ctx.board, {
      kind: "ADDITIONAL",
      name: "Fußball",
      departmentId: football.id,
      statuses: [],
      amount: "5,00",
      interval: "MONTHLY",
      validFrom: `${lastYear() - 1}-01-01`,
    });
    const bert = await person("Bert");
    await prisma.memberDepartment.create({
      data: {
        clubId: club.id,
        memberId: bert.id,
        departmentId: football.id,
        since: new Date(Date.UTC(2010, 0, 1)),
      },
    });
    await run(ctx.board);
    const [charge] = await chargesOf(club.id);
    expect(charge!.amountCents).toBe(5_100);

    const pay = (amount: string) =>
      recordPayment(ctx.board, {
        payerMemberId: bert.id,
        chargeId: charge!.id,
        amount,
        bookingDate: payDay(),
        accountId: bank.id,
        useCredit: false,
      });
    const first = await pay("40,00");
    expect(first.partNumbers).toEqual([`B-${lastYear()}-0001`]);
    expect((await getCharge(ctx.board, charge!.id))!.openCents).toBe(1_100);
    const second = await pay("11,00");
    expect(second.paidNumbers).toEqual([`B-${lastYear()}-0001`]);

    const lines = await prisma.ledgerLine.findMany({
      where: { entryId: { in: [first.entryId, second.entryId] } },
      orderBy: [{ entryId: "asc" }, { position: "asc" }],
    });
    const byDepartment = new Map<string | null, number>();
    for (const line of lines)
      byDepartment.set(
        line.departmentId,
        (byDepartment.get(line.departmentId) ?? 0) + line.amountCents,
      );
    expect(byDepartment.get(null)).toBe(3_600);
    expect(byDepartment.get(football.id)).toBe(1_500);
    // Erste Zahlung: erst der Grundbeitrag ganz, dann 4 € Fußball.
    const firstLines = lines.filter((l) => l.entryId === first.entryId);
    expect(firstLines.map((l) => [l.departmentId, l.amountCents])).toEqual([
      [null, 3_600],
      [football.id, 400],
    ]);
  });

  it("zu viel bezahlt: erst die übrigen offenen Beiträge, dann Guthaben – später verrechnet", async () => {
    const { club, ctx, person, bank } = await setup();
    const carla = await person("Carla");
    await run(ctx.board, Q3);
    await run(ctx.board, Q4);
    const [q3, q4] = await chargesOf(club.id);

    // 80 € auf den Q4-Beitrag: Q4 zuerst (gewählt), dann Q3, 8 € Guthaben.
    const result = await recordPayment(ctx.board, {
      payerMemberId: carla.id,
      chargeId: q4!.id,
      amount: "80,00",
      bookingDate: payDay(),
      accountId: bank.id,
      useCredit: true,
    });
    expect(result.paidNumbers).toEqual([`B-${lastYear()}-0002`, `B-${lastYear()}-0001`]);
    expect(result.restCents).toBe(800);
    const entry = await prisma.ledgerEntry.findUniqueOrThrow({
      where: { id: result.entryId },
      include: { lines: { orderBy: { position: "asc" } } },
    });
    expect(entry.description).toBe(
      `Beiträge B-${lastYear()}-0002, B-${lastYear()}-0001 und Guthaben`,
    );
    expect(entry.lines.map((l) => [l.amountCents, l.note])).toEqual([
      [3_600, `B-${lastYear()}-0002`],
      [3_600, `B-${lastYear()}-0001`],
      [800, "Guthaben"],
    ]);
    expect((await payerBalance(ctx.board, carla.id)).creditCents).toBe(800);
    expect(await creditToApply(ctx.board)).toEqual({ payers: 0, cents: 0, totalCreditCents: 800 });

    // Ein neuer (einzeln angelegter) Beitrag: Guthaben lässt sich verrechnen – ohne neue Buchung.
    expect(q3!.status).toBe("OPEN"); // Stand vor der Zahlung (aus der Liste oben)
    const other = await prisma.financeCategory.findFirstOrThrow({
      where: { clubId: club.id, systemKey: "OTHER_INCOME" },
    });
    const extra = await prisma.$transaction(async (tx) => {
      const created = await tx.charge.create({
        data: {
          clubId: club.id,
          year: lastYear(),
          number: 99,
          kind: "MANUAL",
          title: "Trikot",
          memberId: carla.id,
          payerMemberId: carla.id,
          dueDate: Q4.end,
          amountCents: 1_000,
          paymentMethod: "TRANSFER",
          calculation: {},
          explanation: "Trikot",
          debtorName: "Carla Test",
          payerName: "Carla Test",
        },
      });
      await tx.chargeLine.create({
        data: {
          clubId: club.id,
          chargeId: created.id,
          position: 0,
          amountCents: 1_000,
          categoryId: other.id,
          text: "Trikot",
        },
      });
      return created;
    });
    expect(await creditToApply(ctx.board)).toEqual({
      payers: 1,
      cents: 800,
      totalCreditCents: 800,
    });
    const entries = await prisma.ledgerEntry.count({ where: { clubId: club.id } });
    expect(await applyCredit(ctx.board, {})).toEqual({ payers: 1, cents: 800 });
    expect(await prisma.ledgerEntry.count({ where: { clubId: club.id } })).toBe(entries);
    const trikot = (await getCharge(ctx.board, extra.id))!;
    expect(trikot.openCents).toBe(200);
    const payments = await listChargePayments(ctx.board, extra.id);
    expect(payments).toMatchObject([{ amountCents: 800, fromCredit: true }]);
    expect((await payerBalance(ctx.board, carla.id)).creditCents).toBe(0);
    expect(await failure(applyCredit(ctx.board, { payerMemberId: carla.id }))).toMatch(
      /nichts zu verrechnen/,
    );

    // Neue Zahlung mit „Guthaben zuerst“ – nichts mehr da; 2 € schließen das Trikot.
    const last = await recordPayment(ctx.board, {
      payerMemberId: carla.id,
      chargeId: extra.id,
      amount: "2,00",
      bookingDate: payDay(),
      accountId: bank.id,
      useCredit: true,
    });
    expect(last.paidNumbers).toEqual([`B-${lastYear()}-0099`]);
    const trikotLines = await prisma.ledgerLine.findMany({ where: { entryId: last.entryId } });
    expect(trikotLines.map((l) => l.categoryName)).toEqual(["Sonstige Einnahmen"]);
  });

  it("Guthaben zuerst: eine neue Teilzahlung nutzt vorhandenes Guthaben vor dem neuen Geld", async () => {
    const { club, ctx, person, bank, cash } = await setup();
    const dora = await person("Dora");
    await run(ctx.board, Q3);
    const [q3] = await chargesOf(club.id);
    // Vorauszahlung ohne offenen Beitrag (nach Q3): 36 € für Q3 und 10 € Guthaben.
    await recordPayment(ctx.board, {
      payerMemberId: dora.id,
      chargeId: q3!.id,
      amount: "46,00",
      bookingDate: payDay(),
      accountId: cash.id,
      useCredit: false,
    });
    await run(ctx.board, Q4);
    const q4 = (await chargesOf(club.id))[1]!;
    const dialog = (await getPaymentDialogData(ctx.board, { chargeId: q4.id }))!;
    expect(dialog.creditCents).toBe(1_000);
    expect(dialog.defaultAccountId).toBe(bank.id);
    const result = await recordPayment(ctx.board, {
      payerMemberId: dora.id,
      chargeId: q4.id,
      amount: "26,00",
      bookingDate: payDay(),
      accountId: bank.id,
      useCredit: true,
    });
    expect(result).toMatchObject({ creditUsedCents: 1_000, restCents: 0 });
    expect(result.paidNumbers).toEqual([`B-${lastYear()}-0002`]);
    const payments = await listChargePayments(ctx.board, q4.id);
    expect(payments.map((p) => [p.amountCents, p.fromCredit])).toEqual([
      [1_000, true],
      [2_600, false],
    ]);
  });

  it("Storno im Kassenbuch: Beiträge wieder offen, Guthaben weg; Korrigieren gesperrt", async () => {
    const { club, ctx, person, bank } = await setup();
    const emil = await person("Emil");
    await run(ctx.board);
    const [charge] = await chargesOf(club.id);
    const result = await recordPayment(ctx.board, {
      payerMemberId: emil.id,
      chargeId: charge!.id,
      amount: "40,00",
      bookingDate: payDay(),
      accountId: bank.id,
      useCredit: false,
    });
    expect((await payerBalance(ctx.board, emil.id)).creditCents).toBe(400);
    expect(
      await failure(
        correctEntry(ctx.board, {
          id: result.entryId,
          reason: "Betrag falsch",
          entry: {
            kind: "INCOME",
            accountId: bank.id,
            bookingDate: payDay(),
            description: "neu",
            lines: [
              {
                categoryId: (
                  await prisma.financeCategory.findFirstOrThrow({
                    where: { clubId: club.id, systemKey: "FEES" },
                  })
                ).id,
                amount: "36,00",
              },
            ],
          },
        }),
      ),
    ).toMatch(/Zahlung auf Beiträge/);

    await reverseEntry(ctx.board, { id: result.entryId, reason: "falsches Mitglied" });
    const after = (await getCharge(ctx.board, charge!.id))!;
    expect(after.status).toBe("OPEN");
    expect(after.paidCents).toBe(0);
    expect(await payerBalance(ctx.board, emil.id)).toEqual({
      creditCents: 0,
      openCount: 1,
      openCents: 3_600,
    });
    const [payment] = await listChargePayments(ctx.board, charge!.id);
    expect(payment!.releasedAt).not.toBeNull();
    expect(payment!.releaseReason).toMatch(/^Buchung \d{4}-\d{4} storniert$/);
    // Danach lässt sich der Beitrag wieder streichen (nichts bezahlt).
    await voidCharge(ctx.board, { id: charge!.id, reason: "Austritt rückwirkend" });
  });

  it("Zahlung lösen: Beitrag wieder offen, das Geld wird Guthaben; rückgängig erst danach", async () => {
    const { club, ctx, person, bank } = await setup();
    const fritz = await person("Fritz");
    const { id: runId } = await run(ctx.board);
    const [charge] = await chargesOf(club.id);
    await recordPayment(ctx.board, {
      payerMemberId: fritz.id,
      chargeId: charge!.id,
      amount: "36,00",
      bookingDate: payDay(),
      accountId: bank.id,
      useCredit: false,
    });
    expect(await failure(revertFeeRun(ctx.board, { id: runId, reason: "Fehler" }))).toMatch(
      /schon bezahlt/,
    );
    const [allocation] = await listChargePayments(ctx.board, charge!.id);
    expect(
      await failure(releaseAllocation(ctx.member, { id: allocation!.id, reason: "x" })),
    ).toMatch(/Berechtigung/);
    await releaseAllocation(ctx.board, { id: allocation!.id, reason: "falscher Beitrag" });
    expect((await getCharge(ctx.board, charge!.id))!.status).toBe("OPEN");
    expect((await payerBalance(ctx.board, fritz.id)).creditCents).toBe(3_600);
    expect(
      await failure(releaseAllocation(ctx.board, { id: allocation!.id, reason: "noch mal" })),
    ).toMatch(/schon gelöst/);
    await revertFeeRun(ctx.board, { id: runId, reason: "falscher Betrag" });
    expect((await getCharge(ctx.board, charge!.id))!.status).toBe("VOID");
    // Das Geld bleibt Guthaben (es steht ja im Kassenbuch).
    expect((await payerBalance(ctx.board, fritz.id)).creditCents).toBe(3_600);
  });

  it("schon gebuchte Einnahme „Mitgliedsbeiträge“ Beiträgen zuordnen; ohne Beitragsgeld nicht", async () => {
    const { club, ctx, person, bank } = await setup();
    const greta = await person("Greta");
    await run(ctx.board);
    const [charge] = await chargesOf(club.id);
    const categories = await prisma.financeCategory.findMany({ where: { clubId: club.id } });
    const fees = categories.find((c) => c.systemKey === "FEES")!;
    const donations = categories.find((c) => c.systemKey === "DONATIONS")!;
    const booked = await createEntry(ctx.board, {
      kind: "INCOME",
      accountId: bank.id,
      bookingDate: payDay(),
      description: "Überweisung Greta",
      counterparty: "Greta Test",
      counterpartyMemberId: greta.id,
      lines: [
        { categoryId: fees.id, amount: "36,00" },
        { categoryId: donations.id, amount: "4,00" },
      ],
    });
    const dialog = await getEntryPaymentDialogData(ctx.board, booked.id);
    expect(dialog.entry.feeCents).toBe(3_600);
    expect(dialog.suggestedPayerId).toBe(greta.id);
    expect(dialog.payers.find((p) => p.value === greta.id)).toMatchObject({
      openCents: 3_600,
      openCount: 1,
    });
    const result = await assignEntryAsPayment(ctx.board, {
      entryId: booked.id,
      payerMemberId: greta.id,
    });
    expect(result).toEqual({ paidNumbers: [`B-${lastYear()}-0001`], restCents: 0 });
    expect((await getCharge(ctx.board, charge!.id))!.status).toBe("PAID");
    expect(
      await failure(
        assignEntryAsPayment(ctx.board, { entryId: booked.id, payerMemberId: greta.id }),
      ),
    ).toMatch(/schon eine Zahlung/);

    const other = await createEntry(ctx.board, {
      kind: "INCOME",
      accountId: bank.id,
      bookingDate: payDay(),
      description: "Spende",
      lines: [{ categoryId: donations.id, amount: "10,00" }],
    });
    expect(
      await failure(
        assignEntryAsPayment(ctx.board, { entryId: other.id, payerMemberId: greta.id }),
      ),
    ).toMatch(/kein Beitragsgeld/);
  });

  it("die Datenbank sichert: kein Zahlungsstand von Hand, nie überzahlt, nur derselbe Zahler, nichts ändern", async () => {
    const { club, ctx, person, bank } = await setup();
    const hans = await person("Hans");
    const ida = await person("Ida");
    await run(ctx.board);
    const [hansCharge, idaCharge] = await chargesOf(club.id);
    const paid = await recordPayment(ctx.board, {
      payerMemberId: hans.id,
      chargeId: hansCharge!.id,
      amount: "20,00",
      bookingDate: payDay(),
      accountId: bank.id,
      useCredit: false,
    });
    const payment = await prisma.feePayment.findFirstOrThrow({ where: { entryId: paid.entryId } });
    const allocation = await prisma.chargeAllocation.findFirstOrThrow({
      where: { paymentId: payment.id },
    });
    const db = (promise: Promise<unknown>) => failure(promise);

    expect(
      await db(prisma.charge.update({ where: { id: hansCharge!.id }, data: { paidCents: 3_600 } })),
    ).toMatch(/Zahlungsstand ändert sich nur über erfasste Zahlungen/);
    expect(
      await db(
        prisma.chargeAllocation.create({
          data: {
            clubId: club.id,
            paymentId: payment.id,
            chargeId: idaCharge!.id,
            amountCents: 100,
          },
        }),
      ),
    ).toMatch(/nur für Beiträge ihres Zahlers/);
    // Zweite Zahlung desselben Zahlers über 30 €: beim Beitrag sind nur noch 16 € offen.
    const more = await recordPayment(ctx.board, {
      payerMemberId: hans.id,
      amount: "30,00",
      bookingDate: payDay(),
      accountId: bank.id,
      useCredit: false,
    });
    expect(more.restCents).toBe(1_400);
    const second = await prisma.feePayment.findFirstOrThrow({ where: { entryId: more.entryId } });
    expect(
      await db(
        prisma.chargeAllocation.create({
          data: {
            clubId: club.id,
            paymentId: second.id,
            chargeId: hansCharge!.id,
            amountCents: 100,
          },
        }),
      ),
    ).toMatch(/nicht mehr offen/);
    expect(
      await db(
        prisma.chargeAllocation.update({ where: { id: allocation.id }, data: { amountCents: 1 } }),
      ),
    ).toMatch(/nur lösen/);
    expect(await db(prisma.chargeAllocation.delete({ where: { id: allocation.id } }))).toMatch(
      /bleibt erhalten/,
    );
    expect(
      await db(prisma.feePayment.update({ where: { id: payment.id }, data: { amountCents: 1 } })),
    ).toMatch(/lässt sich nicht ändern/);
    expect(await db(prisma.feePayment.delete({ where: { id: payment.id } }))).toMatch(
      /bleibt erhalten/,
    );
    // Zahlung höher als die Buchung, Zahlung zu einer Ausgabe.
    const expense = await prisma.ledgerEntry.findFirstOrThrow({
      where: { clubId: club.id, kind: "OPENING" },
    });
    expect(
      await db(
        prisma.feePayment.create({
          data: {
            clubId: club.id,
            entryId: expense.id,
            payerMemberId: ida.id,
            payerName: "Ida Test",
            amountCents: 100,
            receivedOn: today(),
          },
        }),
      ),
    ).toMatch(/Einnahme im Kassenbuch/);
  });

  it("Rechte und Mandanten: Mitglied darf nicht, ein anderer Verein sieht und bucht nichts", async () => {
    const { club, ctx, person, bank } = await setup();
    const jana = await person("Jana");
    await run(ctx.board);
    const [charge] = await chargesOf(club.id);
    const input = {
      payerMemberId: jana.id,
      chargeId: charge!.id,
      amount: "36,00",
      bookingDate: payDay(),
      accountId: bank.id,
      useCredit: false,
    };
    expect(await failure(recordPayment(ctx.member, input))).toMatch(/Berechtigung/);
    expect(await failure(getPaymentDialogData(ctx.member, { chargeId: charge!.id }))).toMatch(
      /Berechtigung/,
    );

    const other = await setup("Fremdverein");
    expect(await failure(recordPayment(other.ctx.board, input))).toMatch(/nicht gefunden/i);
    expect(await failure(getPaymentDialogData(other.ctx.board, { chargeId: charge!.id }))).toMatch(
      /nicht gefunden/i,
    );
    expect(await listChargePayments(other.ctx.board, charge!.id)).toEqual([]);
    expect((await getCharge(ctx.board, charge!.id))!.status).toBe("OPEN");
  });

  it("gleichzeitig erfasst: nie überzahlt – was nicht mehr offen ist, wird Guthaben", async () => {
    const { club, ctx, person, bank } = await setup();
    const kai = await person("Kai");
    await run(ctx.board);
    const [charge] = await chargesOf(club.id);
    const input = {
      payerMemberId: kai.id,
      chargeId: undefined,
      amount: "36,00",
      bookingDate: payDay(),
      accountId: bank.id,
      useCredit: false,
    };
    const results = await Promise.allSettled([
      recordPayment(ctx.board, input),
      recordPayment(ctx.board, input),
    ]);
    expect(results.every((r) => r.status === "fulfilled")).toBe(true);
    const after = (await getCharge(ctx.board, charge!.id))!;
    expect(after.status).toBe("PAID");
    expect((await payerBalance(ctx.board, kai.id)).creditCents).toBe(3_600);
  });
});
