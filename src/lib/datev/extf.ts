import { berlinParts } from "@/lib/dates";
import { toCp1252Text } from "./cp1252";

/**
 * DATEV-Format „EXTF Buchungsstapel“ (ADR-0024) – reine Funktionen, ohne Datenbank und ohne Server-Code. Aufbau der Datei:
 * Zeile 1 Kopfzeile (31 Felder), Zeile 2 Überschriften (125 Spalten), ab Zeile 3 je Buchungssatz eine Zeile mit 125 Feldern.
 * Semikolon als Trenner, keins am Zeilenende, CR/LF nach jeder Zeile. Textfelder stehen immer in Anführungszeichen (leer als
 * `""`), leere Zahl-, Datums- und Ja/Nein-Felder bleiben ganz leer. Header-Version 700, Kategorie 21, Formatversion 13.
 * Die Datei wird danach mit `encodeCp1252` in Windows-1252 geschrieben (ohne BOM).
 */

/** Höchstens so viele Buchungssätze fasst eine DATEV-Datei. */
export const EXTF_MAX_ROWS = 99_999;

/** Die 125 Überschriften – wörtlich aus der DATEV-Musterdatei, nicht „verbessern“ (auch „Zusatzinformation- Inhalt“ nicht). */
export const EXTF_COLUMNS: readonly string[] = [
  "Umsatz (ohne Soll/Haben-Kz)",
  "Soll/Haben-Kennzeichen",
  "WKZ Umsatz",
  "Kurs",
  "Basis-Umsatz",
  "WKZ Basis-Umsatz",
  "Konto",
  "Gegenkonto (ohne BU-Schlüssel)",
  "BU-Schlüssel",
  "Belegdatum",
  "Belegfeld 1",
  "Belegfeld 2",
  "Skonto",
  "Buchungstext",
  "Postensperre",
  "Diverse Adressnummer",
  "Geschäftspartnerbank",
  "Sachverhalt",
  "Zinssperre",
  "Beleglink",
  ...Array.from({ length: 8 }, (_, i) => [
    `Beleginfo - Art ${i + 1}`,
    `Beleginfo - Inhalt ${i + 1}`,
  ]).flat(),
  "KOST1 - Kostenstelle",
  "KOST2 - Kostenstelle",
  "Kost-Menge",
  "EU-Land u. UStID (Bestimmung)",
  "EU-Steuersatz (Bestimmung)",
  "Abw. Versteuerungsart",
  "Sachverhalt L+L",
  "Funktionsergänzung L+L",
  "BU 49 Hauptfunktionstyp",
  "BU 49 Hauptfunktionsnummer",
  "BU 49 Funktionsergänzung",
  ...Array.from({ length: 20 }, (_, i) => [
    `Zusatzinformation - Art ${i + 1}`,
    `Zusatzinformation- Inhalt ${i + 1}`,
  ]).flat(),
  "Stück",
  "Gewicht",
  "Zahlweise",
  "Forderungsart",
  "Veranlagungsjahr",
  "Zugeordnete Fälligkeit",
  "Skontotyp",
  "Auftragsnummer",
  "Buchungstyp",
  "USt-Schlüssel (Anzahlungen)",
  "EU-Land (Anzahlungen)",
  "Sachverhalt L+L (Anzahlungen)",
  "EU-Steuersatz (Anzahlungen)",
  "Erlöskonto (Anzahlungen)",
  "Herkunft-Kz",
  "Buchungs GUID",
  "KOST-Datum",
  "SEPA-Mandatsreferenz",
  "Skontosperre",
  "Gesellschaftername",
  "Beteiligtennummer",
  "Identifikationsnummer",
  "Zeichnernummer",
  "Postensperre bis",
  "Bezeichnung SoBil-Sachverhalt",
  "Kennzeichen SoBil-Buchung",
  "Festschreibung",
  "Leistungsdatum",
  "Datum Zuord. Steuerperiode",
  "Fälligkeit",
  "Generalumkehr (GU)",
  "Steuersatz",
  "Land",
  "Abrechnungsreferenz",
  "BVV-Position",
  "EU-Land u. UStID (Ursprung)",
  "EU-Steuersatz (Ursprung)",
  "Abw. Skontokonto",
];

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

/**
 * Textspalten (1-basiert): Ein leeres Feld steht hier als `""`, in allen anderen Spalten bleibt es ganz leer. Es sind genau
 * die Felder, die das Ruby-Gem `ledermann/datev` (`booking.rb`) als `:string` führt; die DATEV-Musterzeile schreibt sie leer
 * als `""`.
 */
export const EXTF_TEXT_COLUMNS: ReadonlySet<number> = new Set([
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
]);

export interface ExtfHeader {
  /** Beraternummer der Kanzlei (1001–9999999). */
  consultant: number;
  /** Mandantennummer (1–99999). */
  client: number;
  /** Kalenderjahr des Stapels; das Wirtschaftsjahr beginnt am 1. Januar. */
  year: number;
  /** Sachkontenlänge (4–8). */
  accountLength: number;
  /** „Datum von“ / „Datum bis“ als Kalendertage (UTC-Mitternacht, wie `@db.Date`). */
  from: Date;
  to: Date;
  /** Zeitpunkt der Erzeugung – hereingereicht, damit Tests einen festen Wert haben. */
  createdAt: Date;
}

export interface ExtfRow {
  /** Umsatz in Cent, immer positiv (die Richtung steht in `side`). */
  amountCents: number;
  /** Soll/Haben bezogen auf `account`. */
  side: "S" | "H";
  /** Konto und Gegenkonto: nur Ziffern; führende Nullen fallen im Export weg („0920“ → „920“). */
  account: string;
  contraAccount: string;
  /** Belegdatum als Kalendertag (UTC-Mitternacht); in die Datei kommt nur TTMM, das Jahr steht im Kopf. */
  date: Date;
  /** Belegfeld 1 (Buchungsnummer) und Belegfeld 2 (Nummer des Originals bzw. der Partnerbuchung). */
  doc1: string;
  doc2?: string;
  /** Buchungstext, wird bereinigt und auf 60 Zeichen gekürzt. */
  text: string;
  /** Kostenstelle 1 (im SKR 42 der steuerliche Bereich). */
  kost1?: string;
}

const pad = (value: number, width = 2) => String(value).padStart(width, "0");

/** Kalendertag (UTC-Mitternacht) als „JJJJMMTT“. */
const ymd = (date: Date) =>
  `${pad(date.getUTCFullYear(), 4)}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}`;

/** Textfeld: in Anführungszeichen, enthaltene verdoppelt. */
const quote = (text: string) => `"${text.replaceAll('"', '""')}"`;

/**
 * Belegfeld: nur Buchstaben, Ziffern und `$ & % * + - /` – alles andere (Leerzeichen, Umlaute, Punkte) fällt weg; danach auf
 * `max` Zeichen gekürzt (Belegfeld 1: 36, Belegfeld 2: 12).
 */
export function sanitizeDocField(text: string, max: number): string {
  return text.replace(/[^A-Za-z0-9$&%*+\-/]/g, "").slice(0, max);
}

/** Zeichen, die Windows-1252 nicht kennt, die VereinsFlow aber selbst schreibt („Umbuchung Barkasse → Girokonto“). */
const PLAIN: Record<string, string> = { "→": "->", "←": "<-", "−": "-" };

/**
 * Buchungstext für Feld 14, in fester Reihenfolge:
 *  1. Steuerzeichen und Umbrüche (auch Tab, U+0085, U+2028, U+2029) werden zu Leerzeichen, mehrere Leerzeichen zu einem,
 *     Ränder weg.
 *  2. Pfeile und das typografische Minus werden zu „->“, „<-“ und „-“; was Windows-1252 sonst nicht kennt, wird „?“.
 *  3. Beginnt der Text mit `=`, `+`, `-` oder `@`, kommt ein Leerzeichen davor: Öffnet die Kanzlei die Datei doch einmal in
 *     einer Tabellenkalkulation, ist das keine Formel. Ein Hochkomma (wie in den CSV-Exporten) würde den Text in DATEV
 *     verfälschen. Danach wird nicht mehr getrimmt.
 *  4. Auf 60 Zeichen gekürzt (nach Codepunkten).
 * Anführungszeichen verdoppelt erst `extfRowLine` beim Schreiben – sie zählen in DATEV als ein Zeichen.
 */
export function sanitizeBookingText(text: string): string {
  let clean = text
    .replace(/[\p{Cc}\u2028\u2029]/gu, " ")
    .replace(/ {2,}/g, " ")
    .trim();
  clean = toCp1252Text(clean.replace(/[→←−]/g, (char) => PLAIN[char]!));
  if (/^[=+\-@]/.test(clean)) clean = ` ${clean}`;
  return Array.from(clean).slice(0, 60).join("");
}

/** Kontonummer für die Datei: ohne führende Nullen, 1–9 Ziffern, nicht null. */
function accountField(account: string, what: string): string {
  const digits = account.replace(/^0+/, "");
  if (!/^\d{1,9}$/.test(digits))
    throw new Error(`DATEV: ${what} „${account}“ ist keine Kontonummer.`);
  return digits;
}

/** Kopfzeile (31 Felder). Festschreibung (Feld 21) ist immer ausdrücklich 0 – leer hieße in DATEV „festgeschrieben“. */
export function extfHeaderLine(header: ExtfHeader): string {
  const created = berlinParts(header.createdAt);
  const createdAt =
    `${pad(created.year, 4)}${pad(created.month)}${pad(created.day)}` +
    `${pad(created.hour)}${pad(created.minute)}` +
    // Sekunden und Millisekunden sind in jeder Zeitzone gleich – `berlinParts` liefert sie nicht.
    `${pad(header.createdAt.getUTCSeconds())}${pad(header.createdAt.getUTCMilliseconds(), 3)}`;
  const fields = [
    quote("EXTF"), // 1 Kennzeichen
    "700", // 2 Versionsnummer
    "21", // 3 Formatkategorie
    quote("Buchungsstapel"), // 4 Formatname
    "13", // 5 Formatversion
    createdAt, // 6 Erzeugt am
    "", // 7 Importiert
    quote("VF"), // 8 Herkunft
    quote(""), // 9 Exportiert von
    quote(""), // 10 Importiert von
    String(header.consultant), // 11 Beraternummer
    String(header.client), // 12 Mandantennummer
    `${pad(header.year, 4)}0101`, // 13 Wirtschaftsjahresbeginn
    String(header.accountLength), // 14 Sachkontenlänge
    ymd(header.from), // 15 Datum von
    ymd(header.to), // 16 Datum bis
    quote(`Kassenbuch ${header.year}`), // 17 Bezeichnung
    quote(""), // 18 Diktatkürzel
    "1", // 19 Buchungstyp (1 = Finanzbuchführung)
    "0", // 20 Rechnungslegungszweck
    "0", // 21 Festschreibung
    quote("EUR"), // 22 Währung
    "", // 23 reserviert
    quote(""), // 24 Derivatskennzeichen
    "", // 25 reserviert
    "", // 26 reserviert
    quote(""), // 27 Sachkontenrahmen (bewusst leer)
    "", // 28 ID der Branchenlösung
    "", // 29 reserviert
    quote(""), // 30 reserviert
    quote(""), // 31 Anwendungsinformation
  ];
  return fields.join(";");
}

/** Eine Datenzeile (125 Felder). Wirft bei Betrag ≤ 0, bei Konto = Gegenkonto und bei einer falschen Feldzahl. */
export function extfRowLine(row: ExtfRow): string {
  if (!Number.isInteger(row.amountCents) || row.amountCents <= 0)
    throw new Error("DATEV: Der Umsatz einer Buchungszeile muss größer als 0 sein.");
  const account = accountField(row.account, "Konto");
  const contraAccount = accountField(row.contraAccount, "Gegenkonto");
  if (account === contraAccount)
    throw new Error(`DATEV: Konto und Gegenkonto sind gleich (${account}).`);

  // Index = Feldnummer; Zahlfelder als fertiger Text, Textfelder roh (werden unten umschlossen).
  const values = new Map<number, string>([
    [1, `${Math.floor(row.amountCents / 100)},${pad(row.amountCents % 100)}`],
    [2, row.side],
    [3, "EUR"],
    [7, account],
    [8, contraAccount],
    [10, `${pad(row.date.getUTCDate())}${pad(row.date.getUTCMonth() + 1)}`],
    [11, sanitizeDocField(row.doc1, 36)],
    [12, sanitizeDocField(row.doc2 ?? "", 12)],
    [14, sanitizeBookingText(row.text)],
    [37, (row.kost1 ?? "").replace(/[^A-Za-z0-9_ ]/g, "").slice(0, 36)],
    [114, "0"],
  ]);
  const fields = EXTF_COLUMNS.map((_, index) => {
    const column = index + 1;
    const value = values.get(column) ?? "";
    return EXTF_TEXT_COLUMNS.has(column) ? quote(value) : value;
  });
  if (fields.length !== 125) throw new Error("DATEV: Eine Datenzeile braucht genau 125 Felder.");
  return fields.join(";");
}

/** Die ganze Datei als Text: Kopfzeile, Überschriften, Datenzeilen – jede mit CR/LF abgeschlossen. */
export function buildExtf(header: ExtfHeader, rows: readonly ExtfRow[]): string {
  if (rows.length > EXTF_MAX_ROWS)
    throw new Error("Der Export hat zu viele Buchungen für eine DATEV-Datei.");
  return [extfHeaderLine(header), EXTF_COLUMNS.join(";"), ...rows.map(extfRowLine)]
    .map((line) => `${line}\r\n`)
    .join("");
}
