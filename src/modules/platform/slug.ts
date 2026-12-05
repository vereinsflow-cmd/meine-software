const UMLAUTS: Record<string, string> = { ä: "ae", ö: "oe", ü: "ue", ß: "ss" };

/** Höchstlänge des Kürzels (wie in `createClubSchema`). */
const MAX_LENGTH = 50;

/**
 * Schlägt aus dem Vereinsnamen ein Kürzel vor: klein geschrieben, Umlaute ausgeschrieben, Akzente weg, die Rechtsform
 * „e. V.“ am Ende weggelassen, alles andere als einzelne Bindestriche – „TSV Musterstadt 1898 e.V.“ → „tsv-musterstadt-1898“.
 * Höchstens 50 Zeichen, dann an einem Bindestrich gekürzt. Das Ergebnis passt zum Muster von `createClubSchema` oder ist leer.
 */
export function suggestSlug(name: string): string {
  const plain = name
    .toLowerCase()
    .replace(/[äöüß]/g, (letter) => UMLAUTS[letter] ?? letter)
    .normalize("NFKD")
    .replace(/\p{M}/gu, "") // Akzente (nach der Zerlegung eigene Zeichen): é → e
    .replace(/\s+e\.?\s?v\.?\s*$/, "");
  const slug = plain.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  if (slug.length <= MAX_LENGTH) return slug;
  const cut = slug.slice(0, MAX_LENGTH + 1);
  const lastHyphen = cut.lastIndexOf("-");
  return (lastHyphen > 0 ? cut.slice(0, lastHyphen) : slug.slice(0, MAX_LENGTH)).replace(/-+$/, "");
}
