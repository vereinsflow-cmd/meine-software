import { describe, expect, it } from "vitest";
import { toDateInputValue, todayCalendarDate } from "@/lib/dates";
import { prisma } from "@/server/db/client";
import { toActionError } from "@/server/action";
import { listAccounts, setupLedger } from "@/modules/finance/ledger";
import { createFeeType } from "@/modules/fees/service";
import {
  analyzeFeeRun,
  executeFeeRun,
  getCharge,
  openChargeTotals,
  revertFeeRun,
} from "@/modules/fees/run";
import { periodFor } from "@/modules/fees/periods";
import {
  dueReminders,
  listChargeReminders,
  reminderLetters,
  sendReminders,
  updateReminderSettings,
  writeOffCharge,
} from "@/modules/fees/reminders";
import { cancelDebitBatch, createDebitBatch, planDebits } from "@/modules/sepa/debits";
import { createMandate, updateSepaSettings } from "@/modules/sepa/service";
import { addUserToClub, contextFor, createClub } from "../helpers/factories";

/** Erinnerungen und Mahnungen (Etappe 14) gegen die echte Datenbank. */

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

async function setup() {
  const club = await createClub("Mahnverein");
  const board = await addUserToClub(club, "BOARD");
  const member = await addUserToClub(club, "MEMBER");
  const ctx = await contextFor(board.user.id, club.id);
  const memberCtx = await contextFor(member.user.id, club.id);
  await setupLedger(ctx, {
    ledgerStartDate: `${lastYear()}-01-01`,
    bankName: "Girokonto",
    bankInstitute: "",
    bankOpening: "0,00",
    withCash: false,
  });
  const bank = (await listAccounts(ctx))[0]!;
  await updateSepaSettings(ctx, {
    creditorId: "DE98ZZZ09999999999",
    creditorName: "TSV Mahnverein",
    accountId: bank.id,
    iban: "DE89370400440532013000",
    prenotificationDays: "14",
  });
  await createFeeType(ctx, {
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
  const person = (firstName: string, email: string | null) =>
    prisma.member.create({
      data: {
        clubId: club.id,
        firstName,
        lastName: "Test",
        email,
        street: "Hauptstraße 1",
        postalCode: "12345",
        city: "Musterstadt",
        joinedAt: new Date(Date.UTC(2010, 0, 1)),
        birthDate: new Date(Date.UTC(1980, 4, 5)),
        status: "ACTIVE",
      },
    });
  const anna = await person("Anna", "anna@example.org");
  const bert = await person("Bert", null);
  // Anna zahlt per Lastschrift (Mandat) – erinnert wird trotzdem, nur nicht während eines laufenden Einzugs.
  await prisma.memberFinance.create({
    data: { clubId: club.id, memberId: anna.id, paymentMethod: "DIRECT_DEBIT" },
  });
  await createMandate(ctx, {
    memberId: anna.id,
    iban: "DE02120300000000202051",
    accountHolder: "Anna Test",
    signedOn: `${lastYear()}-01-10`,
  });
  // Fällig Mitte Oktober letzten Jahres – längst überfällig.
  const analysis = await analyzeFeeRun(ctx, {
    period: Q4,
    dueDate: new Date(Date.UTC(lastYear(), 9, 15)),
  });
  const run = await executeFeeRun(ctx, {
    periodStart: iso(Q4.start),
    dueDate: iso(analysis.dueDate),
    inputHash: analysis.inputHash,
  });
  const charges = await prisma.charge.findMany({ where: { clubId: club.id } });
  return {
    club,
    ctx,
    memberCtx,
    anna,
    bert,
    run,
    chargeOf: (id: string) => charges.find((c) => c.memberId === id)!,
  };
}

describe("Erinnerungen und Mahnungen", () => {
  it("ein Nur-Leser (Kassenprüfer) sieht, wer dran ist und ob per E-Mail oder Brief – aber weder E-Mail-Adresse noch Anschrift", async () => {
    const { club, ctx } = await setup();
    const auditor = await addUserToClub(club, "AUDITOR");
    const auditorCtx = await contextFor(auditor.user.id, club.id);
    const due = (await dueReminders(auditorCtx))!;
    expect(due.payers.map((p) => [p.payerName, p.totalCents, p.hasEmail, p.email])).toEqual([
      ["Anna Test", 3_600, true, null],
      ["Bert Test", 3_600, false, null],
    ]);
    for (const payer of due.payers)
      expect(payer.address).toEqual({ street: null, postalCode: null, city: null });
    expect(JSON.stringify(due)).not.toMatch(/anna@example\.org|Hauptstraße/);
    // Wer verschickt, bekommt beides weiterhin.
    const full = (await dueReminders(ctx))!;
    expect(full.payers.map((p) => [p.hasEmail, p.email, p.address.street])).toEqual([
      [true, "anna@example.org", "Hauptstraße 1"],
      [false, null, "Hauptstraße 1"],
    ]);
    // Briefe und Versand bleiben dem Kassenwart vorbehalten.
    expect(await failure(reminderLetters(auditorCtx, { all: true }))).toMatch(/Berechtigung/);
    expect(await failure(sendReminders(auditorCtx, { channel: "LETTER" }))).toMatch(/Berechtigung/);
  });

  it("dran nach Frist; E-Mail nur mit Adresse; Stufe steigt; Abstand; Mahngebühr ab Stufe 2; Briefe; Geschichte", async () => {
    const { club, ctx, memberCtx, anna, bert, run, chargeOf } = await setup();
    const due = (await dueReminders(ctx))!;
    expect(due.payers.map((p) => [p.payerName, p.level, p.totalCents, Boolean(p.email)])).toEqual([
      ["Anna Test", 1, 3_600, true],
      ["Bert Test", 1, 3_600, false],
    ]);
    expect(await failure(sendReminders(memberCtx, { channel: "EMAIL" }))).toMatch(/Berechtigung/);
    expect(await sendReminders(ctx, { channel: "EMAIL" })).toEqual({
      sent: 1,
      withoutEmail: ["Bert Test"],
    });
    const annaCharge = await prisma.charge.findUniqueOrThrow({
      where: { id: chargeOf(anna.id).id },
    });
    expect(annaCharge.reminderLevel).toBe(1);
    // Anna ist erst nach dem Abstand wieder dran, Bert (Brief) schon.
    expect((await dueReminders(ctx))!.payers.map((p) => p.payerName)).toEqual(["Bert Test"]);
    const letters = (await reminderLetters(ctx, { all: false }))!;
    expect(letters).toHaveLength(1);
    expect(letters[0]!.payer.address).toEqual({
      street: "Hauptstraße 1",
      postalCode: "12345",
      city: "Musterstadt",
    });
    expect(letters[0]!.text).toContain("DE89 3704 0044 0532 0130 00");
    // GiroCode auf dem Brief: Vereinskonto, offener Betrag, Verwendungszweck wie im Text.
    const giro = letters[0]!.giroCode!.split("\n");
    expect(giro.slice(0, 4)).toEqual(["BCD", "002", "1", "SCT"]);
    expect(giro[6]).toBe("DE89370400440532013000");
    expect(giro[7]).toBe(`EUR${(letters[0]!.totalCents / 100).toFixed(2)}`);
    expect(letters[0]!.text).toContain(`(Verwendungszweck: ${giro[10]})`);
    expect(letters[0]!.text).toContain("mit der Banking-App scannen");
    expect(await sendReminders(ctx, { channel: "LETTER", payerMemberIds: [bert.id] })).toEqual({
      sent: 1,
      withoutEmail: [],
    });
    expect(
      await failure(sendReminders(ctx, { channel: "LETTER", payerMemberIds: [bert.id] })),
    ).toMatch(/niemand/);

    // Nach dem Abstand: Mahnung mit Gebühr (eigener Beitrag, wird selbst nicht gemahnt).
    await updateReminderSettings(ctx, { afterDays: "14", intervalDays: "1", dunningFee: "2,50" });
    await prisma.$executeRaw`UPDATE "Charge" SET "lastReminderAt" = now() - interval '3 days' WHERE "clubId" = ${club.id}`;
    const second = (await dueReminders(ctx))!;
    expect(second.payers.map((p) => p.level)).toEqual([2, 2]);
    // Brief vor dem Vermerken: Gebühr schon im Text, ihre Nummer gibt es erst beim Vermerken.
    const letter = (await reminderLetters(ctx, { all: false }))![0]!;
    expect(letter.subject).toBe(`Mahnung: ${second.payers[1]!.charges[0]!.number}`);
    expect(letter.text.replace(/\u00a0/g, " ")).toContain("- Mahngebühr – 2,50 €");
    await sendReminders(ctx, { channel: "EMAIL", payerMemberIds: [anna.id] });
    const fee = await prisma.charge.findFirstOrThrow({
      where: { clubId: club.id, kind: "MANUAL" },
    });
    expect(fee).toMatchObject({ amountCents: 250, memberId: anna.id, reminderLevel: 3 });
    expect(
      (await listChargeReminders(ctx, chargeOf(anna.id).id)).map((r) => [r.level, r.channel]),
    ).toEqual([
      [1, "EMAIL"],
      [2, "EMAIL"],
    ]);
    await expect(prisma.chargeReminder.deleteMany({ where: { clubId: club.id } })).rejects.toThrow(
      /REMINDER_LOCKED/,
    );
    // Erinnert: Lauf lässt sich nicht mehr zurücknehmen.
    expect(await failure(revertFeeRun(ctx, { id: run.id, reason: "Fehler" }))).toMatch(
      /schon erinnert/,
    );
  });

  it("nicht während eines Lastschrift-Einzugs; ausbuchen: offener Rest, endgültig; danach keine Erinnerung", async () => {
    const { ctx, anna, bert, chargeOf } = await setup();
    const charge = chargeOf(anna.id);
    const plan = (await planDebits(ctx))!;
    expect(plan.items.map((i) => i.payerName)).toEqual(["Anna Test"]);
    const batch = await createDebitBatch(ctx, {
      collectionDate: plan.collectionDate,
      inputHash: plan.inputHash,
    });
    expect((await dueReminders(ctx))!.payers.map((p) => p.payerName)).toEqual(["Bert Test"]);
    expect(await failure(writeOffCharge(ctx, { id: charge.id, reason: "Austritt" }))).toMatch(
      /Lastschrift-Einzug/,
    );
    await cancelDebitBatch(ctx, { id: batch.id, reason: "falscher Tag" });
    expect((await dueReminders(ctx))!.payers.map((p) => p.payerName)).toEqual([
      "Anna Test",
      "Bert Test",
    ]);

    // Dashboard „Finanzen“: offene Beiträge im Ganzen (beide überfällig).
    expect(await openChargeTotals(ctx)).toEqual({ cents: 7_200, count: 2, overdue: 2 });
    await writeOffCharge(ctx, { id: charge.id, reason: "Austritt ohne Zahlung" });
    expect(await openChargeTotals(ctx)).toEqual({ cents: 3_600, count: 1, overdue: 1 });
    expect(await getCharge(ctx, charge.id)).toMatchObject({
      status: "WRITTEN_OFF",
      openCents: 0,
      writtenOffCents: 3_600,
      writtenOffReason: "Austritt ohne Zahlung",
    });
    expect(await failure(writeOffCharge(ctx, { id: charge.id, reason: "noch mal" }))).toMatch(
      /nur bei einem offenen/,
    );
    expect((await dueReminders(ctx))!.payers.map((p) => p.payerName)).toEqual(["Bert Test"]);

    // Gelöschte bzw. anonymisierte Zahler sind nicht erreichbar – nicht mehr dran (ausbuchen bleibt).
    await prisma.member.update({ where: { id: bert.id }, data: { deletedAt: new Date() } });
    expect((await dueReminders(ctx))!.payers).toEqual([]);
  });
});
