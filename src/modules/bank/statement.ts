import { createHash } from "node:crypto";
import { parseCamt } from "./camt";
import { parseBankCsv } from "./csv";
import { decodeText, expandArchives, type StatementFile } from "./files";
import { StatementError, type ParsedRow, type ParsedStatement } from "./statement-types";

/**
 * Eine oder mehrere Dateien eines Kontoauszugs lesen (camt.053 als XML oder ZIP, CSV der Bank) – erkannt am Inhalt, nicht
 * an der Endung. Mehrere Dateien müssen dasselbe Format haben und zum selben Konto gehören.
 */
export function parseStatementFiles(files: StatementFile[]): ParsedStatement {
  const expanded = expandArchives(files);
  if (expanded.length === 0)
    throw new StatementError("In der Datei ist kein Kontoauszug (XML oder CSV).");
  const parts = expanded.map((file) => {
    const text = decodeText(file.bytes);
    const xml = /^\s*</.test(text);
    try {
      return xml ? parseCamt(text) : parseBankCsv(text);
    } catch (error) {
      if (error instanceof StatementError && expanded.length > 1)
        throw new StatementError(`„${file.name}“: ${error.message}`);
      throw error;
    }
  });
  const formats = new Set(parts.map((p) => p.format));
  if (formats.size > 1) throw new StatementError("Bitte XML- und CSV-Dateien getrennt einlesen.");
  const ibans = new Set(parts.map((p) => p.iban).filter(Boolean));
  if (ibans.size > 1)
    throw new StatementError(
      "Die Dateien gehören zu verschiedenen Konten – bitte je Konto einzeln einlesen.",
    );
  const balances = parts.map((p) => p.balance).filter((b): b is NonNullable<typeof b> => !!b);
  const balance = balances.sort((a, b) => a.date.localeCompare(b.date)).at(-1);
  return {
    format: parts[0]!.format,
    iban: [...ibans][0],
    rows: parts.flatMap((p) => p.rows),
    balance,
    warnings: [...new Set(parts.flatMap((p) => p.warnings))],
  };
}

/** Vergleichbarer Text: klein, ohne Leerraum (CSV und XML derselben Bank trennen Zeilen verschieden). */
const squash = (value: string | undefined) => (value ?? "").toLowerCase().replace(/\s+/g, "");

/**
 * Schlüssel gegen doppeltes Einlesen: Prüfsumme aus Tag, Betrag, IBAN, Name und Zweck – dazu, wie oft genau dieser Umsatz
 * schon davor in derselben Datei stand (zwei gleiche Überweisungen am selben Tag sind zwei Umsätze). Wird derselbe Auszug
 * (oder ein überlappender Zeitraum) noch einmal eingelesen, ergeben sich dieselben Schlüssel.
 */
export function dedupeKeys(rows: ParsedRow[]): string[] {
  const seen = new Map<string, number>();
  return rows.map((row) => {
    const base = createHash("sha256")
      .update(
        [
          row.bookingDate,
          row.amountCents,
          row.iban ?? "",
          squash(row.name),
          squash(row.purpose),
        ].join("|"),
      )
      .digest("hex")
      .slice(0, 40);
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return `${base}:${n}`;
  });
}
