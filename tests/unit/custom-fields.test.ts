import { describe, expect, it } from "vitest";
import { cleanOptions, formatCustomValue, normalizeCustomValue } from "@/lib/custom-fields";

describe("Eigene Felder: Werte nach Typ prüfen", () => {
  const select = { type: "SELECT" as const, options: ["S", "M", "L"] };
  it("leer ist kein Wert", () => {
    expect(normalizeCustomValue({ type: "TEXT", options: [] }, "  ")).toEqual({
      ok: true,
      value: null,
    });
  });
  it("Zahl mit Komma oder Punkt, sonst Fehler", () => {
    const number = { type: "NUMBER" as const, options: [] };
    expect(normalizeCustomValue(number, "12,50")).toEqual({ ok: true, value: "12.5" });
    expect(normalizeCustomValue(number, "-3")).toEqual({ ok: true, value: "-3" });
    expect(normalizeCustomValue(number, "zwölf").ok).toBe(false);
  });
  it("Datum deutsch oder ISO, ungültige Tage abgewiesen", () => {
    const date = { type: "DATE" as const, options: [] };
    expect(normalizeCustomValue(date, "1.3.2020")).toEqual({ ok: true, value: "2020-03-01" });
    expect(normalizeCustomValue(date, "2020-02-30").ok).toBe(false);
  });
  it("Ja/Nein in mehreren Schreibweisen", () => {
    const bool = { type: "BOOLEAN" as const, options: [] };
    expect(normalizeCustomValue(bool, "Ja")).toEqual({ ok: true, value: "true" });
    expect(normalizeCustomValue(bool, "x")).toEqual({ ok: true, value: "true" });
    expect(normalizeCustomValue(bool, "nein")).toEqual({ ok: true, value: "false" });
    expect(normalizeCustomValue(bool, "vielleicht").ok).toBe(false);
  });
  it("Auswahl nur aus der Liste, Schreibweise der Option gewinnt", () => {
    expect(normalizeCustomValue(select, "m")).toEqual({ ok: true, value: "M" });
    expect(normalizeCustomValue(select, "XL").ok).toBe(false);
  });
  it("Text höchstens 200 Zeichen", () => {
    expect(normalizeCustomValue({ type: "TEXT", options: [] }, "a".repeat(201)).ok).toBe(false);
  });
  it("Anzeige und Optionen bereinigen", () => {
    expect(formatCustomValue("BOOLEAN", "true")).toBe("Ja");
    expect(formatCustomValue("DATE", "2020-03-01")).toBe("01.03.2020");
    expect(formatCustomValue("NUMBER", "12.5")).toBe("12,5");
    expect(formatCustomValue("TEXT", null)).toBe("");
    expect(cleanOptions([" S", "s", "", "M "])).toEqual(["S", "M"]);
  });
});
