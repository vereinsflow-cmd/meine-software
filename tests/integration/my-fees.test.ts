import { describe, expect, it } from "vitest";
import { toDateInputValue, todayCalendarDate } from "@/lib/dates";
import { prisma } from "@/server/db/client";
import { listAccounts, setupLedger } from "@/modules/finance/ledger";
import { getMyFees } from "@/modules/fees/my-fees";
import { recordPayment } from "@/modules/fees/payments";
import { periodFor } from "@/modules/fees/periods";
import { analyzeFeeRun, executeFeeRun } from "@/modules/fees/run";
import { createFeeType } from "@/modules/fees/service";
import { createMandate, updateSepaSettings } from "@/modules/sepa/service";
import { addUserToClub, contextFor, createClub } from "../helpers/factories";

/** „Mein Beitrag“ (Etappe 21): das eigene Mitglied – nie ein anderes – gegen die echte Datenbank. */

const iso = (date: Date) => toDateInputValue(date);
const lastYear = () => todayCalendarDate().getUTCFullYear() - 1;
const Q4 = () => periodFor("QUARTERLY", new Date(Date.UTC(lastYear(), 9, 1)));

async function setup() {
  const club = await createClub("Beitragsverein");
  const board = await addUserToClub(club, "BOARD");
  const anna = await addUserToClub(club, "MEMBER", { firstName: "Anna", lastName: "Muster" });
  const ctx = {
    board: await contextFor(board.user.id, club.id),
    anna: await contextFor(anna.user.id, club.id),
  };
  await setupLedger(ctx.board, {
    ledgerStartDate: `${lastYear()}-01-01`,
    bankName: "Girokonto",
    bankInstitute: "",
    bankOpening: "0,00",
    withCash: false,
  });
  const bank = (await listAccounts(ctx.board))[0]!;
  await updateSepaSettings(ctx.board, {
    creditorId: "DE98ZZZ09999999999",
    creditorName: "TSV Beitragsverein",
    accountId: bank.id,
    iban: "DE89370400440532013000",
    prenotificationDays: "14",
  });
  await createFeeType(ctx.board, {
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
      reason: "Ehrenamt",
    },
  });
  const adult = {
    joinedAt: new Date(Date.UTC(2010, 0, 1)),
    birthDate: new Date(Date.UTC(1980, 4, 5)),
    status: "ACTIVE" as const,
  };
  await prisma.member.update({ where: { id: anna.member.id }, data: adult });
  const bert = await prisma.member.create({
    data: { clubId: club.id, firstName: "Bert", lastName: "Andere", ...adult },
  });
  const analysis = await analyzeFeeRun(ctx.board, {
    period: Q4(),
    dueDate: new Date(Date.UTC(lastYear(), 9, 15)),
  });
  await executeFeeRun(ctx.board, {
    periodStart: iso(Q4().start),
    dueDate: iso(analysis.dueDate),
    inputHash: analysis.inputHash,
  });
  return { club, ctx, bank, anna, bert, board };
}

describe("Mein Beitrag", () => {
  it("nur das eigene Mitglied: Beitrag jetzt, offen und überfällig, Überweisung mit IBAN und Verwendungszweck", async () => {
    const { ctx, anna, bert } = await setup();
    const mine = (await getMyFees(ctx.anna))!;
    expect(mine).toMatchObject({
      memberName: "Anna Muster",
      active: true,
      paymentMethod: "Überweisung",
      mandate: null,
      exempt: null,
      creditCents: 0,
      open: { cents: 3_600, count: 1, overdue: 1 },
    });
    expect(mine.own).toMatchObject({ amountCents: 3_600, paidByOther: false });
    expect(mine.own!.explanation).toContain("Erwachsene");
    expect(mine.charges.map((c) => [c.title, c.status, c.overdue, c.byDebit])).toEqual([
      [`Mitgliedsbeitrag 4. Quartal ${lastYear()}`, "OPEN", true, false],
    ]);
    expect(mine.transfer).toEqual({
      recipient: "TSV Beitragsverein",
      iban: "DE89 3704 0044 0532 0130 00",
      reference: mine.charges[0]!.number,
      amountCents: 3_600,
      giroCode: [
        "BCD",
        "002",
        "1",
        "SCT",
        "",
        "TSV Beitragsverein",
        "DE89370400440532013000",
        "EUR36.00",
        "",
        "",
        mine.charges[0]!.number,
      ].join("\n"),
    });
    // Berts Beitrag taucht nirgends auf.
    const bertCharge = await prisma.charge.findFirstOrThrow({ where: { memberId: bert.id } });
    expect(JSON.stringify(mine)).not.toContain(bertCharge.id);
    expect(JSON.stringify(mine)).not.toContain("Bert");
    expect(anna.member.id).not.toBe(bert.id);
  });

  it("Teilzahlung, Mandat, beitragsfrei; ohne Mitglied nichts", async () => {
    const { ctx, bank, anna, board } = await setup();
    const charge = await prisma.charge.findFirstOrThrow({ where: { memberId: anna.member.id } });
    await recordPayment(ctx.board, {
      payerMemberId: anna.member.id,
      chargeId: charge.id,
      amount: "10,00",
      bookingDate: iso(todayCalendarDate()),
      accountId: bank.id,
      useCredit: false,
    });
    await createMandate(ctx.board, {
      memberId: anna.member.id,
      iban: "DE02120300000000202051",
      accountHolder: "Anna Muster",
      signedOn: `${lastYear()}-02-01`,
    });
    const mine = (await getMyFees(ctx.anna))!;
    expect(mine.open).toEqual({ cents: 2_600, count: 1, overdue: 1 });
    expect(mine.charges[0]).toMatchObject({ openCents: 2_600, amountCents: 3_600 });
    expect(mine.charges[0]!.payments.map((p) => p.amountCents)).toEqual([1_000]);
    expect(mine.mandate).toMatchObject({ ibanMasked: "DE02 •••• 2051", expired: false });
    // GiroCode nur über den noch offenen Betrag.
    expect(mine.transfer?.giroCode?.split("\n")[7]).toBe("EUR26.00");

    const boardFees = (await getMyFees(ctx.board))!;
    expect(boardFees.exempt).toMatch(/Ehrenamt/);
    expect(boardFees.charges).toEqual([]);
    expect(boardFees.transfer).toBeNull();
    expect(board.member.id).toBeTruthy();

    expect(await getMyFees({ ...ctx.anna, memberId: null })).toBeNull();
  });
});
