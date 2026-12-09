import type { Prisma } from "@/generated/prisma/client";
import { MemberStatus as MemberStatusEnum, type MemberStatus } from "@/generated/prisma/enums";
import type { LabelRecipient } from "@/lib/address-labels";
import { nextBirthday } from "@/lib/birthdays";
import { toCsv } from "@/lib/csv";
import { MONTH_NAMES, toDateInputValue, todayCalendarDate } from "@/lib/dates";
import { enumParam, param, type RawSearchParams } from "@/lib/search-params";
import { recordAudit } from "@/server/audit/audit";
import { forbidden } from "@/server/errors";
import { scopeFilter, scopeOf } from "@/server/permissions/policy";
import { auditActor, type TenantContext } from "@/server/tenancy/context-core";
import { canSeeBirthdays, searchWhere } from "./service";

/**
 * Listen zum Drucken und Exportieren (ADR-0026): Telefonliste, Geburtstagsliste, Adressetiketten. Jede Liste enthält nur
 * Mitglieder, die man mit dem nötigen Recht im eigenen Bereich sehen darf (`scopeFilter`), und jeder Abruf wird wie der
 * Mitglieder-Export protokolliert (Art und Anzahl, keine Inhalte).
 */

const MAX_ROWS = 5_000;

export interface ListFilter {
  departmentId?: string;
  status?: MemberStatus;
  /** Auswahl der Sammelbearbeitung (ADR-0029): genau diese Mitglieder (höchstens eine Listenseite). */
  memberIds?: string[];
  /** Suche und eigenes Feld wie in der Mitgliederliste („alle Treffer des Filters“). */
  q?: string;
  custom?: { fieldId: string; value: string };
}

/** Höchstens so viele IDs in der Adresse (eine Listenseite hat bis zu 100 Einträge). */
const MAX_IDS_IN_URL = 100;

/** Zusätzliche Bedingungen aus Auswahl, Suche und eigenem Feld – auch für den CSV-Export (export.ts). */
export function selectionWhere(
  ctx: TenantContext,
  filter: Pick<ListFilter, "memberIds" | "q" | "custom">,
): Prisma.MemberWhereInput[] {
  return [
    filter.memberIds ? { id: { in: filter.memberIds } } : {},
    filter.q ? searchWhere(ctx, filter.q) : {},
    filter.custom
      ? {
          customFieldValues: {
            some: { fieldId: filter.custom.fieldId, value: filter.custom.value },
          },
        }
      : {},
  ];
}

export const LIST_KIND_LABEL = {
  phone: "Telefonliste",
  birthdays: "Geburtstagsliste",
  labels: "Adressetiketten",
} as const;
type ListKind = keyof typeof LIST_KIND_LABEL;

const scoped = (
  ctx: TenantContext,
  key: "members:read" | "members:read_contact" | "members:read_private",
) =>
  scopeFilter<Prisma.MemberWhereInput>(ctx, key, {
    department: (ids) => ({ departments: { some: { departmentId: { in: [...ids] } } } }),
    own: (holder) => ({ id: holder.memberId ?? "kein-mitglied" }),
  });

/** Aktuelle Mitglieder (ohne Archiv, Papierkorb und – ohne Statusfilter – ohne Ausgetretene) mit Abteilung/Status. */
function baseWhere(ctx: TenantContext, filter: ListFilter): Prisma.MemberWhereInput[] {
  return [
    ...selectionWhere(ctx, filter),
    { archivedAt: null, deletedAt: null },
    filter.status ? { status: filter.status } : { status: { not: "LEFT" } },
    filter.departmentId ? { departments: { some: { departmentId: filter.departmentId } } } : {},
  ];
}

/**
 * Telefonliste und Etiketten: nur mit Lese- UND Kontaktrecht für den ganzen Verein oder die eigenen Abteilungen – eine
 * „Liste“ nur mit sich selbst (Reichweite „eigene Daten“) gibt es nicht.
 */
export function canPrintContactLists(ctx: TenantContext): boolean {
  const wide = (key: "members:read" | "members:read_contact") => {
    const scope = scopeOf(ctx, key);
    return scope === "CLUB" || scope === "DEPARTMENT";
  };
  return wide("members:read") && wide("members:read_contact");
}

async function audit(
  ctx: TenantContext,
  kind: ListKind,
  count: number,
  how: "Druckansicht" | "CSV",
): Promise<void> {
  await recordAudit(ctx.db, auditActor(ctx), {
    action: "members.list_printed",
    entityType: "Member",
    summary: `${LIST_KIND_LABEL[kind]} (${how}) mit ${count} ${count === 1 ? "Eintrag" : "Einträgen"}`,
    changes: { liste: { to: LIST_KIND_LABEL[kind] }, anzahl: { to: count } },
  });
}

// ---------------------------------------------------------------------------------------------
// Telefonliste
// ---------------------------------------------------------------------------------------------

export interface PhoneListRow {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  departments: string;
}

async function phoneRows(ctx: TenantContext, filter: ListFilter): Promise<PhoneListRow[]> {
  if (!canPrintContactLists(ctx)) throw forbidden();
  const rows = await ctx.db.member.findMany({
    where: {
      AND: [
        ...baseWhere(ctx, filter),
        scoped(ctx, "members:read") ?? {},
        scoped(ctx, "members:read_contact") ?? {},
      ],
    },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      phone: true,
      email: true,
      departments: {
        select: { department: { select: { name: true } } },
        orderBy: { department: { name: "asc" } },
      },
    },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    take: MAX_ROWS,
  });
  return rows.map((row) => ({
    id: row.id,
    name: `${row.lastName}, ${row.firstName}`,
    phone: row.phone,
    email: row.email,
    departments: row.departments.map((d) => d.department.name).join(", "),
  }));
}

export async function phoneList(ctx: TenantContext, filter: ListFilter) {
  const rows = await phoneRows(ctx, filter);
  await audit(ctx, "phone", rows.length, "Druckansicht");
  return rows;
}

export async function phoneListCsv(ctx: TenantContext, filter: ListFilter) {
  const rows = await phoneRows(ctx, filter);
  await audit(ctx, "phone", rows.length, "CSV");
  return {
    csv: toCsv(
      ["Name", "Telefon", "E-Mail", "Abteilungen"],
      rows.map((row) => [row.name, row.phone, row.email, row.departments]),
    ),
    filename: `telefonliste-${toDateInputValue(new Date())}.csv`,
  };
}

// ---------------------------------------------------------------------------------------------
// Geburtstagsliste
// ---------------------------------------------------------------------------------------------

export interface BirthdayListRow {
  id: string;
  name: string;
  /** Monat 1–12 und Tag – ohne Geburtsjahr. */
  month: number;
  day: number;
  /** Alter nur bei runden Geburtstagen (10, 20, 30 …), sonst `null`. */
  roundAge: number | null;
}

/**
 * Geburtstage in den Monaten `fromMonth` bis `toMonth` (über den Jahreswechsel möglich, z. B. 11 bis 2). Dieselbe Regel wie
 * die Geburtstagskarte des Dashboards: nur mit Recht auf sensible Daten (vereinsweit oder für die eigenen Abteilungen),
 * nur aktive, passive und Ehrenmitglieder. Gedruckt werden Tag und Monat; das Alter nur bei runden Geburtstagen.
 */
export async function birthdayList(
  ctx: TenantContext,
  range: { fromMonth: number; toMonth: number; departmentId?: string },
  now: Date = new Date(),
): Promise<BirthdayListRow[]> {
  if (!canSeeBirthdays(ctx)) throw forbidden();
  const months = monthsBetween(range.fromMonth, range.toMonth);
  const rows = await ctx.db.member.findMany({
    where: {
      AND: [
        { archivedAt: null, deletedAt: null, birthDate: { not: null } },
        { status: { in: ["ACTIVE", "PASSIVE", "HONORARY"] } },
        range.departmentId ? { departments: { some: { departmentId: range.departmentId } } } : {},
        scoped(ctx, "members:read") ?? {},
        scoped(ctx, "members:read_private") ?? {},
      ],
    },
    select: { id: true, firstName: true, lastName: true, birthDate: true },
    take: MAX_ROWS,
  });
  const today = todayCalendarDate(now);
  const result = rows
    .filter((row) => months.includes(row.birthDate!.getUTCMonth() + 1))
    .map((row) => {
      const birth = row.birthDate!;
      const month = birth.getUTCMonth() + 1;
      // Alter am Geburtstag im betrachteten Zeitraum: im Jahr des nächsten Geburtstags ab heute.
      const turns = nextBirthday(birth, today).turns;
      return {
        id: row.id,
        name: `${row.firstName} ${row.lastName}`,
        month,
        day: birth.getUTCDate(),
        roundAge: turns > 0 && turns % 10 === 0 ? turns : null,
      };
    })
    .sort(
      (a, b) =>
        months.indexOf(a.month) - months.indexOf(b.month) ||
        a.day - b.day ||
        a.name.localeCompare(b.name, "de"),
    );
  await audit(ctx, "birthdays", result.length, "Druckansicht");
  return result;
}

/** Monate von–bis, über den Jahreswechsel: 11 bis 2 → [11, 12, 1, 2]. */
export function monthsBetween(from: number, to: number): number[] {
  const start = Math.min(12, Math.max(1, Math.floor(from)));
  const end = Math.min(12, Math.max(1, Math.floor(to)));
  const months: number[] = [];
  for (let m = start; ; m = (m % 12) + 1) {
    months.push(m);
    if (m === end || months.length === 12) break;
  }
  return months;
}

export const monthName = (month: number) => MONTH_NAMES[month - 1] ?? "";

// ---------------------------------------------------------------------------------------------
// Adressetiketten
// ---------------------------------------------------------------------------------------------

/** Empfänger für Etiketten: Mitglieder der Auswahl, deren Anschrift man sehen darf. */
export async function labelRecipients(
  ctx: TenantContext,
  filter: ListFilter,
): Promise<LabelRecipient[]> {
  if (!canPrintContactLists(ctx)) throw forbidden();
  const rows = await ctx.db.member.findMany({
    where: {
      AND: [
        ...baseWhere(ctx, filter),
        scoped(ctx, "members:read") ?? {},
        scoped(ctx, "members:read_contact") ?? {},
      ],
    },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      street: true,
      postalCode: true,
      city: true,
      country: true,
    },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    take: MAX_ROWS,
  });
  await audit(ctx, "labels", rows.length, "Druckansicht");
  return rows.map((row) => ({
    id: row.id,
    name: `${row.firstName} ${row.lastName}`,
    street: row.street,
    postalCode: row.postalCode,
    city: row.city,
    country: row.country,
  }));
}

/** Auswahl aus den Adressparametern (`abteilung`, `status`) – Unbekanntes wird ignoriert. */
export function listFilterFromParams(params: RawSearchParams): ListFilter {
  const ids = (param(params, "ids") ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter((id) => id.length > 0 && id.length <= 64)
    .slice(0, MAX_IDS_IN_URL);
  const feld = param(params, "feld");
  const at = feld ? feld.indexOf(":") : -1;
  return {
    departmentId: param(params, "abteilung") || undefined,
    status: enumParam(params, "status", Object.values(MemberStatusEnum)),
    memberIds: ids.length > 0 ? ids : undefined,
    q: param(params, "q")?.slice(0, 200) || undefined,
    custom: feld && at > 0 ? { fieldId: feld.slice(0, at), value: feld.slice(at + 1) } : undefined,
  };
}
