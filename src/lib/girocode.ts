/**
 * GiroCode (EPC-QR, „Quick Response Code for SEPA Credit Transfer“, EPC069-12) – der Text, den eine Banking-App aus dem
 * QR-Code liest und als fertige Überweisung vorschlägt. Reine Funktion; gezeichnet wird der Code mit `QrCode`.
 *
 * Aufbau (eine Angabe je Zeile, getrennt mit „\n“):
 *
 * ```text
 * BCD            Kennung
 * 002            Version (BIC darf leer sein)
 * 1              Zeichensatz UTF-8
 * SCT            SEPA-Überweisung
 * <BIC>          leer erlaubt
 * <Name>         Empfänger, höchstens 70 Zeichen
 * <IBAN>         ohne Leerzeichen
 * <EUR12.34>     Betrag – leer, wenn keiner vorgegeben ist
 * <Zweck-Code>   leer
 * <Referenz>     strukturierte Referenz – leer (wir nutzen den freien Verwendungszweck)
 * <Text>         Verwendungszweck, höchstens 140 Zeichen
 * ```
 */

export interface GiroCodeInput {
  /** Name des Empfängers (Kontoinhaber). */
  name: string;
  /** IBAN, Leerzeichen sind erlaubt (werden entfernt). */
  iban: string;
  bic?: string | null;
  /** Betrag in Cent; ohne Betrag (oder ≤ 0) trägt die Person ihn selbst ein. */
  amountCents?: number | null;
  /** Verwendungszweck (unstrukturiert). */
  reference: string;
}

export const GIROCODE_NAME_MAX = 70;
export const GIROCODE_REFERENCE_MAX = 140;
/** Höchstbetrag laut Norm: 999.999.999,99 Euro. */
const MAX_CENTS = 99_999_999_999;

/** Zeilenumbrüche und Steuerzeichen würden den Aufbau zerstören – zu Leerzeichen, doppelte Leerzeichen zusammengefasst. */
function clean(value: string, max: number): string {
  const flat = value
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return Array.from(flat).slice(0, max).join("").trim();
}

/**
 * Verwendungszweck auf höchstens {@link GIROCODE_REFERENCE_MAX} Zeichen – zu lang wird an der letzten Trennstelle
 * (Komma oder Leerzeichen) gekürzt, damit keine Beitragsnummer halb übernommen wird.
 */
export function giroCodeReference(value: string): string {
  const full = clean(value, Number.MAX_SAFE_INTEGER);
  const chars = Array.from(full);
  if (chars.length <= GIROCODE_REFERENCE_MAX) return full;
  const head = chars.slice(0, GIROCODE_REFERENCE_MAX + 1).join("");
  const cut = Math.max(head.lastIndexOf(","), head.lastIndexOf(" "));
  const kept = cut > 0 ? head.slice(0, cut) : chars.slice(0, GIROCODE_REFERENCE_MAX).join("");
  return kept.replace(/[\s,]+$/, "");
}

/** Betrag im Format der Norm: „EUR“ und Euro mit Punkt und zwei Nachkommastellen, z. B. `EUR12.34`. */
export function giroCodeAmount(cents: number): string {
  return `EUR${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;
}

/**
 * Text des GiroCodes – oder `null`, wenn keine brauchbare IBAN oder kein Name da ist (dann zeigt die Oberfläche keinen Code).
 */
export function buildGiroCode(input: GiroCodeInput): string | null {
  const iban = input.iban.replace(/\s+/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return null;
  const name = clean(input.name, GIROCODE_NAME_MAX);
  if (!name) return null;
  const bic = (input.bic ?? "").replace(/\s+/g, "").toUpperCase();
  const cents = input.amountCents ?? 0;
  const amount =
    Number.isInteger(cents) && cents > 0 && cents <= MAX_CENTS ? giroCodeAmount(cents) : "";
  return [
    "BCD",
    "002",
    "1",
    "SCT",
    bic,
    name,
    iban,
    amount,
    "",
    "",
    giroCodeReference(input.reference),
  ].join("\n");
}
