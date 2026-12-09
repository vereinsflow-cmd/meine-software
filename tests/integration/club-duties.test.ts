import { describe, expect, it } from "vitest";
import { todayCalendarDate } from "@/lib/dates";
import {
  createOffice,
  deleteOffice,
  listEndingOffices,
  listOffices,
  officesOfMember,
  updateOffice,
} from "@/modules/offices/service";
import { officeFormSchema } from "@/modules/offices/schemas";
import { taskFormSchema } from "@/modules/tasks/schemas";
import { createTask, setTaskStatus, updateTask } from "@/modules/tasks/service";
import { prisma } from "@/server/db/client";
import { sendOfficeTermReminders, sendTaskDueReminders } from "@/server/jobs/club-duties";
import { anonymizeMemberData } from "@/server/privacy/anonymize";
import { buildUserDataExport } from "@/server/privacy/export";
import { addUserToClub, contextFor, createClub } from "../helpers/factories";

/** Ämter mit Amtszeit und wiederkehrende Vereinspflichten (ADR-0027) gegen die echte Datenbank. */

const DAY = 86_400_000;
const inDays = (days: number) =>
  new Date(todayCalendarDate().getTime() + days * DAY).toISOString().slice(0, 10);
const failure = async (promise: Promise<unknown>) =>
  promise.then(
    () => "kein Fehler",
    (error: unknown) => (error as { code?: string }).code ?? String(error),
  );

async function setup(name = "Ämterverein") {
  const club = await createClub(name);
  const admin = await addUserToClub(club, "CLUB_ADMIN");
  const board = await addUserToClub(club, "BOARD", { firstName: "Berta", lastName: "Kasse" });
  const lead = await addUserToClub(club, "DEPARTMENT_LEAD");
  const member = await addUserToClub(club, "MEMBER");
  return {
    club,
    board,
    member,
    ctx: {
      admin: await contextFor(admin.user.id, club.id),
      board: await contextFor(board.user.id, club.id),
      lead: await contextFor(lead.user.id, club.id),
      member: await contextFor(member.user.id, club.id),
    },
  };
}

const office = (memberId: string, over: Record<string, string> = {}) =>
  officeFormSchema.parse({ title: "Kassenwart", memberId, electedOn: inDays(-600), ...over });

describe("Ämter", () => {
  it("Vorstand trägt ein, ändert und entfernt; Protokoll; am Mitglied sichtbar", async () => {
    const { ctx, board } = await setup();
    const { id } = await createOffice(
      ctx.board,
      office(board.member.id, { termEndsOn: inDays(400) }),
    );
    expect((await listOffices(ctx.board)).map((o) => [o.title, o.state])).toEqual([
      ["Kassenwart", "running"],
    ]);
    expect((await officesOfMember(ctx.admin, board.member.id)).map((o) => o.title)).toEqual([
      "Kassenwart",
    ]);
    await updateOffice(
      ctx.board,
      id,
      office(board.member.id, { title: "Vorsitz", termEndsOn: inDays(30) }),
    );
    expect((await listEndingOffices(ctx.board)).map((o) => o.title)).toEqual(["Vorsitz"]);
    await deleteOffice(ctx.board, id);
    expect(await listOffices(ctx.board)).toEqual([]);
    const actions = await prisma.auditLog.findMany({
      where: { clubId: ctx.board.clubId, action: { startsWith: "office." } },
      select: { action: true },
      orderBy: { createdAt: "asc" },
    });
    expect(actions.map((a) => a.action)).toEqual([
      "office.created",
      "office.updated",
      "office.deleted",
    ]);
  });

  it("Dashboard-Hinweis: längst abgelaufene Amtszeiten verdrängen nicht die bald endenden", async () => {
    const { ctx, board } = await setup();
    for (let i = 0; i < 21; i += 1) {
      await createOffice(
        ctx.board,
        office(board.member.id, { title: `Früher ${i}`, termEndsOn: inDays(-400 + i) }),
      );
    }
    await createOffice(
      ctx.board,
      office(board.member.id, { title: "Schriftführung", termEndsOn: inDays(-10) }),
    );
    await createOffice(
      ctx.board,
      office(board.member.id, { title: "Vorsitz", termEndsOn: inDays(30) }),
    );
    expect((await listEndingOffices(ctx.board)).map((o) => o.title)).toEqual([
      "Schriftführung",
      "Vorsitz",
    ]);
  });

  it("Rechte: Mitglied und Abteilungsleitung dürfen nicht pflegen; Mitglied sieht die Liste nicht", async () => {
    const { ctx, board } = await setup();
    expect(await failure(createOffice(ctx.member, office(board.member.id)))).toBe("FORBIDDEN");
    expect(await failure(createOffice(ctx.lead, office(board.member.id)))).toBe("FORBIDDEN");
    expect(await failure(listOffices(ctx.member))).toBe("FORBIDDEN");
    expect(await listEndingOffices(ctx.member)).toEqual([]);
  });

  it("Zwei Vereine: fremde Ämter und Mitglieder sind nicht erreichbar", async () => {
    const a = await setup("Verein A");
    const b = await setup("Verein B");
    const { id } = await createOffice(a.ctx.board, office(a.board.member.id));
    expect(await listOffices(b.ctx.board)).toEqual([]);
    expect(await failure(updateOffice(b.ctx.board, id, office(b.board.member.id)))).toBe(
      "NOT_FOUND",
    );
    expect(await failure(deleteOffice(b.ctx.board, id))).toBe("NOT_FOUND");
    expect(await failure(createOffice(b.ctx.board, office(a.board.member.id)))).toBe("VALIDATION");
  });

  it("Erinnerung 90 Tage vorher an die Verwaltung – genau einmal; neues Ende erinnert neu", async () => {
    const { ctx, board, club } = await setup();
    const { id } = await createOffice(
      ctx.board,
      office(board.member.id, { termEndsOn: inDays(60) }),
    );
    await createOffice(ctx.board, office(board.member.id, { termEndsOn: inDays(200) }));
    await sendOfficeTermReminders();
    await sendOfficeTermReminders();
    const notes = await prisma.notification.findMany({
      where: { clubId: club.id, type: "OFFICE_TERM_ENDING" },
    });
    // Verwaltung und Vorstand je einmal, nicht Mitglied oder Abteilungsleitung.
    expect(notes.map((n) => n.userId).sort()).toEqual([ctx.admin.userId, ctx.board.userId].sort());
    await updateOffice(ctx.board, id, office(board.member.id, { termEndsOn: inDays(70) }));
    await sendOfficeTermReminders();
    expect(
      await prisma.notification.count({ where: { clubId: club.id, type: "OFFICE_TERM_ENDING" } }),
    ).toBe(4);
  });

  it("Datenschutz: im Export der Person, bei der Anonymisierung entfernt", async () => {
    const { ctx, board, club } = await setup();
    await createOffice(ctx.board, office(board.member.id));
    const exported = await buildUserDataExport(board.user.id);
    expect(JSON.stringify(exported)).toContain('"amt":"Kassenwart"');
    await prisma.$transaction((tx) => anonymizeMemberData(tx, club.id, board.member.id));
    expect(await prisma.clubOffice.count({ where: { clubId: club.id } })).toBe(0);
  });
});

describe("Wiederkehrende Aufgaben", () => {
  const task = (over: Record<string, string> = {}) =>
    taskFormSchema.parse({
      title: "Kassenprüfung vorbereiten",
      priority: "NORMAL",
      status: "OPEN",
      ...over,
    });

  it("Erledigen legt die nächste mit verschobener Frist an – nur einmal, auch nach erneutem Öffnen", async () => {
    const { ctx, board, club } = await setup();
    const { id } = await createTask(
      ctx.admin,
      task({ dueDate: "2027-01-31", recurrence: "MONTHLY", assigneeMemberId: board.member.id }),
    );
    await setTaskStatus(ctx.admin, id, "DONE");
    await setTaskStatus(ctx.admin, id, "OPEN");
    await setTaskStatus(ctx.admin, id, "DONE");
    const next = await prisma.task.findMany({ where: { clubId: club.id, previousTaskId: id } });
    expect(next).toHaveLength(1);
    expect(next[0]!.dueDate?.toISOString().slice(0, 10)).toBe("2027-02-28");
    expect(next[0]!.assigneeMemberId).toBe(board.member.id);
    expect(next[0]!.recurrence).toBe("MONTHLY");
    expect(next[0]!.status).toBe("OPEN");
    // Auch über das Formular („Status: Erledigt“).
    await updateTask(
      ctx.admin,
      next[0]!.id,
      task({ dueDate: "2027-02-28", recurrence: "MONTHLY", status: "DONE" }),
    );
    expect(await prisma.task.count({ where: { previousTaskId: next[0]!.id } })).toBe(1);
  });

  it("Gleich als erledigt angelegt: Die nächste entsteht sofort", async () => {
    const { ctx, club } = await setup();
    const { id } = await createTask(
      ctx.admin,
      task({ dueDate: "2027-01-31", recurrence: "QUARTERLY", status: "DONE" }),
    );
    const next = await prisma.task.findMany({ where: { clubId: club.id, previousTaskId: id } });
    expect(next.map((t) => [t.status, t.recurrence])).toEqual([["OPEN", "QUARTERLY"]]);
  });

  it("Wiederholung braucht eine Frist", () => {
    expect(
      taskFormSchema.safeParse({
        title: "Xy",
        priority: "NORMAL",
        status: "OPEN",
        recurrence: "YEARLY",
      }).success,
    ).toBe(false);
  });

  it("Frist naht: Erinnerung an die zuständige Person – genau einmal", async () => {
    const { ctx, board, club } = await setup();
    await createTask(ctx.admin, task({ dueDate: inDays(5), assigneeMemberId: board.member.id }));
    await createTask(ctx.admin, task({ dueDate: inDays(20), assigneeMemberId: board.member.id }));
    await sendTaskDueReminders();
    await sendTaskDueReminders();
    const notes = await prisma.notification.findMany({
      where: { clubId: club.id, type: "TASK_DUE" },
    });
    expect(notes.map((n) => n.userId)).toEqual([board.user.id]);
  });
});
