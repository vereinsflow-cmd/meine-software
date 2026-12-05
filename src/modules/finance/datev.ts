import type { CategoryDirection, FinanceAccountKind } from "@/generated/prisma/enums";
import { encodeCp1252 } from "@/lib/datev/cp1252";
import { buildExtf, EXTF_MAX_ROWS } from "@/lib/datev/extf";
import { todayCalendarDate } from "@/lib/dates";
import { parseInput } from "@/server/action";
import { recordAudit } from "@/server/audit/audit";
import {
  badRequest,
  conflict,
  notFound,
  validationFailed,
  type FieldErrors,
} from "@/server/errors";
import { enforceRateLimit } from "@/server/security/rate-limit";
import { auditActor, type TenantContext } from "@/server/tenancy/context-core";
import { assertFinance, canFinance } from "./access";
import { datevBaseAccount, type DatevChart } from "./datev-accounts";
import {
  exportedLines,
  isCompletePair,
  isOpeningLine,
  toExtfRows,
  transferGroups,
  transferKey,
  type DatevLine,
} from "./datev-rows";
import { entryNumber } from "./ledger-format";
import { datevSettingsSchema } from "./ledger-schemas";

/**
 * DATEV-Export (ADR-0025): das Kassenbuch eines Kalenderjahres als „EXTF Buchungsstapel“ für die Kanzlei. Die Zuordnung
 * steht an den Geldkonten und Kategorien (je eine Kontonummer), nicht an den Buchungen – die bleiben unveränderlich. Der
 * Export nimmt die aktuelle Nummer: Ändert der Verein eine Zuordnung, sieht ein neuer Export alter Jahre anders aus.
 *
 * Fehlt etwas (Berater-/Mandantennummer, Kontenrahmen, eine Kontonummer), gibt es keine Datei, sondern eine Liste dessen,
 * was fehlt – kein Sammelkonto: Falsche Konten wären schlimmer als eine Absage. Steuerschlüssel setzt die Kanzlei nach dem
 * Import (das Kassenbuch kennt keine Steuersätze); Festschreibung ist immer 0, damit sie das kann.
 */

export { toExtfRows } from "./datev-rows";

/** Sprungziel aller Hinweise: der Abschnitt „DATEV-Export“ der Einstellungen. */
export const DATEV_SETTINGS_HREF = "/finanzen/einstellungen#datev";

/** Abrufgrenze der Finanz-Exporte (CSV und DATEV zusammen): Jeder Abruf schreibt einen Protokolleintrag. */
const EXPORT_LIMIT = 20;
const EXPORT_WINDOW_SECONDS = 600;

/** Höchstens 20 Exporte in 10 Minuten je Benutzer und Verein – wer nur lesen darf, soll das Protokoll nicht fluten können. */
export async function enforceExportLimit(ctx: TenantContext): Promise<void> {
  await enforceRateLimit(
    `finance-export:${ctx.clubId}:${ctx.userId}`,
    EXPORT_LIMIT,
    EXPORT_WINDOW_SECONDS,
  );
}

const OPENING_LABEL = "Saldenvortrag (Anfangsbestand)";

export interface DatevAccountRow {
  id: string;
  /** Name, bei archivierten mit dem Zusatz „(archiviert)“. */
  label: string;
  kind: FinanceAccountKind;
  number: string;
  /** Fünfstelliger Vorschlag aus dem SKR 42 (das Formular bringt ihn auf die Sachkontenlänge) oder `null`. */
  suggestion: string | null;
}

export interface DatevCategoryRow {
  id: string;
  label: string;
  direction: CategoryDirection;
  number: string;
  suggestion: string | null;
}

export interface DatevSettingsDto {
  /** Berater- und Mandantennummer – nur mit `finance:manage`, sonst `null`. */
  consultantNumber: number | null;
  clientNumber: number | null;
  chart: DatevChart | null;
  accountLength: number | null;
  includeOpening: boolean;
  accounts: DatevAccountRow[];
  categories: DatevCategoryRow[];
}

const chartOf = (value: string | null): DatevChart | null =>
  value === "42" || value === "49" ? value : null;

/**
 * Stand der DATEV-Einstellungen mit allen Geldkonten und Kategorien – auch den archivierten, denn in alten Jahren sind sie
 * bebucht. „Umbuchung“ fehlt (ein Paar wird zwischen den beiden Geldkonten gebucht), der Anfangsbestand erscheint nur, wenn
 * Anfangsbestände mit ausgegeben werden. `null`, solange das Kassenbuch nicht eingerichtet ist.
 */
export async function getDatevSettings(ctx: TenantContext): Promise<DatevSettingsDto | null> {
  assertFinance(ctx, "finance:read");
  const canManage = canFinance(ctx, "finance:manage");
  const [settings, accounts, categories] = await Promise.all([
    ctx.db.financeSettings.findUnique({ where: { clubId: ctx.clubId } }),
    ctx.db.financeAccount.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    ctx.db.financeCategory.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
  ]);
  if (!settings) return null;
  const archived = (name: string, archivedAt: Date | null) =>
    archivedAt ? `${name} (archiviert)` : name;
  return {
    consultantNumber: canManage ? settings.datevConsultantNumber : null,
    clientNumber: canManage ? settings.datevClientNumber : null,
    chart: chartOf(settings.datevChart),
    accountLength: settings.datevAccountLength,
    includeOpening: settings.datevIncludeOpening,
    accounts: accounts.map((account) => ({
      id: account.id,
      label: archived(account.name, account.archivedAt),
      kind: account.kind,
      number: account.datevAccount ?? "",
      suggestion: datevBaseAccount({ type: "account", kind: account.kind }),
    })),
    categories: categories
      .filter(
        (category) =>
          category.systemKey !== "TRANSFER" &&
          (category.systemKey !== "OPENING" || settings.datevIncludeOpening),
      )
      .map((category) => ({
        id: category.id,
        label:
          category.systemKey === "OPENING"
            ? OPENING_LABEL
            : archived(category.name, category.archivedAt),
        direction: category.direction,
        number: category.datevAccount ?? "",
        suggestion: datevBaseAccount({
          type: "category",
          systemKey: category.systemKey,
          name: category.name,
          direction: category.direction,
        }),
      })),
  };
}

/**
 * DATEV-Einstellungen speichern – alles in einer Transaktion: Scheitert eine Zeile (fremde Kennung, „Umbuchung“, doppelte
 * Nummer), bleibt auch der Rest unverändert. Die Eindeutigkeit wird nach dem Schreiben gegen den Stand der Datenbank
 * geprüft: Sonst umginge sie, wer nur einen Teil der Konten mitschickt.
 */
export async function updateDatevSettings(ctx: TenantContext, input: unknown): Promise<void> {
  assertFinance(ctx, "finance:manage");
  const data = parseInput(datevSettingsSchema, input);
  await ctx.db.$transaction(async (tx) => {
    const settings = await tx.financeSettings.findUnique({ where: { clubId: ctx.clubId } });
    if (!settings) throw conflict("Das Kassenbuch ist noch nicht eingerichtet.");
    await tx.financeSettings.update({
      where: { clubId: ctx.clubId },
      data: {
        datevConsultantNumber: data.consultantNumber ? Number(data.consultantNumber) : null,
        datevClientNumber: data.clientNumber ? Number(data.clientNumber) : null,
        datevChart: data.chart,
        datevAccountLength: Number(data.accountLength),
        datevIncludeOpening: data.includeOpening,
        updatedById: ctx.userId,
      },
    });
    for (const row of data.accounts) {
      const { count } = await tx.financeAccount.updateMany({
        where: { id: row.id },
        data: { datevAccount: row.number || null },
      });
      if (count !== 1) throw notFound("Das Konto");
    }
    for (const row of data.categories) {
      // „Umbuchung“ bekommt nie eine Nummer – entschieden an der Kennung in der Datenbank, nicht an der Liste des Browsers.
      const { count } = await tx.financeCategory.updateMany({
        where: { id: row.id, OR: [{ systemKey: null }, { systemKey: { not: "TRANSFER" } }] },
        data: { datevAccount: row.number || null },
      });
      if (count !== 1) throw notFound("Die Kategorie");
    }
    // Ohne „Anfangsbestände mit ausgeben“ ist die Zeile des Saldenvortrags unsichtbar – ihre Nummer darf dann nicht still
    // weiterleben und später mit einem Geldkonto zusammenstoßen. Nach der Schleife: Beim Ausschalten kommt sie noch mit.
    if (!data.includeOpening)
      await tx.financeCategory.updateMany({
        where: { systemKey: "OPENING" },
        data: { datevAccount: null },
      });

    // Eindeutigkeit am gespeicherten Stand – auch gegen Konten und Kategorien, die nicht mitgeschickt wurden.
    const [accounts, categories] = await Promise.all([
      tx.financeAccount.findMany({
        where: { datevAccount: { not: null } },
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        select: { id: true, name: true, datevAccount: true },
      }),
      tx.financeCategory.findMany({
        where: {
          datevAccount: { not: null },
          OR: [{ systemKey: null }, { systemKey: { not: "TRANSFER" } }],
        },
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        select: { id: true, name: true, systemKey: true, datevAccount: true },
      }),
    ]);
    const fieldErrors: FieldErrors = {};
    const messages: string[] = [];
    const flag = (list: "accounts" | "categories", id: string, message: string) => {
      const index = data[list].findIndex((row) => row.id === id);
      if (index >= 0) (fieldErrors[`${list}.${index}.number`] ??= []).push(message);
    };
    const byNumber = new Map<string, { id: string; name: string }>();
    for (const account of accounts) {
      const first = byNumber.get(account.datevAccount!);
      if (!first) {
        byNumber.set(account.datevAccount!, account);
        continue;
      }
      const message = `Die Nummer ${account.datevAccount} haben zwei Konten: „${first.name}“ und „${account.name}“.`;
      messages.push(message);
      flag("accounts", account.id, message);
      flag("accounts", first.id, message);
    }
    for (const category of categories) {
      const account = byNumber.get(category.datevAccount!);
      if (!account) continue;
      const name = category.systemKey === "OPENING" ? OPENING_LABEL : category.name;
      const message = `Die Nummer ${category.datevAccount} gehört zum Konto „${account.name}“ – „${name}“ braucht eine andere.`;
      messages.push(message);
      flag("categories", category.id, message);
    }
    if (messages.length > 0)
      throw validationFailed(
        // Betrifft es nur nicht mitgeschickte Zeilen, steht die Meldung am Formular statt an einem Feld.
        Object.keys(fieldErrors).length > 0 ? fieldErrors : { _form: messages },
        messages[0],
      );

    const numbers = accounts.length + categories.length;
    await recordAudit(tx, auditActor(ctx), {
      action: "finance.datev_settings_updated",
      entityType: "FinanceSettings",
      entityId: ctx.clubId,
      // Bewusst ohne Berater- und Mandantennummer (ADR-0019: Zeitraum und Zahl, keine Inhalte).
      summary: `DATEV-Einstellungen geändert (Kontenrahmen SKR ${data.chart}, ${numbers} ${numbers === 1 ? "Kontonummer" : "Kontonummern"})`,
    });
  });
}

export interface DatevProblem {
  text: string;
  href: string;
}

export interface DatevStatus {
  /** So viele Buchungssätze stünden in der Datei (ein Umbuchungspaar zählt einmal). */
  rowCount: number;
  /** Was fehlt – solange hier etwas steht, gibt es keine Datei. */
  problems: DatevProblem[];
  /** Hinweise, die den Export nicht verhindern. */
  hints: string[];
}

type LoadedLine = DatevLine & {
  category: DatevLine["category"] & { id: string; name: string };
  entry: DatevLine["entry"] & {
    account: { id: string; name: string; datevAccount: string | null };
  };
};

interface Loaded {
  settings: {
    consultant: number | null;
    client: number | null;
    chart: DatevChart | null;
    accountLength: number | null;
    includeOpening: boolean;
  } | null;
  /** Alle Buchungszeilen des Jahres in der Reihenfolge des Journals. */
  lines: LoadedLine[];
  status: DatevStatus;
}

const sameYear = (year: number) => ({
  gte: new Date(Date.UTC(year, 0, 1)),
  lte: new Date(Date.UTC(year, 11, 31)),
});

/** Einstellungen und Buchungszeilen des Jahres laden und prüfen (ohne Rechteprüfung – die machen die Aufrufer). */
async function loadDatev(ctx: TenantContext, year: number): Promise<Loaded> {
  const [row, lines] = await Promise.all([
    ctx.db.financeSettings.findUnique({ where: { clubId: ctx.clubId } }),
    ctx.db.ledgerLine.findMany({
      // Über das Buchungsdatum der Zeile, nicht über das Nummernjahr: Das Belegdatum der Datei trägt nur Tag und Monat.
      where: { bookingDate: sameYear(year) },
      orderBy: [{ bookingDate: "asc" }, { entry: { number: "asc" } }, { position: "asc" }],
      select: {
        amountCents: true,
        bookingDate: true,
        sphere: true,
        category: { select: { id: true, name: true, datevAccount: true, systemKey: true } },
        entry: {
          select: {
            id: true,
            year: true,
            number: true,
            kind: true,
            description: true,
            counterpartyName: true,
            transferGroupId: true,
            account: { select: { id: true, name: true, datevAccount: true } },
            reversalOf: {
              select: { year: true, number: true, kind: true, transferGroupId: true },
            },
          },
        },
      },
    }),
  ]);
  const problem = (text: string): DatevProblem => ({ text, href: DATEV_SETTINGS_HREF });
  if (!row)
    return {
      settings: null,
      lines,
      status: {
        rowCount: 0,
        problems: [problem("Das Kassenbuch ist noch nicht eingerichtet.")],
        hints: [],
      },
    };
  const settings = {
    consultant: row.datevConsultantNumber,
    client: row.datevClientNumber,
    chart: chartOf(row.datevChart),
    accountLength: row.datevAccountLength,
    includeOpening: row.datevIncludeOpening,
  };
  const problems: DatevProblem[] = [];
  if (settings.consultant === null) problems.push(problem("Die Beraternummer fehlt."));
  if (settings.client === null) problems.push(problem("Die Mandantennummer fehlt."));
  if (settings.chart === null) problems.push(problem("Der Kontenrahmen ist nicht gewählt."));
  if (settings.accountLength === null) problems.push(problem("Die Sachkontenlänge fehlt."));

  const included = exportedLines(lines, settings.includeOpening);
  const groups = transferGroups(included);

  // Bebuchte Geldkonten und benutzte Kategorien des Jahres (Umbuchungen brauchen keine Kategorie-Nummer).
  const accounts = new Map<string, { name: string; number: string | null }>();
  const categories = new Map<string, { name: string; number: string | null }>();
  for (const line of included) {
    const { account } = line.entry;
    accounts.set(account.id, { name: account.name, number: account.datevAccount });
    if (transferKey(line) !== null) continue;
    categories.set(line.category.id, {
      name: isOpeningLine(line) ? OPENING_LABEL : line.category.name,
      number: line.category.datevAccount,
    });
  }
  const wrongLength = (number: string) =>
    settings.accountLength !== null && number.length !== settings.accountLength;
  const accountByNumber = new Map<string, string>();
  for (const account of accounts.values()) {
    if (!account.number) {
      problems.push(problem(`Konto „${account.name}“ hat keine DATEV-Kontonummer.`));
      continue;
    }
    if (wrongLength(account.number))
      problems.push(
        problem(
          `Konto „${account.name}“: Die Nummer ${account.number} hat nicht ${settings.accountLength} Stellen.`,
        ),
      );
    const other = accountByNumber.get(account.number);
    if (other !== undefined)
      problems.push(
        problem(
          `Die Konten „${other}“ und „${account.name}“ haben dieselbe DATEV-Kontonummer ${account.number}.`,
        ),
      );
    else accountByNumber.set(account.number, account.name);
  }
  for (const category of categories.values()) {
    if (!category.number) {
      problems.push(problem(`Kategorie „${category.name}“ hat keine DATEV-Kontonummer.`));
      continue;
    }
    if (wrongLength(category.number))
      problems.push(
        problem(
          `Kategorie „${category.name}“: Die Nummer ${category.number} hat nicht ${settings.accountLength} Stellen.`,
        ),
      );
    const account = accountByNumber.get(category.number);
    if (account !== undefined)
      problems.push(
        problem(
          `Kategorie „${category.name}“ trägt die Nummer des Kontos „${account}“ (${category.number}).`,
        ),
      );
  }
  for (const halves of groups.values()) {
    if (isCompletePair(halves)) continue;
    const { entry } = halves[0]!;
    problems.push(
      problem(
        `Die Umbuchung ${entryNumber(entry.year, entry.number)} hat nicht genau zwei zusammengehörige Hälften – bitte den Support fragen.`,
      ),
    );
  }
  const transferLines = [...groups.values()].reduce((sum, halves) => sum + halves.length, 0);
  const rowCount = included.length - transferLines + groups.size;
  if (rowCount > EXTF_MAX_ROWS)
    problems.push(problem("Der Export hat zu viele Buchungen für eine DATEV-Datei."));

  const hints: string[] = [];
  if (settings.chart === "49" && year >= 2025)
    hints.push(
      "DATEV führt den SKR 49 seit 2025 nicht mehr. Frag deine Kanzlei, ob sie den Stapel so noch einlesen kann – sonst stell auf den SKR 42 um.",
    );
  return { settings, lines, status: { rowCount, problems, hints } };
}

/** Jahre, für die es einen DATEV-Export geben kann: 2000 bis zum laufenden Jahr (wie beim Buchungsjournal). */
export function isDatevYear(year: number): boolean {
  return Number.isInteger(year) && year >= 2000 && year <= todayCalendarDate().getUTCFullYear();
}

function assertYear(year: number): void {
  if (!isDatevYear(year)) throw badRequest("Bitte wähle ein gültiges Jahr.");
}

/** Ist der Export des Jahres bereit? Für die Karte „Für den Steuerberater (DATEV)“ auf der Seite Berichte. */
export async function getDatevStatus(ctx: TenantContext, year: number): Promise<DatevStatus> {
  assertFinance(ctx, "finance:read");
  assertYear(year);
  return (await loadDatev(ctx, year)).status;
}

/** Monatserster bzw. Monatsletzter eines Kalendertags (UTC-Mitternacht). */
const firstOfMonth = (date: Date) =>
  new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
const lastOfMonth = (date: Date) =>
  new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0));

/**
 * Das Kassenbuch des Jahres als DATEV-Buchungsstapel (Windows-1252, ohne BOM). Recht `finance:export`; nur ein gelungener
 * Export steht im Änderungsprotokoll – mit Jahr und Zahl der Buchungssätze, ohne Berater- und Mandantennummer.
 */
export async function exportDatev(
  ctx: TenantContext,
  year: number,
  createdAt: Date = new Date(),
): Promise<{ bytes: Uint8Array; filename: string; count: number }> {
  assertFinance(ctx, "finance:export");
  await enforceExportLimit(ctx);
  assertYear(year);
  const { settings, lines, status } = await loadDatev(ctx, year);
  if (!settings) throw conflict("Das Kassenbuch ist noch nicht eingerichtet.");
  if (status.problems.length > 0) {
    const first = status.problems.slice(0, 3).map((p) => p.text.replace(/\.$/, ""));
    const more = status.problems.length - first.length;
    throw conflict(
      `Der DATEV-Export ist noch nicht vollständig eingerichtet: ${first.join("; ")}${more > 0 ? ` (und ${more} weitere)` : ""}.`,
    );
  }
  const rows = toExtfRows(lines, {
    chart: settings.chart!,
    includeOpening: settings.includeOpening,
  });
  if (rows.length === 0) throw conflict("In diesem Jahr gibt es keine Buchungen für den Export.");
  const times = rows.map((row) => row.date.getTime());
  const text = buildExtf(
    {
      consultant: settings.consultant!,
      client: settings.client!,
      year,
      accountLength: settings.accountLength!,
      from: firstOfMonth(new Date(Math.min(...times))),
      to: lastOfMonth(new Date(Math.max(...times))),
      createdAt,
    },
    rows,
  );
  const bytes = encodeCp1252(text);
  await ctx.db.$transaction(async (tx) => {
    await recordAudit(tx, auditActor(ctx), {
      action: "finance.exported",
      entityType: "FinanceSettings",
      entityId: ctx.clubId,
      summary: `DATEV-Buchungsstapel ${year} exportiert (${rows.length} ${rows.length === 1 ? "Buchungssatz" : "Buchungssätze"})`,
    });
  });
  // Der Name entsteht nur aus dem geprüften Jahr; das Präfix „EXTF_“ verlangt DATEV.
  return { bytes, filename: `EXTF_Buchungsstapel_${year}.csv`, count: rows.length };
}
