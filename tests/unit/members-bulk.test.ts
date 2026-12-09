import { describe, expect, it } from "vitest";
import {
  bulkSelectionSchema,
  previewSentence,
  summarizeSkips,
} from "@/modules/members/bulk-schemas";

describe("Sammelbearbeitung: Texte und Eingaben", () => {
  it("fasst Gründe zusammen – häufigste zuerst", () => {
    const skipped = [
      { id: "1", name: "A", reason: "keine E-Mail-Adresse" },
      { id: "2", name: "B", reason: "hat schon ein Konto" },
      { id: "3", name: "C", reason: "keine E-Mail-Adresse" },
    ];
    expect(summarizeSkips(skipped)).toBe("keine E-Mail-Adresse (2), hat schon ein Konto (1)");
    expect(previewSentence({ total: 23, skipped })).toBe(
      "23 Mitglieder, davon 3 übersprungen: keine E-Mail-Adresse (2), hat schon ein Konto (1).",
    );
    expect(previewSentence({ total: 1, skipped: [] })).toBe(
      "1 Mitglied, keines wird übersprungen.",
    );
  });

  it("Obergrenze und leere Auswahl", () => {
    expect(bulkSelectionSchema.safeParse({ mode: "ids", ids: [] }).success).toBe(false);
    expect(
      bulkSelectionSchema.safeParse({ mode: "ids", ids: Array.from({ length: 501 }, String) })
        .success,
    ).toBe(false);
    expect(bulkSelectionSchema.safeParse({ mode: "filter", status: "ACTIVE" }).success).toBe(true);
  });
});
