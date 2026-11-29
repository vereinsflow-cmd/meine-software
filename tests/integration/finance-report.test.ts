import { describe, expect, it } from "vitest";
import { addBerlinDays, toDateInputValue, todayCalendarDate } from "@/lib/dates";
import { prisma } from "@/server/db/client";
import { toActionError } from "@/server/action";
import { exportJournalCsv, JOURNAL_HEADER } from "@/modules/finance/export";
import {
  accountBalances,
  createEntry,
  createTransfer,
  listAccounts,
  listCategories,
  reverseEntry,
  setupLedger,
  yearSummary,
} from "@/modules/finance/ledger";
import { getCashReport } from "@/modules/finance/report";
import { addUserToClub, contextFor, createClub, createDepartment } from "../helpers/factories";

/** Kassenbericht und Export (Etappe 17–18) gegen die echte Datenbank. */

const day = (offset = 0) => toDateInputValue(addBerlinDays(new Date(), offset));
const thisYear = () => todayCalendarDate().getUTCFullYear();

async function failure(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    return toActionError(error).message;
  }
  throw new Error("Es wurde ein Fehler erwartet.");
}

async function setup(name = "Berichtsverein") {
  const club = await createClub(name);
  const board = await addUserToClub(club, "BOARD");
  const member = await addUserToClub(club, "MEMBER");
  const ctx = {
    board: await contextFor(board.user.id, club.id),
    member: await contextFor(member.user.id, club.id),
  };
  await setupLedger(ctx.board, {
    ledgerStartDate: `${thisYear()}-01-01`,
    bankName: "Girokonto",
    bankOpening: "1.000,00",
    withCash: true,
    cashName: "Barkasse",
    cashOpening: "50,00",
  });
  const accounts = await listAccounts(ctx.board);
  const categories = await listCategories(ctx.board);
  const bank = accounts.find((a) => a.kind === "BANK")!;
  const cash = accounts.find((a) => a.kind === "CASH")!;
  const cat = (n: string) => categories.find((c) => c.name === n)!.id;
  const fussball = await createDepartment(club.id, "Fußball");
  return { club, ctx, bank, cash, cat, fussball };
}

describe("Kassenbericht und Buchungsjournal", () => {
  it("Zahlen wie Übersicht und Kontostand; Storno, Umbuchung, Bereiche, Abteilung; Export mit Protokoll", async () => {
    const { club, ctx, bank, cash, cat, fussball } = await setup();
    await createEntry(ctx.board, {
      kind: "INCOME",
      accountId: bank.id,
      bookingDate: day(),
      description: "Zuschuss Stadt",
      lines: [{ categoryId: cat("Zuschüsse"), amount: "500,00", target: `a:${fussball.id}` }],
    });
    await createEntry(ctx.board, {
      kind: "EXPENSE",
      accountId: bank.id,
      bookingDate: day(),
      description: "Einkauf Sportplatz",
      counterparty: "Baumarkt",
      lines: [
        { categoryId: cat("Sportmaterial"), amount: "100,00", target: `a:${fussball.id}` },
        { categoryId: cat("Büro und Porto"), amount: "20,50" },
      ],
    });
    await createEntry(ctx.board, {
      kind: "INCOME",
      accountId: cash.id,
      bookingDate: day(),
      description: "Getränke Sommerfest",
      lines: [{ categoryId: cat("Verkauf Speisen und Getränke"), amount: "300,00" }],
    });
    const wrong = await createEntry(ctx.board, {
      kind: "EXPENSE",
      accountId: bank.id,
      bookingDate: day(),
      description: "Doppelt gebucht",
      lines: [{ categoryId: cat("Büro und Porto"), amount: "40,00" }],
    });
    await reverseEntry(ctx.board, { id: wrong.id, reason: "doppelt" });
    await createTransfer(ctx.board, {
      fromAccountId: cash.id,
      toAccountId: bank.id,
      bookingDate: day(),
      amount: "30,00",
    });

    const report = (await getCashReport(ctx.board, thisYear()))!;
    const balances = await accountBalances(ctx.board);
    expect(
      report.accounts.map((a) => [
        a.name,
        a.openingCents,
        a.incomeCents,
        a.expenseCents,
        a.transferCents,
        a.closingCents,
      ]),
    ).toEqual([
      ["Girokonto", 100_000, 50_000, 12_050, 3_000, balances.get(bank.id)],
      ["Barkasse", 5_000, 30_000, 0, -3_000, balances.get(cash.id)],
    ]);
    const summary = await yearSummary(ctx.board, thisYear());
    expect([report.incomeCents, report.expenseCents]).toEqual([
      summary.incomeCents,
      summary.expenseCents,
    ]);
    expect(report.expense.map((c) => [c.name, c.cents])).toEqual([
      ["Sportmaterial", 10_000],
      ["Büro und Porto", 2_050],
    ]);
    expect(report.spheres.find((s) => s.sphere === "COMMERCIAL")).toMatchObject({
      incomeCents: 30_000,
    });
    expect(report.commercial.exceeded).toBe(false);
    expect(report.departments).toEqual([
      expect.objectContaining({ name: "Fußball", incomeCents: 50_000, expenseCents: 10_000 }),
    ]);
    expect(report.final).toBe(false);

    // Export: je Buchungszeile eine Zeile, Beträge ohne Vorzeichen, Storno-Verweise, Protokoll ohne Inhalte.
    expect(await failure(exportJournalCsv(ctx.member, thisYear()))).toMatch(/Berechtigung/);
    expect(await failure(exportJournalCsv(ctx.board, 1999))).toMatch(/gültiges Jahr/);
    const { csv, filename, count } = await exportJournalCsv(ctx.board, thisYear());
    expect(filename).toBe(`Buchungsjournal-${thisYear()}.csv`);
    const rows = csv.replace(/^﻿/, "").trim().split("\r\n");
    expect(rows[0]).toBe(JOURNAL_HEADER.join(";"));
    // 2 Anfangsbestände, 1 + 2 + 1 + 1 Zeilen, 1 Storno, 2 Hälften der Umbuchung
    expect(count).toBe(10);
    expect(rows).toHaveLength(11);
    expect(csv).toContain(";Zuschuss Stadt;;Zuschüsse;ideeller Bereich;Fußball;;500,00;;0;;");
    expect(csv).toContain(
      ";Einkauf Sportplatz;Baumarkt;Büro und Porto;ideeller Bereich;;;;20,50;0;;",
    );
    expect(csv).toMatch(/;Storno;Girokonto;.*;40,00;;0;Storno von \d{4}-\d{4};/);
    expect(csv).toMatch(/;Doppelt gebucht;.*;;40,00;0;storniert durch \d{4}-\d{4};/);
    expect(csv).toContain(";Umbuchung;Barkasse;");
    expect(csv).not.toMatch(/;'?-\d/);
    const audit = await prisma.auditLog.findFirstOrThrow({
      where: { clubId: club.id, action: "finance.exported" },
    });
    expect(audit.summary).toBe(`Buchungsjournal ${thisYear()} exportiert (10 Zeilen)`);
  });

  it("ohne Kassenbuch kein Bericht; nur der eigene Verein", async () => {
    const club = await createClub("Leerer Verein");
    const board = await addUserToClub(club, "BOARD");
    const ctx = await contextFor(board.user.id, club.id);
    expect(await getCashReport(ctx, thisYear())).toBeNull();
    const { ctx: other } = await setup("Anderer Verein");
    await createEntry(other.board, {
      kind: "INCOME",
      accountId: (await listAccounts(other.board))[0]!.id,
      bookingDate: day(),
      description: "Spende",
      lines: [
        {
          categoryId: (await listCategories(other.board)).find((c) => c.name === "Zuschüsse")!.id,
          amount: "10,00",
        },
      ],
    });
    const mine = await setup("Mein Verein");
    const report = (await getCashReport(mine.ctx.board, thisYear()))!;
    expect(report.incomeCents).toBe(0);
    expect(report.totals.closingCents).toBe(105_000);
  });
});
