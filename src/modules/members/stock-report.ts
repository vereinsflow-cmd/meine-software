import { toCsv } from "@/lib/csv";
import { formatCalendarDate, parseCalendarDate, todayCalendarDate } from "@/lib/dates";
import {
  STOCK_AGE_KEYS,
  STOCK_AGE_LABEL,
  STOCK_GENDER_KEYS,
  STOCK_GENDER_LABEL,
  ageTotal,
  countInto,
  defaultCutoff,
  emptyMatrix,
  isMemberOn,
  matrixTotal,
  type StockMatrix,
} from "@/lib/stock-report";
import { recordAudit } from "@/server/audit/audit";
import { forbidden } from "@/server/errors";
import type { PermissionScope } from "@/generated/prisma/enums";
import { assertCan, scopeOf } from "@/server/permissions/policy";
import { auditActor, type TenantContext } from "@/server/tenancy/context-core";

/**
 * Bestandsmeldung an Landessportbund/Fachverband (ADR-0028).
 *
 * Rechte: Mitglieder ansehen UND sensible Daten (Geburtsdatum, Geschlecht). Vereinsweit (beide Rechte im ganzen Verein)
 * gibt es die ganze Meldung; reicht eines der Rechte nur für die eigenen Abteilungen (Abteilungsleiter), nur die Zeilen
 * der geleiteten Abteilungen – ohne Vereins-Gesamtzahl und ohne fremde Abteilungen. Gezählt wird, wer am Stichtag
 * Mitglied war: Eintritt am oder vor dem Stichtag, kein Austritt vor dem Stichtag; ohne Austrittsdatum, aber mit Status
 * „ausgetreten“ zählt niemand (Zeitpunkt unbekannt). Gelöschte (Papierkorb) und anonymisierte Mitglieder zählen nicht.
 * Archivierte Mitglieder ohne Austrittsdatum zählen nicht (Entscheidung des Inhabers); die Seite nennt ihre Zahl.
 * Archivierte mit Austrittsdatum zählen nach den normalen Regeln (für frühere Stichtage waren sie Mitglied).
 */

/** Reichweite der Meldung: ganzer Verein oder nur die geleiteten Abteilungen. */
export type StockReportScope = "CLUB" | "DEPARTMENT";

export interface StockReportDepartment {
  id: string;
  name: string;
  /** Bezeichnung für die Meldung (Sportart/Fachverband) oder der Abteilungsname. */
  label: string;
  matrix: StockMatrix;
  total: number;
}

export interface StockReport {
  cutoff: Date;
  scope: StockReportScope;
  /** Verein gesamt (jede Person einmal) – nur bei vereinsweiter Reichweite, sonst `null`. */
  club: { matrix: StockMatrix; total: number } | null;
  departments: StockReportDepartment[];
  /** Summe über alle (sichtbaren) Abteilungen – Mitglieder in mehreren Abteilungen zählen mehrfach. */
  departmentSum: number;
  /** Mitglieder ohne Abteilung am Stichtag (nur bei vereinsweiter Reichweite, sonst 0). */
  withoutDepartment: number;
  /** Mitglieder ohne Geschlecht oder ohne Geburtsdatum (zum Nachpflegen), höchstens 500. */
  incomplete: { id: string; name: string; missing: string[] }[];
  incompleteTotal: number;
  /**
   * Archivierte Mitglieder ohne Austrittsdatum, die sonst gezählt worden wären – sie zählen nicht. Die Seite nennt die
   * Zahl, damit der Verein bei Bedarf ein Austrittsdatum nachträgt (oder das Mitglied zurückholt).
   */
  archivedNotCounted: number;
}

export function parseCutoff(value: string | undefined, today = todayCalendarDate()): Date {
  const parsed = value ? parseCalendarDate(value) : null;
  return parsed && parsed.getUTCFullYear() >= 1900 && parsed.getUTCFullYear() <= 2200
    ? parsed
    : defaultCutoff(today);
}

const RANK: Record<PermissionScope, number> = { OWN: 1, DEPARTMENT: 2, CLUB: 3 };

/**
 * Engste Reichweite der nötigen Rechte: CLUB nur, wenn alle vereinsweit gelten; DEPARTMENT, wenn alle mindestens für die
 * eigenen Abteilungen gelten und der Benutzer eine Abteilung leitet; sonst keine Meldung (`null`).
 */
function narrowestScope(
  ctx: TenantContext,
  keys: readonly ("members:read" | "members:read_private" | "members:export")[],
): StockReportScope | null {
  let lowest = 3;
  for (const key of keys) {
    const scope = scopeOf(ctx, key);
    lowest = Math.min(lowest, scope ? RANK[scope] : 0);
  }
  if (lowest === RANK.CLUB) return "CLUB";
  if (lowest === RANK.DEPARTMENT && ctx.ledDepartmentIds.length > 0) return "DEPARTMENT";
  return null;
}

/** Reichweite, in der der Benutzer die Meldung sehen darf (`null` = gar nicht). */
export function stockReportScope(ctx: TenantContext): StockReportScope | null {
  return narrowestScope(ctx, ["members:read", "members:read_private"]);
}

export function canSeeStockReport(ctx: TenantContext): boolean {
  return stockReportScope(ctx) !== null;
}

export async function getStockReport(ctx: TenantContext, cutoff: Date): Promise<StockReport> {
  assertCan(ctx, "members:read");
  const scope = stockReportScope(ctx);
  if (!scope) throw forbidden();
  return buildStockReport(ctx, cutoff, scope);
}

async function buildStockReport(
  ctx: TenantContext,
  cutoff: Date,
  scope: StockReportScope,
): Promise<StockReport> {
  // Bei Abteilungs-Reichweite nur Mitglieder und Zeilen der geleiteten Abteilungen (fremde = nicht sichtbar).
  const visible = scope === "CLUB" ? null : new Set(ctx.ledDepartmentIds);

  const [rows, departments] = await Promise.all([
    ctx.db.member.findMany({
      where: {
        deletedAt: null,
        anonymizedAt: null,
        OR: [{ joinedAt: null }, { joinedAt: { lte: cutoff } }],
        AND: [
          { OR: [{ leftAt: null }, { leftAt: { gte: cutoff } }] },
          { NOT: { status: "LEFT", leftAt: null } },
          visible ? { departments: { some: { departmentId: { in: [...visible] } } } } : {},
        ],
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        birthDate: true,
        gender: true,
        joinedAt: true,
        leftAt: true,
        archivedAt: true,
        departments: { select: { departmentId: true, since: true } },
      },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    }),
    ctx.db.department.findMany({
      where: visible ? { id: { in: [...visible] } } : {},
      select: { id: true, name: true, reportName: true },
    }),
  ]);

  const clubMatrix = emptyMatrix();
  const perDepartment = new Map<string, StockMatrix>();
  const incomplete: StockReport["incomplete"] = [];
  let incompleteTotal = 0;
  let withoutDepartment = 0;
  let archivedNotCounted = 0;

  for (const row of rows) {
    if (!isMemberOn(row, cutoff)) continue;
    // Abteilung am Stichtag: Zuordnung ohne Beginn oder mit Beginn spätestens am Stichtag.
    const current = row.departments.filter(
      (d) => (!d.since || d.since <= cutoff) && (!visible || visible.has(d.departmentId)),
    );
    // Abteilungsleiter: nur wer am Stichtag in einer eigenen Abteilung war.
    if (visible && current.length === 0) continue;
    if (row.archivedAt && !row.leftAt) {
      archivedNotCounted += 1;
      continue;
    }
    countInto(clubMatrix, row, cutoff);
    if (current.length === 0) withoutDepartment += 1;
    for (const { departmentId } of current) {
      const matrix = perDepartment.get(departmentId) ?? emptyMatrix();
      countInto(matrix, row, cutoff);
      perDepartment.set(departmentId, matrix);
    }
    const missing = [
      ...(row.gender ? [] : ["Geschlecht"]),
      ...(row.birthDate ? [] : ["Geburtsdatum"]),
    ];
    if (missing.length > 0) {
      incompleteTotal += 1;
      if (incomplete.length < 500)
        incomplete.push({ id: row.id, name: `${row.lastName}, ${row.firstName}`, missing });
    }
  }

  const departmentRows = departments
    .filter((d) => perDepartment.has(d.id))
    .map((d) => {
      const matrix = perDepartment.get(d.id)!;
      return {
        id: d.id,
        name: d.name,
        label: d.reportName?.trim() || d.name,
        matrix,
        total: matrixTotal(matrix),
      };
    })
    .sort((a, b) => a.label.localeCompare(b.label, "de"));

  return {
    cutoff,
    scope,
    club: scope === "CLUB" ? { matrix: clubMatrix, total: matrixTotal(clubMatrix) } : null,
    departments: departmentRows,
    departmentSum: departmentRows.reduce((sum, d) => sum + d.total, 0),
    withoutDepartment,
    incomplete,
    incompleteTotal,
    archivedNotCounted,
  };
}

/** Darf der Benutzer die Meldung als CSV laden (Exportrecht mindestens in der Reichweite der eigenen Abteilungen)? */
export function canExportStockReport(ctx: TenantContext): boolean {
  return narrowestScope(ctx, ["members:read", "members:read_private", "members:export"]) !== null;
}

/**
 * CSV der Meldung: je Bereich (Verein gesamt, dann je Sportart) eine Zeile je Altersgruppe. Die Reichweite ist die
 * engste aus Lese-, Sensibel- und Exportrecht: Wer nur für die eigenen Abteilungen exportieren darf, bekommt nur deren
 * Zeilen (ohne „Verein gesamt“).
 */
export async function exportStockReportCsv(
  ctx: TenantContext,
  cutoff: Date,
): Promise<{ csv: string; filename: string }> {
  assertCan(ctx, "members:export");
  assertCan(ctx, "members:read");
  const scope = narrowestScope(ctx, ["members:read", "members:read_private", "members:export"]);
  if (!scope) throw forbidden();
  const report = await buildStockReport(ctx, cutoff, scope);
  const header = [
    "Bereich",
    "Abteilung",
    "Altersgruppe",
    ...STOCK_GENDER_KEYS.map((g) => STOCK_GENDER_LABEL[g]),
    "Summe",
  ];
  const block = (area: string, department: string, matrix: StockMatrix) =>
    STOCK_AGE_KEYS.map((age) => [
      area,
      department,
      STOCK_AGE_LABEL[age],
      ...STOCK_GENDER_KEYS.map((g) => matrix[age][g]),
      ageTotal(matrix, age),
    ]);
  const rows = [
    ...(report.club ? block("Verein gesamt (jede Person einmal)", "", report.club.matrix) : []),
    ...report.departments.flatMap((d) => block(d.label, d.name, d.matrix)),
  ];
  const day = formatCalendarDate(cutoff);
  await ctx.db.$transaction(async (tx) => {
    await recordAudit(tx, auditActor(ctx), {
      action: "members.stock_report_exported",
      entityType: "Member",
      summary:
        scope === "CLUB"
          ? `Bestandsmeldung zum ${day} als CSV exportiert`
          : `Bestandsmeldung zum ${day} für eigene Abteilungen als CSV exportiert`,
      changes: {
        stichtag: { to: day },
        bereich: { to: scope === "CLUB" ? "Verein" : "eigene Abteilungen" },
        anzahl: { to: report.club?.total ?? report.departmentSum },
        ...(scope === "DEPARTMENT" && {
          abteilungen: { to: report.departments.map((d) => d.name).join(", ") },
        }),
      },
    });
  });
  const iso = cutoff.toISOString().slice(0, 10);
  return { csv: toCsv(header, rows), filename: `bestandsmeldung-${iso}.csv` };
}
