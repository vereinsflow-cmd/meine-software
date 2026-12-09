/**
 * Adressetiketten (ADR-0026): Anschrift nach DIN 5008 (Name, Straße, PLZ Ort; Land nur, wenn nicht Deutschland) und die
 * Maße der beiden Etikettenbogen. Reine Funktionen – die Komponente `AddressLabels` zeichnet daraus die Druckseiten.
 * Wiederverwendbar für alles, was Post verschickt (z. B. später Rundschreiben): Eingabe ist eine Liste von Empfängern.
 */

export interface LabelRecipient {
  /** Schlüssel für React und die Liste „ohne Anschrift“ (z. B. die Mitglieds-ID). */
  id: string;
  name: string;
  street: string | null;
  postalCode: string | null;
  city: string | null;
  /** ISO-Ländercode (z. B. „DE“) oder Ländername; leer = Deutschland. */
  country: string | null;
}

export interface LabelFormat {
  key: LabelFormatKey;
  label: string;
  columns: number;
  rows: number;
  /** Etikett in Millimetern. */
  width: number;
  height: number;
  /** Seitenränder des A4-Bogens (oben, links) und Abstand zwischen den Spalten in Millimetern. */
  marginTop: number;
  marginLeft: number;
  columnGap: number;
}

export const LABEL_FORMAT_KEYS = ["3x8", "2x7"] as const;
export type LabelFormatKey = (typeof LABEL_FORMAT_KEYS)[number];

/** Die Ränder ergeben sich aus A4 (210 × 297 mm) und den Etikettenmaßen; bitte am eigenen Bogen mit einem Probedruck prüfen. */
export const LABEL_FORMATS: Record<LabelFormatKey, LabelFormat> = {
  "3x8": {
    key: "3x8",
    label: "3 × 8 je Bogen (70 × 37 mm)",
    columns: 3,
    rows: 8,
    width: 70,
    height: 37,
    marginTop: 0.5,
    marginLeft: 0,
    columnGap: 0,
  },
  "2x7": {
    key: "2x7",
    label: "2 × 7 je Bogen (99,1 × 38,1 mm)",
    columns: 2,
    rows: 7,
    width: 99.1,
    height: 38.1,
    marginTop: 15.15,
    marginLeft: 4.65,
    columnGap: 2.5,
  },
};

const COUNTRY_NAMES: Record<string, string> = {
  AT: "ÖSTERREICH",
  CH: "SCHWEIZ",
  NL: "NIEDERLANDE",
  BE: "BELGIEN",
  LU: "LUXEMBURG",
  FR: "FRANKREICH",
  DK: "DÄNEMARK",
  PL: "POLEN",
  CZ: "TSCHECHIEN",
  IT: "ITALIEN",
  ES: "SPANIEN",
};

const clean = (value: string | null | undefined) => (value ?? "").replace(/\s+/g, " ").trim();

/** Ist die Person in Deutschland? Leer, „DE“ und „Deutschland“ zählen dazu. */
function isGermany(country: string): boolean {
  const upper = country.toUpperCase();
  return upper === "" || upper === "DE" || upper === "DEU" || upper === "DEUTSCHLAND";
}

/**
 * Zeilen der Anschrift – oder `null`, wenn sie unvollständig ist (Name, Straße, PLZ oder Ort fehlt). Das Land steht als
 * letzte Zeile in Großbuchstaben, nur außerhalb Deutschlands.
 */
export function addressLines(recipient: LabelRecipient): string[] | null {
  const name = clean(recipient.name);
  const street = clean(recipient.street);
  const postalCode = clean(recipient.postalCode);
  const city = clean(recipient.city);
  if (!name || !street || !postalCode || !city) return null;
  const country = clean(recipient.country);
  const lines = [name, street, `${postalCode} ${city}`];
  if (!isGermany(country))
    lines.push(COUNTRY_NAMES[country.toUpperCase()] ?? country.toUpperCase());
  return lines;
}

export interface LabelPlan {
  /** Je Bogen die Etiketten (Reihenfolge zeilenweise von links nach rechts). */
  pages: { id: string; lines: string[] }[][];
  /** Empfänger ohne vollständige Anschrift (nicht gedruckt). */
  missing: LabelRecipient[];
}

/** Verteilt die Empfänger auf Bögen; `skip` lässt am Anfang Etiketten frei (angebrochener Bogen). */
export function planLabels(
  recipients: readonly LabelRecipient[],
  format: LabelFormat,
  skip = 0,
): LabelPlan {
  const perPage = format.columns * format.rows;
  const free = Math.max(0, Math.min(perPage - 1, Math.floor(skip)));
  const labels: { id: string; lines: string[] }[] = [];
  const missing: LabelRecipient[] = [];
  for (const recipient of recipients) {
    const lines = addressLines(recipient);
    if (lines) labels.push({ id: recipient.id, lines });
    else missing.push(recipient);
  }
  const slots: { id: string; lines: string[] }[] = [
    ...Array.from({ length: labels.length > 0 ? free : 0 }, (_, i) => ({
      id: `frei-${i}`,
      lines: [],
    })),
    ...labels,
  ];
  const pages: { id: string; lines: string[] }[][] = [];
  for (let i = 0; i < slots.length; i += perPage) pages.push(slots.slice(i, i + perPage));
  return { pages, missing };
}
