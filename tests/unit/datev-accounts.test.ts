import { describe, expect, it } from "vitest";
import { DEFAULT_CATEGORIES } from "@/modules/finance/default-categories";
import {
  fitDatevAccount,
  pickDatevSuggestions,
  suggestDatevAccount,
} from "@/modules/finance/datev-accounts";
import { datevSettingsSchema } from "@/modules/finance/ledger-schemas";
import { toExtfRows, type DatevLine } from "@/modules/finance/datev-rows";

/**
 * DATEV-Export (ADR-0024) ohne Datenbank: die Kontenvorschläge für den SKR 42 und der Weg von den Buchungszeilen zu den
 * Buchungssätzen (Splitbuchung, Rücklastschrift, Umbuchungspaar, Storno, Anfangsbestand, Kostenstelle).
 */

const fees = {
  type: "category",
  systemKey: "FEES",
  name: "Mitgliedsbeiträge",
  direction: "INCOME",
} as const;

describe("Kontenvorschläge SKR 42", () => {
  it("fünfstellig aus dem Kontenrahmen, bei 6 bis 8 Stellen rechts mit 0 aufgefüllt, vierstellig keiner", () => {
    expect(suggestDatevAccount(5, fees)).toBe("40000");
    expect(suggestDatevAccount(6, fees)).toBe("400000");
    expect(suggestDatevAccount(8, fees)).toBe("40000000");
    expect(suggestDatevAccount(4, fees)).toBeNull();
    expect(fitDatevAccount(null, 5)).toBeNull();
    expect(fitDatevAccount("18000", 9)).toBeNull();
  });

  it("Geldkonten: Kasse und Bank, für sonstige Konten keiner", () => {
    expect(suggestDatevAccount(5, { type: "account", kind: "CASH" })).toBe("16000");
    expect(suggestDatevAccount(5, { type: "account", kind: "BANK" })).toBe("18000");
    expect(suggestDatevAccount(5, { type: "account", kind: "OTHER" })).toBeNull();
  });

  it("„Vorschläge einsetzen“: von zwei Konten derselben Art bekommt nur das erste den Vorschlag – der Stand bleibt speicherbar", () => {
    const bank = { number: "", suggestion: "18000" };
    const cash = { number: "", suggestion: "16000" };
    const category = (suggestion: string | null, number = "") => ({ number, suggestion });
    const accounts = [bank, bank, cash, cash, { number: "", suggestion: null }];
    const categories = [category("40000"), category("40000"), category(null), category("18000")];
    const picked = pickDatevSuggestions(accounts, categories, 5);
    expect(picked.accounts).toEqual(["18000", null, "16000", null, null]);
    // Kategorien dürfen sich eine Nummer teilen, bekommen aber keine, die ein Geldkonto trägt.
    expect(picked.categories).toEqual(["40000", "40000", null, null]);
    const rows = (list: (string | null)[]) =>
      list.map((number, index) => ({ id: `id-${index}`, number: number ?? "" }));
    expect(
      datevSettingsSchema.safeParse({
        consultantNumber: "29098",
        clientNumber: "55003",
        chart: "42",
        accountLength: "5",
        includeOpening: false,
        accounts: rows(picked.accounts),
        categories: rows(picked.categories),
      }).success,
    ).toBe(true);

    // Was schon dasteht, bleibt – und sperrt seine Nummer: gespeichertes Bankkonto, getippte Kategorie.
    expect(
      pickDatevSuggestions(
        [
          { number: "18000", suggestion: "18000" },
          bank,
          { number: " 16000 ", suggestion: null },
          cash,
        ],
        [category("40000", "41000")],
        5,
      ),
    ).toEqual({ accounts: [null, null, null, null], categories: [null] });
    expect(pickDatevSuggestions([bank], [category(null, "18000")], 5).accounts).toEqual([null]);
    // Andere Sachkontenlänge: aufgefüllt; vierstellig gibt es nichts.
    expect(pickDatevSuggestions([bank, bank], [category("40000")], 6)).toEqual({
      accounts: ["180000", null],
      categories: ["400000"],
    });
    expect(pickDatevSuggestions([bank], [category("40000")], 4)).toEqual({
      accounts: [null],
      categories: [null],
    });
  });

  it("Programm-Kategorien über die Kennung (auch umbenannt), die übrigen über Name und Richtung", () => {
    expect(suggestDatevAccount(5, { ...fees, name: "Jahresbeitrag" })).toBe("40000");
    expect(
      suggestDatevAccount(5, {
        type: "category",
        systemKey: null,
        name: "Büro und Porto",
        direction: "EXPENSE",
      }),
    ).toBe("68150");
    // Gleicher Name, andere Richtung: kein Treffer.
    expect(
      suggestDatevAccount(5, {
        type: "category",
        systemKey: null,
        name: "Zinsen",
        direction: "EXPENSE",
      }),
    ).toBeNull();
  });

  it("eigene Kategorien, Kassendifferenz, Umbuchung und Anfangsbestand bekommen keinen Vorschlag", () => {
    expect(
      suggestDatevAccount(5, {
        type: "category",
        systemKey: null,
        name: "Trikotsatz Jugend",
        direction: "EXPENSE",
      }),
    ).toBeNull();
    for (const systemKey of ["CASH_DIFFERENCE", "TRANSFER", "OPENING"])
      expect(
        suggestDatevAccount(5, { type: "category", systemKey, name: "x", direction: "BOTH" }),
        systemKey,
      ).toBeNull();
  });

  it("jede Startkategorie außer den dreien hat einen Vorschlag – und keine zwei denselben", () => {
    const suggestions = DEFAULT_CATEGORIES.map((category) => ({
      name: category.name,
      account: suggestDatevAccount(5, {
        type: "category",
        systemKey: category.systemKey ?? null,
        name: category.name,
        direction: category.direction,
      }),
    }));
    expect(suggestions.filter((s) => s.account === null).map((s) => s.name)).toEqual([
      "Umbuchung",
      "Anfangsbestand",
      "Kassendifferenz",
    ]);
    const accounts = suggestions.flatMap((s) => (s.account ? [s.account] : []));
    expect(new Set(accounts).size).toBe(accounts.length);
    for (const account of accounts) expect(account).toMatch(/^\d{5}$/);
    expect(accounts).not.toContain("16000");
    expect(accounts).not.toContain("18000");
  });
});

const day = (month: number, date: number) => new Date(Date.UTC(2026, month - 1, date));

let counter = 0;
/** Eine Buchungszeile mit sinnvollen Vorgaben (Bank 18000, Kategorie 40000, ideeller Bereich). */
function line(
  overrides: Partial<Omit<DatevLine, "entry" | "category">> & {
    entry?: Partial<DatevLine["entry"]>;
    category?: Partial<DatevLine["category"]>;
  } = {},
): DatevLine {
  counter += 1;
  return {
    amountCents: 5000,
    bookingDate: day(3, 15),
    sphere: "NON_PROFIT",
    ...overrides,
    category: { datevAccount: "40000", systemKey: null, ...overrides.category },
    entry: {
      id: `e${counter}`,
      year: 2026,
      number: counter,
      kind: "STANDARD",
      description: "Mitgliedsbeitrag",
      counterpartyName: null,
      transferGroupId: null,
      account: { datevAccount: "18000" },
      reversalOf: null,
      ...overrides.entry,
    },
  };
}

const SKR42 = { chart: "42", includeOpening: false } as const;
const transferCategory = { datevAccount: null, systemKey: "TRANSFER" };

/** Umbuchung 30 € von der Kasse (16000) zur Bank (18000): zwei Hälften mit derselben Kennung. */
function transferPair(group: string, numbers: [number, number]) {
  return [
    line({
      amountCents: -3000,
      sphere: "NEUTRAL",
      category: transferCategory,
      entry: {
        number: numbers[0],
        kind: "TRANSFER",
        description: "Umbuchung Barkasse → Girokonto",
        transferGroupId: group,
        account: { datevAccount: "16000" },
      },
    }),
    line({
      amountCents: 3000,
      sphere: "NEUTRAL",
      category: transferCategory,
      entry: {
        number: numbers[1],
        kind: "TRANSFER",
        description: "Umbuchung Barkasse → Girokonto",
        transferGroupId: group,
        account: { datevAccount: "18000" },
      },
    }),
  ];
}

describe("Buchungszeilen → DATEV-Buchungssätze", () => {
  it("Einnahme im Soll, Ausgabe im Haben des Geldkontos; Gegenüber steht vor dem Text", () => {
    const rows = toExtfRows(
      [
        line({ entry: { number: 42, counterpartyName: "Max Mustermann" } }),
        line({
          amountCents: -2380,
          category: { datevAccount: "68150" },
          entry: { number: 43, description: "Druckerpapier", account: { datevAccount: "16000" } },
        }),
      ],
      SKR42,
    );
    expect(rows).toEqual([
      {
        amountCents: 5000,
        side: "S",
        account: "18000",
        contraAccount: "40000",
        date: day(3, 15),
        doc1: "2026-0042",
        doc2: "",
        text: "Max Mustermann: Mitgliedsbeitrag",
        kost1: "1",
      },
      expect.objectContaining({
        amountCents: 2380,
        side: "H",
        account: "16000",
        contraAccount: "68150",
        doc1: "2026-0043",
        text: "Druckerpapier",
      }),
    ]);
  });

  it("Splitbuchung: je Zeile ein Satz mit demselben Belegfeld 1", () => {
    const entry = { id: "split", number: 7, description: "Einkauf Sportplatz" };
    const rows = toExtfRows(
      [
        line({ amountCents: -10_000, category: { datevAccount: "68500" }, entry }),
        line({ amountCents: -2050, category: { datevAccount: "68150" }, entry }),
      ],
      SKR42,
    );
    expect(rows.map((r) => [r.doc1, r.side, r.amountCents, r.contraAccount])).toEqual([
      ["2026-0007", "H", 10_000, "68500"],
      ["2026-0007", "H", 2050, "68150"],
    ]);
  });

  it("Rücklastschrift mit gemischten Vorzeichen: jede Zeile nach ihrem eigenen Vorzeichen", () => {
    const entry = { id: "ruecklast", number: 9, description: "Rücklastschrift Beitrag" };
    const rows = toExtfRows(
      [
        line({ amountCents: -3600, entry }),
        line({ amountCents: -450, category: { datevAccount: "68550" }, entry }),
        line({ amountCents: 450, category: { datevAccount: "48300" }, entry }),
      ],
      SKR42,
    );
    expect(rows.map((r) => [r.side, r.amountCents, r.contraAccount])).toEqual([
      ["H", 3600, "40000"],
      ["H", 450, "68550"],
      ["S", 450, "48300"],
    ]);
  });

  it("ein Umbuchungspaar wird ein Satz zwischen den beiden Geldkonten – ohne Kostenstelle", () => {
    const rows = toExtfRows(transferPair("g1", [11, 12]), SKR42);
    expect(rows).toEqual([
      {
        amountCents: 3000,
        side: "S",
        account: "18000",
        contraAccount: "16000",
        date: day(3, 15),
        doc1: "2026-0012",
        doc2: "2026-0011",
        text: "Umbuchung Barkasse → Girokonto",
      },
    ]);
  });

  it("ein Paar und sein Storno im selben Jahr sind zwei Sätze", () => {
    const [out, into] = transferPair("g1", [11, 12]) as [DatevLine, DatevLine];
    const reversal = (original: DatevLine, number: number) =>
      line({
        amountCents: -original.amountCents,
        sphere: "NEUTRAL",
        category: transferCategory,
        entry: {
          number,
          kind: "REVERSAL",
          description: `Storno zu Nr. 2026-00${original.entry.number}: vertippt`,
          account: original.entry.account,
          // Das Storno trägt kein eigenes transferGroupId – sein Paar findet sich über das Original.
          reversalOf: {
            year: 2026,
            number: original.entry.number,
            kind: "TRANSFER",
            transferGroupId: "g1",
          },
        },
      });
    const rows = toExtfRows([out, into, reversal(out, 13), reversal(into, 14)], SKR42);
    expect(rows.map((r) => [r.account, r.contraAccount, r.side, r.doc1, r.doc2])).toEqual([
      ["18000", "16000", "S", "2026-0012", "2026-0011"],
      ["16000", "18000", "S", "2026-0013", "2026-0014"],
    ]);
  });

  it("eine einzelne Hälfte oder ein Paar mit ungleichen Beträgen wirft", () => {
    const [out, into] = transferPair("g1", [11, 12]) as [DatevLine, DatevLine];
    expect(() => toExtfRows([out], SKR42)).toThrow(/Umbuchung 2026-0011/);
    expect(() => toExtfRows([out, { ...into, amountCents: 2999 }], SKR42)).toThrow(/Umbuchung/);
  });

  it("Anfangsbestand und sein Storno fehlen ohne Schalter und erscheinen mit – ohne Kostenstelle", () => {
    const openingCategory = { datevAccount: "90000", systemKey: "OPENING" };
    const lines = [
      line({
        amountCents: 100_000,
        sphere: "NEUTRAL",
        category: openingCategory,
        entry: { number: 1, kind: "OPENING", description: "Anfangsbestand Girokonto" },
      }),
      line({
        amountCents: -100_000,
        sphere: "NEUTRAL",
        category: openingCategory,
        entry: {
          number: 2,
          kind: "REVERSAL",
          description: "Storno zu Nr. 2026-0001: Anfangsbestand korrigiert",
          reversalOf: { year: 2026, number: 1, kind: "OPENING", transferGroupId: null },
        },
      }),
      line({ entry: { number: 3 } }),
    ];
    expect(toExtfRows(lines, SKR42).map((r) => r.doc1)).toEqual(["2026-0003"]);
    const withOpening = toExtfRows(lines, { chart: "42", includeOpening: true });
    expect(withOpening.map((r) => [r.doc1, r.doc2, r.side, r.contraAccount, r.kost1])).toEqual([
      ["2026-0001", "", "S", "90000", ""],
      ["2026-0002", "2026-0001", "H", "90000", ""],
      ["2026-0003", "", "S", "40000", "1"],
    ]);
  });

  it("ein gewöhnliches Storno ist eine eigene Gegenbuchung mit dem Original im Belegfeld 2", () => {
    const rows = toExtfRows(
      [
        line({ amountCents: -4000, category: { datevAccount: "68150" }, entry: { number: 20 } }),
        line({
          amountCents: 4000,
          category: { datevAccount: "68150" },
          entry: {
            number: 21,
            kind: "REVERSAL",
            description: "Storno zu Nr. 2026-0020: doppelt",
            reversalOf: { year: 2026, number: 20, kind: "STANDARD", transferGroupId: null },
          },
        }),
      ],
      SKR42,
    );
    expect(rows.map((r) => [r.side, r.doc1, r.doc2])).toEqual([
      ["H", "2026-0020", ""],
      ["S", "2026-0021", "2026-0020"],
    ]);
  });

  it("Kostenstelle 1 je Bereich im SKR 42 (neutral = 9), im SKR 49 immer leer", () => {
    const lines = (
      ["NON_PROFIT", "ASSET_MANAGEMENT", "PURPOSE_OPERATION", "COMMERCIAL", "NEUTRAL"] as const
    ).map((sphere) => line({ sphere }));
    expect(toExtfRows(lines, SKR42).map((r) => r.kost1)).toEqual(["1", "2", "3", "4", "9"]);
    expect(toExtfRows(lines, { chart: "49", includeOpening: false }).map((r) => r.kost1)).toEqual([
      "",
      "",
      "",
      "",
      "",
    ]);
  });

  it("fehlt eine Kontonummer oder ist ein Betrag 0, wirft die Umrechnung", () => {
    expect(() => toExtfRows([line({ category: { datevAccount: null } })], SKR42)).toThrow(
      /Kategorie/,
    );
    expect(() => toExtfRows([line({ entry: { account: { datevAccount: null } } })], SKR42)).toThrow(
      /Geldkonto/,
    );
    expect(() => toExtfRows([line({ amountCents: 0 })], SKR42)).toThrow(/Betrag 0/);
  });
});
