import type { Prisma } from "@/generated/prisma/client";
import { formatCalendarDate, formatDateTime, todayCalendarDate } from "@/lib/dates";
import {
  describeResignationRule,
  readResignationSettings,
  resignationEffectiveDate,
  type ResignationSettings,
} from "@/lib/resignation";
import { parseInput } from "@/server/action";
import { diffChanges, recordAudit } from "@/server/audit/audit";
import type { TenantTx } from "@/server/db/tenant";
import { env } from "@/server/env";
import { conflict, forbidden, notFound } from "@/server/errors";
import { sendMailDeferred } from "@/server/mail";
import { assertCan, can, scopeFilter } from "@/server/permissions/policy";
import { auditActor, type TenantContext } from "@/server/tenancy/context-core";
import { notifyUsers } from "@/modules/notifications/service";
import { declareResignationSchema, type ResignationSettingsInput } from "./resignation-schemas";
import { assertMayRevokeAccess, assertNotLastAdmin, suspendAccess } from "./service";

/**
 * Austritt selbst erklären (ADR-0026). Der Verein schaltet es ein und legt Termin und Frist fest; das Mitglied erklärt
 * den Austritt unter „Mein Profil“ und bekommt sofort eine Eingangsbestätigung (E-Mail und App). Die Verwaltung – wer das
 * Mitglied ändern darf – bestätigt: Dann gilt `leftAt` = Austrittsdatum; ist der Tag schon da, wird der Status
 * „ausgetreten“ (wie beim Ändern von Hand, mit Sperre des Zugangs). Liegt er in der Zukunft, setzt der Job `members` den
 * Status am Tag danach. Solange nicht bestätigt, kann das Mitglied zurücknehmen.
 */

// ---------------------------------------------------------------------------------------------
// Einstellung des Vereins
// ---------------------------------------------------------------------------------------------

export async function getResignationSettings(ctx: TenantContext): Promise<ResignationSettings> {
  assertCan(ctx, "club:update");
  const club = await ctx.db.club.findFirstOrThrow({ select: { settings: true } });
  return readResignationSettings(club.settings);
}

export async function updateResignationSettings(
  ctx: TenantContext,
  input: ResignationSettingsInput,
): Promise<void> {
  assertCan(ctx, "club:update");
  await ctx.db.$transaction(async (tx) => {
    const club = await tx.club.findFirstOrThrow({ select: { settings: true } });
    const previous = (club.settings as Record<string, unknown> | null) ?? {};
    const before = readResignationSettings(previous);
    const after: ResignationSettings = { ...input };
    await tx.club.update({
      where: { id: ctx.clubId },
      data: { settings: { ...previous, resignation: { ...after } } },
    });
    const changes = diffChanges({ ...before }, { ...after });
    if (changes) {
      await recordAudit(tx, auditActor(ctx), {
        action: "club.resignation_settings_updated",
        entityType: "Club",
        entityId: ctx.clubId,
        summary: after.enabled
          ? `Austritt in der App: ${describeResignationRule(after)}`
          : "Austritt in der App ausgeschaltet",
        changes,
      });
    }
  });
}

// ---------------------------------------------------------------------------------------------
// Mitglied: eigene Erklärung
// ---------------------------------------------------------------------------------------------

export interface ResignationView {
  id: string;
  status: "PENDING" | "CONFIRMED" | "WITHDRAWN";
  declaredAt: Date;
  effectiveOn: Date;
  rule: string;
  reason: string | null;
  decidedAt: Date | null;
}

const viewSelect = {
  id: true,
  status: true,
  declaredAt: true,
  effectiveOn: true,
  rule: true,
  reason: true,
  decidedAt: true,
} satisfies Prisma.MemberResignationSelect;

export interface MyResignation {
  memberName: string;
  /** Darf das Mitglied den Austritt in der App erklären? */
  enabled: boolean;
  /** Schon ausgetreten (Status oder Austrittsdatum gesetzt)? Dann gibt es nichts mehr zu erklären. */
  alreadyLeft: boolean;
  rule: string;
  note: string | null;
  /** Austrittsdatum, wenn heute erklärt würde. */
  previewEffectiveOn: Date;
  /** Offene oder zuletzt bestätigte Erklärung. */
  current: ResignationView | null;
}

/** Stand für die Seite „Austritt erklären“ – nur das eigene Mitglied. `null` ohne verknüpftes Mitglied. */
export async function getMyResignation(
  ctx: TenantContext,
  now: Date = new Date(),
): Promise<MyResignation | null> {
  if (!ctx.memberId) return null;
  const [club, member, current] = await Promise.all([
    ctx.db.club.findFirstOrThrow({ select: { settings: true } }),
    ctx.db.member.findFirst({
      where: { id: ctx.memberId, deletedAt: null },
      select: { firstName: true, lastName: true, status: true, leftAt: true },
    }),
    ctx.db.memberResignation.findFirst({
      where: { memberId: ctx.memberId, status: { in: ["PENDING", "CONFIRMED"] } },
      orderBy: { declaredAt: "desc" },
      select: viewSelect,
    }),
  ]);
  if (!member) return null;
  const settings = readResignationSettings(club.settings);
  return {
    memberName: `${member.firstName} ${member.lastName}`,
    enabled: settings.enabled,
    alreadyLeft: member.status === "LEFT" || member.leftAt !== null,
    rule: describeResignationRule(settings),
    note: settings.note,
    previewEffectiveOn: resignationEffectiveDate(now, settings),
    current,
  };
}

/** Benutzer, die das Mitglied ändern dürfen (Recht `members:update` im ganzen Verein oder als Leitung seiner Abteilung). */
export async function managersOf(tx: TenantTx, memberId: string): Promise<string[]> {
  const departments = await tx.memberDepartment.findMany({
    where: { memberId },
    select: { departmentId: true },
  });
  const leaders = await tx.memberDepartment.findMany({
    where: {
      departmentId: { in: departments.map((d) => d.departmentId) },
      isLeader: true,
      member: { userId: { not: null }, deletedAt: null },
    },
    select: { member: { select: { userId: true } } },
  });
  const leaderIds = leaders.map((l) => l.member.userId!).filter(Boolean);
  const rows = await tx.clubMembership.findMany({
    where: {
      status: "ACTIVE",
      user: { disabledAt: null, deletedAt: null },
      OR: [
        { role: { permissions: { some: { permissionKey: "members:update", scope: "CLUB" } } } },
        {
          userId: { in: leaderIds },
          role: {
            permissions: { some: { permissionKey: "members:update", scope: "DEPARTMENT" } },
          },
        },
      ],
    },
    select: { userId: true },
  });
  return rows.map((r) => r.userId);
}

export async function declareResignation(
  ctx: TenantContext,
  input: unknown,
  now: Date = new Date(),
): Promise<ResignationView> {
  const data = parseInput(declareResignationSchema, input);
  if (!ctx.memberId) throw notFound("Dein Mitglied");
  const memberId = ctx.memberId;
  return ctx.db.$transaction(async (tx) => {
    const club = await tx.club.findFirstOrThrow({ select: { settings: true, name: true } });
    const settings = readResignationSettings(club.settings);
    if (!settings.enabled)
      throw forbidden(
        "Dein Verein nimmt den Austritt nicht in der App entgegen. Bitte wende dich an den Vorstand.",
      );
    const member = await tx.member.findFirst({
      where: { id: memberId, deletedAt: null, archivedAt: null },
      select: { firstName: true, lastName: true, status: true, leftAt: true, email: true },
    });
    if (!member) throw notFound("Dein Mitglied");
    if (member.status === "LEFT" || member.leftAt)
      throw conflict("Für dich ist schon ein Austritt eingetragen.");
    const open = await tx.memberResignation.findFirst({
      where: { memberId, status: "PENDING" },
      select: { id: true },
    });
    if (open) throw conflict("Du hast deinen Austritt schon erklärt.");

    const effectiveOn = resignationEffectiveDate(now, settings);
    const rule = describeResignationRule(settings);
    const created = await tx.memberResignation.create({
      data: {
        clubId: ctx.clubId,
        memberId,
        declaredAt: now,
        effectiveOn,
        rule,
        reason: data.reason,
        declaredById: ctx.userId,
      },
      select: viewSelect,
    });
    const name = `${member.firstName} ${member.lastName}`;
    await recordAudit(tx, auditActor(ctx), {
      action: "member.resignation_declared",
      entityType: "Member",
      entityId: memberId,
      summary: `${name} hat den Austritt zum ${formatCalendarDate(effectiveOn)} erklärt`,
    });

    // Eingangsbestätigung: in der App und per E-Mail (an die Adresse des Zugangs, sonst die des Mitglieds).
    const confirmation = `Deine Austrittserklärung ist am ${formatDateTime(now)} Uhr eingegangen. Austritt ${rule}: Deine Mitgliedschaft endet mit dem ${formatCalendarDate(effectiveOn)}. Der Verein bestätigt den Austritt noch. Bis dahin kannst du die Erklärung unter „Mein Profil“ zurücknehmen.`;
    await notifyUsers(tx, ctx.clubId, {
      userIds: [ctx.userId],
      type: "SYSTEM",
      title: "Austrittserklärung eingegangen",
      body: confirmation,
      linkUrl: "/profil/austritt",
      push: false,
    });
    const account = await tx.clubMembership.findFirst({
      where: { userId: ctx.userId },
      select: { user: { select: { email: true } } },
    });
    const to = account?.user.email ?? member.email;
    if (to)
      await sendMailDeferred({
        to,
        subject: `Eingangsbestätigung: Austritt aus ${club.name}`,
        text: [
          `Hallo ${name},`,
          "",
          confirmation,
          "",
          `Erklärt am: ${formatDateTime(now)} Uhr`,
          `Austritt zum: ${formatCalendarDate(effectiveOn)}`,
          "",
          `Den Stand siehst du hier: ${env.APP_URL}/profil/austritt`,
          "",
          "Viele Grüße",
          club.name,
        ].join("\n"),
      });

    // Wer das Mitglied ändern darf, bekommt einen Hinweis – ohne Grund (der steht nur am Mitglied).
    await notifyUsers(tx, ctx.clubId, {
      userIds: (await managersOf(tx, memberId)).filter((id) => id !== ctx.userId),
      type: "SYSTEM",
      title: `Austrittserklärung von ${name}`.slice(0, 200),
      body: `Austritt zum ${formatCalendarDate(effectiveOn)} (${rule}). Bitte prüfen und bestätigen.`,
      linkUrl: `/mitglieder/${memberId}`,
      email: true,
      push: false,
    });
    return created;
  });
}

export async function withdrawResignation(ctx: TenantContext): Promise<void> {
  if (!ctx.memberId) throw notFound("Die Austrittserklärung");
  const memberId = ctx.memberId;
  await ctx.db.$transaction(async (tx) => {
    const open = await tx.memberResignation.findFirst({
      where: { memberId, status: "PENDING" },
      select: {
        id: true,
        effectiveOn: true,
        member: { select: { firstName: true, lastName: true } },
      },
    });
    if (!open) throw notFound("Die offene Austrittserklärung");
    const result = await tx.memberResignation.updateMany({
      where: { id: open.id, status: "PENDING" },
      data: { status: "WITHDRAWN", decidedAt: new Date(), decidedById: ctx.userId },
    });
    if (result.count === 0) throw conflict("Die Erklärung wurde gerade schon bearbeitet.");
    const name = `${open.member.firstName} ${open.member.lastName}`;
    await recordAudit(tx, auditActor(ctx), {
      action: "member.resignation_withdrawn",
      entityType: "Member",
      entityId: memberId,
      summary: `${name} hat die Austrittserklärung zurückgenommen`,
    });
    await notifyUsers(tx, ctx.clubId, {
      userIds: (await managersOf(tx, memberId)).filter((id) => id !== ctx.userId),
      type: "SYSTEM",
      title: `Austritt zurückgenommen: ${name}`.slice(0, 200),
      body: `Die Austrittserklärung zum ${formatCalendarDate(open.effectiveOn)} gilt nicht mehr.`,
      linkUrl: `/mitglieder/${memberId}`,
      push: false,
    });
  });
}

// ---------------------------------------------------------------------------------------------
// Verwaltung: sehen und bestätigen
// ---------------------------------------------------------------------------------------------

const updateScope = (ctx: TenantContext) =>
  scopeFilter<Prisma.MemberWhereInput>(ctx, "members:update", {
    department: (ids) => ({ departments: { some: { departmentId: { in: [...ids] } } } }),
    own: (holder) => ({ id: holder.memberId ?? "kein-mitglied" }),
  });

export interface PendingResignation extends ResignationView {
  memberId: string;
  memberName: string;
}

/** Offene Erklärungen der Mitglieder, die man ändern darf (leer ohne Recht). */
export async function listPendingResignations(ctx: TenantContext): Promise<PendingResignation[]> {
  if (!can(ctx, "members:update")) return [];
  const rows = await ctx.db.memberResignation.findMany({
    where: {
      status: "PENDING",
      // Die eigene Erklärung bestätigt jemand anderes (siehe confirmResignation).
      memberId: ctx.memberId ? { not: ctx.memberId } : undefined,
      member: { deletedAt: null, ...(updateScope(ctx) ?? {}) },
    },
    orderBy: { declaredAt: "asc" },
    select: { ...viewSelect, member: { select: { id: true, firstName: true, lastName: true } } },
  });
  return rows.map(({ member, ...row }) => ({
    ...row,
    memberId: member.id,
    memberName: `${member.firstName} ${member.lastName}`,
  }));
}

/** Erklärungen am Mitglied (offen oder bestätigt) – nur für, wer das Mitglied ändern darf; sonst `null`. */
export async function getMemberResignation(
  ctx: TenantContext,
  memberId: string,
): Promise<ResignationView | null> {
  if (!can(ctx, "members:update")) return null;
  return ctx.db.memberResignation.findFirst({
    where: {
      memberId,
      status: { in: ["PENDING", "CONFIRMED"] },
      member: updateScope(ctx) ?? {},
    },
    orderBy: { declaredAt: "desc" },
    select: viewSelect,
  });
}

/**
 * Bestätigen: Austrittsdatum ins Mitglied übernehmen. Ist der Tag erreicht, gleich mit Status „ausgetreten“ (sperrt den
 * Zugang wie beim Ändern von Hand); sonst bleibt der Status bis dahin, und der Job `members` setzt ihn später.
 */
export async function confirmResignation(
  ctx: TenantContext,
  id: string,
  today: Date = todayCalendarDate(),
): Promise<void> {
  assertCan(ctx, "members:update");
  const row = await ctx.db.memberResignation.findFirst({
    where: { id, member: { deletedAt: null, ...(updateScope(ctx) ?? {}) } },
    select: {
      id: true,
      status: true,
      effectiveOn: true,
      memberId: true,
      member: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          status: true,
          leftAt: true,
          userId: true,
        },
      },
    },
  });
  if (!row) throw notFound("Die Austrittserklärung");
  if (row.status !== "PENDING") throw conflict("Die Erklärung ist nicht mehr offen.");
  // Vier Augen: Die eigene Erklärung bestätigt immer jemand anderes (auch bei Rollen mit Reichweite „eigene Daten“).
  if (row.memberId === ctx.memberId) throw forbidden();
  const leavesNow = row.effectiveOn.getTime() <= today.getTime();
  if (leavesNow) await assertMayRevokeAccess(ctx, row.member.userId);
  const name = `${row.member.firstName} ${row.member.lastName}`;
  await ctx.db.$transaction(async (tx) => {
    const result = await tx.memberResignation.updateMany({
      where: { id: row.id, status: "PENDING" },
      data: { status: "CONFIRMED", decidedAt: new Date(), decidedById: ctx.userId },
    });
    if (result.count === 0) throw conflict("Die Erklärung wurde gerade schon bearbeitet.");
    await tx.member.update({
      where: { id: row.memberId },
      data: { leftAt: row.effectiveOn, ...(leavesNow ? { status: "LEFT" as const } : {}) },
    });
    if (leavesNow && row.member.status !== "LEFT") {
      await assertNotLastAdmin(tx, row.member.userId);
      await suspendAccess(tx, row.member);
    }
    await recordAudit(tx, auditActor(ctx), {
      action: "member.resignation_confirmed",
      entityType: "Member",
      entityId: row.memberId,
      summary: `Austritt von ${name} zum ${formatCalendarDate(row.effectiveOn)} bestätigt`,
      changes: {
        leftAt: { from: row.member.leftAt, to: row.effectiveOn },
        ...(leavesNow ? { status: { from: row.member.status, to: "LEFT" } } : {}),
      },
    });
    if (row.member.userId && !leavesNow)
      await notifyUsers(tx, ctx.clubId, {
        userIds: [row.member.userId],
        type: "SYSTEM",
        title: "Austritt bestätigt",
        body: `Der Verein hat deinen Austritt bestätigt. Deine Mitgliedschaft endet mit dem ${formatCalendarDate(row.effectiveOn)}.`,
        linkUrl: "/profil/austritt",
        email: true,
        push: false,
      });
  });
}
