import type { Prisma } from "@/generated/prisma/client";
import { formatCalendarDate, parseCalendarDate, todayCalendarDate } from "@/lib/dates";
import {
  daysUntil,
  officeTermState,
  OFFICE_EXPIRED_VISIBLE_DAYS,
  OFFICE_REMINDER_DAYS,
} from "@/lib/club-duties";
import { memberReadScope } from "@/modules/members/service";
import { recordAudit } from "@/server/audit/audit";
import { forbidden, notFound, validationFailed } from "@/server/errors";
import { can, scopeOf } from "@/server/permissions/policy";
import { auditActor, type TenantContext } from "@/server/tenancy/context-core";
import type { OfficeInput } from "./schemas";

/**
 * Ämter mit Amtszeit (ADR-0027): wer im Verein welches Amt hat, seit wann und bis wann. `Member.clubFunction` bleibt als
 * Freitext daneben bestehen.
 *
 * Rechte: Sehen darf die Liste, wer Mitglieder im ganzen Verein oder in Abteilungen sehen darf (`members:read`, nicht nur
 * eigene); am Mitglied sieht man dessen Ämter, wenn man das Mitglied sieht. Pflegen darf, wer Mitglieder vereinsweit
 * bearbeiten darf (`members:update` mit Reichweite Verein – Vorstand und Verwaltung).
 * Erinnerung: {@link OFFICE_REMINDER_DAYS} Tage vor Ende der Amtszeit (Job „reminders“, `sendOfficeTermReminders`).
 */
export interface OfficeDto {
  id: string;
  title: string;
  member: { id: string; name: string };
  electedOn: Date | null;
  termEndsOn: Date | null;
  state: ReturnType<typeof officeTermState>;
  /** Tage bis zum Ende der Amtszeit (negativ = vorbei); `null` ohne Ende. */
  daysLeft: number | null;
}

export const canManageOffices = (ctx: TenantContext) => scopeOf(ctx, "members:update") === "CLUB";

export function canSeeOffices(ctx: TenantContext): boolean {
  const scope = scopeOf(ctx, "members:read");
  return scope === "CLUB" || scope === "DEPARTMENT";
}

const include = {
  member: { select: { id: true, firstName: true, lastName: true } },
} satisfies Prisma.ClubOfficeInclude;
type Row = Prisma.ClubOfficeGetPayload<{ include: typeof include }>;

function toDto(row: Row, today: Date): OfficeDto {
  return {
    id: row.id,
    title: row.title,
    member: { id: row.member.id, name: `${row.member.firstName} ${row.member.lastName}` },
    electedOn: row.electedOn,
    termEndsOn: row.termEndsOn,
    state: officeTermState(row.termEndsOn, today),
    daysLeft: row.termEndsOn ? daysUntil(row.termEndsOn, today) : null,
  };
}

const visibleMembers = (ctx: TenantContext): Prisma.MemberWhereInput => ({
  AND: [{ deletedAt: null }, memberReadScope(ctx) ?? {}],
});

export async function listOffices(ctx: TenantContext): Promise<OfficeDto[]> {
  if (!canSeeOffices(ctx)) throw forbidden();
  const rows = await ctx.db.clubOffice.findMany({
    where: { member: visibleMembers(ctx) },
    include,
    orderBy: [{ title: "asc" }, { electedOn: "desc" }],
  });
  const today = todayCalendarDate();
  return rows.map((row) => toDto(row, today));
}

/** Ämter eines Mitglieds (für die Mitgliederseite) – leer, wenn man das Mitglied nicht sieht. */
export async function officesOfMember(ctx: TenantContext, memberId: string): Promise<OfficeDto[]> {
  if (!can(ctx, "members:read")) return [];
  const rows = await ctx.db.clubOffice.findMany({
    where: { memberId, member: visibleMembers(ctx) },
    include,
    orderBy: { title: "asc" },
  });
  const today = todayCalendarDate();
  return rows.map((row) => toDto(row, today));
}

/**
 * Ämter, deren Amtszeit in den nächsten {@link OFFICE_REMINDER_DAYS} Tagen endet oder vor höchstens
 * {@link OFFICE_EXPIRED_VISIBLE_DAYS} Tagen abgelaufen ist (Dashboard). Länger abgelaufene Ämter (z. B. eingetragene frühere
 * Amtszeiten) stehen nur in der Ämterliste und verdrängen so nicht die Ämter, die bald enden.
 */
export async function listEndingOffices(ctx: TenantContext): Promise<OfficeDto[]> {
  if (!canManageOffices(ctx)) return [];
  const today = todayCalendarDate();
  const until = new Date(today.getTime() + OFFICE_REMINDER_DAYS * 86_400_000);
  const since = new Date(today.getTime() - OFFICE_EXPIRED_VISIBLE_DAYS * 86_400_000);
  const rows = await ctx.db.clubOffice.findMany({
    where: { termEndsOn: { gte: since, lte: until }, member: { deletedAt: null } },
    include,
    orderBy: { termEndsOn: "asc" },
    take: 20,
  });
  return rows.map((row) => toDto(row, today));
}

/** Mitglieder für die Auswahl „Person“. */
export async function listOfficeMemberOptions(
  ctx: TenantContext,
): Promise<{ value: string; label: string }[]> {
  if (!canManageOffices(ctx)) throw forbidden();
  const members = await ctx.db.member.findMany({
    where: { archivedAt: null, deletedAt: null },
    select: { id: true, firstName: true, lastName: true },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    take: 2000,
  });
  return members.map((m) => ({ value: m.id, label: `${m.lastName}, ${m.firstName}` }));
}

async function loadMember(ctx: TenantContext, memberId: string) {
  const member = await ctx.db.member.findFirst({
    where: { id: memberId, deletedAt: null },
    select: { id: true, firstName: true, lastName: true },
  });
  if (!member) throw validationFailed({ memberId: ["Diese Person gibt es nicht (mehr)."] });
  return member;
}

const day = (value: string | undefined) => (value ? parseCalendarDate(value) : null);
const describe = (input: OfficeInput, name: string) =>
  `${input.title}: ${name}${input.termEndsOn ? ` bis ${formatCalendarDate(day(input.termEndsOn))}` : ""}`;

export async function createOffice(
  ctx: TenantContext,
  input: OfficeInput,
): Promise<{ id: string }> {
  if (!canManageOffices(ctx)) throw forbidden();
  const member = await loadMember(ctx, input.memberId);
  return ctx.db.$transaction(async (tx) => {
    const office = await tx.clubOffice.create({
      data: {
        clubId: ctx.clubId,
        title: input.title,
        memberId: member.id,
        electedOn: day(input.electedOn),
        termEndsOn: day(input.termEndsOn),
      },
    });
    await recordAudit(tx, auditActor(ctx), {
      action: "office.created",
      entityType: "ClubOffice",
      entityId: office.id,
      summary: `Amt eingetragen – ${describe(input, `${member.firstName} ${member.lastName}`)}`,
    });
    return { id: office.id };
  });
}

export async function updateOffice(
  ctx: TenantContext,
  id: string,
  input: OfficeInput,
): Promise<void> {
  if (!canManageOffices(ctx)) throw forbidden();
  const before = await ctx.db.clubOffice.findFirst({ where: { id } });
  if (!before) throw notFound("Das Amt");
  const member = await loadMember(ctx, input.memberId);
  const termEndsOn = day(input.termEndsOn);
  const endChanged = (before.termEndsOn?.getTime() ?? null) !== (termEndsOn?.getTime() ?? null);
  await ctx.db.$transaction(async (tx) => {
    await tx.clubOffice.update({
      where: { id },
      data: {
        title: input.title,
        memberId: member.id,
        electedOn: day(input.electedOn),
        termEndsOn,
        // Neues Ende (z. B. nach der Wiederwahl) → die Erinnerung kommt für das neue Ende wieder.
        ...(endChanged || before.memberId !== member.id ? { reminderSentAt: null } : {}),
      },
    });
    await recordAudit(tx, auditActor(ctx), {
      action: "office.updated",
      entityType: "ClubOffice",
      entityId: id,
      summary: `Amt geändert – ${describe(input, `${member.firstName} ${member.lastName}`)}`,
    });
  });
}

export async function deleteOffice(ctx: TenantContext, id: string): Promise<void> {
  if (!canManageOffices(ctx)) throw forbidden();
  const row = await ctx.db.clubOffice.findFirst({ where: { id } });
  if (!row) throw notFound("Das Amt");
  await ctx.db.$transaction(async (tx) => {
    await tx.clubOffice.delete({ where: { id } });
    await recordAudit(tx, auditActor(ctx), {
      action: "office.deleted",
      entityType: "ClubOffice",
      entityId: id,
      summary: `Amt „${row.title}“ entfernt`,
    });
  });
}
