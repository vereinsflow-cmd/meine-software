import { describe, expect, it } from "vitest";
import {
  diffValues,
  mandateConsentText,
  readSelfServiceSettings,
  splitAutoApply,
} from "@/lib/change-requests";

describe("Selbstpflege: reine Logik", () => {
  it("Einstellung: Standard aus, nur `true` schaltet ein", () => {
    expect(readSelfServiceSettings(null)).toEqual({ autoApplyContact: false });
    expect(readSelfServiceSettings({ selfService: { autoApplyContact: "ja" } })).toEqual({
      autoApplyContact: false,
    });
    expect(readSelfServiceSettings({ selfService: { autoApplyContact: true } })).toEqual({
      autoApplyContact: true,
    });
  });

  it("vergleicht alt → neu, leer = null, Unverändertes fällt weg", () => {
    expect(
      diffValues(
        { street: "A 1", phone: null, city: "X" },
        { street: "B 2", phone: "  ", city: "X" },
        { street: "Straße" },
      ),
    ).toEqual({ street: { label: "Straße", from: "A 1", to: "B 2" } });
  });

  it("teilt sofort Übernehmbares ab, wenn der Verein es erlaubt", () => {
    const changes = {
      phone: { label: "Telefon", from: null, to: "1" },
      city: { label: "Ort", from: "A", to: "B" },
    };
    expect(splitAutoApply(changes, { autoApplyContact: false }).now).toEqual({});
    const split = splitAutoApply(changes, { autoApplyContact: true });
    expect(Object.keys(split.now)).toEqual(["phone"]);
    expect(Object.keys(split.later)).toEqual(["city"]);
  });

  it("Zustimmungstext nennt Verein und Gläubiger-ID", () => {
    const text = mandateConsentText({ creditorName: "TSV", creditorId: "DE98ZZZ09999999999" });
    expect(text).toContain(
      "Ich ermächtige TSV (Gläubiger-Identifikationsnummer DE98ZZZ09999999999)",
    );
  });
});
