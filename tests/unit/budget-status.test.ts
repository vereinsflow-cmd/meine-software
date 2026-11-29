import { describe, expect, it } from "vitest";
import { budgetSchema, potStatus } from "@/modules/finance/budget-status";

/** Töpfe (Etappe 19): Verbrauch, Rest und Stand eines Topfs. */

const pot = (
  budgetCents: number | null,
  expenseCents: number,
  incomeCents = 0,
  includeIncome = false,
) => potStatus({ budgetCents, includeIncome, expenseCents, incomeCents });

describe("Topf", () => {
  it("ohne Topf: nichts zu rechnen", () => {
    expect(pot(null, 5_000)).toEqual({
      availableCents: null,
      remainingCents: null,
      usedPercent: null,
      state: "NONE",
    });
  });

  it("im Plan, fast leer ab 90 %, überschritten", () => {
    expect(pot(200_000, 50_000)).toEqual({
      availableCents: 200_000,
      remainingCents: 150_000,
      usedPercent: 25,
      state: "OK",
    });
    expect(pot(200_000, 179_900)).toMatchObject({ usedPercent: 89, state: "OK" }); // 89,95 % – noch nicht 90
    expect(pot(200_000, 180_000)).toMatchObject({ usedPercent: 90, state: "WARN" });
    expect(pot(200_000, 200_000)).toMatchObject({
      remainingCents: 0,
      usedPercent: 100,
      state: "WARN",
    });
    expect(pot(200_000, 210_000)).toMatchObject({
      remainingCents: -10_000,
      usedPercent: 105,
      state: "OVER",
    });
  });

  it("Einnahmen füllen auf – nur wenn gewählt, nie negativ", () => {
    expect(pot(100_000, 140_000, 50_000, true)).toMatchObject({
      availableCents: 150_000,
      remainingCents: 10_000,
      usedPercent: 93,
      state: "WARN",
    });
    expect(pot(100_000, 140_000, 50_000, false).state).toBe("OVER");
    expect(pot(100_000, 0, -20_000, true).availableCents).toBe(100_000);
  });

  it("Topf 0 €: jede Ausgabe ist zu viel; Erstattung über die Ausgaben hinaus zählt nicht als Guthaben", () => {
    expect(pot(0, 0)).toMatchObject({ usedPercent: 0, state: "OK" });
    expect(pot(0, 1_000)).toMatchObject({
      usedPercent: 100,
      remainingCents: -1_000,
      state: "OVER",
    });
    expect(pot(10_000, -2_000)).toMatchObject({
      remainingCents: 10_000,
      usedPercent: 0,
      state: "OK",
    });
  });
});

describe("Eingabe „Topf festlegen“", () => {
  const base = {
    target: "a:abc-123",
    year: "2026",
    amount: "1.500,00",
    includeIncome: false,
    note: "",
  };
  it("Ziel, Jahr und Betrag bis 1.000.000 €", () => {
    expect(budgetSchema.safeParse(base).success).toBe(true);
    expect(budgetSchema.safeParse({ ...base, target: "x:abc" }).success).toBe(false);
    expect(budgetSchema.safeParse({ ...base, target: "" }).success).toBe(false);
    expect(budgetSchema.safeParse({ ...base, amount: "-5" }).success).toBe(false);
    expect(budgetSchema.safeParse({ ...base, amount: "1.000.000,01" }).success).toBe(false);
    expect(budgetSchema.safeParse({ ...base, year: "26" }).success).toBe(false);
    expect(budgetSchema.safeParse({ ...base, note: "x".repeat(301) }).success).toBe(false);
  });
});
