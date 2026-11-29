import { describe, expect, it } from "vitest";
import { at, childrenOf, parseXml, textAt } from "@/modules/bank/xml";
import { suggestAll, type MatchContext } from "@/modules/bank/match";
import {
  earliestCollection,
  easterSunday,
  isBusinessDay,
  nextBusinessDay,
} from "@/modules/sepa/business-days";
import { buildPain008 } from "@/modules/sepa/pain008";

/** Lastschrift (Etappe 12–13): SEPA-Datei, Bankarbeitstage, Vorschläge für Gutschrift und Rücklastschrift. */

const day = (text: string) => new Date(`${text}T00:00:00Z`);

describe("pain.008.001.08", () => {
  it("je Art ein Sammelauftrag, Summen, Texte im SEPA-Zeichensatz, ohne BIC „NOTPROVIDED“", () => {
    const xml = buildPain008({
      messageId: "VF-L-2026-0001-ab12",
      createdAt: new Date("2026-11-29T10:15:30.123Z"),
      collectionDate: "2026-12-15",
      creditor: {
        name: "TSV Müßighausen & Co",
        iban: "DE89370400440532013000",
        bic: null,
        creditorId: "DE98ZZZ09999999999",
      },
      items: [
        {
          endToEndId: "B-2026-0001",
          amountCents: 3_600,
          sequence: "FRST",
          mandateReference: "M-2026-0001",
          mandateSignedOn: "2026-01-10",
          debtorName: "Zoë Weiß",
          debtorIban: "DE02120300000000202051",
          debtorBic: "BYLADEM1001",
          remittance: "Mitgliedsbeitrag 4. Quartal <2026>",
        },
        {
          endToEndId: "B-2026-0002",
          amountCents: 1_205,
          sequence: "RCUR",
          mandateReference: "M-2026-0002",
          mandateSignedOn: "2025-03-01",
          debtorName: "Ben",
          debtorIban: "DE02500105170137075030",
          debtorBic: null,
          remittance: "Beitrag",
        },
        {
          endToEndId: "B-2026-0003",
          amountCents: 10,
          sequence: "RCUR",
          mandateReference: "M-2026-0003",
          mandateSignedOn: "2025-03-01",
          debtorName: "Carla",
          debtorIban: "DE02500105170137075030",
          debtorBic: null,
          remittance: "Beitrag",
        },
      ],
    });
    const doc = parseXml(xml);
    expect(doc.attrs.xmlns).toBe("urn:iso:std:iso:20022:tech:xsd:pain.008.001.08");
    expect(textAt(doc, "CstmrDrctDbtInitn/GrpHdr/CreDtTm")).toBe("2026-11-29T10:15:30Z");
    expect(textAt(doc, "CstmrDrctDbtInitn/GrpHdr/NbOfTxs")).toBe("3");
    expect(textAt(doc, "CstmrDrctDbtInitn/GrpHdr/CtrlSum")).toBe("48.15");
    expect(textAt(doc, "CstmrDrctDbtInitn/GrpHdr/InitgPty/Nm")).toBe("TSV Muessighausen + Co");
    const [frst, rcur] = childrenOf(at(doc, "CstmrDrctDbtInitn"), "PmtInf");
    expect(textAt(frst, "PmtTpInf/SeqTp")).toBe("FRST");
    expect(textAt(frst, "CtrlSum")).toBe("36.00");
    expect(textAt(frst, "CdtrAgt/FinInstnId/Othr/Id")).toBe("NOTPROVIDED");
    expect(textAt(frst, "DrctDbtTxInf/Dbtr/Nm")).toBe("Zoe Weiss");
    expect(textAt(frst, "DrctDbtTxInf/DbtrAgt/FinInstnId/BICFI")).toBe("BYLADEM1001");
    expect(textAt(frst, "DrctDbtTxInf/RmtInf/Ustrd")).toBe("Mitgliedsbeitrag 4. Quartal 2026");
    expect(textAt(rcur, "PmtTpInf/SeqTp")).toBe("RCUR");
    expect(textAt(rcur, "NbOfTxs")).toBe("2");
    expect(textAt(rcur, "CtrlSum")).toBe("12.15");
    expect(childrenOf(rcur, "DrctDbtTxInf").map((t) => textAt(t, "InstdAmt"))).toEqual([
      "12.05",
      "0.10",
    ]);
  });
});

describe("Bankarbeitstage", () => {
  it("Wochenende und TARGET-Feiertage zählen nicht", () => {
    expect(easterSunday(2026)).toEqual(day("2026-04-05"));
    expect(easterSunday(2027)).toEqual(day("2027-03-28"));
    expect(isBusinessDay(day("2026-04-03"))).toBe(false); // Karfreitag
    expect(isBusinessDay(day("2026-04-06"))).toBe(false); // Ostermontag
    expect(isBusinessDay(day("2026-05-01"))).toBe(false);
    expect(isBusinessDay(day("2026-12-24"))).toBe(true);
    expect(nextBusinessDay(day("2026-12-25"))).toEqual(day("2026-12-28"));
    expect(earliestCollection(day("2026-12-18"), 14)).toEqual(day("2027-01-04"));
  });
});

describe("Vorschläge der Bank-Seite", () => {
  const base: MatchContext = {
    charges: [],
    people: new Map(),
    ibanPayers: new Map(),
    learned: new Map(),
    entries: [],
    invoices: [],
    categories: {},
    debits: [
      {
        batchId: "l1",
        label: "L-2026-0001",
        accountId: "bank",
        collectionDate: "2026-12-15",
        amountCents: 7_200,
        count: 2,
      },
    ],
    returns: [
      {
        itemId: "i1",
        number: "B-2026-0001",
        payerName: "Anna",
        accountId: "bank",
        amountCents: 3_600,
        endToEndId: "B-2026-0001",
        mandateReference: "M-1",
        ibanHash: "h-anna",
      },
    ],
  };
  const tx = (id: string, data: object) => ({
    id,
    accountId: "bank",
    bookingDate: "2026-12-15",
    amountCents: 0,
    ...data,
  });

  it("Gutschrift eines Einzugs (Betrag und Tag) und Rücklastschrift (Kennung mit Grund sicher, nur IBAN nicht)", () => {
    const result = suggestAll(
      [
        tx("g", { amountCents: 7_200 }),
        tx("g2", { amountCents: 7_200, bookingDate: "2027-01-31" }),
        tx("r1", { amountCents: -3_900, endToEndId: "B-2026-0001", returnReason: "MD06" }),
      ],
      base,
    );
    expect(result.get("g")).toMatchObject({ kind: "debit", sure: true, batchId: "l1" });
    expect(result.get("g2")).toBeUndefined();
    expect(result.get("r1")).toMatchObject({
      kind: "return",
      sure: true,
      itemId: "i1",
      feeCents: 300,
    });
    const byIban = suggestAll([tx("r2", { amountCents: -3_600, ibanHash: "h-anna" })], base);
    expect(byIban.get("r2")).toMatchObject({ kind: "return", sure: false });
    const tooMuch = suggestAll(
      [tx("r3", { amountCents: -9_000, endToEndId: "B-2026-0001", returnReason: "MD06" })],
      base,
    );
    expect(tooMuch.get("r3")).toBeUndefined();
  });
});
