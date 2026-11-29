import type { FinanceAccountKind, Sphere } from "@/generated/prisma/enums";
import { todayCalendarDate } from "@/lib/dates";
import type { TenantContext } from "@/server/tenancy/context-core";
import { assertFinance } from "./access";
import { countsAsIncome } from "./ledger";
import { ACCOUNT_KIND_LABEL, SPHERE_LABEL } from "./ledger-format";

/**
 * Kassenbericht eines Geschäftsjahres (Etappe 17, docs/adr/0019-berichte-export.md) – für Vorstand, Kassenprüfer und
 * Mitgliederversammlung: Kontenentwicklung (Anfangsbestand, Einnahmen, Ausgaben, Umbuchungen, Endbestand), Einnahmen und
 * Ausgaben je Kategorie, je steuerlichem Bereich (mit der Freigrenze des wirtschaftlichen Geschäftsbetriebs), je Abteilung
 * und Veranstaltung, dazu nachrichtlich Sach- und Aufwandsspenden sowie offene Beiträge und Rechnungen.
 *
 * Gerechnet wird wie in der Übersicht (`yearSummary`): Ein Storno zählt dorthin, wohin das Original gehörte; Zeilen im
 * neutralen Bereich (Umbuchungen) sind weder Einnahme noch Ausgabe, Anfangsbestände stehen beim Anfangsbestand.
 * `buildCashReport` ist rein und einzeln getestet (`tests/unit/cash-report.test.ts`).
 */

/** Besteuerungsgrenze des wirtschaftlichen Geschäftsbetriebs (§ 64 Abs. 3 AO, Einnahmen einschließlich Umsatzsteuer). */
export function commercialLimitCents(year: number): number {
  return year >= 2026 ? 5_000_000 : 4_500_000;
}

export const REPORT_SPHERES = [
  "NON_PROFIT",
  "ASSET_MANAGEMENT",
  "PURPOSE_OPERATION",
  "COMMERCIAL",
] as const satisfies readonly Sphere[];

export interface ReportLine {
  accountId: string;
  amountCents: number;
  sphere: Sphere;
  categoryId: string;
  departmentId: string | null;
  eventId: string | null;
  entry: { kind: string };
  category: { direction: string; systemKey: string | null; name: string };
}

export interface CashReportInput {
  year: number;
  today: Date;
  ledgerStartDate: Date;
  club: { name: string; city: string | null };
  accounts: { id: string; name: string; kind: FinanceAccountKind; sortOrder: number }[];
  /** Summe aller Buchungen je Konto vor dem 01.01. des Jahres. */
  before: { accountId: string; cents: number }[];
  /** Alle Buchungszeilen des Jahres. */
  lines: ReportLine[];
  departments: { id: string; name: string }[];
  events: { id: string; title: string; startsAt: Date }[];
  /** Abgeschlossen bis einschließlich (Monatsabschluss), sonst leer. */
  closedThrough: Date | null;
  memo: {
    inKind: { cents: number; count: number };
    waiver: { cents: number; count: number };
    openCharges: { cents: number; count: number };
    openInvoices: { cents: number; count: number; withoutAmount: number };
  };
}

export interface CashReportRow {
  id: string;
  name: string;
  incomeCents: number;
  expenseCents: number;
  resultCents: number;
}

export interface CashReport {
  year: number;
  /** Zeitraum: 01.01. bzw. Beginn des Kassenbuchs bis 31.12. bzw. heute. */
  from: Date;
  to: Date;
  /** Jahr läuft noch. */
  running: boolean;
  club: { name: string; city: string | null };
  /** Endgültig, sobald alle Monate des Jahres abgeschlossen sind. */
  final: boolean;
  closedThrough: Date | null;
  accounts: {
    id: string;
    name: string;
    kindLabel: string;
    openingCents: number;
    incomeCents: number;
    expenseCents: number;
    transferCents: number;
    closingCents: number;
  }[];
  totals: {
    openingCents: number;
    incomeCents: number;
    expenseCents: number;
    transferCents: number;
    closingCents: number;
  };
  income: { id: string; name: string; cents: number }[];
  expense: { id: string; name: string; cents: number }[];
  incomeCents: number;
  expenseCents: number;
  /** Überschuss (positiv) bzw. Fehlbetrag (negativ). */
  resultCents: number;
  spheres: (CashReportRow & { sphere: (typeof REPORT_SPHERES)[number] })[];
  commercial: { incomeCents: number; limitCents: number; exceeded: boolean };
  departments: CashReportRow[];
  events: (CashReportRow & { startsAt: Date })[];
  memo: CashReportInput["memo"];
}

const row = (id: string, name: string): CashReportRow => ({
  id,
  name,
  incomeCents: 0,
  expenseCents: 0,
  resultCents: 0,
});

export function buildCashReport(input: CashReportInput): CashReport {
  const { year, today } = input;
  const yearStart = new Date(Date.UTC(year, 0, 1));
  const yearEnd = new Date(Date.UTC(year, 11, 31));
  const from =
    input.ledgerStartDate.getTime() > yearStart.getTime() ? input.ledgerStartDate : yearStart;
  const running = today.getTime() < yearEnd.getTime();
  const to = running ? today : yearEnd;

  const accounts = new Map(
    [...input.accounts]
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "de"))
      .map((a) => [
        a.id,
        {
          id: a.id,
          name: a.name,
          kindLabel: ACCOUNT_KIND_LABEL[a.kind],
          openingCents: 0,
          incomeCents: 0,
          expenseCents: 0,
          transferCents: 0,
          closingCents: 0,
        },
      ]),
  );
  for (const b of input.before) {
    const account = accounts.get(b.accountId);
    if (account) account.openingCents += b.cents;
  }

  const income = new Map<string, { id: string; name: string; cents: number }>();
  const expense = new Map<string, { id: string; name: string; cents: number }>();
  const spheres = new Map(
    REPORT_SPHERES.map((s) => [s, { ...row(s, SPHERE_LABEL[s]), sphere: s }]),
  );
  const departmentNames = new Map(input.departments.map((d) => [d.id, d.name]));
  const eventInfo = new Map(input.events.map((e) => [e.id, e]));
  const departments = new Map<string, CashReportRow>();
  const events = new Map<string, CashReportRow & { startsAt: Date }>();
  let incomeCents = 0;
  let expenseCents = 0;

  for (const line of input.lines) {
    const account = accounts.get(line.accountId);
    if (!account) continue;
    if (line.category.systemKey === "OPENING") {
      account.openingCents += line.amountCents;
      continue;
    }
    if (line.sphere === "NEUTRAL") {
      account.transferCents += line.amountCents;
      continue;
    }
    const isIncome = countsAsIncome(line);
    // Einnahmen positiv, Ausgaben positiv (ein Storno mindert die jeweilige Seite).
    const value = isIncome ? line.amountCents : -line.amountCents;
    const add = (target: { incomeCents: number; expenseCents: number }) => {
      if (isIncome) target.incomeCents += value;
      else target.expenseCents += value;
    };
    add(account);
    if (isIncome) incomeCents += value;
    else expenseCents += value;
    const byCategory = isIncome ? income : expense;
    const category = byCategory.get(line.categoryId) ?? {
      id: line.categoryId,
      name: line.category.name,
      cents: 0,
    };
    category.cents += value;
    byCategory.set(line.categoryId, category);
    const sphere = spheres.get(line.sphere as (typeof REPORT_SPHERES)[number]);
    if (sphere) add(sphere);
    if (line.departmentId) {
      const department =
        departments.get(line.departmentId) ??
        row(line.departmentId, departmentNames.get(line.departmentId) ?? "Abteilung");
      add(department);
      departments.set(line.departmentId, department);
    }
    if (line.eventId) {
      const info = eventInfo.get(line.eventId);
      const event = events.get(line.eventId) ?? {
        ...row(line.eventId, info?.title ?? "Veranstaltung"),
        startsAt: info?.startsAt ?? yearStart,
      };
      add(event);
      events.set(line.eventId, event);
    }
  }

  const finish = <T extends CashReportRow>(r: T): T => ({
    ...r,
    resultCents: r.incomeCents - r.expenseCents,
  });
  const accountRows = [...accounts.values()]
    .map((a) => ({
      ...a,
      closingCents: a.openingCents + a.incomeCents - a.expenseCents + a.transferCents,
    }))
    // Konten ohne Bestand und ohne Bewegung (z. B. archiviert vor diesem Jahr) lassen wir weg.
    .filter(
      (a) =>
        a.openingCents !== 0 ||
        a.incomeCents !== 0 ||
        a.expenseCents !== 0 ||
        a.transferCents !== 0,
    );
  const sum = (
    key: "openingCents" | "incomeCents" | "expenseCents" | "transferCents" | "closingCents",
  ) => accountRows.reduce((total, a) => total + a[key], 0);
  const commercialIncome = spheres.get("COMMERCIAL")!.incomeCents;
  const limitCents = commercialLimitCents(year);
  const byAmount = (a: { cents: number; name: string }, b: { cents: number; name: string }) =>
    b.cents - a.cents || a.name.localeCompare(b.name, "de");

  return {
    year,
    from,
    to,
    running,
    club: input.club,
    final:
      !running &&
      input.closedThrough !== null &&
      input.closedThrough.getTime() >= yearEnd.getTime(),
    closedThrough: input.closedThrough,
    accounts: accountRows,
    totals: {
      openingCents: sum("openingCents"),
      incomeCents: sum("incomeCents"),
      expenseCents: sum("expenseCents"),
      transferCents: sum("transferCents"),
      closingCents: sum("closingCents"),
    },
    income: [...income.values()].filter((c) => c.cents !== 0).sort(byAmount),
    expense: [...expense.values()].filter((c) => c.cents !== 0).sort(byAmount),
    incomeCents,
    expenseCents,
    resultCents: incomeCents - expenseCents,
    spheres: [...spheres.values()].map(finish),
    commercial: {
      incomeCents: commercialIncome,
      limitCents,
      exceeded: commercialIncome > limitCents,
    },
    departments: [...departments.values()]
      .map(finish)
      .sort((a, b) => a.name.localeCompare(b.name, "de")),
    events: [...events.values()]
      .map(finish)
      .sort(
        (a, b) => a.startsAt.getTime() - b.startsAt.getTime() || a.name.localeCompare(b.name, "de"),
      ),
    memo: input.memo,
  };
}

/** Alles für den Kassenbericht eines Jahres – `null`, solange das Kassenbuch nicht eingerichtet ist. */
export async function getCashReport(ctx: TenantContext, year: number): Promise<CashReport | null> {
  assertFinance(ctx, "finance:read");
  const settings = await ctx.db.financeSettings.findUnique({
    where: { clubId: ctx.clubId },
    select: { ledgerStartDate: true },
  });
  if (!settings) return null;
  const today = todayCalendarDate();
  const yearStart = new Date(Date.UTC(year, 0, 1));
  const yearEnd = new Date(Date.UTC(year, 11, 31));
  const [club, accounts, before, lines, closes, donations, charges, invoices, invoicesWithout] =
    await Promise.all([
      ctx.db.club.findFirstOrThrow({ select: { name: true, city: true } }),
      ctx.db.financeAccount.findMany({
        select: { id: true, name: true, kind: true, sortOrder: true },
      }),
      ctx.db.ledgerLine.groupBy({
        by: ["accountId"],
        where: { bookingDate: { lt: yearStart } },
        _sum: { amountCents: true },
      }),
      ctx.db.ledgerLine.findMany({
        where: { bookingDate: { gte: yearStart, lte: yearEnd } },
        select: {
          accountId: true,
          amountCents: true,
          sphere: true,
          categoryId: true,
          departmentId: true,
          eventId: true,
          entry: { select: { kind: true } },
          category: { select: { direction: true, systemKey: true, name: true } },
        },
      }),
      ctx.db.financePeriodClose.findFirst({
        orderBy: { closedThrough: "desc" },
        select: { closedThrough: true },
      }),
      ctx.db.donation.groupBy({
        by: ["kind"],
        where: {
          kind: { in: ["IN_KIND", "EXPENSE_WAIVER"] },
          voidedAt: null,
          receivedOn: { gte: yearStart, lte: yearEnd },
        },
        _sum: { amountCents: true },
        _count: { _all: true },
      }),
      ctx.db.charge.aggregate({
        where: { status: "OPEN" },
        _sum: { amountCents: true, paidCents: true, writtenOffCents: true },
        _count: { _all: true },
      }),
      ctx.db.invoice.aggregate({
        where: { status: "OPEN" },
        _sum: { amountCents: true },
        _count: { _all: true },
      }),
      ctx.db.invoice.count({ where: { status: "OPEN", amountCents: null } }),
    ]);
  const departmentIds = [...new Set(lines.map((l) => l.departmentId).filter(Boolean))] as string[];
  const eventIds = [...new Set(lines.map((l) => l.eventId).filter(Boolean))] as string[];
  const [departments, events] = await Promise.all([
    departmentIds.length > 0
      ? ctx.db.department.findMany({
          where: { id: { in: departmentIds } },
          select: { id: true, name: true },
        })
      : Promise.resolve([]),
    eventIds.length > 0
      ? ctx.db.event.findMany({
          where: { id: { in: eventIds } },
          select: { id: true, title: true, startsAt: true },
        })
      : Promise.resolve([]),
  ]);
  const donationOf = (kind: string) => {
    const group = donations.find((d) => d.kind === kind);
    return { cents: group?._sum.amountCents ?? 0, count: group?._count._all ?? 0 };
  };
  return buildCashReport({
    year,
    today,
    ledgerStartDate: settings.ledgerStartDate,
    club,
    accounts,
    before: before.map((b) => ({ accountId: b.accountId, cents: b._sum.amountCents ?? 0 })),
    lines,
    departments,
    events,
    closedThrough: closes?.closedThrough ?? null,
    memo: {
      inKind: donationOf("IN_KIND"),
      waiver: donationOf("EXPENSE_WAIVER"),
      openCharges: {
        cents:
          (charges._sum.amountCents ?? 0) -
          (charges._sum.paidCents ?? 0) -
          (charges._sum.writtenOffCents ?? 0),
        count: charges._count._all,
      },
      openInvoices: {
        cents: invoices._sum.amountCents ?? 0,
        count: invoices._count._all,
        withoutAmount: invoicesWithout,
      },
    },
  });
}
