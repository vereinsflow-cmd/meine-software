import { describe, expect, it } from "vitest";
import {
  amountInWords,
  buildReceiptDocument,
  COLLECTIVE_NO_OTHER_RECEIPTS,
  COLLECTIVE_WAIVER_NOTE,
  exemptionSentence,
  LIABILITY_NOTE,
  MEMBERSHIP_SENTENCE,
  numberInWords,
  receiptLabel,
  RECOGNITION_NOTE,
  type ReceiptDocumentInput,
  type ReceiptTax,
} from "@/modules/donations/receipt-document";

/** Zuwendungsbestätigungen nach den amtlichen Mustern (Etappe 16): Betrag in Worten und der Text des Doppels. */

const d = (y: number, m: number, day: number) => new Date(Date.UTC(y, m - 1, day));

const tax: ReceiptTax = {
  kind: "EXEMPTION_NOTICE",
  office: "Musterstadt",
  number: "12/345/67890",
  date: d(2025, 3, 14),
  lastYear: 2023,
  purposes: "des Sports",
  purposesStatute: null,
  membershipFeesDeductible: false,
};

const base: ReceiptDocumentInput = {
  kind: "MONEY",
  label: "ZB-2026-0007",
  issuer: { name: "TSV Musterstadt e. V.", addressLines: ["Sportplatzweg 1", "12345 Musterstadt"] },
  donor: { name: "Marta Wolff", addressLines: ["Lindenweg 7", "12345 Musterstadt"] },
  issuedOn: d(2026, 11, 29),
  place: "Musterstadt",
  tax,
  totalCents: 132_250,
  receivedOn: d(2026, 3, 12),
  waiver: false,
};

/** Nur der Text (ohne Auszeichnung), Leerzeichen zusammengefasst. */
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/ /g, " ")
    .replace(/\s+/g, " ")
    .trim();

describe("Betrag in Buchstaben", () => {
  it.each([
    [0, "null"],
    [1, "eins"],
    [7, "sieben"],
    [16, "sechzehn"],
    [17, "siebzehn"],
    [21, "einundzwanzig"],
    [30, "dreißig"],
    [99, "neunundneunzig"],
    [100, "einhundert"],
    [101, "einhunderteins"],
    [111, "einhundertelf"],
    [199, "einhundertneunundneunzig"],
    [1000, "eintausend"],
    [1001, "eintausendeins"],
    [1322, "eintausenddreihundertzweiundzwanzig"],
    [2000, "zweitausend"],
    [12_345, "zwölftausenddreihundertfünfundvierzig"],
    [100_000, "einhunderttausend"],
    [999_999, "neunhundertneunundneunzigtausendneunhundertneunundneunzig"],
    [1_000_000, "eine Million"],
    [1_000_001, "eine Million eins"],
    [2_500_000, "zwei Millionen fünfhunderttausend"],
  ])("%i → %s", (n, words) => {
    expect(numberInWords(n)).toBe(words);
  });

  it("Euro und Cent", () => {
    expect(amountInWords(5_000)).toBe("fünfzig Euro");
    expect(amountInWords(100)).toBe("ein Euro");
    expect(amountInWords(101)).toBe("ein Euro und ein Cent");
    expect(amountInWords(99)).toBe("null Euro und neunundneunzig Cent");
    expect(amountInWords(132_250)).toBe(
      "eintausenddreihundertzweiundzwanzig Euro und fünfzig Cent",
    );
    expect(() => amountInWords(-1)).toThrow();
    expect(() => numberInWords(1.5)).toThrow();
  });

  it("Nummer", () => {
    expect(receiptLabel(2026, 7)).toBe("ZB-2026-0007");
    expect(receiptLabel(2027, 12_345)).toBe("ZB-2027-12345");
  });
});

describe("Bestätigung über Geldzuwendungen (Anlage 3)", () => {
  it("Felder, Verzicht „Nein“, Freistellung, Verwendung, Mitgliedsbeitrag, Unterschrift, Hinweise – in dieser Reihenfolge", () => {
    const t = text(buildReceiptDocument(base));
    const order = [
      "Aussteller (Bezeichnung und Anschrift der steuerbegünstigten Einrichtung) TSV Musterstadt e. V. Sportplatzweg 1 12345 Musterstadt",
      "Nr. ZB-2026-0007",
      "Bestätigung über Geldzuwendungen/Mitgliedsbeitrag",
      "im Sinne des § 10b des Einkommensteuergesetzes an eine der in § 5 Abs. 1 Nr. 9 des Körperschaftsteuergesetzes bezeichneten Körperschaften, Personenvereinigungen oder Vermögensmassen",
      "Name und Anschrift des Zuwendenden: Marta Wolff Lindenweg 7 12345 Musterstadt",
      "Betrag der Zuwendung – in Ziffern – 1.322,50 €",
      "– in Buchstaben – eintausenddreihundertzweiundzwanzig Euro und fünfzig Cent",
      "Tag der Zuwendung: 12.03.2026",
      "Es handelt sich um den Verzicht auf Erstattung von Aufwendungen Ja ☐ Nein ☒",
      "☒ Wir sind wegen Förderung des Sports nach dem Freistellungsbescheid bzw. nach der Anlage zum Körperschaftsteuerbescheid des Finanzamtes Musterstadt StNr. 12/345/67890, vom 14.03.2025 für den letzten Veranlagungszeitraum 2023 nach § 5 Abs. 1 Nr. 9 des Körperschaftsteuergesetzes von der Körperschaftsteuer und nach § 3 Nr. 6 des Gewerbesteuergesetzes von der Gewerbesteuer befreit.",
      "Es wird bestätigt, dass die Zuwendung nur zur Förderung des Sports verwendet wird.",
      "Nur für steuerbegünstigte Einrichtungen, bei denen die Mitgliedsbeiträge steuerlich nicht abziehbar sind:",
      `☒ ${MEMBERSHIP_SENTENCE}`,
      "Musterstadt, 29.11.2026 (Ort, Datum und Unterschrift des Zuwendungsempfängers)",
      `Hinweis: ${LIABILITY_NOTE} ${RECOGNITION_NOTE}`,
    ];
    let at = 0;
    for (const part of order) {
      const found = t.indexOf(part, at);
      expect(found, part).toBeGreaterThanOrEqual(at);
      at = found + part.length;
    }
    expect(t).not.toContain("Anlage zur Sammelbestätigung");
    // Keine Danksagung, keine Werbung.
    expect(t).not.toMatch(/Dank|danke/i);
  });

  it("Aufwandsspende: „Ja“ angekreuzt; abziehbare Mitgliedsbeiträge: der Satz entfällt; § 60a statt Freistellung", () => {
    const t = text(
      buildReceiptDocument({
        ...base,
        waiver: true,
        tax: {
          ...tax,
          kind: "FINDING_60A",
          lastYear: null,
          purposesStatute: "den Sport",
          membershipFeesDeductible: true,
        },
      }),
    );
    expect(t).toContain("Aufwendungen Ja ☒ Nein ☐");
    expect(t).toContain(
      "☒ Die Einhaltung der satzungsmäßigen Voraussetzungen nach den §§ 51, 59, 60 und 61 AO wurde vom Finanzamt Musterstadt, StNr. 12/345/67890 mit Bescheid vom 14.03.2025 nach § 60a AO gesondert festgestellt. Wir fördern nach unserer Satzung den Sport.",
    );
    expect(t).not.toContain("Freistellungsbescheid bzw.");
    expect(t).not.toContain("Mitgliedsbeitrag handelt");
  });

  it("maskiert alles Eingesetzte", () => {
    const html = buildReceiptDocument({
      ...base,
      donor: { name: 'Max "<b>" & Co.', addressLines: ["<script>alert(1)</script>"] },
    });
    expect(html).not.toContain("<script>");
    expect(html).toContain("Max &quot;&lt;b&gt;&quot; &amp; Co.");
  });

  it("Satz zur Freistellung wie im Beleg bis 300 €", () => {
    expect(exemptionSentence(tax)).toMatch(/^Wir sind wegen Förderung des Sports nach dem /);
  });
});

describe("Bestätigung über Sachzuwendungen (Anlage 4)", () => {
  const inKind = (origin: "BUSINESS" | "PRIVATE" | "UNKNOWN", valuationDocs: boolean) =>
    text(
      buildReceiptDocument({
        ...base,
        kind: "IN_KIND",
        totalCents: 18_000,
        waiver: undefined,
        inKind: {
          description: "Ein Satz Trikots, gebraucht, Kaufpreis 300 €",
          origin,
          valuationDocs,
        },
      }),
    );

  it("Wert, genaue Bezeichnung, Herkunft und Unterlagen angekreuzt; kein Verzicht, kein Mitgliedsbeitrag", () => {
    const t = inKind("PRIVATE", true);
    for (const part of [
      "Bestätigung über Sachzuwendungen",
      "Wert der Zuwendung – in Ziffern – 180,00 €",
      "– in Buchstaben – einhundertachtzig Euro",
      "Genaue Bezeichnung der Sachzuwendung mit Alter, Zustand, Kaufpreis usw. Ein Satz Trikots, gebraucht, Kaufpreis 300 €",
      "☒ Die Sachzuwendung stammt nach den Angaben des Zuwendenden aus dem Privatvermögen.",
      "☒ Geeignete Unterlagen, die zur Wertermittlung gedient haben, z. B. Rechnung, Gutachten, liegen vor.",
      "☒ Wir sind wegen Förderung des Sports",
    ])
      expect(t).toContain(part);
    expect(t).not.toContain("Verzicht auf Erstattung");
    expect(t).not.toContain("Mitgliedsbeitrag");
  });

  it("Betriebsvermögen: Entnahmewert, ohne Unterlagen-Satz; ohne Angaben zur Herkunft", () => {
    const business = inKind("BUSINESS", true);
    expect(business).toContain(
      "☒ Die Sachzuwendung stammt nach den Angaben des Zuwendenden aus dem Betriebsvermögen. Die Zuwendung wurde nach dem Wert der Entnahme (ggf. mit dem niedrigeren gemeinen Wert) und nach der Umsatzsteuer, die auf die Entnahme entfällt, bewertet.",
    );
    expect(business).not.toContain("Geeignete Unterlagen");
    expect(inKind("UNKNOWN", true)).toContain(
      "☒ Der Zuwendende hat trotz Aufforderung keine Angaben zur Herkunft der Sachzuwendung gemacht.",
    );
  });
});

describe("Sammelbestätigung (Anlage 14)", () => {
  it("Gesamtbetrag, Zeitraum, beide Sätze der Sammelbestätigung, Anlage mit allen Zuwendungen", () => {
    const html = buildReceiptDocument({
      ...base,
      kind: "COLLECTIVE",
      totalCents: 59_000,
      receivedOn: undefined,
      waiver: undefined,
      period: { from: d(2026, 1, 1), to: d(2026, 11, 29) },
      items: [
        { receivedOn: d(2026, 3, 12), amountCents: 35_000, waiver: false },
        { receivedOn: d(2026, 6, 1), amountCents: 24_000, waiver: true },
      ],
    });
    const t = text(html);
    for (const part of [
      "Sammelbestätigung über Geldzuwendungen/Mitgliedsbeiträge",
      "Gesamtbetrag der Zuwendung – in Ziffern – 590,00 €",
      "– in Buchstaben – fünfhundertneunzig Euro",
      "Zeitraum der Sammelbestätigung: 01.01.2026 – 29.11.2026",
      `☒ ${MEMBERSHIP_SENTENCE} ${COLLECTIVE_NO_OTHER_RECEIPTS} ${COLLECTIVE_WAIVER_NOTE}`,
      "Anlage zur Sammelbestätigung",
      "Datum der Zuwendung Art der Zuwendung (Geldzuwendung/Mitgliedsbeitrag) Verzicht auf die Erstattung von Aufwendungen (ja/nein) Betrag",
      "12.03.2026 Geldzuwendung nein 350,00 €",
      "01.06.2026 Geldzuwendung ja 240,00 €",
      "Gesamtsumme 590,00 €",
    ])
      expect(t).toContain(part);
    // Auf der ersten Seite keine Zeile „Verzicht … Ja/Nein“ – das steht in der Anlage.
    expect(t).not.toContain("Es handelt sich um den Verzicht");
    expect(html.match(/class="zb-page/g)).toHaveLength(2);
  });
});
