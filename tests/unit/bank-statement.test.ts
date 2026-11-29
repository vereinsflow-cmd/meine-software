import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { parseCamt } from "@/modules/bank/camt";
import { parseBankCsv } from "@/modules/bank/csv";
import { decodeText, expandArchives } from "@/modules/bank/files";
import { dedupeKeys, parseStatementFiles } from "@/modules/bank/statement";
import {
  StatementError,
  maskIban,
  normalizeIban,
  parseAmount,
  parseDay,
} from "@/modules/bank/statement-types";
import { XmlError, parseXml, textAt } from "@/modules/bank/xml";

/** Kontoauszug einlesen (Etappe 9): XML-Leser, camt.053, CSV verschiedener Banken, ZIP, Kodierung, Schlüssel. */

const OWN = "DE89370400440532013000";
const ANNA = "DE02120300000000202051";

const camt = (entries: string, extra = "") => `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.08">
  <BkToCstmrStmt>
    <GrpHdr><MsgId>1</MsgId></GrpHdr>
    <Stmt>
      <Id>2026-10</Id>
      <Acct><Id><IBAN>${OWN}</IBAN></Id></Acct>
      <Bal><Tp><CdOrPrtry><Cd>OPBD</Cd></CdOrPrtry></Tp><Amt Ccy="EUR">11200.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Dt><Dt>2026-09-30</Dt></Dt></Bal>
      <Bal><Tp><CdOrPrtry><Cd>CLBD</Cd></CdOrPrtry></Tp><Amt Ccy="EUR">11300.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Dt><Dt>2026-10-31</Dt></Dt></Bal>
      ${entries}
      ${extra}
    </Stmt>
  </BkToCstmrStmt>
</Document>`;

const incoming = `<Ntry>
  <Amt Ccy="EUR">36.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts>
  <BookgDt><Dt>2026-10-02</Dt></BookgDt><ValDt><Dt>2026-10-02</Dt></ValDt>
  <AcctSvcrRef>REF1</AcctSvcrRef>
  <NtryDtls><TxDtls>
    <Refs><EndToEndId>NOTPROVIDED</EndToEndId></Refs>
    <RltdPties><Dbtr><Pty><Nm>Anna M&#252;ller</Nm></Pty></Dbtr><DbtrAcct><Id><IBAN>${ANNA}</IBAN></Id></DbtrAcct></RltdPties>
    <RmtInf><Ustrd>Beitrag B-2026-0412</Ustrd><Ustrd>Anna &amp; Lena</Ustrd></RmtInf>
  </TxDtls></NtryDtls>
  <AddtlNtryInf>GUTSCHR. UEBERWEISUNG</AddtlNtryInf>
</Ntry>`;

const fee = `<Ntry>
  <Amt Ccy="EUR">4.90</Amt><CdtDbtInd>DBIT</CdtDbtInd><Sts>BOOK</Sts>
  <BookgDt><DtTm>2026-10-31T00:00:00+01:00</DtTm></BookgDt>
  <AddtlNtryInf>ENTGELTABSCHLUSS</AddtlNtryInf>
</Ntry>`;

const batch = `<Ntry>
  <Amt Ccy="EUR">80.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts>
  <BookgDt><Dt>2026-10-15</Dt></BookgDt>
  <NtryDtls>
    <TxDtls><Amt Ccy="EUR">36.00</Amt><Refs><MndtId>M-1</MndtId></Refs><RltdPties><Dbtr><Nm>Ben Koch</Nm></Dbtr></RltdPties><RmtInf><Ustrd>B-2026-0001</Ustrd></RmtInf></TxDtls>
    <TxDtls><Amt Ccy="EUR">44.00</Amt><Refs><MndtId>M-2</MndtId></Refs><RltdPties><Dbtr><Nm>Carla Ott</Nm></Dbtr></RltdPties><RmtInf><Ustrd>B-2026-0002</Ustrd></RmtInf></TxDtls>
  </NtryDtls>
</Ntry>`;

const pending = `<Ntry><Amt Ccy="EUR">10.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>PDNG</Cd></Sts><BookgDt><Dt>2026-10-31</Dt></BookgDt></Ntry>`;

const returned = `<Ntry>
  <Amt Ccy="EUR">36.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><RvslInd>true</RvslInd><Sts><Cd>BOOK</Cd></Sts>
  <BookgDt><Dt>2026-10-20</Dt></BookgDt>
  <NtryDtls><TxDtls>
    <RltdPties><Cdtr><Nm>Ben Koch</Nm></Cdtr><CdtrAcct><Id><IBAN>${ANNA}</IBAN></Id></CdtrAcct></RltdPties>
    <RtrInf><Rsn><Cd>MD06</Cd></Rsn></RtrInf>
  </TxDtls></NtryDtls>
</Ntry>`;

describe("XML-Leser", () => {
  it("liest Elemente ohne Präfix, Attribute, Entitäten, CDATA und Kommentare", () => {
    const root = parseXml(
      `<?xml version="1.0"?><!-- Kopf --><a:Doc xmlns:a="x"><a:B c="1 &amp; 2">x &lt; y<![CDATA[ <z> ]]></a:B><C/></a:Doc>`,
    );
    expect(root.name).toBe("Doc");
    expect(root.children.map((c) => c.name)).toEqual(["B", "C"]);
    expect(root.children[0]!.attrs).toEqual({ c: "1 & 2" });
    expect(textAt(root, "B")).toBe("x < y <z>");
  });

  it("lehnt DOCTYPE, kaputte Verschachtelung und Text ohne Element ab", () => {
    expect(() => parseXml(`<!DOCTYPE x [<!ENTITY a "b">]><x>&a;</x>`)).toThrow(XmlError);
    expect(() => parseXml("<a><b></a></b>")).toThrow(XmlError);
    expect(() => parseXml("<a>")).toThrow(XmlError);
    expect(() => parseXml("nur Text")).toThrow(XmlError);
  });
});

describe("camt.053", () => {
  it("Gutschrift, Entgelt, Sammelbuchung aufgeteilt, vorgemerkt übersprungen, Rückgabe mit Grund, Schlusssaldo", () => {
    const statement = parseCamt(camt([incoming, fee, batch, pending, returned].join("\n")));
    expect(statement.format).toBe("CAMT053");
    expect(statement.iban).toBe(OWN);
    expect(statement.balance).toEqual({ cents: 1_130_000, date: "2026-10-31" });
    expect(statement.rows).toEqual([
      {
        bookingDate: "2026-10-02",
        valueDate: "2026-10-02",
        amountCents: 3_600,
        bankText: "GUTSCHR. UEBERWEISUNG",
        name: "Anna Müller",
        iban: ANNA,
        purpose: "Beitrag B-2026-0412 Anna & Lena",
        endToEndId: undefined,
        mandateReference: undefined,
        creditorId: undefined,
        returnReason: undefined,
      },
      expect.objectContaining({
        bookingDate: "2026-10-31",
        amountCents: -490,
        bankText: "ENTGELTABSCHLUSS",
      }),
      expect.objectContaining({
        amountCents: 3_600,
        name: "Ben Koch",
        mandateReference: "M-1",
        purpose: "B-2026-0001",
      }),
      expect.objectContaining({ amountCents: 4_400, name: "Carla Ott", mandateReference: "M-2" }),
      expect.objectContaining({ amountCents: -3_600, name: "Ben Koch", returnReason: "MD06" }),
    ]);
  });

  it("anderes Dokument oder kaputte Datei: verständlicher Fehler", () => {
    expect(() => parseCamt("<Document><Other/></Document>")).toThrow(/kein Kontoauszug/);
    expect(() => parseCamt("<Document><BkToCstmrStmt>")).toThrow(/nicht lesbar/);
  });
});

describe("CSV der Banken", () => {
  it("Sparkasse (CSV-CAMT, Windows-1252, zweistellige Jahre, vorgemerkt in „Info“)", () => {
    const text = [
      '"Auftragskonto";"Buchungstag";"Valutadatum";"Buchungstext";"Verwendungszweck";"Glaeubiger ID";"Mandatsreferenz";"Kundenreferenz (End-to-End)";"Sammlerreferenz";"Lastschrift Ursprungsbetrag";"Auslagenersatz Ruecklastschrift";"Beguenstigter/Zahlungspflichtiger";"Kontonummer/IBAN";"BIC (SWIFT-Code)";"Betrag";"Waehrung";"Info"',
      `"${OWN}";"02.10.26";"02.10.26";"GUTSCHR. UEBERWEISUNG";"Beitrag B-2026-0412";"";"";"NOTPROVIDED";"";"";"";"Anna Müller";"${ANNA}";"COBADEFFXXX";"36,00";"EUR";"Umsatz gebucht"`,
      `"${OWN}";"31.10.26";"31.10.26";"ENTGELTABSCHLUSS";"Kontoführung";"";"";"";"";"";"";"";"";"";"-4,90";"EUR";"Umsatz gebucht"`,
      `"${OWN}";"31.10.26";"31.10.26";"GUTSCHR. UEBERWEISUNG";"Spende";"";"";"";"";"";"";"Erika";"";"";"10,00";"EUR";"Umsatz vorgemerkt"`,
    ].join("\r\n");
    const bytes = new Uint8Array([...text].map((c) => (c === "ü" ? 0xfc : c.charCodeAt(0))));
    const statement = parseStatementFiles([{ name: "umsatz.csv", bytes }]);
    expect(statement.format).toBe("CSV");
    expect(statement.iban).toBe(OWN);
    expect(statement.rows).toEqual([
      expect.objectContaining({
        bookingDate: "2026-10-02",
        amountCents: 3_600,
        name: "Anna Müller",
        iban: ANNA,
        purpose: "Beitrag B-2026-0412",
        bankText: "GUTSCHR. UEBERWEISUNG",
        endToEndId: undefined,
      }),
      expect.objectContaining({
        bookingDate: "2026-10-31",
        amountCents: -490,
        purpose: "Kontoführung",
      }),
    ]);
    expect(statement.warnings).toEqual([
      "1 vorgemerkte Umsatz wurde übersprungen – sie kommen mit dem nächsten Auszug.",
    ]);
  });

  it("DKB (Vorspann mit Kontostand, Gegenüber je nach Richtung, Status)", () => {
    const text = [
      '"Konto";"Girokonto DE89 3704 0044 0532 0130 00"',
      '""',
      '"Kontostand vom 31.10.2026:";"11.300,00 €"',
      '""',
      '"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"',
      `"31.10.26";"31.10.26";"Gebucht";"TSV Musterstadt";"Hallenbetrieb GmbH";"Miete Oktober";"Ausgang";"${ANNA}";"-1.200,00";"";"";""`,
      `"02.10.26";"02.10.26";"Gebucht";"Anna Müller";"TSV Musterstadt";"Beitrag";"Eingang";"${ANNA}";"36,00";"";"";""`,
      `"01.11.26";"01.11.26";"Vorgemerkt";"Anna Müller";"TSV Musterstadt";"Beitrag";"Eingang";"${ANNA}";"36,00";"";"";""`,
    ].join("\n");
    const statement = parseBankCsv(text);
    expect(statement.iban).toBe(OWN);
    expect(statement.balance).toEqual({ cents: 1_130_000, date: "2026-10-31" });
    expect(statement.rows.map((r) => [r.bookingDate, r.amountCents, r.name, r.bankText])).toEqual([
      ["2026-10-31", -120_000, "Hallenbetrieb GmbH", "Ausgang"],
      ["2026-10-02", 3_600, "Anna Müller", "Eingang"],
    ]);
  });

  it("Volksbank alt (Umsatz mit S/H) und neu (Saldo nach Buchung), ING (Vorspann, „Buchung“)", () => {
    const old = [
      "Buchungstag;Valuta;Auftraggeber/Zahlungsempfänger;Empfänger/Zahlungspflichtiger;Konto-Nr.;IBAN;BLZ;BIC;Vorgang/Verwendungszweck;Kundenreferenz;Währung;Umsatz;Soll/Haben",
      `02.10.2026;02.10.2026;Anna Müller;TSV;;${ANNA};;;Beitrag;;EUR;36,00;H`,
      "03.10.2026;03.10.2026;Sporthaus;TSV;;;;;Bälle;;EUR;89,90;S",
    ].join("\n");
    expect(parseBankCsv(old).rows.map((r) => [r.amountCents, r.name, r.purpose])).toEqual([
      [3_600, "Anna Müller", "Beitrag"],
      [-8_990, "Sporthaus", "Bälle"],
    ]);
    const neu = [
      "Bezeichnung Auftragskonto;IBAN Auftragskonto;BIC Auftragskonto;Bankname Auftragskonto;Buchungstag;Valutadatum;Name Zahlungsbeteiligter;IBAN Zahlungsbeteiligter;BIC (SWIFT-Code) Zahlungsbeteiligter;Buchungstext;Verwendungszweck;Betrag;Waehrung;Saldo nach Buchung;Bemerkung;Kategorie;Steuerrelevant;Glaeubiger ID;Mandatsreferenz",
      `Giro;${OWN};GENODEF1;VB;02.10.2026;02.10.2026;Anna Müller;${ANNA};;Gutschrift;Beitrag;36,00;EUR;11.236,00;;;;;`,
      `Giro;${OWN};GENODEF1;VB;05.10.2026;05.10.2026;Hallenbetrieb;;;Überweisung;Miete;-1.200,00;EUR;10.036,00;;;;;`,
    ].join("\n");
    const volksbank = parseBankCsv(neu);
    expect(volksbank.iban).toBe(OWN);
    expect(volksbank.balance).toEqual({ cents: 1_003_600, date: "2026-10-05" });
    expect(volksbank.rows[0]).toMatchObject({
      name: "Anna Müller",
      iban: ANNA,
      amountCents: 3_600,
    });
    const ing = [
      "Umsatzanzeige;Datei erstellt am: 01.11.2026 10:00",
      `IBAN;DE89 3704 0044 0532 0130 00`,
      "Zeitraum;01.10.2026 - 31.10.2026",
      "",
      "Buchung;Wertstellungsdatum;Auftraggeber/Empfänger;Buchungstext;Verwendungszweck;Saldo;Währung;Betrag;Währung",
      "31.10.2026;31.10.2026;Anna Müller;Gutschrift;Beitrag;11.300,00;EUR;36,00;EUR",
    ].join("\n");
    const ingStatement = parseBankCsv(ing);
    expect(ingStatement.iban).toBe(OWN);
    expect(ingStatement.rows).toEqual([
      expect.objectContaining({
        bookingDate: "2026-10-31",
        amountCents: 3_600,
        name: "Anna Müller",
      }),
    ]);
    expect(ingStatement.balance).toEqual({ cents: 1_130_000, date: "2026-10-31" });
  });

  it("ohne erkennbare Spalten: Hinweis auf das richtige Format", () => {
    expect(() => parseBankCsv("a;b;c\n1;2;3")).toThrow(/Buchungstag und Betrag/);
  });
});

describe("Dateien", () => {
  it("UTF-8 mit BOM, Windows-1252; ZIP mit XML-Dateien (gepackt und ungepackt)", () => {
    expect(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, 0x41, 0xc3, 0xbc]))).toBe("Aü");
    expect(decodeText(new Uint8Array([0x41, 0xfc]))).toBe("Aü");
    const day1 = new TextEncoder().encode(camt(incoming));
    const day2 = new TextEncoder().encode(camt(fee));
    const zip = makeZip([
      { name: "2026-10-02.xml", data: day1, deflate: true },
      { name: "__MACOSX/._x.xml", data: new Uint8Array([1]), deflate: false },
      { name: "2026-10-31.xml", data: day2, deflate: false },
    ]);
    expect(expandArchives([{ name: "auszug.zip", bytes: zip }]).map((f) => f.name)).toEqual([
      "2026-10-02.xml",
      "2026-10-31.xml",
    ]);
    const statement = parseStatementFiles([{ name: "auszug.zip", bytes: zip }]);
    expect(statement.rows.map((r) => r.amountCents)).toEqual([3_600, -490]);
    expect(() =>
      parseStatementFiles([{ name: "x.zip", bytes: new Uint8Array([0x50, 0x4b, 3, 4, 0]) }]),
    ).toThrow(StatementError);
  });

  it("XML und CSV gemischt, verschiedene Konten: Fehler", () => {
    const xml = { name: "a.xml", bytes: new TextEncoder().encode(camt(incoming)) };
    const csv = {
      name: "b.csv",
      bytes: new TextEncoder().encode("Buchungstag;Betrag\n02.10.2026;36,00"),
    };
    expect(() => parseStatementFiles([xml, csv])).toThrow(/getrennt/);
    const other = {
      name: "c.xml",
      bytes: new TextEncoder().encode(camt(incoming).replace(OWN, ANNA)),
    };
    expect(() => parseStatementFiles([xml, other])).toThrow(/verschiedenen Konten/);
  });
});

describe("Hilfen", () => {
  it("IBAN prüfen und maskieren, Beträge und Tage lesen", () => {
    expect(normalizeIban("de89 3704 0044 0532 0130 00")).toBe(OWN);
    expect(normalizeIban("DE89370400440532013001")).toBeUndefined();
    expect(maskIban(OWN)).toBe("DE89 •••• 3000");
    expect(parseAmount("1.234,56")).toBe(123_456);
    expect(parseAmount("-36,00")).toBe(-3_600);
    expect(parseAmount("36,00-")).toBe(-3_600);
    expect(parseAmount("+12,5 EUR")).toBe(1_250);
    expect(parseAmount("1,234.56")).toBe(123_456);
    expect(parseAmount("12.5")).toBe(1_250);
    expect(parseAmount("abc")).toBeNull();
    expect(parseDay("31.10.26")).toBe("2026-10-31");
    expect(parseDay("2026-10-31T10:00")).toBe("2026-10-31");
    expect(parseDay("31.02.2026")).toBeNull();
  });

  it("Schlüssel: gleich für denselben Umsatz (auch anders umbrochen), zwei gleiche am Tag zählen getrennt", () => {
    const row = {
      bookingDate: "2026-10-02",
      amountCents: 3_600,
      name: "Anna",
      purpose: "Beitrag Q4",
    };
    const [a, b, c] = dedupeKeys([row, row, { ...row, purpose: "Beitrag  Q4" }]);
    expect(a).toMatch(/^[0-9a-f]{40}:0$/);
    expect(b).toBe(a!.replace(/:0$/, ":1"));
    expect(c).toBe(a!.replace(/:0$/, ":2"));
    const [again] = dedupeKeys([{ ...row, purpose: "beitragq4" }]);
    expect(again).toBe(a);
  });
});

/** Kleines ZIP für Tests (ohne Prüfsummen – der Leser prüft sie nicht). */
function makeZip(entries: { name: string; data: Uint8Array; deflate: boolean }[]): Uint8Array {
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = new TextEncoder().encode(entry.name);
    const body = entry.deflate ? new Uint8Array(deflateRawSync(entry.data)) : entry.data;
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(8, entry.deflate ? 8 : 0, true);
    lv.setUint32(18, body.length, true);
    lv.setUint32(22, entry.data.length, true);
    lv.setUint16(26, name.length, true);
    local.set(name, 30);
    const header = new Uint8Array(46 + name.length);
    const hv = new DataView(header.buffer);
    hv.setUint32(0, 0x02014b50, true);
    hv.setUint16(10, entry.deflate ? 8 : 0, true);
    hv.setUint32(20, body.length, true);
    hv.setUint32(24, entry.data.length, true);
    hv.setUint16(28, name.length, true);
    hv.setUint32(42, offset, true);
    header.set(name, 46);
    parts.push(local, body);
    central.push(header);
    offset += local.length + body.length;
  }
  const centralSize = central.reduce((sum, c) => sum + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  const all = [...parts, ...central, end];
  const out = new Uint8Array(all.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const part of all) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
