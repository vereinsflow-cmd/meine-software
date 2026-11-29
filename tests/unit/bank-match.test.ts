import { describe, expect, it } from "vitest";
import {
  chargeNumbersIn,
  nameKey,
  nameTokens,
  returnReasonText,
  suggestAll,
  type MatchContext,
  type TransactionRef,
} from "@/modules/bank/match";

/** Vorschläge für Umsätze vom Kontoauszug (Etappe 10). */

const base: MatchContext = {
  charges: [
    {
      id: "c1",
      number: "B-2026-0001",
      payerMemberId: "anna",
      payerName: "Anna Müller",
      debtorName: "Anna Müller",
      openCents: 3_600,
      dueDate: "2026-07-15",
    },
    {
      id: "c2",
      number: "B-2026-0002",
      payerMemberId: "anna",
      payerName: "Anna Müller",
      debtorName: "Anna Müller",
      openCents: 3_600,
      dueDate: "2026-10-15",
    },
    {
      id: "c3",
      number: "B-2026-0003",
      payerMemberId: "sophie",
      payerName: "Sophie Krüger",
      debtorName: "Familie Krüger",
      openCents: 4_500,
      dueDate: "2026-10-15",
    },
    {
      id: "c4",
      number: "B-2026-0004",
      payerMemberId: "ben",
      payerName: "Ben Koch",
      debtorName: "Lukas Koch",
      openCents: 1_800,
      dueDate: "2026-10-15",
    },
  ],
  people: new Map([
    ["anna", { firstName: "Anna", lastName: "Müller" }],
    ["sophie", { firstName: "Sophie", lastName: "Krüger" }],
    ["ben", { firstName: "Ben", lastName: "Koch" }],
  ]),
  ibanPayers: new Map([["hash-anna", "anna"]]),
  learned: new Map([
    [
      "iban:hash-halle:-",
      { categoryId: "miete", target: "a:fussball", label: "Hallen- und Platzmiete" },
    ],
    [
      "name:gmbh hallenbetrieb:-",
      { categoryId: "miete", target: null, label: "Hallen- und Platzmiete" },
    ],
  ]),
  entries: [
    {
      id: "e1",
      label: "2026-0040",
      accountId: "bank",
      bookingDate: "2026-10-01",
      amountCents: 50_000,
      description: "Bargeld zur Bank",
    },
  ],
  invoices: [{ id: "i1", name: "Rechnung Sporthaus", amountCents: 8_990 }],
  categories: {
    bankFees: { id: "gebuehren", label: "Bankgebühren" },
    donations: { id: "spenden", label: "Spenden" },
    interest: { id: "zinsen", label: "Zinsen" },
  },
};

const tx = (id: string, data: Partial<TransactionRef>): TransactionRef => ({
  id,
  accountId: "bank",
  bookingDate: "2026-10-02",
  amountCents: 100,
  ...data,
});

describe("Vorschläge", () => {
  it("Beitragsnummer im Zweck: sicher, wenn der Betrag genau passt", () => {
    const result = suggestAll(
      [
        tx("t1", { amountCents: 3_600, purpose: "Mitgliedsbeitrag B 2026 0002" }),
        tx("t2", { amountCents: 5_000, purpose: "b-2026-3 Familie" }),
      ],
      base,
    );
    expect(result.get("t1")).toMatchObject({
      kind: "fees",
      sure: true,
      payerMemberId: "anna",
      numbers: ["B-2026-0002"],
    });
    expect(result.get("t2")).toMatchObject({
      kind: "fees",
      sure: false,
      payerMemberId: "sophie",
      coveredCents: 4_500,
    });
  });

  it("bekannte IBAN und Name des Zahlers: älteste offene zuerst, sicher bei genau passendem Betrag", () => {
    const result = suggestAll(
      [
        tx("t1", { amountCents: 7_200, ibanHash: "hash-anna", name: "A. Mueller" }),
        tx("t2", { amountCents: 4_500, name: "KRUEGER, SOPHIE" }),
        tx("t3", { amountCents: 2_000, name: "Ben Koch" }),
      ],
      base,
    );
    expect(result.get("t1")).toMatchObject({
      kind: "fees",
      sure: true,
      numbers: ["B-2026-0001", "B-2026-0002"],
      reason: "bekannte IBAN",
    });
    expect(result.get("t2")).toMatchObject({
      kind: "fees",
      sure: true,
      payerMemberId: "sophie",
      reason: "Name des Zahlers",
    });
    // 20 € auf 18 € offen: Vorschlag, aber nicht sicher (2 € würden Guthaben).
    expect(result.get("t3")).toMatchObject({ kind: "fees", sure: false, coveredCents: 1_800 });
  });

  it("Name des Kindes im Zweck: Vorschlag für den Zahler, nie sicher", () => {
    const result = suggestAll(
      [tx("t1", { amountCents: 1_800, name: "Maria Koch", purpose: "Beitrag Lukas Koch" })],
      base,
    );
    expect(result.get("t1")).toMatchObject({
      kind: "fees",
      sure: false,
      payerMemberId: "ben",
      reason: "Name im Verwendungszweck",
    });
  });

  it("ein offener Beitrag wird nur einem Umsatz vorgeschlagen; der zweite gleiche wird Guthaben-Vorschlag", () => {
    const result = suggestAll(
      [
        tx("t1", { amountCents: 4_500, name: "Sophie Krüger", bookingDate: "2026-10-02" }),
        tx("t2", { amountCents: 4_500, name: "Sophie Krüger", bookingDate: "2026-10-03" }),
      ],
      base,
    );
    expect(result.get("t1")).toMatchObject({ sure: true, chargeIds: ["c3"] });
    expect(result.get("t2")).toMatchObject({ kind: "fees", sure: false, chargeIds: [] });
    expect((result.get("t2") as { reason: string }).reason).toMatch(/wird Guthaben/);
  });

  it("schon im Kassenbuch: Verknüpfung vor allem anderen; sicher nur eindeutig und höchstens drei Tage daneben", () => {
    const result = suggestAll(
      [
        tx("t1", { amountCents: 50_000, bookingDate: "2026-10-03", purpose: "B-2026-0001" }),
        tx("t2", { amountCents: 50_000, bookingDate: "2026-10-03" }),
      ],
      base,
    );
    expect(result.get("t1")).toMatchObject({ kind: "entry", entryId: "e1", sure: true });
    // Die Buchung ist schon vergeben – kein zweites Mal.
    expect(result.get("t2")).toBeUndefined();
    const far = suggestAll([tx("t3", { amountCents: 50_000, bookingDate: "2026-10-06" })], base);
    expect(far.get("t3")).toMatchObject({ kind: "entry", sure: false });
    const otherAccount = suggestAll([tx("t4", { amountCents: 50_000, accountId: "paypal" })], base);
    expect(otherAccount.get("t4")).toBeUndefined();
  });

  it("Ausgang: Rechnung, Gelerntes (IBAN vor Name), Stichworte – nie sicher", () => {
    const result = suggestAll(
      [
        tx("t1", { amountCents: -8_990, name: "Sporthaus" }),
        tx("t2", { amountCents: -120_000, ibanHash: "hash-halle", name: "Irgendwer" }),
        tx("t3", { amountCents: -120_000, name: "Hallenbetrieb GmbH" }),
        tx("t4", { amountCents: -490, bankText: "ENTGELTABSCHLUSS" }),
        tx("t5", { amountCents: 2_000, purpose: "Spende Sommerfest" }),
        tx("t6", { amountCents: 312, bankText: "Zinsen" }),
        tx("t7", { amountCents: -2_000, purpose: "Spende" }),
      ],
      base,
    );
    expect(result.get("t1")).toMatchObject({ kind: "invoice", invoiceId: "i1", sure: false });
    expect(result.get("t2")).toMatchObject({
      kind: "category",
      categoryId: "miete",
      target: "a:fussball",
    });
    expect(result.get("t3")).toMatchObject({ kind: "category", categoryId: "miete", target: null });
    expect(result.get("t4")).toMatchObject({ kind: "category", categoryId: "gebuehren" });
    expect(result.get("t5")).toMatchObject({ kind: "category", categoryId: "spenden" });
    expect(result.get("t6")).toMatchObject({ kind: "category", categoryId: "zinsen" });
    expect(result.get("t7")).toBeUndefined();
  });
});

describe("Hilfen", () => {
  it("Beitragsnummern, Namen, Rückgabegründe", () => {
    expect(chargeNumbersIn("Beitrag B-2026-0412 und b2026 7, B 2025 0001")).toEqual([
      "B-2026-0412",
      "B-2026-0007",
      "B-2025-0001",
    ]);
    expect(chargeNumbersIn("Rechnung 2026-0412")).toEqual([]);
    expect(nameTokens("Müller-Lüdenscheidt, Zoë")).toEqual(["mueller", "luedenscheidt", "zoe"]);
    expect(nameKey("MUELLER, ANNA")).toBe(nameKey("Anna Müller"));
    expect(returnReasonText("MD06")).toBe("Widerspruch des Zahlers (MD06)");
    expect(returnReasonText("XY99")).toBe("Grund XY99");
    expect(returnReasonText(null)).toBeNull();
  });
});
