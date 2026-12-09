import { describe, expect, it } from "vitest";
import { listCalendarEntries } from "@/modules/calendar/service";
import { deleteDocument, listDocuments, uploadDocument } from "@/modules/documents/service";
import { deleteEvent } from "@/modules/events/service";
import { searchEntities } from "@/modules/search/service";
import { taskFormSchema } from "@/modules/tasks/schemas";
import { createTask, deleteTask, listTasks } from "@/modules/tasks/service";
import { canUseTrash, listTrash, purgeFromTrash, restoreFromTrash } from "@/modules/trash/service";
import { prisma } from "@/server/db/client";
import { purgeDeletedEventsAndTasks } from "@/server/jobs/retention";
import {
  addUserToClub,
  contextFor,
  createClub,
  createDepartment,
  createEvent,
  createShift,
} from "../helpers/factories";

/** Papierkorb für Dokumente, Veranstaltungen und Aufgaben (ADR-0027) gegen die echte Datenbank. */

const PDF = (content = "Inhalt") => new TextEncoder().encode(`%PDF-1.7\n${content}\n%%EOF`);
const first = { page: 1, pageSize: 50, skip: 0 };
const failure = async (promise: Promise<unknown>) =>
  promise.then(
    () => "kein Fehler",
    (error: unknown) => (error as { code?: string }).code ?? String(error),
  );

async function setup(name = "Papierkorbverein") {
  const club = await createClub(name);
  const fussball = await createDepartment(club.id, "Fußball");
  const handball = await createDepartment(club.id, "Handball");
  const admin = await addUserToClub(club, "CLUB_ADMIN");
  const lead = await addUserToClub(club, "DEPARTMENT_LEAD", { ledDepartmentIds: [fussball.id] });
  const member = await addUserToClub(club, "MEMBER");
  return {
    club,
    fussball,
    handball,
    member,
    ctx: {
      admin: await contextFor(admin.user.id, club.id),
      lead: await contextFor(lead.user.id, club.id),
      member: await contextFor(member.user.id, club.id),
    },
  };
}

const taskInput = (title: string) =>
  taskFormSchema.parse({ title, priority: "NORMAL", status: "OPEN" });

describe("Papierkorb", () => {
  it("Gelöschtes landet im Papierkorb, taucht sonst nirgends auf und lässt sich wiederherstellen", async () => {
    const { ctx } = await setup();
    const doc = await uploadDocument(ctx.admin, {
      fileName: "Zanderprotokoll.pdf",
      bytes: PDF(),
      access: "ALL_MEMBERS",
    });
    const event = await createEvent(ctx.admin.clubId, {
      title: "Zanderfest",
      status: "DRAFT",
      startsAt: new Date(Date.now() + 3 * 86_400_000),
    });
    const task = await createTask(ctx.admin, taskInput("Zanderaufgabe"));

    await deleteDocument(ctx.admin, doc.id);
    await deleteEvent(ctx.admin, event.id);
    await deleteTask(ctx.admin, task.id);

    const trash = await listTrash(ctx.admin);
    expect(trash.map((i) => `${i.kind}:${i.title}`).sort()).toEqual([
      "document:Zanderprotokoll.pdf",
      "event:Zanderfest",
      "task:Zanderaufgabe",
    ]);
    // Nirgends sonst: Suche, Kalender, Listen.
    const search = await searchEntities(ctx.admin, "Zander");
    expect(search.veranstaltungen).toEqual([]);
    expect(search.dokumente).toEqual([]);
    const range = {
      from: new Date(Date.now() - 86_400_000),
      to: new Date(Date.now() + 30 * 86_400_000),
    };
    expect((await listCalendarEntries(ctx.admin, range)).entries).toEqual([]);
    expect((await listTasks(ctx.admin, { view: "all", request: first })).items).toEqual([]);
    expect((await listDocuments(ctx.admin, { request: first })).items).toEqual([]);

    await restoreFromTrash(ctx.admin, "document", doc.id);
    await restoreFromTrash(ctx.admin, "event", event.id);
    await restoreFromTrash(ctx.admin, "task", task.id);
    expect(await listTrash(ctx.admin)).toEqual([]);
    expect((await searchEntities(ctx.admin, "Zander")).veranstaltungen).toHaveLength(1);
    expect((await listCalendarEntries(ctx.admin, range)).entries).toHaveLength(1);
    expect((await listTasks(ctx.admin, { view: "all", request: first })).items).toHaveLength(1);
    const actions = await prisma.auditLog.findMany({
      where: { clubId: ctx.admin.clubId, action: { contains: "restore" } },
      select: { action: true },
    });
    expect(actions.map((a) => a.action).sort()).toEqual([
      "document.restored",
      "event.restored_from_trash",
      "task.restored",
    ]);
  });

  it("Schichten und Zusagen einer Veranstaltung bleiben beim Löschen und Wiederherstellen erhalten", async () => {
    const { ctx, member } = await setup();
    const event = await createEvent(ctx.admin.clubId, { status: "ARCHIVED" });
    const shift = await createShift(ctx.admin.clubId, event.id);
    await prisma.shiftAssignment.create({
      data: { clubId: ctx.admin.clubId, shiftId: shift.id, memberId: member.member.id },
    });
    await prisma.eventParticipant.create({
      data: {
        clubId: ctx.admin.clubId,
        eventId: event.id,
        memberId: member.member.id,
        status: "ACCEPTED",
      },
    });
    await deleteEvent(ctx.admin, event.id);
    await restoreFromTrash(ctx.admin, "event", event.id);
    const restored = await prisma.event.findUniqueOrThrow({
      where: { id: event.id },
      include: { shifts: { include: { assignments: true } }, participants: true },
    });
    expect(restored.deletedAt).toBeNull();
    expect(restored.status).toBe("ARCHIVED");
    expect(restored.shifts[0]?.deletedAt).toBeNull();
    expect(restored.shifts[0]?.assignments).toHaveLength(1);
    expect(restored.participants).toHaveLength(1);
  });

  it("endgültig löschen: Datei weg; Dokumente einer Veranstaltung bleiben; Nachweise halten fest", async () => {
    const { ctx } = await setup();
    const event = await createEvent(ctx.admin.clubId, { status: "DRAFT" });
    const attached = await uploadDocument(ctx.admin, {
      fileName: "Plakat.pdf",
      bytes: PDF("Plakat"),
      access: "ALL_MEMBERS",
      eventId: event.id,
    });
    const doc = await uploadDocument(ctx.admin, {
      fileName: "Alt.pdf",
      bytes: PDF("alt"),
      access: "ALL_MEMBERS",
    });
    await deleteDocument(ctx.admin, doc.id);
    await purgeFromTrash(ctx.admin, "document", doc.id);
    expect(await prisma.document.findUnique({ where: { id: doc.id } })).toBeNull();

    await deleteEvent(ctx.admin, event.id);
    await purgeFromTrash(ctx.admin, "event", event.id);
    expect(await prisma.event.findUnique({ where: { id: event.id } })).toBeNull();
    const kept = await prisma.document.findUniqueOrThrow({ where: { id: attached.id } });
    expect(kept.eventId).toBeNull();

    // Eine Nachricht verweist auf die Veranstaltung → sie bleibt im Papierkorb.
    const held = await createEvent(ctx.admin.clubId, { status: "DRAFT" });
    await prisma.message.create({
      data: {
        clubId: ctx.admin.clubId,
        subject: "Info",
        body: "Text",
        audience: "EVENT_PARTICIPANTS",
        eventId: held.id,
      },
    });
    await deleteEvent(ctx.admin, held.id);
    expect(await failure(purgeFromTrash(ctx.admin, "event", held.id))).toBe("CONFLICT");
    const audit = await prisma.auditLog.findMany({
      where: { clubId: ctx.admin.clubId, action: { endsWith: ".purged" } },
      select: { action: true },
    });
    expect(audit.map((a) => a.action).sort()).toEqual(["document.purged", "event.purged"]);
  });

  it("Aufbewahrungsjob löscht Veranstaltungen und Aufgaben nach 30 Tagen endgültig", async () => {
    const { ctx } = await setup();
    const old = new Date(Date.now() - 31 * 86_400_000);
    const event = await createEvent(ctx.admin.clubId, { status: "DRAFT" });
    const fresh = await createEvent(ctx.admin.clubId, { status: "DRAFT" });
    const task = await createTask(ctx.admin, taskInput("Alt"));
    await prisma.event.update({ where: { id: event.id }, data: { deletedAt: old } });
    await prisma.event.update({ where: { id: fresh.id }, data: { deletedAt: new Date() } });
    await prisma.task.update({ where: { id: task.id }, data: { deletedAt: old } });
    const result = await purgeDeletedEventsAndTasks();
    expect(result.events).toBeGreaterThanOrEqual(1);
    expect(result.tasks).toBeGreaterThanOrEqual(1);
    expect(await prisma.event.findUnique({ where: { id: event.id } })).toBeNull();
    expect(await prisma.task.findUnique({ where: { id: task.id } })).toBeNull();
    expect(await prisma.event.findUnique({ where: { id: fresh.id } })).not.toBeNull();
  });

  it("Rechte: nur wer löschen darf, sieht und stellt wieder her (Abteilungsleitung nur die eigene Abteilung)", async () => {
    const { ctx, fussball, handball } = await setup();
    const own = await createEvent(ctx.admin.clubId, {
      status: "DRAFT",
      departmentId: fussball.id,
    });
    const other = await createEvent(ctx.admin.clubId, {
      status: "DRAFT",
      departmentId: handball.id,
    });
    await deleteEvent(ctx.admin, own.id);
    await deleteEvent(ctx.admin, other.id);
    expect(canUseTrash(ctx.member)).toBe(false);
    expect((await listTrash(ctx.lead)).map((i) => i.id)).toEqual([own.id]);
    expect(await failure(restoreFromTrash(ctx.lead, "event", other.id))).toBe("NOT_FOUND");
    expect(await failure(restoreFromTrash(ctx.member, "event", own.id))).toBe("NOT_FOUND");
    expect(await failure(purgeFromTrash(ctx.member, "event", own.id))).toBe("NOT_FOUND");
    await restoreFromTrash(ctx.lead, "event", own.id);
  });

  it("Zwei Vereine: fremde Einträge im Papierkorb sind „nicht gefunden“", async () => {
    const a = await setup("Verein A");
    const b = await setup("Verein B");
    const task = await createTask(a.ctx.admin, taskInput("Geheim"));
    await deleteTask(a.ctx.admin, task.id);
    expect(await listTrash(b.ctx.admin)).toEqual([]);
    expect(await failure(restoreFromTrash(b.ctx.admin, "task", task.id))).toBe("NOT_FOUND");
    expect(await failure(purgeFromTrash(b.ctx.admin, "task", task.id))).toBe("NOT_FOUND");
    expect(await prisma.task.findUnique({ where: { id: task.id } })).not.toBeNull();
  });
});
