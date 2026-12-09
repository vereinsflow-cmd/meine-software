import { describe, expect, it } from "vitest";
import {
  STOCK_AGE_GROUPS,
  ageGroupKey,
  countInto,
  defaultCutoff,
  emptyMatrix,
  genderKey,
  isMemberOn,
  matrixTotal,
} from "@/lib/stock-report";

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const cutoff = day("2026-01-01");

describe("Bestandsmeldung: Altersgruppen und Zählung", () => {
  it("Altersgruppen lückenlos wie in der Bestandserhebung", () => {
    expect(STOCK_AGE_GROUPS.map((g) => g.label)).toEqual([
      "bis 6",
      "7–14",
      "15–18",
      "19–26",
      "27–40",
      "41–60",
      "über 60",
    ]);
    for (let i = 1; i < STOCK_AGE_GROUPS.length; i++)
      expect(STOCK_AGE_GROUPS[i]!.min).toBe(STOCK_AGE_GROUPS[i - 1]!.max + 1);
  });
  it("rechnet nach Geburtsjahrgang, nicht nach genauem Alter", () => {
    expect(ageGroupKey(day("2019-12-31"), cutoff)).toBe("7-14"); // genau erst 6
    expect(ageGroupKey(day("2020-01-01"), cutoff)).toBe("0-6");
    expect(ageGroupKey(day("2011-06-01"), cutoff)).toBe("15-18");
    expect(ageGroupKey(day("1966-01-01"), cutoff)).toBe("41-60");
    expect(ageGroupKey(day("1965-12-31"), cutoff)).toBe("61+");
    expect(ageGroupKey(null, cutoff)).toBe("unknown");
    expect(ageGroupKey(day("2027-01-01"), cutoff)).toBe("unknown");
  });
  it("Geschlecht: leer und „ohne Angabe“ in derselben Spalte", () => {
    expect([genderKey("MALE"), genderKey("FEMALE"), genderKey("DIVERSE")]).toEqual(["m", "w", "d"]);
    expect(genderKey("UNSPECIFIED")).toBe("x");
    expect(genderKey(null)).toBe("x");
  });
  it("Mitgliedschaft am Stichtag", () => {
    expect(isMemberOn({ joinedAt: cutoff, leftAt: null }, cutoff)).toBe(true);
    expect(isMemberOn({ joinedAt: day("2026-01-02"), leftAt: null }, cutoff)).toBe(false);
    expect(isMemberOn({ joinedAt: null, leftAt: cutoff }, cutoff)).toBe(true);
    expect(isMemberOn({ joinedAt: null, leftAt: day("2025-12-31") }, cutoff)).toBe(false);
  });
  it("zählt in die Matrix; Standard-Stichtag 1. Januar", () => {
    const matrix = emptyMatrix();
    countInto(matrix, { birthDate: day("2000-05-05"), gender: "FEMALE" }, cutoff);
    countInto(matrix, { birthDate: null, gender: null }, cutoff);
    expect(matrix["19-26"].w).toBe(1);
    expect(matrix.unknown.x).toBe(1);
    expect(matrixTotal(matrix)).toBe(2);
    expect(defaultCutoff(day("2026-12-06"))).toEqual(cutoff);
  });
});
