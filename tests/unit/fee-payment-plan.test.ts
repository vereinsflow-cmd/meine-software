import { describe, expect, it } from "vitest";
import {
  chargeGroups,
  paymentDescription,
  paymentParts,
  planPayment,
} from "@/modules/fees/payment-plan";

/** Verteilung einer Zahlung auf Beiträge und Kategorien (Etappe 8) – reine Rechnung, in Cent. */

describe("planPayment", () => {
  const charges = [
    { id: "q4", openCents: 3_600 },
    { id: "q3", openCents: 3_600 },
  ];

  it("genau, teilweise, darüber hinaus: der Reihe nach, der Rest wird Guthaben", () => {
    expect(planPayment({ charges, credits: [], useCredit: false, amountCents: 3_600 })).toEqual({
      fromCredit: [],
      fromPayment: [{ chargeId: "q4", cents: 3_600 }],
      restCents: 0,
      creditUsedCents: 0,
    });
    expect(
      planPayment({ charges, credits: [], useCredit: false, amountCents: 2_000 }).fromPayment,
    ).toEqual([{ chargeId: "q4", cents: 2_000 }]);
    expect(planPayment({ charges, credits: [], useCredit: false, amountCents: 8_000 })).toEqual({
      fromCredit: [],
      fromPayment: [
        { chargeId: "q4", cents: 3_600 },
        { chargeId: "q3", cents: 3_600 },
      ],
      restCents: 800,
      creditUsedCents: 0,
    });
  });

  it("Guthaben zuerst (älteste Zahlung zuerst), dann das neue Geld; ohne Wunsch kein Guthaben", () => {
    const credits = [
      { paymentId: "alt", freeCents: 1_000 },
      { paymentId: "neu", freeCents: 3_000 },
    ];
    const plan = planPayment({ charges, credits, useCredit: true, amountCents: 3_600 });
    expect(plan.fromCredit).toEqual([
      { paymentId: "alt", chargeId: "q4", cents: 1_000 },
      { paymentId: "neu", chargeId: "q4", cents: 2_600 },
      { paymentId: "neu", chargeId: "q3", cents: 400 },
    ]);
    expect(plan.fromPayment).toEqual([{ chargeId: "q3", cents: 3_200 }]);
    expect(plan.restCents).toBe(400);
    expect(plan.creditUsedCents).toBe(4_000);
    expect(
      planPayment({ charges, credits, useCredit: false, amountCents: 100 }).fromCredit,
    ).toEqual([]);
  });

  it("nur Guthaben verrechnen (0 € neu) und ohne offene Beiträge alles als Guthaben", () => {
    const plan = planPayment({
      charges,
      credits: [{ paymentId: "p", freeCents: 500 }],
      useCredit: true,
      amountCents: 0,
    });
    expect(plan).toEqual({
      fromCredit: [{ paymentId: "p", chargeId: "q4", cents: 500 }],
      fromPayment: [],
      restCents: 0,
      creditUsedCents: 500,
    });
    expect(planPayment({ charges: [], credits: [], useCredit: true, amountCents: 1_234 })).toEqual({
      fromCredit: [],
      fromPayment: [],
      restCents: 1_234,
      creditUsedCents: 0,
    });
  });
});

describe("Kategorien einer Zahlung", () => {
  const base = { categoryId: "beitraege", departmentId: null, amountCents: 3_600 };
  const football = { categoryId: "beitraege", departmentId: "fussball", amountCents: 1_500 };

  it("Zeilen je Kategorie und Abteilung; eine Ermäßigung in eigener Kategorie mindert die größte Gruppe", () => {
    expect(
      chargeGroups([
        base,
        { ...base, amountCents: -600 },
        football,
        { ...football, amountCents: 0 },
      ]),
    ).toEqual([
      { categoryId: "beitraege", departmentId: null, cents: 3_000 },
      { categoryId: "beitraege", departmentId: "fussball", cents: 1_500 },
    ]);
    expect(
      chargeGroups([
        base,
        football,
        { categoryId: "rabatt", departmentId: null, amountCents: -2_000 },
      ]),
    ).toEqual([
      { categoryId: "beitraege", departmentId: null, cents: 1_600 },
      { categoryId: "beitraege", departmentId: "fussball", cents: 1_500 },
    ]);
  });

  it("Teilzahlungen füllen der Reihe nach und ergeben am Ende genau die Zeilen", () => {
    expect(paymentParts([base, football], 0, 4_000)).toEqual([
      { categoryId: "beitraege", departmentId: null, cents: 3_600 },
      { categoryId: "beitraege", departmentId: "fussball", cents: 400 },
    ]);
    expect(paymentParts([base, football], 4_000, 1_100)).toEqual([
      { categoryId: "beitraege", departmentId: "fussball", cents: 1_100 },
    ]);
  });

  it("beliebige Stückelung: jede Zahlung ergibt ihren Betrag, nie negativ, zusammen genau die Gruppen", () => {
    const lines = [
      base,
      football,
      { categoryId: "aufnahme", departmentId: null, amountCents: 2_500 },
      { categoryId: "beitraege", departmentId: null, amountCents: -700 },
    ];
    const total = lines.reduce((sum, l) => sum + l.amountCents, 0);
    let seed = 7;
    const random = () => {
      seed = (seed * 48_271) % 2_147_483_647;
      return seed / 2_147_483_647;
    };
    for (let round = 0; round < 200; round++) {
      let paid = 0;
      const sums = new Map<string, number>();
      while (paid < total) {
        const cents = Math.min(total - paid, 1 + Math.floor(random() * 3_000));
        const parts = paymentParts(lines, paid, cents);
        expect(parts.reduce((sum, p) => sum + p.cents, 0)).toBe(cents);
        for (const part of parts) {
          expect(part.cents).toBeGreaterThan(0);
          const key = `${part.categoryId}|${part.departmentId}`;
          sums.set(key, (sums.get(key) ?? 0) + part.cents);
        }
        paid += cents;
      }
      expect(Object.fromEntries(sums)).toEqual(
        Object.fromEntries(
          chargeGroups(lines).map((g) => [`${g.categoryId}|${g.departmentId}`, g.cents]),
        ),
      );
    }
  });
});

describe("Text der Buchung", () => {
  it("ein Beitrag, mehrere, sehr viele; mit und ohne Guthaben", () => {
    const one = { number: "B-2026-0412", title: "Mitgliedsbeitrag 4. Quartal 2026" };
    expect(paymentDescription([one], 0)).toBe(
      "Beitrag B-2026-0412 (Mitgliedsbeitrag 4. Quartal 2026)",
    );
    expect(paymentDescription([one], 800)).toBe(
      "Beitrag B-2026-0412 (Mitgliedsbeitrag 4. Quartal 2026) und Guthaben",
    );
    expect(paymentDescription([one, { ...one, number: "B-2026-0413" }], 0)).toBe(
      "Beiträge B-2026-0412, B-2026-0413",
    );
    const many = Array.from({ length: 30 }, (_, i) => ({
      ...one,
      number: `B-2026-${String(i + 1).padStart(4, "0")}`,
    }));
    const text = paymentDescription(many, 100);
    expect(text).toBe("30 Beiträge B-2026-0001 bis B-2026-0030 und Guthaben");
    expect(paymentDescription([], 500)).toBe("Vorauszahlung auf Beiträge (Guthaben)");
    expect(paymentDescription([{ number: "B-2026-0001", title: "x".repeat(250) }], 0)).toBe(
      "Beitrag B-2026-0001",
    );
  });
});
