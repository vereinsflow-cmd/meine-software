import { readFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { describe, expect, it } from "vitest";
import { exportMembersCsv } from "@/modules/members/export";
import { prisma } from "@/server/db/client";
import { getSystemRole } from "@/server/permissions/defaults";
import { toActionError } from "@/server/action";
import { addUserToClub, contextFor, createClub, createDepartment } from "../helpers/factories";

/**
 * Exportrecht der Standardrolle Abteilungsleiter (Entscheidung des Inhabers vom 06.12.2026, ADR-0028): „Mitglieder
 * exportieren“ nur für die eigenen Abteilungen – in der Mitgliederliste, bei Ehrungen (anniversaries.test.ts) und in der
 * Bestandsmeldung (member-fields.test.ts). Dazu die Daten-Migration für bestehende Vereine.
 */

const MIGRATION = "20261206220000_department_lead_export";

const failure = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return toActionError(error).code;
  }
  throw new Error("Es wurde ein Fehler erwartet.");
};

async function setup(name = "Exportverein") {
  const club = await createClub(name);
  const fussball = await createDepartment(club.id, "Fußball");
  const tennis = await createDepartment(club.id, "Tennis");
  const admin = await addUserToClub(club, "CLUB_ADMIN");
  const lead = await addUserToClub(club, "DEPARTMENT_LEAD", {
    ledDepartmentIds: [fussball.id],
    firstName: "Lea",
    lastName: "Leiterin",
  });
  const make = async (firstName: string, departmentId: string) => {
    const member = await prisma.member.create({
      data: { clubId: club.id, firstName, lastName: "Test", email: `${firstName}@example.org` },
    });
    await prisma.memberDepartment.create({
      data: { clubId: club.id, memberId: member.id, departmentId },
    });
    return member;
  };
  await make("Fritz", fussball.id);
  await make("Tina", tennis.id);
  return {
    club,
    fussball,
    tennis,
    lead,
    ctx: {
      admin: await contextFor(admin.user.id, club.id),
      lead: await contextFor(lead.user.id, club.id),
    },
  };
}

const names = (csv: string) =>
  csv
    .replace(/^﻿/, "")
    .split("\r\n")
    .slice(1)
    .filter(Boolean)
    .map((line) => line.split(";")[1]);

describe("Abteilungsleiter: Mitglieder-CSV nur der eigenen Abteilungen", () => {
  it("exportiert nur Fußball (mit Kontaktdaten), protokolliert die Reichweite; fremder Verein bleibt außen vor", async () => {
    const a = await setup();
    const b = await setup("Fremdverein");

    const result = await exportMembersCsv(a.ctx.lead);
    expect(names(result.csv).sort()).toEqual(["Fritz", "Lea"]);
    expect(result.csv).toContain("Fritz@example.org");
    expect(result.csv).not.toContain("Tina");
    // Auch mit Filter auf eine fremde Abteilung (aus der URL) kommt nichts dazu.
    expect((await exportMembersCsv(a.ctx.lead, { departmentId: a.tennis.id })).count).toBe(0);
    // Abteilung des anderen Vereins: nicht gefunden = leer.
    expect((await exportMembersCsv(a.ctx.lead, { departmentId: b.fussball.id })).count).toBe(0);

    const log = await prisma.auditLog.findFirst({
      where: { clubId: a.club.id, action: "members.exported", actorUserId: a.ctx.lead.userId },
      orderBy: { createdAt: "asc" },
    });
    expect(log?.summary).toBe("2 Mitglieder als CSV exportiert");
    expect(JSON.stringify(log?.changes)).toContain("eigene Abteilungen");
    expect(
      await prisma.auditLog.count({
        where: { clubId: b.club.id, action: "members.exported" },
      }),
    ).toBe(0);

    // Der Vereinsadministrator exportiert weiter alles.
    const all = await exportMembersCsv(a.ctx.admin);
    expect(names(all.csv)).toEqual(expect.arrayContaining(["Fritz", "Tina", "Lea"]));
    const adminLog = await prisma.auditLog.findFirst({
      where: { clubId: a.club.id, action: "members.exported", actorUserId: a.ctx.admin.userId },
    });
    expect(JSON.stringify(adminLog?.changes)).toContain("ganzer Verein");
  });

  it("die engere Reichweite gilt: vereinsweit lesen, aber nur für die eigenen Abteilungen exportieren", async () => {
    const a = await setup();
    const narrowed = {
      ...a.ctx.admin,
      ledDepartmentIds: [a.fussball.id],
      permissions: new Map([...a.ctx.admin.permissions, ["members:export", "DEPARTMENT"] as const]),
    };
    expect(names((await exportMembersCsv(narrowed)).csv).sort()).toEqual(["Fritz", "Lea"]);
    // Ohne geleitete Abteilung: leere Liste statt alles.
    expect((await exportMembersCsv({ ...a.ctx.lead, ledDepartmentIds: [] })).count).toBe(0);
    // Ohne Exportrecht: verboten.
    const without = new Map(a.ctx.lead.permissions);
    without.delete("members:export");
    expect(await failure(exportMembersCsv({ ...a.ctx.lead, permissions: without }))).toBe(
      "FORBIDDEN",
    );
  });
});

describe("Abteilungsleiter-Exportrecht: Migration für bestehende Vereine", () => {
  async function applyMigration() {
    const sql = readFileSync(
      path.resolve(__dirname, "../../prisma/migrations", MIGRATION, "migration.sql"),
      "utf8",
    );
    const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await db.connect();
    try {
      await db.query(sql);
    } finally {
      await db.end();
    }
  }
  const exportGrant = (roleId: string) =>
    prisma.rolePermission.findUnique({
      where: { roleId_permissionKey: { roleId, permissionKey: "members:export" } },
    });

  it("ergänzt das Recht nur bei der Systemrolle, lässt eigene Rollen und vorhandene Reichweiten in Ruhe; mehrfach ausführbar", async () => {
    // Bestehender Verein von vor der Änderung: Die Standardrolle hat das Recht noch nicht.
    const old = await createClub("Altverein");
    const leadRoleId = old.roleIds.DEPARTMENT_LEAD!;
    await prisma.rolePermission.delete({
      where: { roleId_permissionKey: { roleId: leadRoleId, permissionKey: "members:export" } },
    });
    // Eigene Rolle mit gleichem Namen – bleibt ohne Exportrecht.
    const custom = await prisma.role.create({
      data: { clubId: old.id, key: "custom:abteilungsleiter", name: "Abteilungsleiter" },
    });
    // Verein, in dem die Rolle das Recht schon (anders) hat: wird nicht überschrieben.
    const other = await createClub("Sonderverein");
    await prisma.rolePermission.update({
      where: {
        roleId_permissionKey: {
          roleId: other.roleIds.DEPARTMENT_LEAD!,
          permissionKey: "members:export",
        },
      },
      data: { scope: "OWN" },
    });

    await applyMigration();
    expect((await exportGrant(leadRoleId))?.scope).toBe(
      getSystemRole("DEPARTMENT_LEAD")?.permissions["members:export"],
    );
    expect((await exportGrant(leadRoleId))?.scope).toBe("DEPARTMENT");
    expect(await exportGrant(custom.id)).toBeNull();
    expect((await exportGrant(other.roleIds.DEPARTMENT_LEAD!))?.scope).toBe("OWN");
    // Andere Systemrollen unverändert (Helfer/Mitglied ohne Export).
    expect(await exportGrant(old.roleIds.HELPER!)).toBeNull();
    expect(await exportGrant(old.roleIds.MEMBER!)).toBeNull();

    const before = await prisma.rolePermission.count();
    await applyMigration();
    expect(await prisma.rolePermission.count()).toBe(before);
  });
});
