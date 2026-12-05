import "server-only";
import {
  canInviteFirstAdmin,
  clubState,
  type PlatformClubState,
} from "@/modules/platform/club-state";
import type { SessionUser } from "@/server/auth/session-core";
import { recordSystemAudit } from "@/server/audit/audit";
import { issueInvitation } from "@/server/auth/invitations";
import { prisma } from "@/server/db/client";
import { env } from "@/server/env";
import { conflict, forbidden, notFound, validationFailed } from "@/server/errors";
import { provisionClub } from "./provision";

/**
 * Plattformverwaltung (Superadministrator).
 *
 * Datenschutz: Der Superadministrator verwaltet Vereine, sieht aber KEINE Mitgliederdaten. Alle Auswertungen
 * hier liefern ausschließlich Zähler und Vereinsstammdaten. Für Support kann er sich als Mitglied einladen
 * lassen – das ist protokolliert und für den Verein sichtbar.
 */
async function assertPlatformAdmin(actor: SessionUser): Promise<void> {
  // Frisch aus der Datenbank prüfen (nicht nur dem Sitzungsobjekt vertrauen): Entzogene Rechte gelten sofort.
  const user = await prisma.user.findUnique({
    where: { id: actor.id },
    select: { isPlatformAdmin: true, disabledAt: true, deletedAt: true },
  });
  if (!user?.isPlatformAdmin || user.disabledAt || user.deletedAt) throw forbidden();
}

export interface PlatformClubRow {
  id: string;
  name: string;
  slug: string;
  /** Ort aus den Vereinsdaten (trägt der Verein bei der Einrichtung ein). */
  city: string | null;
  active: boolean;
  createdAt: Date;
  deactivatedAt: Date | null;
  setupCompletedAt: Date | null;
  memberCount: number;
  userCount: number;
  eventCount: number;
  state: PlatformClubState;
  /**
   * Die letzte offene Einladung des ersten Administrators – nur bei Vereinen, die noch nie jemanden hatten (`canReinvite`).
   * Dann stammt sie von der Plattformverwaltung selbst, die Adresse hat sie eingegeben. Später lädt der Verein selbst ein;
   * diese Einladungen und Adressen gehen die Plattform nichts an.
   */
  adminInvitation: { email: string; sentAt: Date; expiresAt: Date } | null;
  /** Wann der erste Administrator zugesagt hat (frühestes Annehmen einer Einladung als Administrator). */
  adminJoinedAt: Date | null;
  /** Erster Administrator lässt sich (neu) einladen – siehe `canInviteFirstAdmin`. */
  canReinvite: boolean;
}

export async function listPlatformClubs(actor: SessionUser): Promise<PlatformClubRow[]> {
  await assertPlatformAdmin(actor);
  const now = new Date();
  const [clubs, members, users, events, anyMembers, anyMemberships, adminInvites, adminJoins] =
    await Promise.all([
      prisma.club.findMany({
        orderBy: { name: "asc" },
        select: {
          id: true,
          name: true,
          slug: true,
          city: true,
          status: true,
          createdAt: true,
          deactivatedAt: true,
          setupCompletedAt: true,
        },
      }),
      prisma.member.groupBy({
        by: ["clubId"],
        where: { deletedAt: null, archivedAt: null },
        _count: { _all: true },
      }),
      prisma.clubMembership.groupBy({
        by: ["clubId"],
        where: { status: "ACTIVE" },
        _count: { _all: true },
      }),
      prisma.event.groupBy({ by: ["clubId"], where: { deletedAt: null }, _count: { _all: true } }),
      // Hatte der Verein je ein Mitglied oder einen Benutzer (auch archiviert, gelöscht, gesperrt)? Dann kein „Neu einladen“.
      prisma.member.groupBy({ by: ["clubId"], _count: { _all: true } }),
      prisma.clubMembership.groupBy({ by: ["clubId"], _count: { _all: true } }),
      prisma.invitation.findMany({
        where: { acceptedAt: null, revokedAt: null, role: { key: "CLUB_ADMIN" } },
        orderBy: { createdAt: "desc" },
        select: { clubId: true, email: true, createdAt: true, expiresAt: true },
      }),
      prisma.invitation.groupBy({
        by: ["clubId"],
        where: { acceptedAt: { not: null }, role: { key: "CLUB_ADMIN" } },
        _min: { acceptedAt: true },
      }),
    ]);
  // Zähler je Verein als Map: Nachschlagen statt Suchen in der Liste (sonst Vereine × Vereine).
  const countsOf = (rows: { clubId: string; _count: { _all: number } }[]) =>
    new Map(rows.map((r) => [r.clubId, r._count._all]));
  const memberCounts = countsOf(members);
  const userCounts = countsOf(users);
  const eventCounts = countsOf(events);
  const everHadMember = new Set(anyMembers.map((r) => r.clubId));
  const everHadMembership = new Set(anyMemberships.map((r) => r.clubId));
  // Je Verein die neueste offene Einladung (die Liste ist absteigend nach Datum sortiert).
  const latestInvite = new Map<string, (typeof adminInvites)[number]>();
  for (const invite of adminInvites) {
    if (!latestInvite.has(invite.clubId)) latestInvite.set(invite.clubId, invite);
  }
  const joinedAt = new Map(adminJoins.map((r) => [r.clubId, r._min.acceptedAt]));

  return clubs.map((club) => {
    const active = club.status === "ACTIVE";
    const userCount = userCounts.get(club.id) ?? 0;
    const invite = latestInvite.get(club.id) ?? null;
    const canReinvite = canInviteFirstAdmin({
      active,
      setupCompletedAt: club.setupCompletedAt,
      everHadMember: everHadMember.has(club.id),
      everHadMembership: everHadMembership.has(club.id),
    });
    return {
      id: club.id,
      name: club.name,
      slug: club.slug,
      city: club.city,
      active,
      createdAt: club.createdAt,
      deactivatedAt: club.deactivatedAt,
      setupCompletedAt: club.setupCompletedAt,
      memberCount: memberCounts.get(club.id) ?? 0,
      userCount,
      eventCount: eventCounts.get(club.id) ?? 0,
      state: clubState(
        {
          active,
          setupCompletedAt: club.setupCompletedAt,
          userCount,
          invitationExpiresAt: invite?.expiresAt ?? null,
        },
        now,
      ),
      adminInvitation:
        canReinvite && invite
          ? { email: invite.email, sentAt: invite.createdAt, expiresAt: invite.expiresAt }
          : null,
      adminJoinedAt: joinedAt.get(club.id) ?? null,
      canReinvite,
    };
  });
}

export interface PlatformStats {
  clubs: { active: number; deactivated: number };
  /** Benutzerkonten der Plattform (ohne gesperrte und gelöschte). */
  users: number;
  members: number;
  upcomingEvents: number;
  /** Personen, die gerade angemeldet sind (gültige Sitzung: weder abgelaufen noch zu lange untätig). */
  signedIn: number;
}

export async function getPlatformStats(actor: SessionUser): Promise<PlatformStats> {
  await assertPlatformAdmin(actor);
  const now = new Date();
  // Wie bei der Prüfung jeder Anfrage (session-core.ts): Nach SESSION_IDLE_MINUTES ohne Aktivität gilt eine Sitzung als beendet.
  const idleCutoff = new Date(now.getTime() - env.SESSION_IDLE_MINUTES * 60_000);
  const [active, deactivated, users, members, upcomingEvents, signedIn] = await Promise.all([
    prisma.club.count({ where: { status: "ACTIVE" } }),
    prisma.club.count({ where: { status: "DEACTIVATED" } }),
    prisma.user.count({ where: { deletedAt: null, disabledAt: null } }),
    prisma.member.count({ where: { deletedAt: null, archivedAt: null } }),
    prisma.event.count({
      where: { deletedAt: null, status: "PUBLISHED", startsAt: { gte: now } },
    }),
    prisma.session.groupBy({
      by: ["userId"],
      where: { expiresAt: { gt: now }, lastSeenAt: { gt: idleCutoff } },
    }),
  ]);
  return {
    clubs: { active, deactivated },
    users,
    members,
    upcomingEvents,
    signedIn: signedIn.length,
  };
}

/** Legt einen Verein samt Systemrollen an und lädt den ersten Administrator per E-Mail ein. */
export async function createClubWithAdmin(
  actor: SessionUser,
  input: { name: string; slug: string; adminEmail: string },
): Promise<{ clubId: string }> {
  await assertPlatformAdmin(actor);
  if (await prisma.club.findUnique({ where: { slug: input.slug }, select: { id: true } })) {
    throw validationFailed({ slug: ["Dieses Kürzel ist bereits vergeben."] });
  }

  const { club, roleIds } = await provisionClub({ name: input.name, slug: input.slug });
  await issueInvitation({
    clubId: club.id,
    email: input.adminEmail,
    roleId: roleIds.CLUB_ADMIN!,
    invitedByUserId: actor.id,
    inviterName: "Die Plattformverwaltung",
  });
  await recordSystemAudit({
    clubId: club.id,
    actorUserId: actor.id,
    action: "platform.club_created",
    entityType: "Club",
    entityId: club.id,
    summary: `Verein ${input.name} angelegt; erster Administrator eingeladen`,
  });
  return { clubId: club.id };
}

/**
 * Lädt den ersten Administrator eines Vereins neu ein – nach abgelaufener Einladung, mit korrigierter Adresse oder weil die
 * E-Mail nicht ankam. Nur solange der Verein noch nie jemanden hatte (`canInviteFirstAdmin`): Danach lädt der Verein selbst
 * ein, und die Plattformverwaltung könnte sich sonst zum Administrator eines Vereins mit Mitgliederdaten machen. Offene
 * Einladungen des Vereins werden zurückgezogen – es gilt nur die neue (auch wenn die Adresse sich geändert hat).
 */
export async function reinviteClubAdmin(
  actor: SessionUser,
  input: { clubId: string; adminEmail: string },
): Promise<{ email: string; expiresAt: Date }> {
  await assertPlatformAdmin(actor);
  const club = await prisma.club.findUnique({
    where: { id: input.clubId },
    select: { id: true, name: true, status: true, setupCompletedAt: true },
  });
  if (!club) throw notFound("Der Verein");
  if (club.status !== "ACTIVE")
    throw conflict("Der Verein ist deaktiviert. Reaktiviere ihn zuerst.");

  const role = await prisma.$transaction(async (tx) => {
    const [memberships, members, adminRole] = await Promise.all([
      tx.clubMembership.count({ where: { clubId: club.id } }),
      tx.member.count({ where: { clubId: club.id } }),
      tx.role.findFirst({ where: { clubId: club.id, key: "CLUB_ADMIN" }, select: { id: true } }),
    ]);
    const fresh = canInviteFirstAdmin({
      active: true,
      setupCompletedAt: club.setupCompletedAt,
      everHadMembership: memberships > 0,
      everHadMember: members > 0,
    });
    if (!fresh)
      throw conflict(
        "Der Verein hat schon einen Administrator. Weitere Personen lädt der Verein selbst ein.",
      );
    if (!adminRole) throw notFound("Die Rolle");
    await tx.invitation.updateMany({
      where: { clubId: club.id, acceptedAt: null, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return adminRole;
  });

  const invitation = await issueInvitation({
    clubId: club.id,
    email: input.adminEmail,
    roleId: role.id,
    invitedByUserId: actor.id,
    inviterName: "Die Plattformverwaltung",
  });
  await recordSystemAudit({
    clubId: club.id,
    actorUserId: actor.id,
    action: "platform.admin_reinvited",
    entityType: "Club",
    entityId: club.id,
    summary: `Erster Administrator für ${club.name} neu eingeladen`,
  });
  return { email: invitation.email, expiresAt: invitation.expiresAt };
}

/**
 * Deaktiviert oder reaktiviert einen Verein. Ein deaktivierter Verein ist für alle Mitglieder gesperrt
 * (Anmeldung und laufende Sitzungen), seine Daten bleiben unverändert erhalten.
 */
export async function setClubActive(
  actor: SessionUser,
  clubId: string,
  active: boolean,
): Promise<void> {
  await assertPlatformAdmin(actor);
  const club = await prisma.club.findUnique({ where: { id: clubId } });
  if (!club) throw notFound("Der Verein");
  if ((club.status === "ACTIVE") === active)
    throw conflict(
      active ? "Der Verein ist bereits aktiv." : "Der Verein ist bereits deaktiviert.",
    );

  await prisma.$transaction(async (tx) => {
    await tx.club.update({
      where: { id: clubId },
      data: active
        ? { status: "ACTIVE", deactivatedAt: null }
        : { status: "DEACTIVATED", deactivatedAt: new Date() },
    });
    if (!active) {
      // Laufende Sitzungen verlieren den Vereinsbezug; die nächste Anfrage findet keinen aktiven Verein mehr.
      await tx.session.updateMany({
        where: { activeClubId: clubId },
        data: { activeClubId: null },
      });
    }
  });
  await recordSystemAudit({
    clubId,
    actorUserId: actor.id,
    action: active ? "platform.club_activated" : "platform.club_deactivated",
    entityType: "Club",
    entityId: clubId,
    summary: `Verein ${club.name} ${active ? "reaktiviert" : "deaktiviert"}`,
  });
}
