import { describe, expect, it } from "vitest";
import { formatEuroFromCents } from "@/lib/dates";
import { myFeeSummary } from "@/modules/dashboard/my-fee";
import type { MyFees } from "@/modules/fees/my-fees";

/** Stand wie aus `getMyFees`: Beitrag im Quartal, nichts offen. */
function fees(overrides: Partial<MyFees> = {}): MyFees {
  return {
    memberName: "Maria Mitglied",
    active: true,
    period: { label: "4. Quartal 2026" },
    own: {
      amountCents: 3600,
      explanation: "Erwachsene",
      payerName: "Maria Mitglied",
      paidByOther: false,
    },
    families: [],
    exempt: null,
    payer: null,
    paymentMethod: "Überweisung",
    mandate: null,
    open: { cents: 0, count: 0, overdue: 0 },
    creditCents: 0,
    charges: [],
    transfer: null,
    ...overrides,
  };
}

const euro = formatEuroFromCents;

describe("Karte „Mein Beitrag“ auf dem Dashboard", () => {
  it("nichts offen: „Alles bezahlt“ mit dem eigenen Beitrag im Zeitraum", () => {
    expect(myFeeSummary(fees())).toEqual({
      tone: "good",
      headline: "Alles bezahlt",
      detail: `${euro(3600)} für 4. Quartal 2026`,
    });
  });

  it("zahlt jemand anderes, steht der Zahler dabei", () => {
    const own = {
      amountCents: 1800,
      explanation: "Kind",
      payerName: "Anna Muster",
      paidByOther: true,
    };
    expect(myFeeSummary(fees({ own })).detail).toBe(
      `${euro(1800)} für 4. Quartal 2026 – bezahlt von Anna Muster`,
    );
  });

  it("ohne eigenen Beitrag: Familienbeitrag, sonst beitragsfrei, sonst „Keine offenen Beiträge“", () => {
    const family = { name: "Muster", amountCents: 6000, payerName: "Anna Muster", paidByMe: false };
    expect(myFeeSummary(fees({ own: null, families: [family] })).detail).toBe(
      `Familienbeitrag ${euro(6000)} für 4. Quartal 2026`,
    );
    expect(myFeeSummary(fees({ own: null, exempt: "Ehrenmitglied" })).detail).toBe(
      "Beitragsfrei: Ehrenmitglied",
    );
    expect(myFeeSummary(fees({ own: null })).detail).toBe("Keine offenen Beiträge");
  });

  it("offen, aber nicht überfällig: Betrag, Anzahl und Zahlweg", () => {
    expect(myFeeSummary(fees({ open: { cents: 3600, count: 1, overdue: 0 } }))).toEqual({
      tone: "open",
      headline: `${euro(3600)} offen`,
      detail: "1 Beitrag · Zahlweg: Überweisung",
    });
  });

  it("überfällig: rot, mit der Zahl der überfälligen Beiträge", () => {
    expect(myFeeSummary(fees({ open: { cents: 7200, count: 2, overdue: 1 } }))).toEqual({
      tone: "overdue",
      headline: `${euro(7200)} offen`,
      detail: "2 Beiträge, davon 1 überfällig",
    });
  });
});
