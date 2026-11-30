import Papa from "papaparse";
import {
  StatementError,
  cleanText,
  normalizeIban,
  parseAmount,
  parseDay,
  type ParsedRow,
  type ParsedStatement,
} from "./statement-types";

/**
 * Kontoauszug als CSV der Bank. Jede Bank hat ihr eigenes Format (Sparkasse „CSV-CAMT“, Volksbank, DKB, ING, Commerzbank,
 * Postbank …) – erkannt wird es an den Spaltennamen der Kopfzeile, die auch hinter einigen Vorspann-Zeilen stehen darf.
 * Beträge mit Vorzeichen oder getrennt nach Soll/Haben bzw. mit „S“/„H“; vorgemerkte Umsätze bleiben draußen.
 */

const MAX_ROWS = 20_000;

/** Spaltenname vergleichbar machen: klein, Umlaute ausgeschrieben, nur Buchstaben und Ziffern. */
export function headerKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .replace(/[^a-z0-9]/g, "");
}

type Field =
  | "date"
  | "valueDate"
  | "amount"
  | "debit"
  | "credit"
  | "indicator"
  | "name"
  | "payer"
  | "payee"
  | "iban"
  | "purpose"
  | "bankText"
  | "balance"
  | "currency"
  | "mandate"
  | "creditor"
  | "endToEnd"
  | "status"
  | "ownIban";

/** Spaltennamen je Feld (schon als `headerKey`) – genau gleich; die Reihenfolge entscheidet bei mehreren Treffern. */
const EXACT: Record<Field, string[]> = {
  date: ["buchungstag", "buchungsdatum", "datum", "buchung", "tag"],
  valueDate: ["valutadatum", "valuta", "wertstellung", "wertstellungsdatum", "wert"],
  amount: ["betrag", "umsatz", "betrageur", "betragineur", "umsatzineur", "betragwaehrung"],
  debit: ["soll", "sollbetrag", "ausgang", "belastung"],
  credit: ["haben", "habenbetrag", "eingang", "gutschrift"],
  indicator: ["sollhaben", "sh"],
  // Gegenüber in einer Spalte (Sparkasse, Volksbank, ING, Postbank …).
  name: [
    "beguenstigterzahlungspflichtiger",
    "namezahlungsbeteiligter",
    "auftraggeberzahlungsempfaenger",
    "auftraggeberempfaenger",
    "auftraggeberbeguenstigter",
    "beguenstigterauftraggeber",
    "zahlungspflichtigerzahlungsempfaenger",
    "name",
  ],
  // Getrennt nach Richtung (DKB): wer zahlt bzw. wer empfängt – das Gegenüber hängt vom Vorzeichen ab.
  payer: ["zahlungspflichtiger", "zahlungspflichtigerin", "auftraggeber"],
  payee: ["zahlungsempfaengerin", "zahlungsempfaenger", "empfaenger", "beguenstigter"],
  iban: [
    "kontonummeriban",
    "ibanzahlungsbeteiligter",
    "ibanauftraggeberkonto",
    "ibangegenkonto",
    "iban",
    "kontonummer",
  ],
  purpose: ["verwendungszweck", "vorgangverwendungszweck", "buchungsdetails", "verwendungszweck1"],
  bankText: ["buchungstext", "umsatzart", "umsatztyp", "vorgang", "buchungsart", "transaktionstyp"],
  balance: ["saldonachbuchung", "saldo", "kontostand"],
  currency: ["waehrung", "wahrung", "currency"],
  mandate: ["mandatsreferenz"],
  creditor: ["glaeubigerid", "glaubigerid", "glaeubigeridentifikation"],
  endToEnd: ["kundenreferenzendtoend", "endtoendreferenz", "kundenreferenz"],
  // „Info“ bei der Sparkasse („Umsatz gebucht“ / „Umsatz vorgemerkt“).
  status: ["status", "info"],
  ownIban: ["auftragskonto", "ibanauftragskonto"],
};

function findColumns(header: string[]): Partial<Record<Field, number>> {
  const keys = header.map(headerKey);
  const columns: Partial<Record<Field, number>> = {};
  const taken = new Set<number>();
  for (const field of Object.keys(EXACT) as Field[]) {
    for (const candidate of EXACT[field]) {
      const index = keys.findIndex((key, i) => key === candidate && !taken.has(i));
      if (index !== -1) {
        columns[field] = index;
        taken.add(index);
        break;
      }
    }
  }
  return columns;
}

/** Ist das die Kopfzeile? Ein Datum und ein Betrag (bzw. Soll/Haben) müssen erkennbar sein. */
function headerLike(columns: Partial<Record<Field, number>>): boolean {
  return (
    columns.date !== undefined &&
    (columns.amount !== undefined || (columns.debit !== undefined && columns.credit !== undefined))
  );
}

export function parseBankCsv(text: string): ParsedStatement {
  const parsed = Papa.parse<string[]>(text.replace(/^﻿/, ""), {
    delimitersToGuess: [";", ",", "\t"],
    skipEmptyLines: "greedy",
  });
  const data = parsed.data;
  if (data.length === 0) throw new StatementError("Die CSV-Datei ist leer.");
  if (data.length > MAX_ROWS) throw new StatementError("Die CSV-Datei hat zu viele Zeilen.");

  let headerIndex = -1;
  let columns: Partial<Record<Field, number>> = {};
  for (let i = 0; i < Math.min(data.length, 40); i++) {
    const candidate = findColumns(data[i]!);
    if (headerLike(candidate)) {
      headerIndex = i;
      columns = candidate;
      break;
    }
  }
  if (headerIndex === -1)
    throw new StatementError(
      "In der CSV-Datei fehlen Spalten für Buchungstag und Betrag. Nutze den Export „CSV“ bzw. „CSV-CAMT“ deiner Bank – oder camt.053 (XML).",
    );

  // Vorspann (z. B. DKB): eigene IBAN und Kontostand.
  let iban: string | undefined;
  let balance: ParsedStatement["balance"];
  for (const row of data.slice(0, headerIndex)) {
    const line = row.join(" ");
    iban ??= normalizeIban(/\b([A-Z]{2}\d{2}(?:\s?[A-Z0-9]{2,4}){3,8})\b/.exec(line)?.[1]);
    const stand =
      /kontostand\s+(?:vom|am)\s+(\d{1,2}\.\d{1,2}\.\d{2,4})\D*?([-+]?[\d.]+,\d{2})/i.exec(line);
    if (stand) {
      const day = parseDay(stand[1]);
      const cents = parseAmount(stand[2]);
      if (day && cents !== null) balance = { cents, date: day };
    }
  }

  const header = data[headerIndex]!;
  const purposeColumns = header
    .map((name, index) => ({ key: headerKey(name), index }))
    .filter(({ key }) => /^verwendungszweck\d*$/.test(key) || key === "vorgangverwendungszweck")
    .map(({ index }) => index);
  const cell = (row: string[], field: Field) =>
    columns[field] === undefined ? undefined : row[columns[field]!]?.trim() || undefined;

  const warnings: string[] = [];
  const rows: ParsedRow[] = [];
  let pending = 0;
  let unreadable = 0;
  let foreign = 0;
  data.slice(headerIndex + 1).forEach((row) => {
    if (row.every((value) => !value?.trim())) return;
    const status = headerKey(cell(row, "status") ?? "");
    if (status && (status.includes("vorgemerkt") || status.includes("pending"))) {
      pending++;
      return;
    }
    const bookingDate = parseDay(cell(row, "date"));
    let amountCents = columns.amount !== undefined ? parseAmount(cell(row, "amount")) : null;
    if (amountCents !== null) {
      const indicator = (cell(row, "indicator") ?? "").toUpperCase();
      if (indicator.startsWith("S")) amountCents = -Math.abs(amountCents);
      if (indicator.startsWith("H")) amountCents = Math.abs(amountCents);
    } else if (columns.debit !== undefined || columns.credit !== undefined) {
      // Getrennte Spalten Soll/Haben (auch, wenn „Betrag“ leer bleibt).
      const debit = parseAmount(cell(row, "debit"));
      const credit = parseAmount(cell(row, "credit"));
      amountCents =
        debit === null && credit === null ? null : Math.abs(credit ?? 0) - Math.abs(debit ?? 0);
    }
    if (!bookingDate || amountCents === null) {
      unreadable++;
      return;
    }
    const currency = (cell(row, "currency") ?? "EUR").toUpperCase();
    if (currency !== "EUR" && currency !== "€") {
      foreign++;
      return;
    }
    if (amountCents === 0) return;
    const purpose =
      purposeColumns.length > 0
        ? purposeColumns
            .map((index) => row[index]?.trim() ?? "")
            .filter(Boolean)
            .join(" ")
        : cell(row, "purpose");
    iban ??= normalizeIban(cell(row, "ownIban"));
    const balanceAfter = parseAmount(cell(row, "balance"));
    rows.push({
      bookingDate,
      valueDate: parseDay(cell(row, "valueDate")) ?? undefined,
      amountCents,
      name: cleanText(
        cell(row, "name") ??
          (amountCents > 0
            ? (cell(row, "payer") ?? cell(row, "payee"))
            : (cell(row, "payee") ?? cell(row, "payer"))),
        140,
      ),
      iban: normalizeIban(cell(row, "iban")),
      purpose: cleanText(purpose, 500),
      bankText: cleanText(cell(row, "bankText"), 100),
      endToEndId: (() => {
        const value = cleanText(cell(row, "endToEnd"), 70);
        return value && value !== "NOTPROVIDED" ? value : undefined;
      })(),
      mandateReference: cleanText(cell(row, "mandate"), 70),
      creditorId: cleanText(cell(row, "creditor"), 70),
      balanceAfterCents: balanceAfter ?? undefined,
    });
  });
  if (pending > 0)
    warnings.push(
      `${pending} vorgemerkte ${pending === 1 ? "Umsatz wurde" : "Umsätze wurden"} übersprungen – sie kommen mit dem nächsten Auszug.`,
    );
  if (unreadable > 0)
    warnings.push(
      `${unreadable} ${unreadable === 1 ? "Zeile ließ" : "Zeilen ließen"} sich nicht lesen (Datum oder Betrag fehlt).`,
    );
  if (foreign > 0)
    warnings.push(
      `${foreign} ${foreign === 1 ? "Umsatz" : "Umsätze"} in fremder Währung übersprungen.`,
    );

  // Kontostand: „Saldo nach Buchung“ des jüngsten Umsatzes (die Liste steht je nach Bank neueste zuerst oder zuletzt).
  if (!balance && rows.some((row) => row.balanceAfterCents !== undefined)) {
    const newestFirst =
      rows.length > 1 && rows[0]!.bookingDate > rows[rows.length - 1]!.bookingDate;
    const latest = newestFirst ? rows[0]! : rows[rows.length - 1]!;
    if (latest.balanceAfterCents !== undefined)
      balance = { cents: latest.balanceAfterCents, date: latest.bookingDate };
  }
  return {
    format: "CSV",
    iban,
    rows,
    balance,
    warnings,
  };
}
