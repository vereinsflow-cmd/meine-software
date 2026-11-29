import { describe, expect, it } from "vitest";
import { addBerlinDays, toDateInputValue, todayCalendarDate } from "@/lib/dates";
import { prisma } from "@/server/db/client";
import { toActionError } from "@/server/action";
import { getPotsPage, removeBudget, setBudget } from "@/modules/finance/budgets";
import {
  createEntry,
  listAccounts,
  listCategories,
  reverseEntry,
  setupLedger,
} from "@/modules/finance/ledger";
import { getFinanceOverview } from "@/modules/finance/overview";
import {
  addUserToClub,
  contextFor,
  createClub,
  createDepartment,
  createEvent,
} from "../helpers/factories";

/** Töpfe (Etappe 19) gegen die echte Datenbank. */

const day = (offset = 0) => toDateInputValue(addBerlinDays(new Date(), offset));
const thisYear = () => todayCalendarDate().getUTCFullYear();

async function failure(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    const mapped = toActionError(error);
    return [mapped.message, ...Object.values(mapped.fieldErrors ?? {}).flat()].join(" | ");
  }
  throw new Error("Es wurde ein Fehler erwartet.");
}

async function setup(name = "Topfverein") {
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
    bankOpening: "5.000,00",
    withCash: false,
  });
  const bank = (await listAccounts(ctx.board))[0]!;
  const categories = await listCategories(ctx.board);
  const cat = (n: string) => categories.find((c) => c.name === n)!.id;
  const fussball = await createDepartment(club.id, "Fußball");
  const handball = await createDepartment(club.id, "Handball");
  const fest = await createEvent(club.id, {
    title: "Sommerfest",
    startsAt: new Date(Date.UTC(thisYear(), 6, 4, 12)),
    endsAt: new Date(Date.UTC(thisYear(), 6, 4, 20)),
  });
  const spend = (amount: string, target: string, category = "Sportmaterial") =>
    createEntry(ctx.board, {
      kind: "EXPENSE",
      accountId: bank.id,
      bookingDate: day(),
      description: "Einkauf",
      lines: [{ categoryId: cat(category), amount, target }],
    });
  return { club, ctx, bank, cat, fussball, handball, fest, spend };
}

describe("Töpfe", () => {
  it("Abteilung: festlegen, Verbrauch durch Buchungen und Storno, Einnahmen füllen auf, ändern, entfernen; Übersicht meldet", async () => {
    const { club, ctx, bank, cat, fussball, spend } = await setup();
    const target = `a:${fussball.id}`;
    const year = String(thisYear());
    expect(
      await failure(
        setBudget(ctx.member, { target, year, amount: "1.000,00", includeIncome: false, note: "" }),
      ),
    ).toMatch(/Berechtigung/);
    const { id } = await setBudget(ctx.board, {
      target,
      year,
      amount: "1.000,00",
      includeIncome: false,
      note: "Beschluss vom 12.01.",
    });
    await spend("950,00", target);
    const row = () =>
      getPotsPage(ctx.board, thisYear()).then((p) =>
        p.departments.find((r) => r.target === target)!,
      );
    expect(await row()).toMatchObject({
      budget: { id, amountCents: 100_000, note: "Beschluss vom 12.01." },
      expenseCents: 95_000,
      status: { remainingCents: 5_000, usedPercent: 95, state: "WARN" },
    });
    let overview = await getFinanceOverview(ctx.board);
    expect(overview.departments.find((d) => d.departmentId === fussball.id)).toMatchObject({
      budgetCents: 100_000,
      pot: { state: "WARN" },
    });
    expect(overview.due.find((d) => d.key === `pot-${target}`)).toMatchObject({
      title: "Topf Fußball fast leer",
      href: "/finanzen/toepfe",
    });

    const extra = await spend("100,00", target);
    expect((await row()).status).toMatchObject({ remainingCents: -5_000, state: "OVER" });
    overview = await getFinanceOverview(ctx.board);
    expect(overview.due.find((d) => d.key === `pot-${target}`)?.title).toBe(
      "Topf Fußball überschritten",
    );
    await reverseEntry(ctx.board, { id: extra.id, reason: "falsch gebucht" });
    expect((await row()).status.state).toBe("WARN");

    await createEntry(ctx.board, {
      kind: "INCOME",
      accountId: bank.id,
      bookingDate: day(),
      description: "Zuschuss Kreissportbund",
      lines: [{ categoryId: cat("Zuschüsse"), amount: "200,00", target }],
    });
    await setBudget(ctx.board, { target, year, amount: "1.000,00", includeIncome: true, note: "" });
    expect(await row()).toMatchObject({
      incomeCents: 20_000,
      budget: { id, includeIncome: true, note: null },
      status: { availableCents: 120_000, usedPercent: 79, state: "OK" },
    });
    await setBudget(ctx.board, { target, year, amount: "2.000,00", includeIncome: true, note: "" });
    const audits = await prisma.auditLog.findMany({
      where: { clubId: club.id, entityId: id },
      orderBy: { createdAt: "asc" },
      select: { action: true, summary: true },
    });
    const last = audits.at(-1)!;
    expect([last.action, last.summary?.replace(/\u00a0/g, " ")]).toEqual([
      "finance.budget_set",
      `Topf Fußball ${year}: 2.000,00 € (vorher 1.000,00 €), Einnahmen füllen auf`,
    ]);

    await removeBudget(ctx.board, { id });
    expect((await row()).budget).toBeNull();
    expect((await row()).status.state).toBe("NONE");
    expect(await prisma.financeBudget.count({ where: { clubId: club.id } })).toBe(0);
  });

  it("Veranstaltung: alle Buchungen mit ihr; Auswahl nur ohne Topf; aktive Abteilungen ohne Topf stehen da; Prüfregeln; Mandanten", async () => {
    const { club, ctx, fest, handball, fussball, spend } = await setup();
    const before = await getPotsPage(ctx.board, thisYear());
    expect(before.eventOptions.map((o) => o.value)).toEqual([`v:${fest.id}`]);
    expect(before.departments.map((d) => [d.name, d.status.state])).toEqual([
      ["Fußball", "NONE"],
      ["Handball", "NONE"],
    ]);
    await setBudget(ctx.board, {
      target: `v:${fest.id}`,
      year: String(thisYear()),
      amount: "500,00",
      includeIncome: false,
      note: "",
    });
    await spend("300,00", `v:${fest.id}`);
    const page = await getPotsPage(ctx.board, thisYear());
    expect(page.eventOptions).toEqual([]);
    expect(
      page.events.map((e) => [e.name, e.expenseCents, e.status.usedPercent, e.status.state]),
    ).toEqual([["Sommerfest", 30_000, 60, "OK"]]);

    // Genau ein Ziel; je Abteilung und Jahr ein Topf.
    await expect(
      prisma.financeBudget.create({
        data: {
          clubId: club.id,
          departmentId: handball.id,
          eventId: fest.id,
          year: thisYear(),
          amountCents: 100,
          createdById: ctx.board.userId,
        },
      }),
    ).rejects.toThrow(/FinanceBudget_target_chk/);
    await setBudget(ctx.board, {
      target: `a:${handball.id}`,
      year: String(thisYear()),
      amount: "100,00",
      includeIncome: false,
      note: "",
    });
    await expect(
      prisma.financeBudget.create({
        data: {
          clubId: club.id,
          departmentId: handball.id,
          year: thisYear(),
          amountCents: 100,
          createdById: ctx.board.userId,
        },
      }),
    ).rejects.toThrow(/Unique constraint|unique/i);
    expect(
      await failure(
        setBudget(ctx.board, {
          target: `a:${fussball.id}`,
          year: String(thisYear()),
          amount: "-1",
          includeIncome: false,
          note: "",
        }),
      ),
    ).toMatch(/Betrag bis 1.000.000/);

    const other = await setup("Anderer Topfverein");
    expect(
      (await getPotsPage(other.ctx.board, thisYear())).events.some(
        (e) => e.target === `v:${fest.id}`,
      ),
    ).toBe(false);
    const budget = await prisma.financeBudget.findFirstOrThrow({ where: { eventId: fest.id } });
    expect(await failure(removeBudget(other.ctx.board, { id: budget.id }))).toMatch(
      /nicht gefunden|gibt es nicht/,
    );
    expect(
      await failure(
        setBudget(other.ctx.board, {
          target: `v:${fest.id}`,
          year: String(thisYear()),
          amount: "1,00",
          includeIncome: false,
          note: "",
        }),
      ),
    ).toMatch(/Veranstaltung/);
  });
});
