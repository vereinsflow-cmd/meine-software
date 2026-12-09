import type { PermissionScope } from "@/generated/prisma/enums";
import { recordAudit } from "@/server/audit/audit";
import { issueInvitation } from "@/server/auth/invitations";
import { getTwoFactorResetInfo, resetTwoFactor } from "@/server/auth/two-factor";
import { badRequest, forbidden, notFound } from "@/server/errors";
import { PERMISSIONS, isPermissionKey, type PermissionKey } from "@/server/permissions/catalog";
import { SYSTEM_ROLE_KEYS } from "@/server/permissions/defaults";
import { assertCan, can, grantsCoverRole } from "@/server/permissions/policy";
import { auditActor, type TenantContext } from "@/server/tenancy/context-core";
import { assertNotLastAdmin } from "@/modules/members/service";
import type { InviteInput } from "./schemas";

/**
 * Benutzer und Rollen eines Vereins.
 *
 * Sicherheitsregeln:
 *  - Rechteausweitung ausgeschlossen: Man kann nur Rollen vergeben, deren Rechte man selbst vollständig besitzt.
 *  - Man kann sich nicht selbst sperren, entfernen oder die eigene Rolle ändern (Aussperr-Schutz).
 *  - Der letzte Vereinsadministrator bleibt immer erhalten.
 */

export interface RoleSummary {
  id: string;
  key: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  permissions: { key: PermissionKey; label: string; module: string; scope: PermissionScope }[];
  /** Darf der aktuelle Benutzer diese Rolle vergeben? */
  assignable: boolean;
  userCount: number;
}

export async function listRoles(ctx: TenantContext): Promise<RoleSummary[]> {
  assertCan(ctx, "users:read");
  const [roles, counts] = await Promise.all([
    ctx.db.role.findMany({ include: { permissions: true }, orderBy: { createdAt: "asc" } }),
    ctx.db.clubMembership.groupBy({
      by: ["roleId"],
      where: { status: "ACTIVE" },
      _count: { _all: true },
    }),
  ]);
  // Reihenfolge der Anlage. Die Standardrollen eines Vereins entstehen in einer Transaktion und können denselben
  // Zeitstempel tragen – dann entscheidet die Reihenfolge aus `SYSTEM_ROLE_KEYS` (Kassenprüfer zuletzt).
  const systemOrder = (key: string) => {
    const index = (SYSTEM_ROLE_KEYS as readonly string[]).indexOf(key);
    return index === -1 ? SYSTEM_ROLE_KEYS.length : index;
  };
  roles.sort(
    (a, b) =>
      a.createdAt.getTime() - b.createdAt.getTime() || systemOrder(a.key) - systemOrder(b.key),
  );
  return roles.map((role) => ({
    id: role.id,
    key: role.key,
    name: role.name,
    description: role.description,
    isSystem: role.isSystem,
    permissions: role.permissions
      .filter((p) => isPermissionKey(p.permissionKey))
      .map((p) => {
        const key = p.permissionKey as PermissionKey;
        return {
          key,
          label: PERMISSIONS[key].label,
          module: PERMISSIONS[key].module,
          scope: p.scope,
        };
      }),
    assignable: can(ctx, "users:manage") && grantsCoverRole(ctx, role),
    userCount: counts.find((c) => c.roleId === role.id)?._count._all ?? 0,
  }));
}

export interface ClubUser {
  membershipId: string;
  userId: string;
  name: string;
  email: string;
  roleId: string;
  roleName: string;
  status: "ACTIVE" | "SUSPENDED";
  joinedAt: Date;
  lastLoginAt: Date | null;
  memberId: string | null;
  isSelf: boolean;
  /** Zwei-Faktor-Anmeldung eingeschaltet? Nur für `users:manage` (sonst immer `false`). */
  twoFactorEnabled: boolean;
}

export async function listClubUsers(ctx: TenantContext): Promise<ClubUser[]> {
  assertCan(ctx, "users:read");
  const showLogin = can(ctx, "users:manage");
  const rows = await ctx.db.clubMembership.findMany({
    include: {
      user: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          lastLoginAt: true,
          totpEnabledAt: true,
        },
      },
      role: { select: { name: true } },
      member: { select: { id: true } },
    },
    orderBy: [{ user: { lastName: "asc" } }, { user: { firstName: "asc" } }],
  });
  return rows.map((row) => ({
    membershipId: row.id,
    userId: row.userId,
    name: `${row.user.firstName} ${row.user.lastName}`,
    email: row.user.email,
    roleId: row.roleId,
    roleName: row.role.name,
    status: row.status,
    joinedAt: row.joinedAt,
    lastLoginAt: showLogin ? row.user.lastLoginAt : null,
    memberId: row.member?.id ?? null,
    isSelf: row.userId === ctx.userId,
    twoFactorEnabled: showLogin && row.user.totpEnabledAt !== null,
  }));
}

export interface PendingInvitation {
  id: string;
  email: string;
  roleName: string;
  memberName: string | null;
  expiresAt: Date;
  createdAt: Date;
  expired: boolean;
}

export async function listInvitations(ctx: TenantContext): Promise<PendingInvitation[]> {
  if (!can(ctx, "users:invite") && !can(ctx, "users:manage")) throw forbidden();
  const rows = await ctx.db.invitation.findMany({
    where: { acceptedAt: null, revokedAt: null },
    include: {
      role: { select: { name: true } },
      member: { select: { firstName: true, lastName: true } },
    },
    orderBy: { createdAt: "desc" },
  });
  const now = Date.now();
  return rows.map((row) => ({
    id: row.id,
    email: row.email,
    roleName: row.role.name,
    memberName: row.member ? `${row.member.firstName} ${row.member.lastName}` : null,
    expiresAt: row.expiresAt,
    createdAt: row.createdAt,
    expired: row.expiresAt.getTime() <= now,
  }));
}

/**
 * Mitglieder ohne Benutzerkonto (Auswahl beim Einladen). Nur mit Leserecht auf Kontaktdaten. Ohne archivierte, ausgetretene
 * und gesperrte – die lädt `issueInvitation` nicht ein.
 */
export async function listInvitableMembers(
  ctx: TenantContext,
): Promise<{ id: string; name: string; email: string | null }[]> {
  if (!can(ctx, "users:invite") || !can(ctx, "members:read_contact")) return [];
  const rows = await ctx.db.member.findMany({
    where: {
      userId: null,
      archivedAt: null,
      deletedAt: null,
      status: { notIn: ["LEFT", "BLOCKED"] },
    },
    select: { id: true, firstName: true, lastName: true, email: true },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    take: 500,
  });
  return rows.map((row) => ({
    id: row.id,
    name: `${row.lastName}, ${row.firstName}`,
    email: row.email,
  }));
}

/** Rolle, die man vergeben darf (eigene Rechte decken sie ganz ab) – auch für Sammel-Einladungen (members/bulk.ts). */
export async function assignableRole(ctx: TenantContext, roleId: string) {
  const role = await ctx.db.role.findFirst({
    where: { id: roleId },
    include: { permissions: true },
  });
  if (!role) throw notFound("Die Rolle");
  if (!grantsCoverRole(ctx, role)) {
    throw forbidden("Du kannst nur Rollen vergeben, deren Rechte du selbst vollständig besitzt.");
  }
  return role;
}

export async function inviteUser(ctx: TenantContext, input: InviteInput): Promise<void> {
  assertCan(ctx, "users:invite");
  const role = await assignableRole(ctx, input.roleId);
  const inviter = ctx.user;
  await issueInvitation({
    clubId: ctx.clubId,
    email: input.email,
    roleId: role.id,
    memberId: input.memberId ?? null,
    invitedByUserId: ctx.userId,
    inviterName: `${inviter.firstName} ${inviter.lastName}`,
  });
  await ctx.db.$transaction(async (tx) => {
    await recordAudit(tx, auditActor(ctx), {
      action: "invitation.created",
      entityType: "Invitation",
      summary: `Einladung als ${role.name} versendet`,
      changes: { rolle: { to: role.name } },
    });
  });
}

async function findOpenInvitation(ctx: TenantContext, id: string) {
  if (!can(ctx, "users:invite") && !can(ctx, "users:manage")) throw forbidden();
  const invitation = await ctx.db.invitation.findFirst({
    where: { id, acceptedAt: null, revokedAt: null },
  });
  if (!invitation) throw notFound("Die Einladung");
  return invitation;
}

export async function revokeInvitation(ctx: TenantContext, id: string): Promise<void> {
  const invitation = await findOpenInvitation(ctx, id);
  await ctx.db.$transaction(async (tx) => {
    await tx.invitation.update({ where: { id }, data: { revokedAt: new Date() } });
    await recordAudit(tx, auditActor(ctx), {
      action: "invitation.revoked",
      entityType: "Invitation",
      entityId: id,
      summary: "Einladung zurückgezogen",
    });
  });
  void invitation;
}

/** Sendet die Einladung erneut. Das ursprüngliche Token ist nicht rekonstruierbar (nur der Hash ist gespeichert) – es entsteht eine neue Einladung. */
export async function resendInvitation(ctx: TenantContext, id: string): Promise<void> {
  assertCan(ctx, "users:invite");
  const invitation = await findOpenInvitation(ctx, id);
  await assignableRole(ctx, invitation.roleId);
  await issueInvitation({
    clubId: ctx.clubId,
    email: invitation.email,
    roleId: invitation.roleId,
    memberId: invitation.memberId,
    invitedByUserId: ctx.userId,
    inviterName: `${ctx.user.firstName} ${ctx.user.lastName}`,
  });
}

async function loadMembership(ctx: TenantContext, membershipId: string) {
  assertCan(ctx, "users:manage");
  const membership = await ctx.db.clubMembership.findFirst({
    where: { id: membershipId },
    include: {
      user: { select: { firstName: true, lastName: true } },
      role: { select: { key: true, name: true } },
    },
  });
  if (!membership) throw notFound("Der Benutzer");
  return membership;
}

export async function changeUserRole(
  ctx: TenantContext,
  input: { membershipId: string; roleId: string },
): Promise<void> {
  const membership = await loadMembership(ctx, input.membershipId);
  if (membership.userId === ctx.userId)
    throw forbidden("Du kannst deine eigene Rolle nicht ändern.");
  if (membership.roleId === input.roleId) return;
  // Auch die BISHERIGE Rolle darf nicht höher sein als die eigene (sonst ließe sich ein Administrator herabstufen).
  const current = await ctx.db.role.findFirstOrThrow({
    where: { id: membership.roleId },
    include: { permissions: true },
  });
  if (!grantsCoverRole(ctx, current))
    throw forbidden("Diese Person hat mehr Rechte als du. Ihre Rolle kannst du nicht ändern.");
  const role = await assignableRole(ctx, input.roleId);

  await ctx.db.$transaction(async (tx) => {
    if (membership.role.key === "CLUB_ADMIN" && role.key !== "CLUB_ADMIN")
      await assertNotLastAdmin(tx, membership.userId);
    await tx.clubMembership.update({ where: { id: membership.id }, data: { roleId: role.id } });
    await recordAudit(tx, auditActor(ctx), {
      action: "user.role_changed",
      entityType: "ClubMembership",
      entityId: membership.id,
      summary: `Rolle von ${membership.user.firstName} ${membership.user.lastName} geändert: ${membership.role.name} → ${role.name}`,
      changes: { rolle: { from: membership.role.name, to: role.name } },
    });
  });
}

export async function setUserStatus(
  ctx: TenantContext,
  input: { membershipId: string; status: "ACTIVE" | "SUSPENDED" },
): Promise<void> {
  const membership = await loadMembership(ctx, input.membershipId);
  if (membership.userId === ctx.userId) throw forbidden("Du kannst dich nicht selbst sperren.");
  if (membership.status === input.status) return;
  const current = await ctx.db.role.findFirstOrThrow({
    where: { id: membership.roleId },
    include: { permissions: true },
  });
  if (!grantsCoverRole(ctx, current)) throw forbidden("Diese Person hat mehr Rechte als du.");

  await ctx.db.$transaction(async (tx) => {
    if (input.status === "SUSPENDED") await assertNotLastAdmin(tx, membership.userId);
    await tx.clubMembership.update({
      where: { id: membership.id },
      data: { status: input.status },
    });
    await recordAudit(tx, auditActor(ctx), {
      action: input.status === "SUSPENDED" ? "user.suspended" : "user.reactivated",
      entityType: "ClubMembership",
      entityId: membership.id,
      summary: `Zugang von ${membership.user.firstName} ${membership.user.lastName} ${input.status === "SUSPENDED" ? "gesperrt" : "freigegeben"}`,
    });
  });
}

/** Entzieht einem Benutzer den Zugang zum Verein. Der Mitgliedsdatensatz bleibt erhalten, verliert aber die Verknüpfung zum Konto. */
export async function removeUser(ctx: TenantContext, membershipId: string): Promise<void> {
  const membership = await loadMembership(ctx, membershipId);
  if (membership.userId === ctx.userId)
    throw forbidden("Du kannst dich nicht selbst aus dem Verein entfernen.");
  const current = await ctx.db.role.findFirstOrThrow({
    where: { id: membership.roleId },
    include: { permissions: true },
  });
  if (!grantsCoverRole(ctx, current)) throw forbidden("Diese Person hat mehr Rechte als du.");

  await ctx.db.$transaction(async (tx) => {
    await assertNotLastAdmin(tx, membership.userId);
    await tx.member.updateMany({ where: { userId: membership.userId }, data: { userId: null } });
    await tx.clubMembership.delete({ where: { id: membership.id } });
    await recordAudit(tx, auditActor(ctx), {
      action: "user.removed",
      entityType: "ClubMembership",
      entityId: membership.id,
      summary: `${membership.user.firstName} ${membership.user.lastName} wurde aus dem Verein entfernt (Konto-Zugang entzogen)`,
    });
  });
}

/**
 * Setzt die Zwei-Faktor-Anmeldung einer Person zurück („Handy und Wiederherstellungscodes verloren“). Danach meldet sie
 * sich nur mit dem Passwort an und richtet die Zwei-Faktor-Anmeldung neu ein; alle ihre Sitzungen enden, sie bekommt
 * eine E-Mail.
 *
 * Regeln: Recht `users:manage`; nicht das eigene Konto (das geht im Profil mit Passwort und Code); nur Personen, deren
 * Rechte man selbst vollständig hat. Das Konto gilt plattformweit – ist die Person auch in einem anderen Verein oder
 * Plattform-Administrator, darf es nur der Betreiber (`npm run admin:reset-2fa`), nicht ein einzelner Verein.
 */
export async function resetUserTwoFactor(ctx: TenantContext, membershipId: string): Promise<void> {
  const membership = await loadMembership(ctx, membershipId);
  if (membership.userId === ctx.userId)
    throw forbidden("Deine eigene Zwei-Faktor-Anmeldung verwaltest du unter „Mein Profil“.");
  const current = await ctx.db.role.findFirstOrThrow({
    where: { id: membership.roleId },
    include: { permissions: true },
  });
  if (!grantsCoverRole(ctx, current)) throw forbidden("Diese Person hat mehr Rechte als du.");

  const info = await getTwoFactorResetInfo(membership.userId, ctx.clubId);
  const name = `${membership.user.firstName} ${membership.user.lastName}`;
  // Erst „ist etwas eingerichtet?“, dann „nur der Betreiber“: Sonst verriete die Meldung bei JEDER Person, ob sie auch in
  // einem anderen Verein oder Plattform-Administrator ist – eine Angabe, die dem Verein nicht zusteht. So erfährt er es nur
  // dort, wo der Hinweis gebraucht wird.
  if (!info.configured) throw badRequest(`${name} hat keine Zwei-Faktor-Anmeldung eingerichtet.`);
  if (info.operatorOnly)
    throw forbidden(
      "Bei diesem Konto kann nur der Betreiber von VereinsFlow die Zwei-Faktor-Anmeldung zurücksetzen.",
    );

  // Zurücksetzen, Abmelden und der Eintrag im Vereinsprotokoll in EINER Transaktion; die E-Mail erst danach. Konto und
  // Sitzungen sind plattformweit – deshalb schreibt `resetTwoFactor` den Eintrag (mit diesem Verein) selbst.
  const actor = auditActor(ctx);
  const result = await resetTwoFactor(membership.userId, {
    by: `${ctx.user.firstName} ${ctx.user.lastName} (${ctx.club.name})`,
    audit: (sessionsEnded) => ({
      clubId: actor.clubId,
      actorUserId: actor.userId,
      actorType: "USER",
      entityType: "ClubMembership",
      entityId: membership.id,
      summary: `Zwei-Faktor-Anmeldung von ${name} zurückgesetzt (${sessionsEnded === 1 ? "1 Gerät" : `${sessionsEnded} Geräte`} abgemeldet)`,
      ipPrefix: actor.ipPrefix,
      requestId: actor.requestId,
    }),
  });
  // Inzwischen von jemand anderem zurückgesetzt (gleichzeitig geklickt): dieselbe Meldung wie oben.
  if (!result) throw badRequest(`${name} hat keine Zwei-Faktor-Anmeldung eingerichtet.`);
}
