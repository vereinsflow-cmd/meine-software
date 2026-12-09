import { describe, expect, it } from "vitest";
import { LABEL_FORMATS, addressLines, planLabels, type LabelRecipient } from "@/lib/address-labels";

/** Adressetiketten: Anschrift nach DIN 5008 und Verteilung auf die Bögen. */

const person = (overrides: Partial<LabelRecipient> = {}): LabelRecipient => ({
  id: "m1",
  name: "Anna Muster",
  street: "Hauptstraße 1",
  postalCode: "12345",
  city: "Musterstadt",
  country: "DE",
  ...overrides,
});

describe("Anschrift", () => {
  it("Name, Straße, PLZ Ort – ohne Land in Deutschland", () => {
    expect(addressLines(person())).toEqual(["Anna Muster", "Hauptstraße 1", "12345 Musterstadt"]);
    expect(addressLines(person({ country: null }))).toHaveLength(3);
    expect(addressLines(person({ country: "Deutschland" }))).toHaveLength(3);
  });

  it("Land in Großbuchstaben als letzte Zeile, wenn nicht Deutschland", () => {
    expect(addressLines(person({ postalCode: "1010", city: "Wien", country: "AT" }))).toEqual([
      "Anna Muster",
      "Hauptstraße 1",
      "1010 Wien",
      "ÖSTERREICH",
    ]);
    expect(addressLines(person({ country: "Norwegen" }))?.at(-1)).toBe("NORWEGEN");
  });

  it("unvollständig → null; Leerraum wird bereinigt", () => {
    expect(addressLines(person({ street: " " }))).toBeNull();
    expect(addressLines(person({ postalCode: null }))).toBeNull();
    expect(addressLines(person({ city: "" }))).toBeNull();
    expect(addressLines(person({ name: "  Anna   Muster " }))?.[0]).toBe("Anna Muster");
  });
});

describe("Bögen", () => {
  it("Formate: 3 × 8 und 2 × 7 passen auf A4", () => {
    for (const format of Object.values(LABEL_FORMATS)) {
      const width =
        2 * format.marginLeft +
        format.columns * format.width +
        (format.columns - 1) * format.columnGap;
      const height = format.marginTop + format.rows * format.height;
      expect(width).toBeLessThanOrEqual(210.01);
      expect(height).toBeLessThanOrEqual(297);
    }
    expect(LABEL_FORMATS["3x8"]).toMatchObject({ columns: 3, rows: 8, width: 70, height: 37 });
    expect(LABEL_FORMATS["2x7"]).toMatchObject({ columns: 2, rows: 7, width: 99.1, height: 38.1 });
  });

  it("verteilt auf Bögen und listet Empfänger ohne Anschrift getrennt", () => {
    const recipients = [
      ...Array.from({ length: 30 }, (_, i) => person({ id: `m${i}` })),
      person({ id: "ohne", street: null }),
    ];
    const plan = planLabels(recipients, LABEL_FORMATS["3x8"]);
    expect(plan.pages.map((page) => page.length)).toEqual([24, 6]);
    expect(plan.missing.map((m) => m.id)).toEqual(["ohne"]);
  });

  it("angebrochener Bogen: freie Etiketten am Anfang, höchstens ein Bogen minus eins", () => {
    const plan = planLabels([person()], LABEL_FORMATS["2x7"], 5);
    expect(plan.pages[0]).toHaveLength(6);
    expect(plan.pages[0]!.slice(0, 5).every((slot) => slot.lines.length === 0)).toBe(true);
    expect(planLabels([person()], LABEL_FORMATS["2x7"], 99).pages[0]).toHaveLength(14);
    expect(planLabels([], LABEL_FORMATS["2x7"], 5).pages).toEqual([]);
  });
});
