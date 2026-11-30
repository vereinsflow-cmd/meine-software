/**
 * SEPA-Lastschrift: Prüfungen und Texte – reine Funktionen (Browser und Server), einzeln getestet.
 */

/** Ohne Leerzeichen, groß: „de98 zzz0 9999 9999 99“ → „DE98ZZZ09999999999“. */
export const compactId = (value: string) => value.replace(/\s+/g, "").toUpperCase();

/** Buchstabe → Zahl wie bei der IBAN (A = 10 … Z = 35), dann Rest durch 97. */
function mod97(text: string): number {
  let remainder = 0;
  for (const char of text) {
    const digits = /\d/.test(char) ? char : String(char.charCodeAt(0) - 55);
    for (const digit of digits) remainder = (remainder * 10 + Number(digit)) % 97;
  }
  return remainder;
}

/**
 * Gläubiger-Identifikationsnummer prüfen: Land, zwei Prüfziffern, drei Zeichen Geschäftsbereich (bleiben bei der Prüfung
 * außen vor), dann die nationale Kennung; in Deutschland 18 Zeichen. Prüfziffern wie bei der IBAN über Kennung + Land + „00“.
 */
export function creditorIdValid(value: string): boolean {
  const id = compactId(value);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{3}[A-Z0-9]{1,28}$/.test(id)) return false;
  if (id.startsWith("DE") && id.length !== 18) return false;
  const check = 98 - mod97(`${id.slice(7)}${id.slice(0, 2)}00`);
  return check === Number(id.slice(2, 4));
}

/** Erlaubt in SEPA-Feldern (DK: lateinischer Grundzeichensatz). */
const SEPA_CHARS = /[^A-Za-z0-9/?:().,'+\- ]/g;

/** Text für die SEPA-Datei: Umlaute ausgeschrieben, Akzente weg, Unerlaubtes zu Leerzeichen, höchstens `max` Zeichen. */
export function sepaText(value: string, max: number): string {
  const text = value
    .replace(/Ä/g, "Ae")
    .replace(/Ö/g, "Oe")
    .replace(/Ü/g, "Ue")
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, "+")
    .replace(SEPA_CHARS, " ")
    .replace(/\s+/g, " ")
    .trim();
  return text.slice(0, max).trim();
}

/** Mandatsreferenz: 1–35 Zeichen aus dem SEPA-Zeichensatz, ohne Leerzeichen. */
export const referenceValid = (value: string) => /^[A-Za-z0-9+?/:().,'-]{1,35}$/.test(value);

/** BIC: 8 oder 11 Zeichen. */
export const bicValid = (value: string) =>
  /^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(compactId(value));

/**
 * Ein Mandat verfällt, wenn 36 Monate lang nicht eingezogen wurde (SEPA-Regelwerk) – gezählt ab dem letzten Einzug, ohne
 * Einzug ab der Unterschrift.
 */
export function mandateExpired(
  mandate: { signedOn: Date; lastCollectedOn: Date | null },
  today: Date,
): boolean {
  const since = mandate.lastCollectedOn ?? mandate.signedOn;
  const limit = new Date(
    Date.UTC(since.getUTCFullYear(), since.getUTCMonth() + 36, since.getUTCDate()),
  );
  return today.getTime() > limit.getTime();
}
