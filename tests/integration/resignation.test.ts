import { describe, expect, it } from "vitest";
import { todayCalendarDate } from "@/lib/dates";
import { prisma } from "@/server/db/client";
import { applyDueResignations } from "@/server/jobs/members";
import { anonymizeMemberData } from "@/server/privacy/anonymize";
import { buildUserDataExport } from "@/server/privacy/export";
import {
  confirmResignation,
  declareResignation,
  getMemberResignation,
  getMyResignation,
  getResignationSettings,
  listPendingResignations,
  updateResignationSettings,
  withdrawResignation,
} from "@/modules/members/resignation";
import { addUserToClub, contextFor, createClub, createDepartment } from "../helpers/factories";

/** Austritt selbst erklären (ADR-0026) gegen die echte Datenbank – inklusive zweier Vereine und Rechte. */

const failure = async (promise: Promise<unknown>) =>
  promise.then(
    () => "kein Fehler",
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
  );

const RULE = {
  enabled: true,
  effective: "YEAR_END" as const,
  noticeAmount: 3,
  noticeUnit: "MONTHS" as const,
  note: "Siehe § 5 der Satzung.",
};

async function setup() {
  const club = await createClub("Austrittsverein");
  const department = await createDepartment(club.id, "Fußball");
  const admin = await addUserToClub(club, "CLUB_ADMIN");
  const board = await addUserToClub(club, "BOARD");
  const lead = await addUserToClub(club, "DEPARTMENT_LEAD", { ledDepartmentIds: [department.id] });
  const otherLead = await addUserToClub(club, "DEPARTMENT_LEAD");
  const anna = await addUserToClub(club, "MEMBER", { firstName: "Anna", lastName: "Geht" });
  await prisma.memberDepartment.create({
    data: { clubId: club.id, memberId: anna.member.id, departmentId: department.id },
  });
  await prisma.member.update({
    where: { id: anna.member.id },
    data: { joinedAt: new Date(Date.UTC(2015, 0, 1)) },
  });
  const ctx = {
    admin: await contextFor(admin.user.id, club.id),
    board: await contextFor(board.user.id, club.id),
    lead: await contextFor(lead.user.id, club.id),
    otherLead: await contextFor(otherLead.user.id, club.id),
    anna: await contextFor(anna.user.id, club.id),
  };
  return { club, ctx, anna, board, lead, otherLead };
}

describe("Austritt selbst erklären", () => {
  it("Standard aus: Mitglied kann nicht erklären; Einstellung nur mit club:update", async () => {
    const { ctx } = await setup();
    expect((await getMyResignation(ctx.anna))?.enabled).toBe(false);
    expect(await failure(declareResignation(ctx.anna, { confirm: true }))).toMatch(
      /nicht in der App/,
    );
    expect(await failure(updateResignationSettings(ctx.anna, RULE))).toMatch(/Berechtigung/);
    expect(await failure(getResignationSettings(ctx.lead))).toMatch(/Berechtigung/);
    await updateResignationSettings(ctx.admin, RULE);
    expect(await getResignationSettings(ctx.admin)).toEqual(RULE);
    const audit = await prisma.auditLog.findFirst({
      where: { clubId: ctx.board.clubId, action: "club.resignation_settings_updated" },
    });
    expect(audit?.summary).toContain("Frist von 3 Monaten");
  });

  it("erklären → Eingangsbestätigung, Hinweis an Berechtigte; zurücknehmen; erneut erklären und bestätigen", async () => {
    const { ctx, anna, board, lead, otherLead } = await setup();
    await updateResignationSettings(ctx.admin, RULE);
    const declaredAt = new Date("2026-03-10T10:00:00+01:00");

    expect(await failure(declareResignation(ctx.anna, { confirm: false }))).not.toBe("kein Fehler");
    const created = await declareResignation(
      ctx.anna,
      { confirm: true, reason: "Umzug" },
      declaredAt,
    );
    expect(created).toMatchObject({ status: "PENDING", reason: "Umzug" });
    expect(created.effectiveOn).toEqual(new Date(Date.UTC(2026, 11, 31)));
    expect(await failure(declareResignation(ctx.anna, { confirm: true }))).toMatch(/schon erklärt/);

    // In der App für Anna, Hinweis für Vorstand und die Leitung IHRER Abteilung – nicht für eine andere Leitung.
    const notified = async (userId: string) =>
      prisma.notification.count({ where: { userId, title: { contains: "Austritt" } } });
    expect(await notified(anna.user.id)).toBe(1);
    expect(await notified(board.user.id)).toBe(1);
    expect(await notified(lead.user.id)).toBe(1);
    expect(await notified(otherLead.user.id)).toBe(0);

    // Verwaltung sieht die Erklärung (Vorstand, Abteilungsleitung), die andere Leitung nicht.
    expect((await listPendingResignations(ctx.board)).map((r) => r.memberName)).toEqual([
      "Anna Geht",
    ]);
    expect(await listPendingResignations(ctx.lead)).toHaveLength(1);
    expect(await listPendingResignations(ctx.otherLead)).toHaveLength(0);
    expect(await listPendingResignations(ctx.anna)).toHaveLength(0);
    expect(await getMemberResignation(ctx.otherLead, anna.member.id)).toBeNull();
    expect(await failure(confirmResignation(ctx.otherLead, created.id))).toMatch(/nicht gefunden/);
    expect(await failure(confirmResignation(ctx.anna, created.id))).toMatch(/Berechtigung/);

    await withdrawResignation(ctx.anna);
    expect((await getMyResignation(ctx.anna))?.current).toBeNull();
    expect(await failure(withdrawResignation(ctx.anna))).toMatch(/nicht gefunden/);

    const again = await declareResignation(ctx.anna, { confirm: true }, declaredAt);
    await confirmResignation(ctx.lead, again.id, new Date(Date.UTC(2026, 2, 11)));
    const member = await prisma.member.findUniqueOrThrow({ where: { id: anna.member.id } });
    // Austrittsdatum in der Zukunft: leftAt gesetzt, Status und Zugang bleiben bis dahin.
    expect(member.leftAt).toEqual(new Date(Date.UTC(2026, 11, 31)));
    expect(member.status).toBe("ACTIVE");
    expect(await failure(withdrawResignation(ctx.anna))).toMatch(/nicht gefunden/);
    expect((await getMyResignation(ctx.anna))?.current?.status).toBe("CONFIRMED");
    const actions = (
      await prisma.auditLog.findMany({
        where: { clubId: ctx.board.clubId, entityId: anna.member.id },
        orderBy: { createdAt: "asc" },
      })
    ).map((entry) => entry.action);
    expect(actions).toEqual([
      "member.resignation_declared",
      "member.resignation_withdrawn",
      "member.resignation_declared",
      "member.resignation_confirmed",
    ]);

    // Job nach dem letzten Tag: Status „ausgetreten“, Zugang gesperrt, Verlauf ab dem Austrittstag.
    expect(await applyDueResignations(new Date("2026-12-31T12:00:00+01:00"))).toBe(0);
    expect(await applyDueResignations(new Date("2027-01-01T12:00:00+01:00"))).toBeGreaterThan(0);
    const after = await prisma.member.findUniqueOrThrow({ where: { id: anna.member.id } });
    expect(after.status).toBe("LEFT");
    const membership = await prisma.clubMembership.findFirstOrThrow({
      where: { userId: anna.user.id, clubId: ctx.board.clubId },
    });
    expect(membership.status).toBe("SUSPENDED");
    const lastStatus = await prisma.memberStatusChange.findFirstOrThrow({
      where: { memberId: anna.member.id },
      orderBy: { createdAt: "desc" },
    });
    expect(lastStatus).toMatchObject({
      status: "LEFT",
      validFrom: new Date(Date.UTC(2026, 11, 31)),
    });
    expect(await applyDueResignations(new Date("2027-01-02T12:00:00+01:00"))).toBe(0);
  });

  it("sofort wirksam: Bestätigen setzt Status „ausgetreten“ und sperrt den Zugang", async () => {
    const { ctx, anna } = await setup();
    await updateResignationSettings(ctx.admin, {
      ...RULE,
      effective: "IMMEDIATE",
      noticeAmount: 0,
    });
    const created = await declareResignation(ctx.anna, { confirm: true });
    expect(created.effectiveOn).toEqual(todayCalendarDate());
    await confirmResignation(ctx.board, created.id);
    const member = await prisma.member.findUniqueOrThrow({ where: { id: anna.member.id } });
    expect(member).toMatchObject({ status: "LEFT", leftAt: todayCalendarDate() });
    const membership = await prisma.clubMembership.findFirstOrThrow({
      where: { userId: anna.user.id, clubId: ctx.board.clubId },
    });
    expect(membership.status).toBe("SUSPENDED");
    expect(await failure(confirmResignation(ctx.board, created.id))).toMatch(/nicht mehr offen/);
  });

  it("die eigene Erklärung bestätigt jemand anderes", async () => {
    const { ctx } = await setup();
    await updateResignationSettings(ctx.admin, RULE);
    const created = await declareResignation(ctx.board, { confirm: true });
    expect(await failure(confirmResignation(ctx.board, created.id))).toMatch(/Berechtigung/);
    await confirmResignation(ctx.admin, created.id);
  });

  it("zwei Vereine: fremde Erklärungen sind „nicht gefunden“ und erscheinen nirgends", async () => {
    const first = await setup();
    const second = await setup();
    await updateResignationSettings(first.ctx.admin, RULE);
    const created = await declareResignation(first.ctx.anna, { confirm: true });
    expect(await listPendingResignations(second.ctx.board)).toHaveLength(0);
    expect(await getMemberResignation(second.ctx.board, first.anna.member.id)).toBeNull();
    expect(await failure(confirmResignation(second.ctx.board, created.id))).toMatch(
      /nicht gefunden/,
    );
    // Einstellung des einen Vereins gilt nicht für den anderen.
    expect((await getMyResignation(second.ctx.anna))?.enabled).toBe(false);
  });

  it("Datenschutz: Erklärung steht in der Auskunft und verschwindet mit der Anonymisierung", async () => {
    const { ctx, anna } = await setup();
    await updateResignationSettings(ctx.admin, RULE);
    await declareResignation(ctx.anna, { confirm: true, reason: "Zeitmangel" });
    const data = JSON.stringify(await buildUserDataExport(anna.user.id));
    expect(data).toContain("austrittserklaerungen");
    expect(data).toContain("Zeitmangel");
    await prisma.$transaction((tx) => anonymizeMemberData(tx, ctx.board.clubId, anna.member.id));
    expect(await prisma.memberResignation.count({ where: { memberId: anna.member.id } })).toBe(0);
  });
});
