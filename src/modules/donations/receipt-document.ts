import type { ExemptionKind, InKindOrigin } from "@/generated/prisma/enums";
import { formatCalendarDate, formatEuroFromCents } from "@/lib/dates";

/**
 * Zuwendungsbestätigungen nach den amtlichen Mustern (BMF 07.11.2013, BStBl I S. 1333; abgedruckt zuletzt im EStH 2019,
 * Anhang 37 I): Anlage 3 „Bestätigung über Geldzuwendungen/Mitgliedsbeitrag“ (Vordruck 034122), Anlage 4 „Bestätigung über
 * Sachzuwendungen“ (034123) und Anlage 14 „Sammelbestätigung über Geldzuwendungen/Mitgliedsbeiträge“ (034132) – jeweils
 * für Körperschaften nach § 5 Abs. 1 Nr. 9 KStG. Reine Funktionen, einzeln getestet (`tests/unit/receipt-document.test.ts`).
 *
 * Regeln des BMF-Schreibens: Wortwahl und Reihenfolge der Textpassagen bleiben, Umformulierungen sind unzulässig; nur die
 * im Einzelfall einschlägigen Angaben werden übernommen (hier: genau ein Satz zur Freistellung bzw. Feststellung); die
 * Hinweise zur Haftung und zur Anerkennung stehen immer darauf. Keine Danksagung, keine Werbung, höchstens eine
 * DIN-A4-Seite (die Anlage zur Sammelbestätigung ist ein eigenes Blatt). Erlaubt: eine fortlaufende Nummer, Name und
 * Anschrift untereinander (Fensterumschlag), angekreuzte Kästchen. Der Betrag steht in Ziffern und in Buchstaben.
 *
 * Das Ergebnis ist das Doppel (§ 50 Abs. 7 EStDV): Es wird so gespeichert und mit SHA-256 festgehalten.
 */

export type ReceiptDocumentKind = "MONEY" | "IN_KIND" | "COLLECTIVE";

export const RECEIPT_KIND_LABEL: Record<ReceiptDocumentKind, string> = {
  MONEY: "Geldzuwendung",
  IN_KIND: "Sachzuwendung",
  COLLECTIVE: "Sammelbestätigung",
};

/** „ZB-2026-0007“ – Ausstellungsjahr und laufende Nummer (wie `donation_receipt_label` in der Datenbank). */
export const receiptLabel = (year: number, number: number): string =>
  `ZB-${year}-${String(number).padStart(4, "0")}`;

// ---------------------------------------------------------------------------------------------
// Betrag in Buchstaben
// ---------------------------------------------------------------------------------------------

const ONES = [
  "null",
  "eins",
  "zwei",
  "drei",
  "vier",
  "fünf",
  "sechs",
  "sieben",
  "acht",
  "neun",
  "zehn",
  "elf",
  "zwölf",
  "dreizehn",
  "vierzehn",
  "fünfzehn",
  "sechzehn",
  "siebzehn",
  "achtzehn",
  "neunzehn",
];
const TENS = [
  "",
  "",
  "zwanzig",
  "dreißig",
  "vierzig",
  "fünfzig",
  "sechzig",
  "siebzig",
  "achtzig",
  "neunzig",
];

/** 1–999 als ein Wort; `ein` statt `eins` vor „hundert“, „tausend“ und „und…“. */
function below1000(n: number): string {
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  let word = hundreds > 0 ? `${hundreds === 1 ? "ein" : ONES[hundreds]}hundert` : "";
  if (rest === 0) return word;
  if (rest < 20) word += ONES[rest];
  else {
    const ones = rest % 10;
    word += `${ones > 0 ? `${ones === 1 ? "ein" : ONES[ones]}und` : ""}${TENS[Math.floor(rest / 10)]}`;
  }
  return word;
}

/** Ganze Zahl in Worten wie auf einem Scheck: „eintausenddreihundertzweiundzwanzig“, „zwei Millionen fünfhundert“. */
export function numberInWords(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n >= 1_000_000_000)
    throw new RangeError("Zahl außerhalb des Bereichs");
  if (n === 0) return "null";
  const millions = Math.floor(n / 1_000_000);
  const thousands = Math.floor((n % 1_000_000) / 1000);
  const rest = n % 1000;
  const parts: string[] = [];
  if (millions > 0)
    parts.push(millions === 1 ? "eine Million" : `${below1000(millions)} Millionen`);
  const word =
    (thousands > 0 ? `${thousands === 1 ? "ein" : below1000(thousands)}tausend` : "") +
    (rest > 0 ? below1000(rest) : "");
  if (word) parts.push(word);
  return parts.join(" ");
}

/** „fünfzig Euro“, „ein Euro“, „eintausend Euro und fünfzig Cent“, „null Euro und neunundneunzig Cent“. */
export function amountInWords(cents: number): string {
  if (!Number.isInteger(cents) || cents < 0) throw new RangeError("Betrag außerhalb des Bereichs");
  const euros = Math.floor(cents / 100);
  const rest = cents % 100;
  const euroText = `${euros === 1 ? "ein" : numberInWords(euros)} Euro`;
  if (rest === 0) return euroText;
  return `${euroText} und ${rest === 1 ? "ein" : numberInWords(rest)} Cent`;
}

// ---------------------------------------------------------------------------------------------
// Sätze der Muster
// ---------------------------------------------------------------------------------------------

/** Finanzamt-Angaben, mit denen der Verein Bestätigungen ausstellen darf (vollständig, Bescheid gilt am Ausstellungstag). */
export interface ReceiptTax {
  kind: ExemptionKind;
  office: string;
  number: string;
  date: Date;
  /** Letzter Veranlagungszeitraum (nur Freistellungsbescheid bzw. Anlage zum KSt-Bescheid). */
  lastYear: number | null;
  /** Zwecke im Genitiv: „des Sports“. */
  purposes: string;
  /** Zwecke im Akkusativ (nur § 60a): „den Sport“. */
  purposesStatute: string | null;
  membershipFeesDeductible: boolean;
}

/** Der einschlägige Satz zur Freistellung (Freistellungsbescheid/Anlage zum KSt-Bescheid) bzw. zur Feststellung nach § 60a AO. */
export function exemptionSentence(tax: ReceiptTax): string {
  const date = formatCalendarDate(tax.date);
  return tax.kind === "FINDING_60A"
    ? `Die Einhaltung der satzungsmäßigen Voraussetzungen nach den §§ 51, 59, 60 und 61 AO wurde vom Finanzamt ${tax.office}, StNr. ${tax.number} mit Bescheid vom ${date} nach § 60a AO gesondert festgestellt. Wir fördern nach unserer Satzung ${tax.purposesStatute}.`
    : `Wir sind wegen Förderung ${tax.purposes} nach dem Freistellungsbescheid bzw. nach der Anlage zum Körperschaftsteuerbescheid des Finanzamtes ${tax.office} StNr. ${tax.number}, vom ${date} für den letzten Veranlagungszeitraum ${tax.lastYear} nach § 5 Abs. 1 Nr. 9 des Körperschaftsteuergesetzes von der Körperschaftsteuer und nach § 3 Nr. 6 des Gewerbesteuergesetzes von der Gewerbesteuer befreit.`;
}

export const RECEIPT_SUBTITLE =
  "im Sinne des § 10b des Einkommensteuergesetzes an eine der in § 5 Abs. 1 Nr. 9 des Körperschaftsteuergesetzes bezeichneten Körperschaften, Personenvereinigungen oder Vermögensmassen";

export const RECEIPT_TITLE: Record<ReceiptDocumentKind, string> = {
  MONEY: "Bestätigung über Geldzuwendungen/Mitgliedsbeitrag",
  IN_KIND: "Bestätigung über Sachzuwendungen",
  COLLECTIVE: "Sammelbestätigung über Geldzuwendungen/Mitgliedsbeiträge",
};

export const MEMBERSHIP_HEADING =
  "Nur für steuerbegünstigte Einrichtungen, bei denen die Mitgliedsbeiträge steuerlich nicht abziehbar sind:";
export const MEMBERSHIP_SENTENCE =
  "Es wird bestätigt, dass es sich nicht um einen Mitgliedsbeitrag handelt, dessen Abzug nach § 10b Abs. 1 des Einkommensteuergesetzes ausgeschlossen ist.";
export const COLLECTIVE_NO_OTHER_RECEIPTS =
  "Es wird bestätigt, dass über die in der Gesamtsumme enthaltenen Zuwendungen keine weiteren Bestätigungen, weder formelle Zuwendungsbestätigungen noch Beitragsquittungen oder Ähnliches ausgestellt wurden und werden.";
export const COLLECTIVE_WAIVER_NOTE =
  "Ob es sich um den Verzicht auf Erstattung von Aufwendungen handelt, ist der Anlage zur Sammelbestätigung zu entnehmen.";
export const SIGNATURE_CAPTION = "(Ort, Datum und Unterschrift des Zuwendungsempfängers)";
export const LIABILITY_NOTE =
  "Wer vorsätzlich oder grob fahrlässig eine unrichtige Zuwendungsbestätigung erstellt oder veranlasst, dass Zuwendungen nicht zu den in der Zuwendungsbestätigung angegebenen steuerbegünstigten Zwecken verwendet werden, haftet für die entgangene Steuer (§ 10b Abs. 4 EStG, § 9 Abs. 3 KStG, § 9 Nr. 5 GewStG).";
export const RECOGNITION_NOTE =
  "Diese Bestätigung wird nicht als Nachweis für die steuerliche Berücksichtigung der Zuwendung anerkannt, wenn das Datum des Freistellungsbescheides länger als 5 Jahre bzw. das Datum der Feststellung der Einhaltung der satzungsmäßigen Voraussetzungen nach § 60a Abs. 1 AO länger als 3 Jahre seit Ausstellung des Bescheides zurückliegt (§ 63 Abs. 5 AO).";

/** Herkunft einer Sachspende (Anlage 4) – der zutreffende Satz wird angekreuzt. */
export const IN_KIND_ORIGIN_SENTENCE: Record<InKindOrigin, string> = {
  BUSINESS:
    "Die Sachzuwendung stammt nach den Angaben des Zuwendenden aus dem Betriebsvermögen. Die Zuwendung wurde nach dem Wert der Entnahme (ggf. mit dem niedrigeren gemeinen Wert) und nach der Umsatzsteuer, die auf die Entnahme entfällt, bewertet.",
  PRIVATE: "Die Sachzuwendung stammt nach den Angaben des Zuwendenden aus dem Privatvermögen.",
  UNKNOWN:
    "Der Zuwendende hat trotz Aufforderung keine Angaben zur Herkunft der Sachzuwendung gemacht.",
};
export const VALUATION_DOCS_SENTENCE =
  "Geeignete Unterlagen, die zur Wertermittlung gedient haben, z. B. Rechnung, Gutachten, liegen vor.";

// ---------------------------------------------------------------------------------------------
// Das Dokument
// ---------------------------------------------------------------------------------------------

export interface ReceiptDocumentInput {
  kind: ReceiptDocumentKind;
  /** „ZB-2026-0007“ */
  label: string;
  issuer: { name: string; addressLines: string[] };
  donor: { name: string; addressLines: string[] };
  issuedOn: Date;
  /** Ort für „Ort, Datum“ (Sitz des Vereins). */
  place: string;
  tax: ReceiptTax;
  totalCents: number;
  /** Einzeln (Geld/Aufwand, Sach): Tag der Zuwendung. */
  receivedOn?: Date;
  /** Einzeln Geld: Aufwandsspende (Verzicht auf Erstattung)? */
  waiver?: boolean;
  /** Sachspende. */
  inKind?: { description: string; origin: InKindOrigin; valuationDocs: boolean };
  /** Sammelbestätigung: Zeitraum und alle Zuwendungen. */
  period?: { from: Date; to: Date };
  items?: { receivedOn: Date; amountCents: number; waiver: boolean }[];
}

const ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
export const escapeHtml = (value: string): string => value.replace(/[&<>"']/g, (c) => ESCAPES[c]!);

const CHECKED = "☒";
const UNCHECKED = "☐";

const p = (text: string, className?: string) =>
  `<p${className ? ` class="${className}"` : ""}>${escapeHtml(text)}</p>`;
const lines = (values: string[]) => values.map((value) => p(value)).join("");
const labelled = (label: string, body: string, className = "zb-box") =>
  `<div class="${className}">${p(label, "zb-label")}${body}</div>`;
/** Angekreuzter Satz (die Muster sehen Kästchen vor; gedruckt wird nur, was zutrifft). */
const check = (text: string) =>
  `<p class="zb-check"><span class="zb-mark" aria-hidden="true">${CHECKED}</span><span>${escapeHtml(text)}</span></p>`;

/**
 * Das Doppel als HTML (nur Klassen `zb-…`, keine Stile – die Druckansicht gestaltet sie). Erste Seite = die Bestätigung
 * (höchstens DIN A4); bei der Sammelbestätigung folgt die „Anlage zur Sammelbestätigung“ auf einem eigenen Blatt.
 */
export function buildReceiptDocument(input: ReceiptDocumentInput): string {
  const { kind, tax } = input;
  const amount = formatEuroFromCents(input.totalCents);
  const words = amountInWords(input.totalCents);
  const parts: string[] = [];

  parts.push(
    labelled(
      "Aussteller (Bezeichnung und Anschrift der steuerbegünstigten Einrichtung)",
      lines([input.issuer.name, ...input.issuer.addressLines]),
      "zb-box zb-issuer",
    ),
    p(`Nr. ${input.label}`, "zb-number"),
    `<h2 class="zb-title">${escapeHtml(RECEIPT_TITLE[kind])}</h2>`,
    p(RECEIPT_SUBTITLE, "zb-subtitle"),
    labelled(
      "Name und Anschrift des Zuwendenden:",
      lines([input.donor.name, ...input.donor.addressLines]),
      "zb-box zb-donor",
    ),
  );

  const amountLabel =
    kind === "IN_KIND"
      ? "Wert der Zuwendung – in Ziffern –"
      : kind === "COLLECTIVE"
        ? "Gesamtbetrag der Zuwendung – in Ziffern –"
        : "Betrag der Zuwendung – in Ziffern –";
  const dateCell =
    kind === "COLLECTIVE"
      ? labelled(
          "Zeitraum der Sammelbestätigung:",
          p(`${formatCalendarDate(input.period!.from)} – ${formatCalendarDate(input.period!.to)}`),
          "zb-cell",
        )
      : labelled("Tag der Zuwendung:", p(formatCalendarDate(input.receivedOn!)), "zb-cell");
  parts.push(
    `<div class="zb-row">${labelled(amountLabel, p(amount), "zb-cell")}${labelled("– in Buchstaben –", p(words), "zb-cell zb-words")}${dateCell}</div>`,
  );

  if (kind === "MONEY")
    parts.push(
      `<p class="zb-waiver"><span>Es handelt sich um den Verzicht auf Erstattung von Aufwendungen</span><span class="zb-choice">Ja <span class="zb-mark" aria-hidden="true">${input.waiver ? CHECKED : UNCHECKED}</span></span><span class="zb-choice">Nein <span class="zb-mark" aria-hidden="true">${input.waiver ? UNCHECKED : CHECKED}</span></span><span class="sr-only">${input.waiver ? "Ja" : "Nein"} ist angekreuzt.</span></p>`,
    );

  if (kind === "IN_KIND") {
    const inKind = input.inKind!;
    parts.push(
      labelled(
        "Genaue Bezeichnung der Sachzuwendung mit Alter, Zustand, Kaufpreis usw.",
        p(inKind.description),
      ),
      check(IN_KIND_ORIGIN_SENTENCE[inKind.origin]),
    );
    if (inKind.origin !== "BUSINESS" && inKind.valuationDocs)
      parts.push(check(VALUATION_DOCS_SENTENCE));
  }

  parts.push(check(exemptionSentence(tax)));

  const use = [
    p(`Es wird bestätigt, dass die Zuwendung nur zur Förderung ${tax.purposes} verwendet wird.`),
  ];
  if (kind !== "IN_KIND" && !tax.membershipFeesDeductible)
    use.push(p(MEMBERSHIP_HEADING, "zb-strong"), check(MEMBERSHIP_SENTENCE));
  parts.push(`<div class="zb-box zb-use">${use.join("")}</div>`);

  if (kind === "COLLECTIVE") parts.push(p(COLLECTIVE_NO_OTHER_RECEIPTS), p(COLLECTIVE_WAIVER_NOTE));

  parts.push(
    `<div class="zb-sign">${p(`${input.place}, ${formatCalendarDate(input.issuedOn)}`, "zb-sign-place")}${p(SIGNATURE_CAPTION, "zb-sign-caption")}</div>`,
    `<div class="zb-notes">${p("Hinweis:", "zb-strong")}${p(LIABILITY_NOTE)}${p(RECOGNITION_NOTE)}</div>`,
  );

  const pages = [`<section class="zb-page">${parts.join("")}</section>`];

  if (kind === "COLLECTIVE") {
    const rows = input
      .items!.map(
        (item) =>
          `<tr><td>${escapeHtml(formatCalendarDate(item.receivedOn))}</td><td>Geldzuwendung</td><td>${item.waiver ? "ja" : "nein"}</td><td class="zb-num">${escapeHtml(formatEuroFromCents(item.amountCents))}</td></tr>`,
      )
      .join("");
    pages.push(
      `<section class="zb-page zb-annex"><h2 class="zb-title">Anlage zur Sammelbestätigung</h2>${p(`Nr. ${input.label} · ${input.donor.name}`, "zb-number")}<table class="zb-table"><thead><tr><th scope="col">Datum der Zuwendung</th><th scope="col">Art der Zuwendung (Geldzuwendung/Mitgliedsbeitrag)</th><th scope="col">Verzicht auf die Erstattung von Aufwendungen (ja/nein)</th><th scope="col" class="zb-num">Betrag</th></tr></thead><tbody>${rows}</tbody><tfoot><tr><th scope="row" colspan="3">Gesamtsumme</th><td class="zb-num">${escapeHtml(amount)}</td></tr></tfoot></table></section>`,
    );
  }
  return `<div class="zb">${pages.join("")}</div>`;
}
