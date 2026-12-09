import type { Prisma } from "@/generated/prisma/client";
import type { MemberStatus } from "@/generated/prisma/enums";
import { toCsv } from "@/lib/csv";
import { formatCalendarDate, toDateInputValue } from "@/lib/dates";
import { formatCustomValue } from "@/lib/custom-fields";
import { GENDER_LABEL, MEMBER_STATUS_LABEL } from "@/lib/labels";
import { recordAudit } from "@/server/audit/audit";
import {
  assertCan,
  can,
  scopeFilter,
  scopeOf,
  type ScopeBuilders,
} from "@/server/permissions/policy";
import { auditActor, type TenantContext } from "@/server/tenancy/context-core";
import { listActiveCustomFields } from "./custom-fields";
import { selectionWhere, type ListFilter } from "./lists";

const MAX_EXPORT_ROWS = 20_000;

const memberScopeBuilders: ScopeBuilders<Prisma.MemberWhereInput> = {
  department: (ids) => ({ departments: { some: { departmentId: { in: [...ids] } } } }),
  own: (holder) => ({ id: holder.memberId ?? "kein-mitglied" }),
};

/**
 * Reichweite des Exportrechts als zusätzlicher Filter (`undefined` = vereinsweit). Jeder Mitglieder-Export verknüpft ihn
 * mit dem Filter des Leserechts – maßgeblich ist also die engere der beiden Reichweiten: Ein Abteilungsleiter
 * (Standardrolle: Exportrecht „eigene Abteilungen“) exportiert nur Mitglieder der Abteilungen, die er leitet.
 */
export function memberExportScope(ctx: TenantContext): Prisma.MemberWhereInput | undefined {
  return scopeFilter<Prisma.MemberWhereInput>(ctx, "members:export", memberScopeBuilders);
}

/** Reichweite für das Protokoll, in einfachen Worten. */
export function exportScopeLabel(ctx: TenantContext): string {
  const read = scopeOf(ctx, "members:read");
  const exp = scopeOf(ctx, "members:export");
  if (read === "CLUB" && exp === "CLUB") return "ganzer Verein";
  if (read === "OWN" || exp === "OWN") return "nur eigener Datensatz";
  return "eigene Abteilungen";
}

/**
 * CSV-Export der Mitgliederliste. Spalten und Werte richten sich nach den Rechten des Exportierenden:
 * Kontakt- und sensible Daten erscheinen nur für Mitglieder, für die er sie auch in der Oberfläche sehen dürfte.
 * Jeder Export wird protokolliert (Anzahl und Spalten, keine Inhalte).
 */
export async function exportMembersCsv(
  ctx: TenantContext,
  filters: {
    status?: MemberStatus;
    departmentId?: string;
    archived?: boolean;
  } & Pick<ListFilter, "memberIds" | "q" | "custom"> = {},
): Promise<{ csv: string; count: number; filename: string }> {
  assertCan(ctx, "members:export");

  const scope = scopeFilter<Prisma.MemberWhereInput>(ctx, "members:read", memberScopeBuilders);
  const exportScope = memberExportScope(ctx);

  const rows = await ctx.db.member.findMany({
    where: {
      AND: [
        { deletedAt: null, archivedAt: filters.archived ? { not: null } : null },
        scope ?? {},
        exportScope ?? {},
        filters.status ? { status: filters.status } : {},
        filters.departmentId
          ? { departments: { some: { departmentId: filters.departmentId } } }
          : {},
        // Auswahl aus der Sammelbearbeitung bzw. Suche und eigenes Feld der Liste (ADR-0029).
        ...selectionWhere(ctx, filters),
      ],
    },
    include: {
      departments: {
        include: { department: { select: { name: true } } },
        orderBy: { department: { name: "asc" } },
      },
      customFieldValues: { select: { fieldId: true, value: true } },
    },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    take: MAX_EXPORT_ROWS,
  });

  const canContactAny = can(ctx, "members:read_contact");
  const canPrivateAny = can(ctx, "members:read_private");
  // Eigene Felder (ADR-0028): Spalte = Feldname; „nur Verwaltung“ nicht für Personen, die nur sich selbst sehen.
  const customFields = (await listActiveCustomFields(ctx.db)).filter(
    (f) => scopeOf(ctx, "members:read") !== "OWN" || f.visibility !== "ADMIN_ONLY",
  );

  const header = [
    "Mitgliedsnummer",
    "Vorname",
    "Nachname",
    "Status",
    "Funktion",
    "Abteilungen",
    "Eintrittsdatum",
    "Austrittsdatum",
    ...(canContactAny ? ["E-Mail", "Telefon", "Straße", "PLZ", "Ort", "Land"] : []),
    ...(canPrivateAny ? ["Geburtsdatum", "Notizen", "Geschlecht"] : []),
    ...customFields.map((f) => f.label),
  ];

  const body = rows.map((row) => {
    const resource = {
      departmentIds: row.departments.map((d) => d.departmentId),
      ownerMemberId: row.id,
    };
    const contact = can(ctx, "members:read_contact", resource);
    const sensitive = can(ctx, "members:read_private", resource);
    return [
      row.memberNumber,
      row.firstName,
      row.lastName,
      MEMBER_STATUS_LABEL[row.status],
      row.clubFunction,
      row.departments.map((d) => d.department.name).join(" | "),
      formatCalendarDate(row.joinedAt).replace("–", ""),
      formatCalendarDate(row.leftAt).replace("–", ""),
      ...(canContactAny
        ? [
            contact ? row.email : "",
            contact ? row.phone : "",
            contact ? row.street : "",
            contact ? row.postalCode : "",
            contact ? row.city : "",
            contact ? row.country : "",
          ]
        : []),
      ...(canPrivateAny
        ? [
            sensitive ? formatCalendarDate(row.birthDate).replace("–", "") : "",
            sensitive ? row.internalNotes : "",
            sensitive && row.gender ? GENDER_LABEL[row.gender] : "",
          ]
        : []),
      ...customFields.map((f) =>
        formatCustomValue(f.type, row.customFieldValues.find((v) => v.fieldId === f.id)?.value),
      ),
    ];
  });

  await ctx.db.$transaction(async (tx) => {
    await recordAudit(tx, auditActor(ctx), {
      action: "members.exported",
      entityType: "Member",
      summary: `${rows.length} Mitglieder als CSV exportiert`,
      changes: {
        spalten: { to: header },
        anzahl: { to: rows.length },
        reichweite: { to: exportScopeLabel(ctx) },
      },
    });
  });

  return {
    csv: toCsv(header, body),
    count: rows.length,
    filename: `mitglieder-${toDateInputValue(new Date())}.csv`,
  };
}
