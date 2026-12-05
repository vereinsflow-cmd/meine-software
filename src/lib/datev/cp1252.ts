/**
 * Windows-1252 für den DATEV-Export (ADR-0024): DATEV liest EXTF-Dateien in diesem Zeichensatz, ohne BOM. Eigener Kodierer,
 * weil `TextEncoder` nur UTF-8 schreibt. Was sich nicht abbilden lässt (Emoji, kyrillische Buchstaben …), wird zu „?“ – ein
 * Zeichen je Codepunkt, damit Längengrenzen (Buchungstext 60 Zeichen) vor und nach dem Kodieren gleich zählen.
 */

/** Die 27 Zeichen des Bereichs 0x80–0x9F (0x81, 0x8D, 0x8F, 0x90 und 0x9D sind in Windows-1252 nicht belegt). */
const HIGH: Record<string, number> = {
  "€": 0x80,
  "‚": 0x82,
  ƒ: 0x83,
  "„": 0x84,
  "…": 0x85,
  "†": 0x86,
  "‡": 0x87,
  ˆ: 0x88,
  "‰": 0x89,
  Š: 0x8a,
  "‹": 0x8b,
  Œ: 0x8c,
  Ž: 0x8e,
  "‘": 0x91,
  "’": 0x92,
  "“": 0x93,
  "”": 0x94,
  "•": 0x95,
  "–": 0x96,
  "—": 0x97,
  "˜": 0x98,
  "™": 0x99,
  š: 0x9a,
  "›": 0x9b,
  œ: 0x9c,
  ž: 0x9e,
  Ÿ: 0x9f,
};

const QUESTION_MARK = 0x3f;

/** Byte eines Zeichens (ein Codepunkt) in Windows-1252 oder `null`, wenn es dort nicht vorkommt. */
function byteOf(char: string): number | null {
  const code = char.codePointAt(0)!;
  if (code <= 0x7f || (code >= 0xa0 && code <= 0xff)) return code;
  return HIGH[char] ?? null;
}

/** Text als Windows-1252-Bytes, ohne BOM. Zusammengesetzte Zeichen („a“ + Trema) werden vorher zu einem (NFC). */
export function encodeCp1252(text: string): Uint8Array {
  const chars = Array.from(text.normalize("NFC"));
  const bytes = new Uint8Array(chars.length);
  chars.forEach((char, index) => {
    bytes[index] = byteOf(char) ?? QUESTION_MARK;
  });
  return bytes;
}

/** Dieselbe Ersetzung als Text: Was `encodeCp1252` zu „?“ machte, steht hier schon als „?“ – fürs Bereinigen vor dem Kürzen. */
export function toCp1252Text(text: string): string {
  return Array.from(text.normalize("NFC"), (char) => (byteOf(char) === null ? "?" : char)).join("");
}
