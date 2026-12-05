import type { LedgerEntryKind, Sphere } from "@/generated/prisma/enums";
import type { ExtfRow } from "@/lib/datev/extf";
import type { DatevChart } from "./datev-accounts";
import { entryNumber } from "./ledger-format";

/**
 * Vom Kassenbuch zum DATEV-Buchungssatz (ADR-0025) – reine Funktionen, ohne Datenbank testbar. Je Buchungszeile ein Satz:
 * Konto ist das Geldkonto, Gegenkonto das Konto der Kategorie; ein positiver Betrag steht im Soll des Geldkontos („S“), ein
 * negativer im Haben („H“). Ein Umbuchungspaar ergibt EINEN Satz zwischen den beiden Geldkonten. Anfangsbestände fehlen,
 * solange der Verein sie nicht ausdrücklich mit ausgibt.
 */

export interface DatevLine {
  amountCents: number;
  bookingDate: Date;
  sphere: Sphere;
  category: { datevAccount: string | null; systemKey: string | null };
  entry: {
    id: string;
    year: number;
    number: number;
    kind: LedgerEntryKind;
    description: string;
    counterpartyName: string | null;
    transferGroupId: string | null;
    account: { datevAccount: string | null };
    reversalOf: {
      year: number;
      number: number;
      kind: LedgerEntryKind;
      transferGroupId: string | null;
    } | null;
  };
}

/** Kostenstelle 1 im SKR 42: der steuerliche Bereich (9 = Sammelposten). */
const KOST1_BY_SPHERE: Record<Sphere, string> = {
  NON_PROFIT: "1",
  ASSET_MANAGEMENT: "2",
  PURPOSE_OPERATION: "3",
  COMMERCIAL: "4",
  NEUTRAL: "9",
};

/** Anfangsbestand oder dessen Storno („Anfangsbestand korrigieren“). */
export function isOpeningLine(line: DatevLine): boolean {
  const { entry } = line;
  return (
    entry.kind === "OPENING" || (entry.kind === "REVERSAL" && entry.reversalOf?.kind === "OPENING")
  );
}

/**
 * Schlüssel des Umbuchungspaars, zu dem die Zeile gehört – `null` für alles andere. Das Storno einer Umbuchung trägt kein
 * eigenes `transferGroupId`; sein Paar findet sich über das Original („…R“), damit Original- und Storno-Paar desselben
 * Jahres nicht in eine Gruppe fallen.
 */
export function transferKey(line: DatevLine): string | null {
  const { entry } = line;
  if (entry.kind === "TRANSFER" && entry.transferGroupId) return `${entry.transferGroupId}T`;
  if (entry.kind === "REVERSAL" && entry.reversalOf?.kind === "TRANSFER")
    return `${entry.reversalOf.transferGroupId ?? entry.id}R`;
  if (entry.kind === "TRANSFER") return `${entry.id}T`;
  return null;
}

/** Zeilen, die in den Export gehören (ohne Anfangsbestände, solange der Schalter aus ist). */
export function exportedLines<T extends DatevLine>(
  lines: readonly T[],
  includeOpening: boolean,
): T[] {
  return includeOpening ? [...lines] : lines.filter((line) => !isOpeningLine(line));
}

/**
 * Umbuchungspaare der Zeilen: Schlüssel → Hälften. Vollständig ist ein Paar mit genau zwei Hälften, deren Beträge sich
 * aufheben (eine positiv, eine negativ).
 */
export function transferGroups<T extends DatevLine>(lines: readonly T[]): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const line of lines) {
    const key = transferKey(line);
    if (key === null) continue;
    groups.set(key, [...(groups.get(key) ?? []), line]);
  }
  return groups;
}

export function isCompletePair(halves: readonly DatevLine[]): boolean {
  if (halves.length !== 2) return false;
  const [a, b] = halves as [DatevLine, DatevLine];
  return a.amountCents !== 0 && a.amountCents === -b.amountCents;
}

const numberOf = (entry: { year: number; number: number }) => entryNumber(entry.year, entry.number);

/** Buchungstext: die Beschreibung, wie sie ist – mit dem Gegenüber davor, wenn eines eingetragen ist. */
const textOf = (entry: DatevLine["entry"]) =>
  entry.counterpartyName ? `${entry.counterpartyName}: ${entry.description}` : entry.description;

function required(account: string | null, what: string): string {
  if (!account) throw new Error(`DATEV: ${what} hat keine Kontonummer.`);
  return account;
}

/**
 * Buchungszeilen (in der Reihenfolge des Journals) → EXTF-Zeilen. Wirft, wenn eine Nummer fehlt oder ein Umbuchungspaar
 * unvollständig ist – der Dienst prüft das vorher und sagt dem Benutzer, was fehlt.
 */
export function toExtfRows(
  lines: readonly DatevLine[],
  options: { chart: DatevChart; includeOpening: boolean },
): ExtfRow[] {
  const included = exportedLines(lines, options.includeOpening);
  const groups = transferGroups(included);
  const done = new Set<string>();
  const rows: ExtfRow[] = [];
  for (const line of included) {
    const key = transferKey(line);
    if (key !== null) {
      // Das Paar steht einmal – an der Stelle seiner ersten Hälfte.
      if (done.has(key)) continue;
      done.add(key);
      const halves = groups.get(key)!;
      if (!isCompletePair(halves))
        throw new Error(
          `DATEV: Die Umbuchung ${numberOf(line.entry)} hat nicht genau zwei zusammengehörige Hälften.`,
        );
      const into = halves.find((half) => half.amountCents > 0)!;
      const out = halves.find((half) => half.amountCents < 0)!;
      rows.push({
        amountCents: into.amountCents,
        side: "S",
        account: required(into.entry.account.datevAccount, "Ein Geldkonto"),
        contraAccount: required(out.entry.account.datevAccount, "Ein Geldkonto"),
        date: into.bookingDate,
        doc1: numberOf(into.entry),
        doc2: numberOf(out.entry),
        text: textOf(into.entry),
      });
      continue;
    }
    if (line.amountCents === 0)
      throw new Error(`DATEV: Die Buchung ${numberOf(line.entry)} hat eine Zeile mit Betrag 0.`);
    const opening = isOpeningLine(line);
    rows.push({
      amountCents: Math.abs(line.amountCents),
      side: line.amountCents > 0 ? "S" : "H",
      account: required(line.entry.account.datevAccount, "Ein Geldkonto"),
      contraAccount: required(line.category.datevAccount, "Eine Kategorie"),
      date: line.bookingDate,
      doc1: numberOf(line.entry),
      doc2: line.entry.reversalOf ? numberOf(line.entry.reversalOf) : "",
      text: textOf(line.entry),
      // Kostenstelle nur im SKR 42 und nur für Erträge und Aufwendungen – beim Anfangsbestand ist das Gegenkonto ein Bestandskonto.
      kost1: options.chart === "42" && !opening ? KOST1_BY_SPHERE[line.sphere] : "",
    });
  }
  return rows;
}
