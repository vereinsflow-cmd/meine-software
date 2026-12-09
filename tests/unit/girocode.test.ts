import { describe, expect, it } from "vitest";
import { buildGiroCode, giroCodeAmount, giroCodeReference } from "@/lib/girocode";
import { qrMatrix } from "@/lib/qr-code";

/** GiroCode (EPC069-12, Version 002): Aufbau, Längen, Sonderzeichen, Betrag. */

const base = {
  name: "TSV Musterstadt e. V.",
  iban: "DE89 3704 0044 0532 0130 00",
  reference: "B-2026-0001, B-2026-0007",
};

describe("GiroCode", () => {
  it("baut die elf Zeilen nach Norm: BCD, 002, UTF-8, SCT, BIC leer, Name, IBAN ohne Leerzeichen, Betrag, Zweck", () => {
    const text = buildGiroCode({ ...base, amountCents: 4_600 });
    expect(text?.split("\n")).toEqual([
      "BCD",
      "002",
      "1",
      "SCT",
      "",
      "TSV Musterstadt e. V.",
      "DE89370400440532013000",
      "EUR46.00",
      "",
      "",
      "B-2026-0001, B-2026-0007",
    ]);
  });

  it("Betrag: Cent mit zwei Stellen, ohne Tausenderpunkt", () => {
    expect(giroCodeAmount(1)).toBe("EUR0.01");
    expect(giroCodeAmount(1_234)).toBe("EUR12.34");
    expect(giroCodeAmount(123_456_789)).toBe("EUR1234567.89");
  });

  it("ohne Betrag (oder 0, negativ, zu groß) bleibt die Betragszeile leer", () => {
    for (const amountCents of [null, undefined, 0, -100, 100_000_000_000, 12.5]) {
      expect(buildGiroCode({ ...base, amountCents })?.split("\n")[7]).toBe("");
    }
  });

  it("kürzt Name auf 70 und Verwendungszweck auf 140 Zeichen (Zeichen, nicht Bytes)", () => {
    const lines = buildGiroCode({
      ...base,
      name: "Ä".repeat(90),
      reference: "ü".repeat(200),
    })!.split("\n");
    expect(Array.from(lines[5]!)).toHaveLength(70);
    expect(Array.from(lines[10]!)).toHaveLength(140);
  });

  it("zu langer Verwendungszweck wird an einer Trennstelle gekürzt – keine halbe Beitragsnummer", () => {
    const numbers = Array.from(
      { length: 20 },
      (_, i) => `B-2026-${String(i + 1).padStart(4, "0")}`,
    );
    const reference = giroCodeReference(numbers.join(", "));
    expect(Array.from(reference).length).toBeLessThanOrEqual(140);
    const kept = reference.split(", ");
    expect(kept).toEqual(numbers.slice(0, kept.length));
    expect(giroCodeReference("B-1, B-2")).toBe("B-1, B-2");
  });

  it("Zeilenumbrüche und Steuerzeichen in Name oder Zweck zerstören den Aufbau nicht", () => {
    const text = buildGiroCode({
      ...base,
      name: "Verein\nmit\r\nUmbruch",
      reference: "Zweck\tmit  Tab",
    })!;
    const lines = text.split("\n");
    expect(lines).toHaveLength(11);
    expect(lines[5]).toBe("Verein mit Umbruch");
    expect(lines[10]).toBe("Zweck mit Tab");
  });

  it("Umlaute und Sonderzeichen bleiben erhalten (UTF-8), BIC wird übernommen", () => {
    const lines = buildGiroCode({
      ...base,
      name: "Sportfreunde Größingen & Co.",
      bic: "cobadeffxxx",
    })!.split("\n");
    expect(lines[4]).toBe("COBADEFFXXX");
    expect(lines[5]).toBe("Sportfreunde Größingen & Co.");
  });

  it("keine gültige IBAN oder kein Name → kein Code", () => {
    expect(buildGiroCode({ ...base, iban: "" })).toBeNull();
    expect(buildGiroCode({ ...base, iban: "keine IBAN" })).toBeNull();
    expect(buildGiroCode({ ...base, name: "  \n " })).toBeNull();
  });

  it("passt auch mit vollen Längen in einen QR-Code", () => {
    const text = buildGiroCode({
      ...base,
      name: "Ö".repeat(70),
      reference: "ß".repeat(140),
      amountCents: 99_999_999_999,
    })!;
    expect(qrMatrix(text).size).toBeGreaterThan(20);
  });
});
