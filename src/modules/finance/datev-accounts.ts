import type { CategoryDirection, FinanceAccountKind } from "@/generated/prisma/enums";

/**
 * Kontenvorschläge für den DATEV-Export (ADR-0024) – nur für den SKR 42 (Kontenrahmen für Vereine, „Gültig für 2026“),
 * fünfstellig. Es sind Vorschläge für den Knopf „Vorschläge einsetzen“: Die Kanzlei entscheidet, auf welche Konten gebucht
 * wird. Keines der Konten ist ein Automatikkonto (AM/AV) – DATEV rechnet dort selbst Steuer heraus. Für den SKR 49 gibt es
 * keine Vorschläge (dafür liegt nur eine Sekundärquelle vor). Rein, ohne Server-Code (auch im Formular benutzt).
 */

export const DATEV_CHARTS = ["42", "49"] as const;
export type DatevChart = (typeof DATEV_CHARTS)[number];

export type DatevTarget =
  | { type: "account"; kind: FinanceAccountKind }
  | {
      type: "category";
      systemKey: string | null;
      name: string;
      direction: CategoryDirection;
    };

/** Geldkonten nach Art; für „Sonstiges Konto“ gibt es keinen Vorschlag. */
const ACCOUNT_BY_KIND: Partial<Record<FinanceAccountKind, string>> = {
  CASH: "16000", // Kasse
  BANK: "18000", // Bank
};

/** Programm-Kategorien über ihre Kennung – sie bleibt, auch wenn der Verein die Kategorie umbenennt. */
const CATEGORY_BY_SYSTEM_KEY: Record<string, string> = {
  FEES: "40000", // Echte Mitgliedsbeiträge
  ADMISSION: "40100", // Aufnahmegebühren
  DONATIONS: "40400", // Erträge aus Spenden/Zuwendungen
  OTHER_INCOME: "48300", // Sonstige betriebliche Erträge
  BANK_FEES: "68550", // Nebenkosten des Geldverkehrs
  OTHER_EXPENSE: "63000", // Sonstige betriebliche Aufwendungen
};

/** Die übrigen Startkategorien über ihren unveränderten Namen und die Richtung (`default-categories.ts`). */
const CATEGORY_BY_NAME: Record<string, { direction: CategoryDirection; account: string }> = {
  Zuschüsse: { direction: "INCOME", account: "48280" }, // Zuschüsse von Verbänden und Behörden
  Zinsen: { direction: "INCOME", account: "71000" }, // Sonstige Zinsen und ähnliche Erträge
  Vermietung: { direction: "INCOME", account: "48600" }, // Grundstückserträge
  "Sponsoring und Werbung": { direction: "INCOME", account: "42110" }, // Erlöse aus Werbung
  "Verkauf Speisen und Getränke": { direction: "INCOME", account: "42000" }, // Erlöse
  "Startgelder und Kursgebühren": { direction: "INCOME", account: "42030" }, // Erlöse aus Teilnehmer-/Nutzungsgebühren
  "Hallen- und Platzmiete": { direction: "EXPENSE", account: "63100" }, // Miete, unbewegliche Wirtschaftsgüter
  Übungsleiter: { direction: "EXPENSE", account: "60040" }, // Übungsleiterpauschale
  Sportmaterial: { direction: "EXPENSE", account: "68500" }, // Sonstiger Betriebsbedarf
  Verbandsbeiträge: { direction: "EXPENSE", account: "64200" }, // Beiträge
  Versicherungen: { direction: "EXPENSE", account: "64000" }, // Versicherungen
  "Büro und Porto": { direction: "EXPENSE", account: "68150" }, // Bürobedarf
  Fahrtkosten: { direction: "EXPENSE", account: "66630" }, // Reisekosten Fahrtkosten
  "Einkauf für Feste": { direction: "EXPENSE", account: "52000" }, // Wareneingang
};

/** Fünfstelliges SKR-42-Konto für ein Geldkonto oder eine Kategorie – `null` ohne Treffer (eigene, umbenannte, Kassendifferenz …). */
export function datevBaseAccount(target: DatevTarget): string | null {
  if (target.type === "account") return ACCOUNT_BY_KIND[target.kind] ?? null;
  if (target.systemKey) return CATEGORY_BY_SYSTEM_KEY[target.systemKey] ?? null;
  const byName = CATEGORY_BY_NAME[target.name];
  return byName && byName.direction === target.direction ? byName.account : null;
}

/**
 * Ein fünfstelliges SKR-42-Konto auf die Sachkontenlänge bringen: bei 6–8 Stellen rechts mit 0 aufgefüllt, bei 4 Stellen
 * gibt es keinen Vorschlag (die fünfte Stelle ist im SKR 42 eine echte Kontenstelle, Abschneiden träfe ein anderes Konto).
 */
export function fitDatevAccount(base: string | null, length: number): string | null {
  if (!base || !Number.isInteger(length) || length < 5 || length > 8) return null;
  return base.padEnd(length, "0");
}

/** Vorschlag (nur SKR 42) in der gewünschten Sachkontenlänge. */
export function suggestDatevAccount(length: number, target: DatevTarget): string | null {
  return fitDatevAccount(datevBaseAccount(target), length);
}

/** Eine Zeile des Formulars: was im Feld steht und der fünfstellige Vorschlag (oder keiner). */
export interface DatevSuggestionRow {
  number: string;
  suggestion: string | null;
}

/**
 * Was „Vorschläge einsetzen“ in welche Zeile schreibt – `null` heißt: Feld bleibt, wie es ist. Gefüllt werden nur leere
 * Felder. Zwei Geldkonten teilen sich keine Nummer, und keine Kategorie trägt die eines Geldkontos (so prüft es auch das
 * Schema): Von mehreren Konten derselben Art bekommt deshalb nur das erste leere den Vorschlag, und ein Vorschlag, den
 * schon ein anderes Feld trägt, wird nicht gesetzt. Kategorien dürfen sich untereinander eine Nummer teilen.
 */
export function pickDatevSuggestions(
  accounts: readonly DatevSuggestionRow[],
  categories: readonly DatevSuggestionRow[],
  length: number,
): { accounts: (string | null)[]; categories: (string | null)[] } {
  const numbers = (rows: readonly DatevSuggestionRow[]) =>
    rows.map((row) => row.number.trim()).filter(Boolean);
  const accountNumbers = new Set(numbers(accounts));
  const categoryNumbers = new Set(numbers(categories));
  const pickedAccounts = accounts.map((row) => {
    const suggestion = fitDatevAccount(row.suggestion, length);
    if (!suggestion || row.number.trim()) return null;
    if (accountNumbers.has(suggestion) || categoryNumbers.has(suggestion)) return null;
    accountNumbers.add(suggestion);
    return suggestion;
  });
  const pickedCategories = categories.map((row) => {
    const suggestion = fitDatevAccount(row.suggestion, length);
    if (!suggestion || row.number.trim() || accountNumbers.has(suggestion)) return null;
    return suggestion;
  });
  return { accounts: pickedAccounts, categories: pickedCategories };
}
