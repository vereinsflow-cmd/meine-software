import { describe, expect, it } from "vitest";
import {
  bicValid,
  creditorIdValid,
  mandateExpired,
  referenceValid,
  sepaText,
} from "@/modules/sepa/format";

/** Lastschrift (Etappe 11): Gläubiger-ID, Zeichensatz, Mandatsreferenz, Verfall nach 36 Monaten. */

describe("SEPA-Prüfungen", () => {
  it("Gläubiger-ID: Muster der Bundesbank gültig, Tippfehler und falsche Länge nicht", () => {
    expect(creditorIdValid("DE98ZZZ09999999999")).toBe(true);
    expect(creditorIdValid("de98 zzz0 9999 9999 99")).toBe(true);
    expect(creditorIdValid("DE98ZZZ09999999998")).toBe(false);
    expect(creditorIdValid("DE97ZZZ09999999999")).toBe(false);
    expect(creditorIdValid("DE98ZZZ0999999999")).toBe(false);
    expect(creditorIdValid("")).toBe(false);
  });

  it("Text für die Datei: Umlaute ausgeschrieben, Unerlaubtes weg, gekürzt", () => {
    expect(sepaText("TSV Müßighausen & Söhne e.V. 😀", 70)).toBe("TSV Muessighausen + Soehne e.V.");
    expect(sepaText("Zoë Ñuñez", 70)).toBe("Zoe Nunez");
    expect(sepaText("a".repeat(80), 70)).toHaveLength(70);
  });

  it("Mandatsreferenz und BIC", () => {
    expect(referenceValid("M-2026-0012")).toBe(true);
    expect(referenceValid("M 2026")).toBe(false);
    expect(referenceValid("x".repeat(36))).toBe(false);
    expect(bicValid("COBADEFFXXX")).toBe(true);
    expect(bicValid("COBADEFF")).toBe(true);
    expect(bicValid("COBADE")).toBe(false);
  });

  it("Mandat verfällt nach 36 Monaten ohne Einzug", () => {
    const signedOn = new Date(Date.UTC(2023, 0, 15));
    expect(
      mandateExpired({ signedOn, lastCollectedOn: null }, new Date(Date.UTC(2026, 0, 15))),
    ).toBe(false);
    expect(
      mandateExpired({ signedOn, lastCollectedOn: null }, new Date(Date.UTC(2026, 0, 16))),
    ).toBe(true);
    expect(
      mandateExpired(
        { signedOn, lastCollectedOn: new Date(Date.UTC(2025, 5, 1)) },
        new Date(Date.UTC(2026, 0, 16)),
      ),
    ).toBe(false);
  });
});
