import { describe, expect, it } from "vitest";
import { csvAmount } from "@/modules/finance/export";
import {
  buildCashReport,
  commercialLimitCents,
  type CashReportInput,
  type ReportLine,
} from "@/modules/finance/report";

/** Kassenbericht (Etappe 17): reine Rechnung aus Buchungszeilen. */

const d = (y: number, m: number, day: number) => new Date(Date.UTC(y, m - 1, day));

const cat = {
  fees: { direction: "INCOME", systemKey: "FEES", name: "Mitgliedsbeiträge" },
  sales: { direction: "INCOME", systemKey: null, name: "Verkauf Speisen und Getränke" },
  material: { direction: "EXPENSE", systemKey: null, name: "Sportmaterial" },
  opening: { direction: "BOTH", systemKey: "OPENING", name: "Anfangsbestand" },
  transfer: { direction: "BOTH", systemKey: "TRANSFER", name: "Umbuchung" },
};

const line = (
  accountId: string,
  amountCents: number,
  category: keyof typeof cat,
  over: Partial<ReportLine> = {},
): ReportLine => ({
  accountId,
  amountCents,
  sphere:
    category === "opening" || category === "transfer"
      ? "NEUTRAL"
      : category === "sales"
        ? "COMMERCIAL"
        : "NON_PROFIT",
  categoryId: category,
  departmentId: null,
  eventId: null,
  entry: {
    kind: category === "opening" ? "OPENING" : category === "transfer" ? "TRANSFER" : "STANDARD",
  },
  category: cat[category],
  ...over,
});

const base: CashReportInput = {
  year: 2026,
  today: d(2026, 11, 29),
  ledgerStartDate: d(2025, 1, 1),
  club: { name: "TSV Musterstadt", city: "Musterstadt" },
  accounts: [
    { id: "cash", name: "Barkasse", kind: "CASH", sortOrder: 1 },
    { id: "bank", name: "Girokonto", kind: "BANK", sortOrder: 0 },
    { id: "old", name: "Altes Sparbuch", kind: "OTHER", sortOrder: 2 },
  ],
  before: [
    { accountId: "bank", cents: 100_000 },
    { accountId: "cash", cents: 5_000 },
  ],
  lines: [
    line("bank", 36_000, "fees", { departmentId: "fb" }),
    // Rücklastschrift: negative Zeile einer Einnahme-Kategorie mindert die Einnahmen.
    line("bank", -3_600, "fees", { departmentId: "fb" }),
    line("cash", 60_000, "sales", { eventId: "fest" }),
    line("bank", -12_000, "material", { departmentId: "fb" }),
    // Storno eines Einkaufs: senkt die Ausgaben, ist keine Einnahme.
    line("bank", 2_000, "material", { entry: { kind: "REVERSAL" } }),
    line("cash", -3_000, "transfer"),
    line("bank", 3_000, "transfer"),
  ],
  departments: [{ id: "fb", name: "Fußball" }],
  events: [{ id: "fest", title: "Sommerfest", startsAt: d(2026, 7, 4) }],
  closedThrough: d(2026, 10, 31),
  memo: {
    inKind: { cents: 8_990, count: 1 },
    waiver: { cents: 24_000, count: 2 },
    openCharges: { cents: 7_200, count: 2 },
    openInvoices: { cents: 15_000, count: 3, withoutAmount: 1 },
  },
};

describe("Kassenbericht", () => {
  it("Konten: Anfang + Einnahmen − Ausgaben + Umbuchungen = Ende; Konten ohne Bewegung fehlen", () => {
    const report = buildCashReport(base);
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
      ["Girokonto", 100_000, 32_400, 10_000, 3_000, 125_400],
      ["Barkasse", 5_000, 60_000, 0, -3_000, 62_000],
    ]);
    expect(report.totals).toEqual({
      openingCents: 105_000,
      incomeCents: 92_400,
      expenseCents: 10_000,
      transferCents: 0,
      closingCents: 187_400,
    });
    expect([report.incomeCents, report.expenseCents, report.resultCents]).toEqual([
      92_400, 10_000, 82_400,
    ]);
  });

  it("Kategorien absteigend, Bereiche immer alle vier, Abteilungen und Veranstaltungen", () => {
    const report = buildCashReport(base);
    expect(report.income.map((c) => [c.name, c.cents])).toEqual([
      ["Verkauf Speisen und Getränke", 60_000],
      ["Mitgliedsbeiträge", 32_400],
    ]);
    expect(report.expense.map((c) => [c.name, c.cents])).toEqual([["Sportmaterial", 10_000]]);
    expect(
      report.spheres.map((s) => [s.name, s.incomeCents, s.expenseCents, s.resultCents]),
    ).toEqual([
      ["ideeller Bereich", 32_400, 10_000, 22_400],
      ["Vermögensverwaltung", 0, 0, 0],
      ["Zweckbetrieb", 0, 0, 0],
      ["wirtschaftlicher Geschäftsbetrieb", 60_000, 0, 60_000],
    ]);
    expect(report.departments.map((r) => [r.name, r.incomeCents, r.expenseCents])).toEqual([
      ["Fußball", 32_400, 12_000],
    ]);
    expect(report.events.map((r) => [r.name, r.resultCents])).toEqual([["Sommerfest", 60_000]]);
    expect(report.memo.openInvoices.withoutAmount).toBe(1);
  });

  it("Zeitraum, vorläufig/endgültig, Anfangsbestand im Jahr des Beginns", () => {
    const running = buildCashReport(base);
    expect(running).toMatchObject({
      from: d(2026, 1, 1),
      to: d(2026, 11, 29),
      running: true,
      final: false,
    });
    const closed = buildCashReport({
      ...base,
      year: 2025,
      today: d(2026, 2, 1),
      closedThrough: d(2025, 12, 31),
      lines: [],
      before: [],
    });
    expect(closed).toMatchObject({
      to: d(2025, 12, 31),
      running: false,
      final: true,
      accounts: [],
    });
    // Kassenbuch beginnt im Jahr: Anfangsbestand ist die Eröffnungsbuchung.
    const firstYear = buildCashReport({
      ...base,
      ledgerStartDate: d(2026, 4, 1),
      before: [],
      lines: [line("bank", 50_000, "opening")],
    });
    expect(firstYear.from).toEqual(d(2026, 4, 1));
    expect(firstYear.accounts[0]).toMatchObject({ openingCents: 50_000, closingCents: 50_000 });
  });

  it("Freigrenze des wirtschaftlichen Geschäftsbetriebs: 45.000 € bis 2025, 50.000 € ab 2026", () => {
    expect(commercialLimitCents(2025)).toBe(4_500_000);
    expect(commercialLimitCents(2026)).toBe(5_000_000);
    const big = (year: number) =>
      buildCashReport({
        ...base,
        year,
        today: d(year, 12, 31),
        lines: [line("cash", 4_800_000, "sales")],
      }).commercial;
    expect(big(2025)).toEqual({ incomeCents: 4_800_000, limitCents: 4_500_000, exceeded: true });
    expect(big(2026)).toEqual({ incomeCents: 4_800_000, limitCents: 5_000_000, exceeded: false });
  });
});

describe("Beträge im CSV-Export", () => {
  it("Komma, ohne Tausenderpunkt, ohne Vorzeichen", () => {
    expect(csvAmount(123_456)).toBe("1234,56");
    expect(csvAmount(5)).toBe("0,05");
    expect(csvAmount(100)).toBe("1,00");
  });
});
