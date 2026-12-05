import { beforeEach, describe, expect, it, vi } from "vitest";

const mail = vi.hoisted(() => ({ sent: [] as { to: string; text: string }[] }));
vi.mock("@/server/mail", () => ({
  sendMailDeferred: async (m: { to: string; text: string }) => void mail.sent.push(m),
  sendMail: async (m: { to: string; text: string }) => void mail.sent.push(m),
}));

import { prisma } from "@/server/db/client";
import {
  acceptInvitationAsNewUser,
  getInvitationPreview,
  issueInvitation,
} from "@/server/auth/invitations";
import { createSessionRecord, validateSessionToken } from "@/server/auth/session-core";
import {
  createClubWithAdmin,
  getPlatformStats,
  listPlatformClubs,
  reinviteClubAdmin,
  setClubActive,
} from "@/server/platform/clubs";
import { loadTenantContext } from "@/server/tenancy/context-core";
import { PLATFORM_TWO_FACTOR_REQUIRED } from "@/modules/platform/access";
import { createClubSchema } from "@/modules/platform/schemas";
import {
  addUserToClub,
  createClub,
  createEvent,
  createMember,
  createPlatformAdmin,
  createUser,
  unique,
} from "../helpers/factories";

beforeEach(() => {
  mail.sent.length = 0;
});

/** Token aus dem Link der zuletzt verschickten Einladungs-E-Mail. */
const tokenFromLastMail = () => /einladung\/([A-Za-z0-9_-]+)/.exec(mail.sent.at(-1)!.text)![1]!;

const asSession = (u: {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  isPlatformAdmin: boolean;
}) => ({
  id: u.id,
  email: u.email,
  firstName: u.firstName,
  lastName: u.lastName,
  isPlatformAdmin: u.isPlatformAdmin,
});

describe("Systemadministration", () => {
  it("nur Superadministratoren – auch Vereinsadministratoren haben keinen Zugriff", async () => {
    const club = await createClub();
    const clubAdmin = await addUserToClub(club, "CLUB_ADMIN");
    const actor = asSession(clubAdmin.user);

    await expect(listPlatformClubs(actor)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(getPlatformStats(actor)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      createClubWithAdmin(actor, { name: "X", slug: unique("x"), adminEmail: "a@b.test" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(setClubActive(actor, club.id, false)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect((await prisma.club.findUniqueOrThrow({ where: { id: club.id } })).status).toBe("ACTIVE");
  });

  it("prüft die Berechtigung frisch aus der Datenbank – entzogene Rechte gelten sofort", async () => {
    const admin = await createPlatformAdmin();
    const staleSession = asSession(admin); // Sitzungsobjekt sagt noch "Superadmin"
    await expect(getPlatformStats(staleSession)).resolves.toBeDefined();

    await prisma.user.update({ where: { id: admin.id }, data: { isPlatformAdmin: false } });
    await expect(getPlatformStats(staleSession)).rejects.toMatchObject({ code: "FORBIDDEN" });

    await prisma.user.update({
      where: { id: admin.id },
      data: { isPlatformAdmin: true, disabledAt: new Date() },
    });
    await expect(getPlatformStats(staleSession)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("ohne Zwei-Faktor-Anmeldung kein Zugriff (Pflicht) – Ausschalten wirkt sofort, auch bei bestehender Sitzung", async () => {
    const withoutTwoFactor = asSession(await createUser({ isPlatformAdmin: true }));
    const denied = { code: "FORBIDDEN", message: PLATFORM_TWO_FACTOR_REQUIRED };
    await expect(getPlatformStats(withoutTwoFactor)).rejects.toMatchObject(denied);
    await expect(listPlatformClubs(withoutTwoFactor)).rejects.toMatchObject(denied);
    const slug = unique("ohne-2fa");
    await expect(
      createClubWithAdmin(withoutTwoFactor, {
        name: "Ohne Zwei-Faktor e.V.",
        slug,
        adminEmail: `${unique("chef")}@example.test`,
      }),
    ).rejects.toMatchObject(denied);
    expect(await prisma.club.count({ where: { slug } })).toBe(0);
    const club = await createClub();
    await expect(setClubActive(withoutTwoFactor, club.id, false)).rejects.toMatchObject(denied);
    await expect(
      reinviteClubAdmin(withoutTwoFactor, { clubId: club.id, adminEmail: "neu@example.test" }),
    ).rejects.toMatchObject(denied);
    expect((await prisma.club.findUniqueOrThrow({ where: { id: club.id } })).status).toBe("ACTIVE");
    expect(mail.sent).toHaveLength(0);

    const admin = await createPlatformAdmin();
    const session = asSession(admin);
    await expect(getPlatformStats(session)).resolves.toBeDefined();
    await prisma.user.update({ where: { id: admin.id }, data: { totpEnabledAt: null } });
    await expect(getPlatformStats(session)).rejects.toMatchObject(denied);
  });

  it("legt einen Verein mit Systemrollen an und lädt den ersten Administrator ein", async () => {
    const superadmin = asSession(await createPlatformAdmin());
    const slug = unique("neuer-verein");
    const adminEmail = `${unique("chef")}@example.test`;

    const { clubId } = await createClubWithAdmin(
      superadmin,
      createClubSchema.parse({ name: "Neuer Verein e.V.", slug, adminEmail }),
    );

    const roles = await prisma.role.findMany({ where: { clubId } });
    expect(roles.map((r) => r.key).sort()).toEqual([
      "AUDITOR",
      "BOARD",
      "CLUB_ADMIN",
      "DEPARTMENT_LEAD",
      "HELPER",
      "MEMBER",
    ]);
    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0]?.to).toBe(adminEmail);

    const rows = await listPlatformClubs(superadmin);
    expect(rows.find((r) => r.id === clubId)).toMatchObject({
      name: "Neuer Verein e.V.",
      active: true,
      memberCount: 0,
      userCount: 0,
      state: "invitation-open",
      canReinvite: true,
      adminInvitation: { email: adminEmail },
      adminJoinedAt: null,
    });

    // Der eingeladene Administrator legt sein Konto an und erhält die Rolle CLUB_ADMIN.
    const token = tokenFromLastMail();
    expect((await getInvitationPreview(token))?.roleName).toBe("Vereinsadministrator");
    const { userId } = await acceptInvitationAsNewUser(
      { token, firstName: "Erna", lastName: "Erste", password: "Zebra-Lampe-Wolke-Tisch-9" },
      { ip: "unknown", ipPrefix: null },
    );
    const loaded = await loadTenantContext(
      asSession(await prisma.user.findUniqueOrThrow({ where: { id: userId } })),
      clubId,
    );
    expect(loaded?.context.roleKey).toBe("CLUB_ADMIN");
    expect(loaded?.context.permissions.get("club:update")).toBe("CLUB");

    // Nach der Zusage: Einrichtung läuft – und die Adresse steht nicht mehr in der Übersicht.
    const after = (await listPlatformClubs(superadmin)).find((r) => r.id === clubId);
    expect(after).toMatchObject({
      state: "setup",
      userCount: 1,
      canReinvite: false,
      adminInvitation: null,
    });
    expect(after?.adminJoinedAt).toBeInstanceOf(Date);
  });

  it("„Erneut senden“ und „Neu einladen“: nur die neueste Einladung gilt – auch bei korrigierter Adresse", async () => {
    const superadmin = asSession(await createPlatformAdmin());
    const typo = `${unique("vertippt")}@example.test`;
    const { clubId } = await createClubWithAdmin(
      superadmin,
      createClubSchema.parse({
        name: "Einladeverein",
        slug: unique("einladeverein"),
        adminEmail: typo,
      }),
    );
    const typoToken = tokenFromLastMail();
    const row = async () => (await listPlatformClubs(superadmin)).find((r) => r.id === clubId);

    // Adresse korrigieren, solange die erste Einladung noch gilt: Die erste verliert sofort ihre Gültigkeit.
    const correct = `${unique("richtig")}@example.test`;
    mail.sent.length = 0;
    const result = await reinviteClubAdmin(superadmin, { clubId, adminEmail: correct });
    expect(result.email).toBe(correct);
    expect(result.expiresAt.getTime()).toBeGreaterThan(Date.now());
    expect(mail.sent.map((m) => m.to)).toEqual([correct]);
    expect(await getInvitationPreview(typoToken)).toBeNull();
    expect((await getInvitationPreview(tokenFromLastMail()))?.roleName).toBe(
      "Vereinsadministrator",
    );
    expect(
      await prisma.invitation.count({ where: { clubId, acceptedAt: null, revokedAt: null } }),
    ).toBe(1);
    expect(await row()).toMatchObject({
      state: "invitation-open",
      adminInvitation: { email: correct },
    });
    expect(
      await prisma.auditLog.count({ where: { clubId, action: "platform.admin_reinvited" } }),
    ).toBe(1);

    // Abgelaufen: Die Übersicht sagt es, die Adresse bleibt zum Neu-Einladen stehen.
    await prisma.invitation.updateMany({
      where: { clubId, revokedAt: null },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });
    expect(await row()).toMatchObject({
      state: "invitation-expired",
      canReinvite: true,
      adminInvitation: { email: correct },
    });

    await reinviteClubAdmin(superadmin, { clubId, adminEmail: correct });
    expect(await row()).toMatchObject({ state: "invitation-open" });
    const { userId } = await acceptInvitationAsNewUser(
      {
        token: tokenFromLastMail(),
        firstName: "Rita",
        lastName: "Richtig",
        password: "Zebra-Lampe-Wolke-Tisch-9",
      },
      { ip: "unknown", ipPrefix: null },
    );
    expect(userId).toBeTruthy();

    // Jetzt hat der Verein einen Administrator – weitere Personen lädt er selbst ein.
    await expect(
      reinviteClubAdmin(superadmin, { clubId, adminEmail: `${unique("noch")}@example.test` }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("„Neu einladen“ nur bei Vereinen, die noch nie jemanden hatten – so bleiben Mitgliederdaten außer Reichweite", async () => {
    const superadmin = asSession(await createPlatformAdmin());
    const someone = () => ({ adminEmail: `${unique("plattform")}@example.test` });

    const withUser = await createClub("Verein mit Benutzer");
    await addUserToClub(withUser, "CLUB_ADMIN");
    const withMember = await createClub("Verein mit Mitglied");
    await createMember(withMember.id);
    // Entfernter Benutzer: Die Mitgliedschaft ist weg, der Mitgliedsdatensatz bleibt (wie bei „Aus dem Verein entfernen“).
    const removed = await createClub("Verein nach Entfernen");
    const gone = await addUserToClub(removed, "CLUB_ADMIN");
    await prisma.member.update({ where: { id: gone.member.id }, data: { userId: null } });
    await prisma.clubMembership.delete({ where: { id: gone.membershipId } });
    const setUp = await createClub("Eingerichteter Verein");
    await prisma.club.update({ where: { id: setUp.id }, data: { setupCompletedAt: new Date() } });
    const { clubId: deactivated } = await createClubWithAdmin(
      superadmin,
      createClubSchema.parse({ name: "Ruhender Verein", slug: unique("ruhend"), ...someone() }),
    );
    await setClubActive(superadmin, deactivated, false);

    mail.sent.length = 0;
    const invitationsBefore = await prisma.invitation.count();
    for (const clubId of [withUser.id, withMember.id, removed.id, setUp.id]) {
      await expect(
        reinviteClubAdmin(superadmin, { clubId, ...someone() }),
        clubId,
      ).rejects.toMatchObject({ code: "CONFLICT" });
    }
    await expect(
      reinviteClubAdmin(superadmin, { clubId: deactivated, ...someone() }),
    ).rejects.toMatchObject({ code: "CONFLICT", message: expect.stringContaining("deaktiviert") });
    await expect(
      reinviteClubAdmin(superadmin, {
        clubId: "00000000-0000-7000-8000-000000000000",
        ...someone(),
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(mail.sent).toHaveLength(0);
    expect(await prisma.invitation.count()).toBe(invitationsBefore);

    const rows = await listPlatformClubs(superadmin);
    for (const clubId of [withUser.id, withMember.id, removed.id, setUp.id, deactivated]) {
      expect(
        rows.find((r) => r.id === clubId),
        clubId,
      ).toMatchObject({
        canReinvite: false,
        adminInvitation: null,
      });
    }

    // Vereinsadministratoren dürfen es nicht – auch nicht für den eigenen Verein.
    const clubAdmin = asSession((await addUserToClub(await createClub(), "CLUB_ADMIN")).user);
    const { clubId: fresh } = await createClubWithAdmin(
      superadmin,
      createClubSchema.parse({ name: "Frischer Verein", slug: unique("frisch"), ...someone() }),
    );
    await expect(
      reinviteClubAdmin(clubAdmin, { clubId: fresh, ...someone() }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("zählt angemeldete Personen – jede nur einmal, abgelaufene und ruhende Sitzungen nicht", async () => {
    const superadmin = asSession(await createPlatformAdmin());
    const before = (await getPlatformStats(superadmin)).signedIn;
    const session = (userId: string, now?: Date) =>
      createSessionRecord({ userId, activeClubId: null, userAgent: null, ipPrefix: null, now });

    const twoDevices = await createUser();
    await session(twoDevices.id);
    await session(twoDevices.id);
    // Abgelaufen, obwohl eben noch aktiv: zählt nicht (die Datenbank verlangt Ablauf nach Beginn).
    const expired = await createUser();
    await session(expired.id);
    await prisma.session.updateMany({
      where: { userId: expired.id },
      data: {
        createdAt: new Date(Date.now() - 30 * 24 * 60 * 60_000),
        expiresAt: new Date(Date.now() - 60_000),
        lastSeenAt: new Date(),
      },
    });
    const idle = await createUser();
    await session(idle.id, new Date(Date.now() - 3 * 60 * 60_000)); // seit drei Stunden nichts getan

    expect((await getPlatformStats(superadmin)).signedIn).toBe(before + 1);
  });

  it("verweigert doppelte Kürzel und ungültige Eingaben", async () => {
    const superadmin = asSession(await createPlatformAdmin());
    const existing = await createClub();
    await expect(
      createClubWithAdmin(superadmin, {
        name: "Doppelt",
        slug: existing.slug,
        adminEmail: "x@example.test",
      }),
    ).rejects.toMatchObject({
      code: "VALIDATION",
      fieldErrors: { slug: [expect.stringContaining("vergeben")] },
    });

    for (const bad of [
      { slug: "Große Buchstaben" },
      { slug: "-anfang" },
      { slug: "zwei--striche" },
      { slug: "ab" },
      { adminEmail: "keine-mail" },
      { name: "" },
    ]) {
      expect(
        createClubSchema.safeParse({
          name: "Gültig",
          slug: "gueltig-1",
          adminEmail: "a@b.de",
          ...bad,
        }).success,
        JSON.stringify(bad),
      ).toBe(false);
    }
    expect(
      createClubSchema.parse({ name: "Gültig", slug: "  TSV-Ulm ", adminEmail: "a@b.de" }).slug,
    ).toBe("tsv-ulm");
  });

  it("Deaktivieren sperrt alle Mitglieder sofort; Reaktivieren stellt den Zugang wieder her", async () => {
    const superadmin = asSession(await createPlatformAdmin());
    const club = await createClub();
    const { user } = await addUserToClub(club, "MEMBER");
    const { token } = await createSessionRecord({
      userId: user.id,
      activeClubId: club.id,
      userAgent: null,
      ipPrefix: null,
    });
    expect((await loadTenantContext(asSession(user), club.id))?.clubId).toBe(club.id);

    await setClubActive(superadmin, club.id, false);
    expect(await loadTenantContext(asSession(user), club.id)).toBeNull();
    const session = await validateSessionToken(token);
    expect(session?.activeClubId).toBeNull(); // laufende Sitzung verliert den Vereinsbezug
    await expect(setClubActive(superadmin, club.id, false)).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(
      await prisma.auditLog.count({
        where: { clubId: club.id, action: "platform.club_deactivated" },
      }),
    ).toBe(1);

    await setClubActive(superadmin, club.id, true);
    expect((await loadTenantContext(asSession(user), club.id))?.clubId).toBe(club.id);
    // Daten sind unverändert erhalten.
    expect(await prisma.member.count({ where: { clubId: club.id } })).toBe(1);
  });

  it("zählt Mitglieder, Benutzer und Veranstaltungen je Verein – Archiviertes, Gelöschtes und Gesperrtes nicht", async () => {
    const superadmin = asSession(await createPlatformAdmin());
    const a = await createClub("Zählverein A");
    const b = await createClub("Zählverein B");
    const empty = await createClub("Zählverein leer");

    // Verein A: zwei Benutzer (je mit Mitgliedsdatensatz) und zwei Mitglieder ohne Konto → 4 Mitglieder, 2 Benutzer.
    await addUserToClub(a, "CLUB_ADMIN");
    await addUserToClub(a, "MEMBER");
    await createMember(a.id);
    await createMember(a.id);
    // Zählen nicht: archiviertes und gelöschtes Mitglied, gesperrte Mitgliedschaft, gelöschte Veranstaltung.
    const archived = await createMember(a.id);
    await prisma.member.update({ where: { id: archived.id }, data: { archivedAt: new Date() } });
    const trashed = await createMember(a.id);
    await prisma.member.update({ where: { id: trashed.id }, data: { deletedAt: new Date() } });
    await prisma.clubMembership.create({
      data: {
        clubId: a.id,
        userId: (await createUser()).id,
        roleId: a.roleIds.MEMBER!,
        status: "SUSPENDED",
      },
    });
    for (let i = 0; i < 3; i++) await createEvent(a.id);
    const removed = await createEvent(a.id);
    await prisma.event.update({ where: { id: removed.id }, data: { deletedAt: new Date() } });

    // Verein B: ein Benutzer und ein Mitglied ohne Konto, keine Veranstaltung.
    await addUserToClub(b, "MEMBER");
    await createMember(b.id);

    const rows = await listPlatformClubs(superadmin);
    expect(rows.find((r) => r.id === a.id)).toMatchObject({
      memberCount: 4,
      userCount: 2,
      eventCount: 3,
    });
    expect(rows.find((r) => r.id === b.id)).toMatchObject({
      memberCount: 2,
      userCount: 1,
      eventCount: 0,
    });
    expect(rows.find((r) => r.id === empty.id)).toMatchObject({
      memberCount: 0,
      userCount: 0,
      eventCount: 0,
    });
  });

  it("liefert nur Kennzahlen – keine personenbezogenen Daten von Mitgliedern", async () => {
    const superadmin = asSession(await createPlatformAdmin());
    const club = await createClub("Datenschutzverein");
    const { user: admin } = await addUserToClub(club, "CLUB_ADMIN");
    const member = await createMember(club.id, {
      firstName: "Geheimvorname",
      lastName: "Geheimnachname",
      email: "geheim@example.test",
    });
    // Einladungen des Vereins selbst (an ein Mitglied, an einen zweiten Administrator) bleiben ebenfalls verborgen.
    await issueInvitation({
      clubId: club.id,
      email: "geheim@example.test",
      roleId: club.roleIds.MEMBER!,
      memberId: member.id,
      invitedByUserId: admin.id,
      inviterName: "Vorstand",
    });
    await issueInvitation({
      clubId: club.id,
      email: "zweiter-admin@example.test",
      roleId: club.roleIds.CLUB_ADMIN!,
      invitedByUserId: admin.id,
      inviterName: "Vorstand",
    });

    const output = JSON.stringify({
      rows: await listPlatformClubs(superadmin),
      stats: await getPlatformStats(superadmin),
    });
    for (const secret of [
      "Geheimvorname",
      "Geheimnachname",
      "geheim@example.test",
      "zweiter-admin@example.test",
    ]) {
      expect(output).not.toContain(secret);
    }
    const stats = await getPlatformStats(superadmin);
    expect(stats.clubs.active).toBeGreaterThan(0);
    expect(stats.members).toBeGreaterThan(0);
  });
});
