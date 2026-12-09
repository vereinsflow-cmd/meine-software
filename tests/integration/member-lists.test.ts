import { describe, expect, it } from "vitest";
import { prisma } from "@/server/db/client";
import { eventParticipantCsv, eventParticipantList } from "@/modules/events/participant-list";
import { birthdayList, labelRecipients, phoneList, phoneListCsv } from "@/modules/members/lists";
import {
  addUserToClub,
  contextFor,
  createClub,
  createDepartment,
  createEvent,
} from "../helpers/factories";

/** Listen zum Drucken und Exportieren (ADR-0026): Rechte, Bereich, zwei Vereine, Protokoll. */

const failure = async (promise: Promise<unknown>) =>
  promise.then(
    () => "kein Fehler",
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
  );

async function setup() {
  const club = await createClub("Listenverein");
  const football = await createDepartment(club.id, "Fußball");
  const choir = await createDepartment(club.id, "Chor");
  const board = await addUserToClub(club, "BOARD");
  const lead = await addUserToClub(club, "DEPARTMENT_LEAD", { ledDepartmentIds: [football.id] });
  const plain = await addUserToClub(club, "MEMBER");
  const thisMonth = new Date().getUTCMonth();
  const make = async (firstName: string, departmentId: string, extra: object = {}) => {
    const member = await prisma.member.create({
      data: {
        clubId: club.id,
        firstName,
        lastName: "Liste",
        phone: "0123 4567",
        email: `${firstName.toLowerCase()}@example.org`,
        street: "Weg 1",
        postalCode: "12345",
        city: "Musterstadt",
        birthDate: new Date(Date.UTC(1986, thisMonth, 15)),
        ...extra,
      },
    });
    await prisma.memberDepartment.create({
      data: { clubId: club.id, memberId: member.id, departmentId },
    });
    return member;
  };
  const fritz = await make("Fritz", football.id);
  const clara = await make("Clara", choir.id, { street: null });
  await make("Lena", choir.id, { status: "LEFT", leftAt: new Date(Date.UTC(2020, 0, 1)) });
  const ctx = {
    board: await contextFor(board.user.id, club.id),
    lead: await contextFor(lead.user.id, club.id),
    plain: await contextFor(plain.user.id, club.id),
  };
  return { club, ctx, football, choir, fritz, clara, board, thisMonth };
}

describe("Listen zum Drucken", () => {
  it("Telefonliste: ganzer Verein ohne Ausgetretene, Abteilung, Bereich der Leitung; CSV; protokolliert", async () => {
    const { ctx, choir } = await setup();
    const names = (rows: { name: string }[]) =>
      rows
        .map((r) => r.name)
        .filter((n) => n.endsWith("Clara") || n.endsWith("Fritz") || n.endsWith("Lena"));
    expect(names(await phoneList(ctx.board, {}))).toEqual(["Liste, Clara", "Liste, Fritz"]);
    expect(names(await phoneList(ctx.board, { departmentId: choir.id }))).toEqual(["Liste, Clara"]);
    expect(names(await phoneList(ctx.board, { status: "LEFT" }))).toEqual(["Liste, Lena"]);
    // Abteilungsleitung Fußball: nur ihre Abteilung – auch wenn sie den Chor anfragt.
    expect(names(await phoneList(ctx.lead, {}))).toEqual(["Liste, Fritz"]);
    expect(await phoneList(ctx.lead, { departmentId: choir.id })).toEqual([]);
    expect(await failure(phoneList(ctx.plain, {}))).toMatch(/Berechtigung/);
    const { csv } = await phoneListCsv(ctx.board, { departmentId: choir.id });
    expect(csv).toContain("Name;Telefon;E-Mail;Abteilungen");
    expect(csv).toContain("clara@example.org");
    const audits = await prisma.auditLog.count({
      where: { clubId: ctx.board.clubId, action: "members.list_printed" },
    });
    expect(audits).toBe(6);
  });

  it("Etiketten: mit Anschrift oder ohne (für die Liste darunter); Geburtstage nur Tag/Monat", async () => {
    const { ctx, thisMonth } = await setup();
    const recipients = (await labelRecipients(ctx.board, {})).filter((r) =>
      r.name.endsWith("Liste"),
    );
    expect(recipients.map((r) => [r.name, r.street])).toEqual([
      ["Clara Liste", null],
      ["Fritz Liste", "Weg 1"],
    ]);
    expect(await failure(labelRecipients(ctx.plain, {}))).toMatch(/Berechtigung/);
    const birthdays = (
      await birthdayList(ctx.board, { fromMonth: thisMonth + 1, toMonth: thisMonth + 1 })
    ).filter((r) => r.name.endsWith("Liste"));
    expect(birthdays.map((b) => [b.name, b.day, b.month])).toEqual([
      ["Clara Liste", 15, thisMonth + 1],
      ["Fritz Liste", 15, thisMonth + 1],
    ]);
    expect(JSON.stringify(birthdays)).not.toContain("1986");
    expect(await failure(birthdayList(ctx.plain, { fromMonth: 1, toMonth: 12 }))).toMatch(
      /Berechtigung/,
    );
  });

  it("zwei Vereine: Listen enthalten nur eigene Mitglieder; fremde Veranstaltung ist „nicht gefunden“", async () => {
    const first = await setup();
    const second = await setup();
    const ids = (await phoneList(second.ctx.board, {})).map((r) => r.id);
    expect(ids).not.toContain(first.fritz.id);
    const labels = (await labelRecipients(second.ctx.board, {})).map((r) => r.id);
    expect(labels).not.toContain(first.clara.id);
    const event = await createEvent(first.club.id);
    expect(await failure(eventParticipantList(second.ctx.board, event.id, "Druckansicht"))).toMatch(
      /nicht gefunden/,
    );
  });

  it("Teilnehmerliste: nur Zusagen, mit Spalte Unterschrift; ohne Recht verboten", async () => {
    const { club, ctx, fritz, clara } = await setup();
    const event = await createEvent(club.id);
    await prisma.eventParticipant.createMany({
      data: [
        { clubId: club.id, eventId: event.id, memberId: fritz.id, status: "ACCEPTED" },
        { clubId: club.id, eventId: event.id, memberId: clara.id, status: "DECLINED" },
      ],
    });
    const list = await eventParticipantList(ctx.board, event.id, "Druckansicht");
    expect(list.rows.map((r) => r.name)).toEqual(["Liste, Fritz"]);
    const { csv } = await eventParticipantCsv(ctx.board, event.id, true);
    expect(csv).toContain("Nr.;Name;Notiz;Unterschrift");
    expect(csv).not.toContain("Clara");
    expect(await failure(eventParticipantList(ctx.plain, event.id, "CSV"))).toMatch(
      /Berechtigung|nicht gefunden/,
    );
    expect(
      await prisma.auditLog.count({
        where: { clubId: club.id, action: "event.participants_exported", entityId: event.id },
      }),
    ).toBe(2);
  });
});
