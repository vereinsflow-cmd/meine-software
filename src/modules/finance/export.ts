import { toCsv } from "@/lib/csv";
import { formatCalendarDate, todayCalendarDate } from "@/lib/dates";
import { recordAudit } from "@/server/audit/audit";
import { badRequest } from "@/server/errors";
import { auditActor, type TenantContext } from "@/server/tenancy/context-core";
import { assertFinance } from "./access";
import { enforceExportLimit } from "./datev";
import { entryNumber, SPHERE_LABEL } from "./ledger-format";

/**
 * Export der Finanzen (Etappe 18, docs/adr/0019-berichte-export.md): das Buchungsjournal eines Jahres als CSV für
 * Kassenprüfer, Steuerberater und Tabellenkalkulation – je Buchungszeile eine Zeile, Excel-tauglich (Semikolon, UTF-8 mit
 * BOM, Beträge mit Komma und ohne Tausenderpunkt). Beträge stehen als „Eingang“ bzw. „Ausgang“ des Kontos, nie mit
 * Minuszeichen: Ein „-“ am Zellenanfang würde der Formelschutz der CSV-Ausgabe mit einem Hochkomma versehen, und die Zahl
 * wäre in der Tabelle Text. Recht `finance:export`; jeder Export steht im Änderungsprotokoll (Jahr und Anzahl, keine Inhalte).
 */

const KIND_LABEL: Record<string, string> = {
  STANDARD: "Buchung",
  REVERSAL: "Storno",
  OPENING: "Anfangsbestand",
  TRANSFER: "Umbuchung",
};

/** 123456 → „1234,56“ (Excel in deutscher Einstellung liest das als Zahl). */
export const csvAmount = (cents: number): string =>
  `${Math.floor(cents / 100)},${String(cents % 100).padStart(2, "0")}`;

export const JOURNAL_HEADER = [
  "Buchungsdatum",
  "Belegdatum",
  "Buchungsnummer",
  "Art",
  "Konto",
  "Buchungstext",
  "Gegenüber",
  "Kategorie",
  "Bereich",
  "Abteilung",
  "Veranstaltung",
  "Eingang",
  "Ausgang",
  "Belege",
  "Storno",
  "Notiz",
] as const;

export async function exportJournalCsv(
  ctx: TenantContext,
  year: number,
): Promise<{ csv: string; filename: string; count: number }> {
  assertFinance(ctx, "finance:export");
  // Abrufgrenze nach der Rechteprüfung (gemeinsam mit dem DATEV-Export): Jeder Abruf schreibt einen Protokolleintrag.
  await enforceExportLimit(ctx);
  const today = todayCalendarDate();
  if (!Number.isInteger(year) || year < 2000 || year > today.getUTCFullYear())
    throw badRequest("Bitte wähle ein gültiges Jahr.");
  const lines = await ctx.db.ledgerLine.findMany({
    where: {
      bookingDate: { gte: new Date(Date.UTC(year, 0, 1)), lte: new Date(Date.UTC(year, 11, 31)) },
    },
    orderBy: [{ bookingDate: "asc" }, { entry: { number: "asc" } }, { position: "asc" }],
    select: {
      amountCents: true,
      bookingDate: true,
      sphere: true,
      categoryName: true,
      note: true,
      department: { select: { name: true } },
      event: { select: { title: true } },
      entry: {
        select: {
          account: { select: { name: true } },
          year: true,
          number: true,
          kind: true,
          documentDate: true,
          description: true,
          counterpartyName: true,
          reversalOf: { select: { year: true, number: true } },
          reversedBy: { select: { year: true, number: true } },
          _count: { select: { attachments: true } },
        },
      },
    },
  });
  const rows = lines.map((line) => {
    const { entry } = line;
    const storno = entry.reversalOf
      ? `Storno von ${entryNumber(entry.reversalOf.year, entry.reversalOf.number)}`
      : entry.reversedBy
        ? `storniert durch ${entryNumber(entry.reversedBy.year, entry.reversedBy.number)}`
        : "";
    return [
      formatCalendarDate(line.bookingDate),
      entry.documentDate ? formatCalendarDate(entry.documentDate) : "",
      entryNumber(entry.year, entry.number),
      KIND_LABEL[entry.kind] ?? entry.kind,
      entry.account.name,
      entry.description,
      entry.counterpartyName ?? "",
      line.categoryName,
      line.sphere === "NEUTRAL" ? "" : SPHERE_LABEL[line.sphere],
      line.department?.name ?? "",
      line.event?.title ?? "",
      line.amountCents > 0 ? csvAmount(line.amountCents) : "",
      line.amountCents < 0 ? csvAmount(-line.amountCents) : "",
      entry._count.attachments,
      storno,
      line.note ?? "",
    ];
  });
  const csv = toCsv(JOURNAL_HEADER, rows);
  await ctx.db.$transaction(async (tx) => {
    await recordAudit(tx, auditActor(ctx), {
      action: "finance.exported",
      entityType: "FinanceSettings",
      entityId: ctx.clubId,
      summary: `Buchungsjournal ${year} exportiert (${rows.length} ${rows.length === 1 ? "Zeile" : "Zeilen"})`,
    });
  });
  return { csv, filename: `Buchungsjournal-${year}.csv`, count: rows.length };
}
