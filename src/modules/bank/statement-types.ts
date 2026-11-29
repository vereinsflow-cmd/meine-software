/**
 * Ein eingelesener Kontoauszug – unabhängig vom Format (camt.053 oder CSV der Bank). Beträge in Cent mit Vorzeichen
 * (+ Gutschrift, − Belastung), Tage als „JJJJ-MM-TT“.
 */

export interface ParsedRow {
  bookingDate: string;
  valueDate?: string;
  amountCents: number;
  /** Name des Gegenübers (Zahler bzw. Empfänger). */
  name?: string;
  /** IBAN des Gegenübers (ohne Leerzeichen, geprüft). */
  iban?: string;
  purpose?: string;
  bankText?: string;
  endToEndId?: string;
  mandateReference?: string;
  creditorId?: string;
  returnReason?: string;
  /** Kontostand nach diesem Umsatz (nur CSV, falls die Bank ihn mitliefert). */
  balanceAfterCents?: number;
}

export interface ParsedStatement {
  format: "CAMT053" | "CSV";
  /** IBAN des eigenen Kontos laut Datei. */
  iban?: string;
  rows: ParsedRow[];
  /** Kontostand laut Bank am Ende des Auszugs. */
  balance?: { cents: number; date: string };
  /** Hinweise beim Lesen (übersprungene Zeilen, fremde Währung …). */
  warnings: string[];
}

export class StatementError extends Error {}

/** IBAN ohne Leerzeichen in Großbuchstaben – nur, wenn die Prüfziffer stimmt (sonst `undefined`). */
export function normalizeIban(value: string | undefined | null): string | undefined {
  if (!value) return undefined;
  const iban = value.replace(/\s+/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) return undefined;
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  let remainder = 0;
  for (const char of rearranged) {
    const digits = /\d/.test(char) ? char : String(char.charCodeAt(0) - 55);
    for (const digit of digits) remainder = (remainder * 10 + Number(digit)) % 97;
  }
  return remainder === 1 ? iban : undefined;
}

/** „DE89 •••• 3000“ – genug zum Wiedererkennen, ohne die Kontonummer zu zeigen. */
export function maskIban(iban: string): string {
  return `${iban.slice(0, 4)} •••• ${iban.slice(-4)}`;
}

/** Betrag mit Komma oder Punkt („1.234,56“, „-36,00“, „36.00“, „+12,5 EUR“) → Cent; `null`, wenn unlesbar. */
export function parseAmount(value: string | undefined | null): number | null {
  if (!value) return null;
  let text = value.replace(/\s|€|EUR/gi, "");
  if (!text) return null;
  let sign = 1;
  if (text.startsWith("-") || text.startsWith("−")) {
    sign = -1;
    text = text.slice(1);
  } else if (text.startsWith("+")) text = text.slice(1);
  if (text.endsWith("-")) {
    sign = -1;
    text = text.slice(0, -1);
  }
  let normalized: string;
  if (/^\d{1,3}(\.\d{3})*(,\d{1,2})?$/.test(text) || /^\d+(,\d{1,2})?$/.test(text))
    normalized = text.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(,\d{3})*(\.\d{1,2})?$/.test(text) || /^\d+(\.\d{1,2})?$/.test(text))
    normalized = text.replace(/,/g, "");
  else return null;
  const [euros, cents = ""] = normalized.split(".");
  const value100 = Number(euros) * 100 + Number(cents.padEnd(2, "0"));
  if (!Number.isSafeInteger(value100)) return null;
  return sign * value100;
}

/** Tag als „JJJJ-MM-TT“ aus „31.10.2026“, „31.10.26“, „2026-10-31“ oder „31/10/2026“ – sonst `null`. */
export function parseDay(value: string | undefined | null): string | null {
  if (!value) return null;
  const text = value.trim();
  let year: number;
  let month: number;
  let day: number;
  let match = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (match) [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  else {
    match = /^(\d{1,2})[./](\d{1,2})[./](\d{2}|\d{4})$/.exec(text);
    if (!match) return null;
    day = Number(match[1]);
    month = Number(match[2]);
    year = Number(match[3]);
    if (match[3]!.length === 2) year += 2000;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  )
    return null;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Text gekürzt und ohne doppelte Leerzeichen; leer → `undefined`. */
export function cleanText(value: string | undefined | null, max: number): string | undefined {
  if (!value) return undefined;
  const text = value.replace(/\s+/g, " ").trim();
  if (!text) return undefined;
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}
