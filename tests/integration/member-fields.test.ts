import { describe, expect, it } from "vitest";
import { pageRequest } from "@/lib/search-params";
import { customFieldFormSchema } from "@/modules/members/custom-field-schemas";
import {
  archiveCustomField,
  createCustomField,
  deleteCustomField,
  listActiveCustomFields,
  listCustomFieldsForSettings,
  moveCustomField,
  updateCustomField,
} from "@/modules/members/custom-fields";
import { exportMembersCsv } from "@/modules/members/export";
import { executeMemberImport } from "@/modules/members/import";
import { memberFormSchema } from "@/modules/members/schemas";
import {
  createMember,
  getMember,
  getMemberForEdit,
  listMembers,
  updateMember,
} from "@/modules/members/service";
import { exportStockReportCsv, getStockReport } from "@/modules/members/stock-report";
import { prisma } from "@/server/db/client";
import { anonymizeMemberData } from "@/server/privacy/anonymize";
import { buildUserDataExport } from "@/server/privacy/export";
import { addUserToClub, contextFor, createClub, createDepartment } from "../helpers/factories";

/** Geschlecht, eigene Felder und Bestandsmeldung (ADR-0028) gegen die echte Datenbank. */

const failure = async (promise: Promise<unknown>) =>
  promise.then(
    () => "kein Fehler",
    (error: unknown) => (error as { code?: string }).code ?? String(error),
  );

const field = (over: Record<string, unknown> = {}) =>
  customFieldFormSchema.parse({
    label: "Trikotgröße",
    type: "SELECT",
    optionsText: "S\nM\nL\nM",
    visibility: "ADMIN_ONLY",
    ...over,
  });

const memberInput = (over: Record<string, unknown> = {}) =>
  memberFormSchema.parse({
    firstName: "Erika",
    lastName: "Muster",
    status: "ACTIVE",
    departmentIds: [],
    leaderDepartmentIds: [],
    ...over,
  });

async function setup(name = "Feldverein") {
  const club = await createClub(name);
  const fussball = await createDepartment(club.id, "Fußball");
  const admin = await addUserToClub(club, "CLUB_ADMIN");
  const lead = await addUserToClub(club, "DEPARTMENT_LEAD", { ledDepartmentIds: [fussball.id] });
  const member = await addUserToClub(club, "MEMBER");
  return {
    club,
    fussball,
    admin,
    member,
    ctx: {
      admin: await contextFor(admin.user.id, club.id),
      lead: await contextFor(lead.user.id, club.id),
      member: await contextFor(member.user.id, club.id),
    },
  };
}

describe("Eigene Felder: Verwaltung", () => {
  it("anlegen, umbenennen, sortieren, archivieren; Optionen bereinigt; Protokoll", async () => {
    const { ctx, club } = await setup();
    const size = await createCustomField(ctx.admin, field());
    const key = await createCustomField(
      ctx.admin,
      field({ label: "Schlüssel erhalten", type: "BOOLEAN", optionsText: "" }),
    );
    let fields = await listActiveCustomFields(ctx.admin.db);
    expect(fields.map((f) => f.label)).toEqual(["Trikotgröße", "Schlüssel erhalten"]);
    expect(fields[0]!.options).toEqual(["S", "M", "L"]);

    await moveCustomField(ctx.admin, key.id, "up");
    fields = await listActiveCustomFields(ctx.admin.db);
    expect(fields.map((f) => f.label)).toEqual(["Schlüssel erhalten", "Trikotgröße"]);

    await updateCustomField(
      ctx.admin,
      size.id,
      field({ label: "Trikot", optionsText: "S\nM\nL\nXL" }),
    );
    expect(await failure(createCustomField(ctx.admin, field({ label: "trikot" })))).toBe(
      "VALIDATION",
    );
    expect(
      await failure(
        updateCustomField(
          ctx.admin,
          size.id,
          field({ label: "Trikot", type: "TEXT", optionsText: "" }),
        ),
      ),
    ).toBe("VALIDATION");

    await archiveCustomField(ctx.admin, key.id, true);
    expect((await listActiveCustomFields(ctx.admin.db)).map((f) => f.label)).toEqual(["Trikot"]);
    const settings = await listCustomFieldsForSettings(ctx.admin);
    expect(settings.map((f) => [f.label, Boolean(f.archivedAt)])).toEqual([
      ["Trikot", false],
      ["Schlüssel erhalten", true],
    ]);
    const actions = await prisma.auditLog.findMany({
      where: { clubId: club.id, action: { startsWith: "member_field." } },
      select: { action: true },
    });
    expect(actions.map((a) => a.action).sort()).toEqual([
      "member_field.archived",
      "member_field.created",
      "member_field.created",
      "member_field.updated",
    ]);
  });

  it("Rechte: nur wer die Vereinseinstellungen ändert, pflegt Felder", async () => {
    const { ctx } = await setup();
    expect(await failure(createCustomField(ctx.lead, field()))).toBe("FORBIDDEN");
    expect(await failure(createCustomField(ctx.member, field()))).toBe("FORBIDDEN");
    expect(await failure(listCustomFieldsForSettings(ctx.member))).toBe("FORBIDDEN");
  });

  it("Feld mit Werten: Löschen abgelehnt (auch in der Datenbank), Option in Gebrauch bleibt", async () => {
    const { ctx, member } = await setup();
    const { id } = await createCustomField(ctx.admin, field());
    const existing = await getMemberForEdit(ctx.admin, member.member.id);
    await updateMember(
      ctx.admin,
      member.member.id,
      memberInput({ ...existing.values, custom: { [id]: "m" } }),
    );
    expect(await failure(deleteCustomField(ctx.admin, id))).toBe("CONFLICT");
    await expect(prisma.memberCustomField.delete({ where: { id } })).rejects.toThrow();
    expect(await failure(updateCustomField(ctx.admin, id, field({ optionsText: "S\nL" })))).toBe(
      "VALIDATION",
    );

    const empty = await createCustomField(
      ctx.admin,
      field({ label: "Leer", type: "TEXT", optionsText: "" }),
    );
    await deleteCustomField(ctx.admin, empty.id);
    expect(await prisma.memberCustomField.count({ where: { id: empty.id } })).toBe(0);
  });

  it("Zwei Vereine: fremde Felder sind „nicht gefunden“, Werte für fremde Felder abgewiesen", async () => {
    const a = await setup("Verein A");
    const b = await setup("Verein B");
    const foreign = await createCustomField(b.ctx.admin, field());
    expect(await failure(updateCustomField(a.ctx.admin, foreign.id, field()))).toBe("NOT_FOUND");
    expect(await failure(archiveCustomField(a.ctx.admin, foreign.id, true))).toBe("NOT_FOUND");
    expect(await failure(deleteCustomField(a.ctx.admin, foreign.id))).toBe("NOT_FOUND");
    expect(await listActiveCustomFields(a.ctx.admin.db)).toEqual([]);
    expect(
      await failure(createMember(a.ctx.admin, memberInput({ custom: { [foreign.id]: "M" } }))),
    ).toBe("BAD_REQUEST");
  });
});

describe("Eigene Felder: Werte und Geschlecht am Mitglied", () => {
  it("speichert nach Typ geprüft, zeigt im Detail, filtert die Liste, Pflicht im Formular", async () => {
    const { ctx, club } = await setup();
    const size = await createCustomField(ctx.admin, field());
    const key = await createCustomField(
      ctx.admin,
      field({ label: "Schlüssel", type: "BOOLEAN", optionsText: "", required: true }),
    );
    const since = await createCustomField(
      ctx.admin,
      field({ label: "Lizenz seit", type: "DATE", optionsText: "" }),
    );

    expect(
      await failure(
        createMember(ctx.admin, memberInput({ custom: { [size.id]: "M", [key.id]: "" } })),
      ),
    ).toBe("VALIDATION");
    expect(
      await failure(
        createMember(ctx.admin, memberInput({ custom: { [size.id]: "XXL", [key.id]: "ja" } })),
      ),
    ).toBe("VALIDATION");

    const { id } = await createMember(
      ctx.admin,
      memberInput({
        gender: "FEMALE",
        custom: { [size.id]: "m", [key.id]: "ja", [since.id]: "01.03.2020" },
      }),
    );
    const detail = await getMember(ctx.admin, id);
    expect(detail.private?.gender).toBe("FEMALE");
    expect(detail.customFields.map((f) => [f.label, f.value])).toEqual([
      ["Trikotgröße", "M"],
      ["Schlüssel", "true"],
      ["Lizenz seit", "2020-03-01"],
    ]);

    const filtered = await listMembers(ctx.admin, {
      view: "active",
      sort: "name",
      dir: "asc",
      request: pageRequest({}),
      custom: { fieldId: key.id, value: "true" },
    });
    expect(filtered.items.map((m) => m.id)).toEqual([id]);

    // Ändern protokolliert nur den Feldnamen, nicht den Inhalt.
    const edit = await getMemberForEdit(ctx.admin, id);
    await updateMember(
      ctx.admin,
      id,
      memberInput({ ...edit.values, custom: { ...edit.values.custom, [size.id]: "L" } }),
    );
    const log = await prisma.auditLog.findFirst({
      where: { clubId: club.id, action: "member.updated", entityId: id },
      orderBy: { createdAt: "desc" },
    });
    expect(JSON.stringify(log?.changes)).toContain("Trikotgröße");
    expect(JSON.stringify(log?.changes)).not.toContain('"L"');
  });

  it("Mitglied mit Recht nur auf sich selbst sieht keine Felder „nur Verwaltung“", async () => {
    const { ctx, member } = await setup();
    await createCustomField(ctx.admin, field());
    await createCustomField(
      ctx.admin,
      field({ label: "Ehrennadel", type: "TEXT", optionsText: "", visibility: "MEMBER_VISIBLE" }),
    );
    const own = await getMember(ctx.member, member.member.id);
    expect(own.customFields.map((f) => f.label)).toEqual(["Ehrennadel"]);
  });

  it("CSV-Export und -Import mit Geschlecht und eigenen Feldern", async () => {
    const { ctx } = await setup();
    await createCustomField(ctx.admin, field());
    const result = await executeMemberImport(
      ctx.admin,
      "Vorname;Nachname;Geschlecht;Trikotgröße\nAnna;Alt;w;L\nBodo;Bau;unbekannt;M\nCarl;Cey;m;XXL\n",
    );
    expect(result).toEqual({ created: 1, skipped: 0, failed: 2 });
    const { csv } = await exportMembersCsv(ctx.admin);
    const lines = csv.replace(/^﻿/, "").split(/\r?\n/);
    expect(lines[0]).toContain("Geschlecht");
    expect(lines[0]).toContain("Trikotgröße");
    expect(lines.find((l) => l.includes("Anna"))).toMatch(/weiblich.*L/);
  });

  it("Datenschutz: Auskunft enthält Geschlecht und Felder, Anonymisierung entfernt sie", async () => {
    const { ctx, club, member } = await setup();
    const { id } = await createCustomField(ctx.admin, field());
    const edit = await getMemberForEdit(ctx.admin, member.member.id);
    await updateMember(
      ctx.admin,
      member.member.id,
      memberInput({ ...edit.values, gender: "DIVERSE", custom: { [id]: "S" } }),
    );
    const exported = JSON.stringify(await buildUserDataExport(member.user.id));
    expect(exported).toContain('"geschlecht":"divers"');
    expect(exported).toContain('"feld":"Trikotgröße","wert":"S"');
    await prisma.$transaction((tx) => anonymizeMemberData(tx, club.id, member.member.id));
    expect(await prisma.memberCustomFieldValue.count({ where: { clubId: club.id } })).toBe(0);
    expect(
      (await prisma.member.findUniqueOrThrow({ where: { id: member.member.id } })).gender,
    ).toBe(null);
  });
});

describe("Bestandsmeldung", () => {
  const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

  it("zählt am Stichtag nach Jahrgang, Abteilung mehrfach, fehlende Angaben gelistet", async () => {
    const { ctx, club, fussball } = await setup("Meldeverein");
    const tennis = await prisma.department.create({
      data: { clubId: club.id, name: "Tennis", reportName: "Tennis (TVN)" },
    });
    // Bestehende Testmitglieder (Admin, Leiter, Mitglied) ohne Eintritt/Geburtsdatum zählen „ohne Angabe“.
    const make = async (data: Record<string, unknown>, departments: string[] = []) => {
      const created = await prisma.member.create({
        data: { clubId: club.id, firstName: "X", lastName: String(Math.random()), ...data },
      });
      await prisma.memberDepartment.createMany({
        data: departments.map((departmentId) => ({
          clubId: club.id,
          memberId: created.id,
          departmentId,
        })),
      });
    };
    // Geboren 31.12.2019: am 01.01.2026 genau erst 6 Jahre, nach Jahrgang (2026 − 2019) aber 7 → „7–14“.
    await make({ birthDate: day("2019-12-31"), gender: "FEMALE", joinedAt: day("2024-05-01") }, [
      fussball.id,
      tennis.id,
    ]);
    // Jahrgang 2011: 15 nach Jahrgang (genaues Alter am 01.01. wäre 14) → „15–18“.
    await make({ birthDate: day("2011-12-01"), gender: "MALE", joinedAt: day("2020-01-01") }, [
      fussball.id,
    ]);
    // Eintritt nach dem Stichtag, Austritt vor dem Stichtag, „ausgetreten“ ohne Datum: zählen nicht.
    await make({ birthDate: day("1980-01-01"), gender: "MALE", joinedAt: day("2026-02-01") });
    await make({ birthDate: day("1980-01-01"), gender: "MALE", leftAt: day("2025-12-31") });
    await make({ birthDate: day("1980-01-01"), gender: "MALE", status: "LEFT" });
    // Austritt am Stichtag zählt noch.
    await make({ birthDate: day("1950-06-01"), gender: "DIVERSE", leftAt: day("2026-01-01") });
    // Archiviert ohne Austrittsdatum zählt nicht (wird aber genannt); archiviert mit früherem Austritt zählt nicht;
    // archiviert mit Austritt nach dem Stichtag war am Stichtag Mitglied und zählt.
    await make({ birthDate: day("1980-01-01"), gender: "MALE", archivedAt: new Date() });
    await make({
      birthDate: day("1980-01-01"),
      gender: "MALE",
      archivedAt: new Date(),
      leftAt: day("2025-06-30"),
    });
    await make({
      birthDate: day("1980-01-01"),
      gender: "FEMALE",
      archivedAt: new Date(),
      leftAt: day("2026-03-31"),
    });

    const report = await getStockReport(ctx.admin, day("2026-01-01"));
    expect(report.scope).toBe("CLUB");
    expect(report.club).not.toBeNull();
    const total = report.club!;
    expect(total.total).toBe(7); // 3 aus setup + 4 gezählte
    expect(report.archivedNotCounted).toBe(1);
    expect(total.matrix["41-60"].m).toBe(0);
    expect(total.matrix["41-60"].w).toBe(1);
    expect(total.matrix["0-6"].w).toBe(0);
    expect(total.matrix["7-14"].w).toBe(1);
    expect(total.matrix["15-18"].m).toBe(1);
    expect(total.matrix["61+"].d).toBe(1);
    expect(total.matrix.unknown.x).toBe(3);
    expect(report.departments.map((d) => [d.label, d.total])).toEqual([
      ["Fußball", 3], // Leiter + 2
      ["Tennis (TVN)", 1],
    ]);
    expect(report.departmentSum).toBe(4);
    expect(report.incompleteTotal).toBe(3);
  });

  it("Rechte: Mitglieder sehen die Meldung nicht; fremder Verein zählt nicht", async () => {
    const a = await setup("Verein A");
    const b = await setup("Verein B");
    expect(await failure(getStockReport(a.ctx.member, new Date()))).toBe("FORBIDDEN");
    expect(await failure(exportStockReportCsv(a.ctx.member, new Date()))).toBe("FORBIDDEN");
    await prisma.member.create({ data: { clubId: b.club.id, firstName: "B", lastName: "B" } });
    const report = await getStockReport(a.ctx.admin, new Date());
    expect(report.club?.total).toBe(3);
  });

  it("Abteilungsleiter: nur eigene Abteilungen, keine Vereinszahl, fremde Abteilung und fremder Verein unsichtbar", async () => {
    const a = await setup("Leiterverein A");
    const b = await setup("Leiterverein B");
    const tennis = await createDepartment(a.club.id, "Tennis");
    const cutoff = day("2026-01-01");
    const make = async (clubId: string, departmentId: string, data: Record<string, unknown>) => {
      const created = await prisma.member.create({
        data: { clubId, firstName: "Y", lastName: String(Math.random()), ...data },
      });
      await prisma.memberDepartment.create({
        data: { clubId, memberId: created.id, departmentId },
      });
    };
    await make(a.club.id, a.fussball.id, { birthDate: day("2012-03-01"), gender: "FEMALE" });
    await make(a.club.id, a.fussball.id, { gender: "MALE" }); // ohne Geburtsdatum → Liste
    await make(a.club.id, a.fussball.id, { gender: "MALE", archivedAt: new Date() });
    await make(a.club.id, tennis.id, { birthDate: day("1990-03-01"), gender: "MALE" });
    await make(a.club.id, tennis.id, { gender: "FEMALE", archivedAt: new Date() });
    await make(b.club.id, b.fussball.id, { birthDate: day("2012-03-01"), gender: "FEMALE" });

    const report = await getStockReport(a.ctx.lead, cutoff);
    expect(report.scope).toBe("DEPARTMENT");
    expect(report.club).toBeNull();
    expect(report.departments.map((d) => [d.name, d.total])).toEqual([["Fußball", 3]]); // Leiter + 2
    expect(report.departmentSum).toBe(3);
    expect(report.withoutDepartment).toBe(0);
    expect(report.archivedNotCounted).toBe(1);
    expect(report.departments[0]!.matrix["7-14"].w).toBe(1);
    // Fehlende Angaben nur aus der eigenen Abteilung (Leiter ohne Geburtsdatum/Geschlecht + 1).
    expect(report.incompleteTotal).toBe(2);

    // Der Vorstand sieht weiter alles.
    const full = await getStockReport(a.ctx.admin, cutoff);
    expect(full.departments.map((d) => d.name)).toEqual(["Fußball", "Tennis"]);
    expect(full.archivedNotCounted).toBe(2);

    // CSV mit dem Exportrecht der Standardrolle (Reichweite Abteilung): nur die eigene Abteilung, ohne „Verein gesamt“,
    // protokolliert.
    expect(a.ctx.lead.permissions.get("members:export")).toBe("DEPARTMENT");
    const { csv } = await exportStockReportCsv(a.ctx.lead, cutoff);
    expect(csv).toContain("Fußball");
    expect(csv).not.toContain("Tennis");
    expect(csv).not.toContain("Verein gesamt");
    const log = await prisma.auditLog.findFirst({
      where: { clubId: a.club.id, action: "members.stock_report_exported" },
    });
    expect(log?.summary).toContain("eigene Abteilungen");
    expect(JSON.stringify(log?.changes)).toContain("eigene Abteilungen");
    expect(
      await prisma.auditLog.count({
        where: { clubId: b.club.id, action: "members.stock_report_exported" },
      }),
    ).toBe(0);

    // Leiter ohne geleitete Abteilung sieht nichts.
    expect(await failure(getStockReport({ ...a.ctx.lead, ledDepartmentIds: [] }, cutoff))).toBe(
      "FORBIDDEN",
    );
  });
});
