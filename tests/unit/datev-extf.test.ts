import { describe, expect, it } from "vitest";
import {
  buildExtf,
  EXTF_COLUMNS,
  EXTF_TEXT_COLUMNS,
  extfHeaderLine,
  extfRowLine,
  sanitizeBookingText,
  sanitizeDocField,
  type ExtfHeader,
  type ExtfRow,
} from "@/lib/datev/extf";

/**
 * DATEV-Format „EXTF Buchungsstapel“ (ADR-0024): Kopfzeile, Überschriften und Datenzeilen – Feld für Feld. Die Überschriften
 * stehen hier noch einmal wörtlich (aus der DATEV-Musterdatei): Der Test bemerkt jede „Verbesserung“ an der Liste im Code.
 */

const HEADINGS =
  "Umsatz (ohne Soll/Haben-Kz);Soll/Haben-Kennzeichen;WKZ Umsatz;Kurs;Basis-Umsatz;WKZ Basis-Umsatz;Konto;Gegenkonto (ohne BU-Schlüssel);BU-Schlüssel;Belegdatum;Belegfeld 1;Belegfeld 2;Skonto;Buchungstext;Postensperre;Diverse Adressnummer;Geschäftspartnerbank;Sachverhalt;Zinssperre;Beleglink;Beleginfo - Art 1;Beleginfo - Inhalt 1;Beleginfo - Art 2;Beleginfo - Inhalt 2;Beleginfo - Art 3;Beleginfo - Inhalt 3;Beleginfo - Art 4;Beleginfo - Inhalt 4;Beleginfo - Art 5;Beleginfo - Inhalt 5;Beleginfo - Art 6;Beleginfo - Inhalt 6;Beleginfo - Art 7;Beleginfo - Inhalt 7;Beleginfo - Art 8;Beleginfo - Inhalt 8;KOST1 - Kostenstelle;KOST2 - Kostenstelle;Kost-Menge;EU-Land u. UStID (Bestimmung);EU-Steuersatz (Bestimmung);Abw. Versteuerungsart;Sachverhalt L+L;Funktionsergänzung L+L;BU 49 Hauptfunktionstyp;BU 49 Hauptfunktionsnummer;BU 49 Funktionsergänzung;Zusatzinformation - Art 1;Zusatzinformation- Inhalt 1;Zusatzinformation - Art 2;Zusatzinformation- Inhalt 2;Zusatzinformation - Art 3;Zusatzinformation- Inhalt 3;Zusatzinformation - Art 4;Zusatzinformation- Inhalt 4;Zusatzinformation - Art 5;Zusatzinformation- Inhalt 5;Zusatzinformation - Art 6;Zusatzinformation- Inhalt 6;Zusatzinformation - Art 7;Zusatzinformation- Inhalt 7;Zusatzinformation - Art 8;Zusatzinformation- Inhalt 8;Zusatzinformation - Art 9;Zusatzinformation- Inhalt 9;Zusatzinformation - Art 10;Zusatzinformation- Inhalt 10;Zusatzinformation - Art 11;Zusatzinformation- Inhalt 11;Zusatzinformation - Art 12;Zusatzinformation- Inhalt 12;Zusatzinformation - Art 13;Zusatzinformation- Inhalt 13;Zusatzinformation - Art 14;Zusatzinformation- Inhalt 14;Zusatzinformation - Art 15;Zusatzinformation- Inhalt 15;Zusatzinformation - Art 16;Zusatzinformation- Inhalt 16;Zusatzinformation - Art 17;Zusatzinformation- Inhalt 17;Zusatzinformation - Art 18;Zusatzinformation- Inhalt 18;Zusatzinformation - Art 19;Zusatzinformation- Inhalt 19;Zusatzinformation - Art 20;Zusatzinformation- Inhalt 20;Stück;Gewicht;Zahlweise;Forderungsart;Veranlagungsjahr;Zugeordnete Fälligkeit;Skontotyp;Auftragsnummer;Buchungstyp;USt-Schlüssel (Anzahlungen);EU-Land (Anzahlungen);Sachverhalt L+L (Anzahlungen);EU-Steuersatz (Anzahlungen);Erlöskonto (Anzahlungen);Herkunft-Kz;Buchungs GUID;KOST-Datum;SEPA-Mandatsreferenz;Skontosperre;Gesellschaftername;Beteiligtennummer;Identifikationsnummer;Zeichnernummer;Postensperre bis;Bezeichnung SoBil-Sachverhalt;Kennzeichen SoBil-Buchung;Festschreibung;Leistungsdatum;Datum Zuord. Steuerperiode;Fälligkeit;Generalumkehr (GU);Steuersatz;Land;Abrechnungsreferenz;BVV-Position;EU-Land u. UStID (Ursprung);EU-Steuersatz (Ursprung);Abw. Skontokonto";

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, index) => from + index);
/**
 * Die Textspalten (1-basiert), aufsteigend – Abschrift aus dem ADR (Feldtyp `:string` in `booking.rb` von ledermann/datev),
 * bewusst nicht aus extf.ts übernommen: Sonst prüfte der Test die Menge nur gegen sich selbst.
 */
const TEXT_COLUMNS = [
  2,
  3,
  6,
  9,
  11,
  12,
  14,
  16,
  20,
  ...range(21, 36),
  37,
  38,
  40,
  42,
  ...range(48, 87),
  91,
  95,
  96,
  98,
  102,
  103,
  105,
  107,
  109,
  110,
  112,
  118,
  120,
  121,
  123,
];

const day = (year: number, month: number, date: number) =>
  new Date(Date.UTC(year, month - 1, date));

const HEADER: ExtfHeader = {
  consultant: 29098,
  client: 55003,
  year: 2026,
  accountLength: 5,
  from: day(2026, 1, 1),
  to: day(2026, 8, 31),
  // 30.01.2026, 14:04:40,439 Uhr in Berlin (Winterzeit, UTC+1).
  createdAt: new Date("2026-01-30T13:04:40.439Z"),
};

const ROW: ExtfRow = {
  amountCents: 5000,
  side: "S",
  account: "18000",
  contraAccount: "40000",
  date: day(2026, 3, 15),
  doc1: "2026-0042",
  text: "Max Mustermann: Mitgliedsbeitrag",
  kost1: "1",
};

/** Zerlegt eine Zeile in ihre Felder – Semikolons und doppelte Anführungszeichen in Textfeldern zählen nicht als Trenner. */
function fields(line: string): string[] {
  const out: string[] = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i]!;
    if (char === '"') {
      if (quoted && line[i + 1] === '"') {
        current += '""';
        i += 1;
      } else {
        quoted = !quoted;
        current += char;
      }
    } else if (char === ";" && !quoted) {
      out.push(current);
      current = "";
    } else current += char;
  }
  out.push(current);
  return out;
}

/** Feld `n` (1-basiert) einer Datenzeile. */
const field = (row: ExtfRow, n: number) => fields(extfRowLine(row))[n - 1];

describe("EXTF: Kopfzeile", () => {
  it("steht für ein festes Beispiel genau so da (31 Felder, Festschreibung 0, Sachkontenrahmen leer)", () => {
    const line = extfHeaderLine(HEADER);
    expect(line).toBe(
      '"EXTF";700;21;"Buchungsstapel";13;20260130140440439;;"VF";"";"";29098;55003;20260101;5;20260101;20260831;"Kassenbuch 2026";"";1;0;0;"EUR";;"";;;"";;;"";""',
    );
    const parts = fields(line);
    expect(parts).toHaveLength(31);
    expect(parts[20]).toBe("0");
    expect(parts[26]).toBe('""');
  });

  it("„Erzeugt am“ in Berliner Zeit, auch im Sommer", () => {
    const line = extfHeaderLine({ ...HEADER, createdAt: new Date("2026-07-01T22:30:05.007Z") });
    expect(fields(line)[5]).toBe("20260702003005007");
  });
});

describe("EXTF: Überschriften und Datenzeile", () => {
  it("125 Überschriften, wörtlich wie in der DATEV-Musterdatei", () => {
    expect(EXTF_COLUMNS).toHaveLength(125);
    expect(EXTF_COLUMNS.join(";")).toBe(HEADINGS);
  });

  it("jede Datenzeile hat 125 Felder, Festschreibung (Feld 114) ist 0", () => {
    const parts = fields(extfRowLine(ROW));
    expect(parts).toHaveLength(125);
    expect(parts[113]).toBe("0");
    expect(EXTF_COLUMNS[113]).toBe("Festschreibung");
  });

  it('leere Textspalten stehen als "", alle anderen leeren Spalten ganz leer', () => {
    expect(TEXT_COLUMNS).toHaveLength(84);
    expect([...EXTF_TEXT_COLUMNS].sort((a, b) => a - b)).toEqual(TEXT_COLUMNS);
    const text = new Set(TEXT_COLUMNS);
    const filled = new Set([1, 2, 3, 7, 8, 10, 11, 14, 37, 114]);
    const parts = fields(extfRowLine(ROW));
    for (let column = 1; column <= 125; column += 1) {
      if (filled.has(column)) continue;
      expect(parts[column - 1], `Feld ${column} (${EXTF_COLUMNS[column - 1]})`).toBe(
        text.has(column) ? '""' : "",
      );
    }
  });

  it("die Handrechnung aus dem ADR: Beitrag im Soll der Bank, Ausgabe im Haben der Kasse", () => {
    expect(fields(extfRowLine(ROW)).slice(0, 14).join(";")).toBe(
      '50,00;"S";"EUR";;;"";18000;40000;"";1503;"2026-0042";"";;"Max Mustermann: Mitgliedsbeitrag"',
    );
    expect(field(ROW, 37)).toBe('"1"');
    const expense: ExtfRow = {
      amountCents: 2380,
      side: "H",
      account: "16000",
      contraAccount: "68150",
      date: day(2026, 3, 16),
      doc1: "2026-0043",
      text: "Schreibwaren Müller: Druckerpapier",
      kost1: "1",
    };
    expect(fields(extfRowLine(expense)).slice(0, 14).join(";")).toBe(
      '23,80;"H";"EUR";;;"";16000;68150;"";1603;"2026-0043";"";;"Schreibwaren Müller: Druckerpapier"',
    );
  });

  it("Beträge mit Komma, ohne Tausenderpunkt und ohne Vorzeichen", () => {
    expect(field({ ...ROW, amountCents: 123_456 }, 1)).toBe("1234,56");
    expect(field({ ...ROW, amountCents: 5 }, 1)).toBe("0,05");
  });

  it("Betrag 0 oder negativ wirft, Konto = Gegenkonto wirft", () => {
    expect(() => extfRowLine({ ...ROW, amountCents: 0 })).toThrow(/größer als 0/);
    expect(() => extfRowLine({ ...ROW, amountCents: -100 })).toThrow(/größer als 0/);
    expect(() => extfRowLine({ ...ROW, contraAccount: "18000" })).toThrow(/gleich/);
    // Auch, wenn sie sich nur durch führende Nullen unterscheiden.
    expect(() => extfRowLine({ ...ROW, account: "0920", contraAccount: "920" })).toThrow(/gleich/);
    expect(() => extfRowLine({ ...ROW, account: "0000" })).toThrow(/Kontonummer/);
  });

  it("Belegdatum als TTMM, Konten ohne führende Nullen und ohne Anführungszeichen", () => {
    expect(field({ ...ROW, date: day(2026, 5, 1) }, 10)).toBe("0105");
    expect(field({ ...ROW, account: "0920" }, 7)).toBe("920");
    expect(field({ ...ROW, contraAccount: "0085" }, 8)).toBe("85");
  });

  it("Belegfeld 2 trägt das Original bzw. den Partner", () => {
    expect(field({ ...ROW, doc2: "2026-0041" }, 12)).toBe('"2026-0041"');
    expect(field(ROW, 12)).toBe('""');
  });
});

describe("EXTF: Belegfelder", () => {
  it("lässt nur Buchstaben, Ziffern und $ & % * + - / stehen", () => {
    expect(sanitizeDocField("RE 2026.04/Müller", 36)).toBe("RE202604/Mller");
    expect(sanitizeDocField("2026-0042", 36)).toBe("2026-0042");
    expect(sanitizeDocField('a_b;c"d', 36)).toBe("abcd");
  });

  it("kürzt auf 36 bzw. 12 Zeichen", () => {
    expect(sanitizeDocField("A".repeat(50), 36)).toHaveLength(36);
    expect(sanitizeDocField("2026-0042-2026-0043", 12)).toBe("2026-0042-20");
    expect(field({ ...ROW, doc1: "B".repeat(40), doc2: "C".repeat(20) }, 11)).toBe(
      `"${"B".repeat(36)}"`,
    );
    expect(field({ ...ROW, doc2: "C".repeat(20) }, 12)).toBe(`"${"C".repeat(12)}"`);
  });
});

describe("EXTF: Buchungstext", () => {
  it("Umbrüche, Tabs und Zeilentrenner werden zu einem Leerzeichen", () => {
    expect(sanitizeBookingText("Miete\r\nHalle\tOktober")).toBe("Miete Halle Oktober");
    expect(sanitizeBookingText("Zeile zwei drei\u0085vier")).toBe("Zeile zwei drei vier");
    expect(sanitizeBookingText("  viel    Platz  ")).toBe("viel Platz");
  });

  it("ein Text, der wie eine Formel beginnt, bekommt ein Leerzeichen davor – kein Hochkomma", () => {
    expect(sanitizeBookingText("=SUMME(A1)")).toBe(" =SUMME(A1)");
    expect(sanitizeBookingText(" =SUMME(A1)")).toBe(" =SUMME(A1)");
    expect(sanitizeBookingText("\t=SUMME(A1)")).toBe(" =SUMME(A1)");
    expect(sanitizeBookingText("+49 Telefon")).toBe(" +49 Telefon");
    expect(sanitizeBookingText("-5 Rabatt")).toBe(" -5 Rabatt");
    // Leeres Gegenüber: Der Text beginnt dann mit der Beschreibung selbst.
    expect(sanitizeBookingText("@verein Überweisung")).toBe(" @verein Überweisung");
    expect(sanitizeBookingText("Müller: =1+1")).toBe("Müller: =1+1");
  });

  it("kürzt auf 60 Zeichen – ein Emoji zählt als eines und wird zum Fragezeichen", () => {
    expect(sanitizeBookingText("x".repeat(80))).toHaveLength(60);
    const text = sanitizeBookingText(`${"😀".repeat(59)}ab`);
    expect(text).toBe(`${"?".repeat(59)}a`);
    expect(sanitizeBookingText("Spende 🎉 Sommerfest €")).toBe("Spende ? Sommerfest €");
    expect(sanitizeBookingText("Umbuchung Barkasse → Girokonto")).toBe(
      "Umbuchung Barkasse -> Girokonto",
    );
    expect(sanitizeBookingText("−5 € Korrektur")).toBe(" -5 € Korrektur");
  });

  it("Anführungszeichen und Semikolons im Text verschieben keine Felder", () => {
    const tricky = `${"x".repeat(59)}";1;2`;
    const parts = fields(extfRowLine({ ...ROW, text: tricky }));
    expect(parts).toHaveLength(125);
    // Das Anführungszeichen steht an Position 60 und wird beim Schreiben verdoppelt; der Rest ist abgeschnitten.
    expect(parts[13]).toBe(`"${"x".repeat(59)}"""`);
    expect(fields(extfRowLine({ ...ROW, text: 'Sagt "Hallo"; dann 1;2' }))).toHaveLength(125);
  });
});

describe("EXTF: ganze Datei", () => {
  it("Kopf, Überschriften, Datenzeilen – jede mit CR/LF, keine mit einem Trenner hinter dem letzten Feld", () => {
    const file = buildExtf(HEADER, [ROW, { ...ROW, doc1: "2026-0043", side: "H" }]);
    expect(file.endsWith("\r\n")).toBe(true);
    const lines = file.split("\r\n");
    expect(lines.pop()).toBe("");
    expect(lines).toHaveLength(4);
    expect(lines[0]).toBe(extfHeaderLine(HEADER));
    expect(lines[1]).toBe(HEADINGS);
    for (const line of lines) expect(line).not.toMatch(/[\r\n]/);
    // Kein zusätzliches Semikolon am Zeilenende: genau 30 bzw. 124 Trenner. Die Datenzeile endet trotzdem auf „;“ – das
    // letzte Feld (125, „Abw. Skontokonto“) ist ein leeres Zahlfeld.
    expect(lines[0]!.endsWith(";")).toBe(false);
    expect(lines[1]!.endsWith(";")).toBe(false);
    expect(fields(lines[0]!)).toHaveLength(31);
    expect(fields(lines[1]!)).toHaveLength(125);
    expect(fields(lines[2]!)).toHaveLength(125);
    expect(fields(lines[3]!)).toHaveLength(125);
    expect(lines[2]!.endsWith(";;")).toBe(true);
  });

  it("mehr als 99.999 Buchungssätze passen nicht in eine Datei", () => {
    expect(() =>
      buildExtf(
        HEADER,
        Array.from({ length: 100_000 }, () => ROW),
      ),
    ).toThrow(/zu viele Buchungen/);
  });
});
