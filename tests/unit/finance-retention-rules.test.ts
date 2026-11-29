import { describe, expect, it } from "vitest";
import {
  EMPTY_PURGE_COUNTS,
  hasPurged,
  parsePurgeCounts,
  purgeSummary,
  retentionHoldSchema,
  retentionYears,
} from "@/modules/finance/retention-rules";

/** Aufbewahrung der Finanzen (Etappe 22): Zusammenfassung, gespeicherte Anzahlen, Fristen je Jahr, Grund zum Anhalten. */

describe("Zusammenfassung einer Bereinigung", () => {
  it("nennt nur, was es gab – Einzahl und Mehrzahl, feste Reihenfolge", () => {
    expect(
      purgeSummary({
        ...EMPTY_PURGE_COUNTS,
        ledger: true,
        entries: 120,
        attachments: 1,
        closes: 12,
        donors: 1,
        bankTransactions: 2,
        documents: 1,
      }),
    ).toBe(
      "120 Buchungen, 1 Beleg, 12 Monatsabschlüsse, 1 Spender, 2 Umsätze vom Kontoauszug, 1 Datei",
    );
    expect(purgeSummary({ ...EMPTY_PURGE_COUNTS, cashCounts: 1, donationReceipts: 2 })).toBe(
      "1 Kassensturz, 2 Zuwendungsbestätigungen",
    );
    expect(purgeSummary(EMPTY_PURGE_COUNTS)).toBe("");
  });

  it("zählt als bereinigt, wenn das Kassenbuch dran war oder irgendetwas gezählt wurde", () => {
    expect(hasPurged(EMPTY_PURGE_COUNTS)).toBe(false);
    expect(hasPurged({ ...EMPTY_PURGE_COUNTS, ledger: true })).toBe(true);
    expect(hasPurged({ ...EMPTY_PURGE_COUNTS, mandates: 1 })).toBe(true);
  });

  it("liest gespeicherte Anzahlen robust: Unbekanntes fällt weg, Fehlendes ist 0", () => {
    expect(parsePurgeCounts({ ledger: true, entries: 3, extra: 9, donations: "7" })).toEqual({
      ...EMPTY_PURGE_COUNTS,
      ledger: true,
      entries: 3,
    });
    expect(parsePurgeCounts(null)).toEqual(EMPTY_PURGE_COUNTS);
    expect(parsePurgeCounts({ ledger: "ja" }).ledger).toBe(false);
  });
});

describe("Fristen je Jahr des Kassenbuchs", () => {
  const base = {
    firstYear: 2026,
    currentYear: 2026,
    lastActivity: new Map<number, number>(),
    purgedAt: new Map<number, Date>(),
    held: false,
  };

  it("10 Jahre ab Ende des Jahres; der Dezember-Abschluss vom Januar verlängert um ein Jahr", () => {
    expect(retentionYears({ ...base, lastActivity: new Map([[2026, 2026]]) })).toEqual([
      {
        year: 2026,
        retainUntil: new Date(Date.UTC(2036, 11, 31)),
        status: "running",
        purgedAt: null,
      },
    ]);
    const [row] = retentionYears({ ...base, lastActivity: new Map([[2026, 2027]]) });
    expect(row!.retainUntil).toEqual(new Date(Date.UTC(2037, 11, 31)));
  });

  it("neuestes Jahr zuerst; fällig, angehalten oder bereinigt", () => {
    const rows = retentionYears({
      ...base,
      firstYear: 2026,
      currentYear: 2039,
      lastActivity: new Map([
        [2026, 2027],
        [2027, 2028],
        [2028, 2029],
      ]),
      purgedAt: new Map([[2026, new Date("2039-01-02T02:00:00Z")]]),
    });
    expect(rows.map((r) => r.year)).toEqual([
      2039, 2038, 2037, 2036, 2035, 2034, 2033, 2032, 2031, 2030, 2029, 2028, 2027, 2026,
    ]);
    const status = (year: number) => rows.find((r) => r.year === year)!.status;
    // 2027: bis 31.12.2038 → 2039 fällig; 2028: bis 31.12.2039 → läuft noch.
    expect([status(2026), status(2027), status(2028), status(2039)]).toEqual([
      "purged",
      "due",
      "running",
      "running",
    ]);
    const held = retentionYears({ ...base, currentYear: 2039, held: true });
    expect(held.find((r) => r.year === 2026)!.status).toBe("held");
  });
});

describe("Grund zum Anhalten", () => {
  it("wird gekürzt und muss 3 bis 300 Zeichen haben", () => {
    expect(retentionHoldSchema.parse({ reason: "  Betriebsprüfung  " })).toEqual({
      reason: "Betriebsprüfung",
    });
    expect(retentionHoldSchema.safeParse({ reason: " x " }).success).toBe(false);
    expect(retentionHoldSchema.safeParse({ reason: "x".repeat(301) }).success).toBe(false);
  });
});
