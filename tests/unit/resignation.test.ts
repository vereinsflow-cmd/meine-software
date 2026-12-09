import { describe, expect, it } from "vitest";
import {
  DEFAULT_RESIGNATION,
  describeResignationRule,
  readResignationSettings,
  resignationEffectiveDate,
} from "@/lib/resignation";

/** Austritt selbst erklären: Austrittsdatum aus Erklärung, Frist und Termin (Berliner Kalendertag). */

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const at = (isoWithZone: string) => new Date(isoWithZone);
const effective = (declared: string, rule: Parameters<typeof resignationEffectiveDate>[1]) =>
  resignationEffectiveDate(at(declared), rule).toISOString().slice(0, 10);

describe("Austrittsdatum", () => {
  it("zum Jahresende ohne Frist: 31.12. desselben Jahres", () => {
    expect(
      effective("2026-03-10T10:00:00+01:00", {
        effective: "YEAR_END",
        noticeAmount: 0,
        noticeUnit: "MONTHS",
      }),
    ).toBe("2026-12-31");
  });

  it("Frist über die Jahresgrenze: 3 Monate zum Jahresende ab 15.10. → Ende des Folgejahres", () => {
    const rule = { effective: "YEAR_END", noticeAmount: 3, noticeUnit: "MONTHS" } as const;
    expect(effective("2026-09-30T12:00:00+02:00", rule)).toBe("2026-12-31");
    expect(effective("2026-10-01T12:00:00+02:00", rule)).toBe("2027-12-31");
    expect(effective("2026-10-15T12:00:00+02:00", rule)).toBe("2027-12-31");
  });

  it("Quartalsende mit 6 Wochen Frist", () => {
    const rule = { effective: "QUARTER_END", noticeAmount: 6, noticeUnit: "WEEKS" } as const;
    expect(effective("2026-02-10T09:00:00+01:00", rule)).toBe("2026-03-31");
    expect(effective("2026-02-20T09:00:00+01:00", rule)).toBe("2026-06-30");
    expect(effective("2026-11-25T09:00:00+01:00", rule)).toBe("2027-03-31");
  });

  it("Monatsende, Schaltjahr: Ende Februar 2028 ist der 29.", () => {
    expect(
      effective("2028-01-31T12:00:00+01:00", {
        effective: "MONTH_END",
        noticeAmount: 1,
        noticeUnit: "MONTHS",
      }),
    ).toBe("2028-02-29");
    expect(
      effective("2027-02-10T12:00:00+01:00", {
        effective: "MONTH_END",
        noticeAmount: 0,
        noticeUnit: "WEEKS",
      }),
    ).toBe("2027-02-28");
  });

  it("sofort: am Tag der Erklärung bzw. nach der Frist; 31. plus 1 Monat → letzter Tag des Folgemonats", () => {
    expect(
      effective("2026-05-12T08:00:00+02:00", {
        effective: "IMMEDIATE",
        noticeAmount: 0,
        noticeUnit: "MONTHS",
      }),
    ).toBe("2026-05-12");
    expect(
      effective("2026-05-12T08:00:00+02:00", {
        effective: "IMMEDIATE",
        noticeAmount: 2,
        noticeUnit: "WEEKS",
      }),
    ).toBe("2026-05-26");
    expect(
      effective("2024-01-31T08:00:00+01:00", {
        effective: "IMMEDIATE",
        noticeAmount: 1,
        noticeUnit: "MONTHS",
      }),
    ).toBe("2024-02-29");
  });

  it("Zeitzone Europe/Berlin: 31.12. 23:30 Uhr Berliner Zeit zählt noch zum alten Jahr", () => {
    // 22:30 UTC = 23:30 Berlin (Winterzeit), aber schon 31.12. UTC; 23:30 UTC = 00:30 Berlin am 1.1.
    const rule = { effective: "YEAR_END", noticeAmount: 0, noticeUnit: "MONTHS" } as const;
    expect(effective("2026-12-31T22:30:00Z", rule)).toBe("2026-12-31");
    expect(effective("2026-12-31T23:30:00Z", rule)).toBe("2027-12-31");
    // Sommerzeit: 30.06. 23:30 Berlin = 21:30 UTC → noch 2. Quartal.
    const quarter = { effective: "QUARTER_END", noticeAmount: 0, noticeUnit: "WEEKS" } as const;
    expect(effective("2026-06-30T21:30:00Z", quarter)).toBe("2026-06-30");
    expect(effective("2026-06-30T22:30:00Z", quarter)).toBe("2026-09-30");
  });

  it("Ergebnis ist ein Kalendertag (UTC-Mitternacht)", () => {
    const result = resignationEffectiveDate(at("2026-03-10T10:00:00+01:00"), DEFAULT_RESIGNATION);
    expect(result).toEqual(day("2026-12-31"));
  });
});

describe("Einstellung", () => {
  it("Standard: aus, Jahresende, keine Frist", () => {
    expect(readResignationSettings({})).toEqual(DEFAULT_RESIGNATION);
    expect(readResignationSettings(null)).toEqual(DEFAULT_RESIGNATION);
  });

  it("liest tolerant und begrenzt Werte", () => {
    expect(
      readResignationSettings({
        resignation: {
          enabled: true,
          effective: "QUARTER_END",
          noticeAmount: 99,
          noticeUnit: "WEEKS",
          note: "  Siehe § 5 der Satzung.  ",
        },
      }),
    ).toEqual({
      enabled: true,
      effective: "QUARTER_END",
      noticeAmount: 24,
      noticeUnit: "WEEKS",
      note: "Siehe § 5 der Satzung.",
    });
    expect(
      readResignationSettings({
        resignation: { enabled: "ja", effective: "MORGEN", noticeAmount: -3, noticeUnit: "TAGE" },
      }),
    ).toEqual(DEFAULT_RESIGNATION);
  });

  it("beschreibt die Regel in einem Satz", () => {
    expect(
      describeResignationRule({ effective: "YEAR_END", noticeAmount: 3, noticeUnit: "MONTHS" }),
    ).toBe("zum Ende des Kalenderjahres mit einer Frist von 3 Monaten");
    expect(
      describeResignationRule({ effective: "MONTH_END", noticeAmount: 1, noticeUnit: "WEEKS" }),
    ).toBe("zum Ende des Monats mit einer Frist von 1 Woche");
    expect(
      describeResignationRule({ effective: "IMMEDIATE", noticeAmount: 0, noticeUnit: "WEEKS" }),
    ).toBe("sofort, ohne Frist");
  });
});
