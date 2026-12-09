import { describe, expect, it } from "vitest";
import { getChat } from "@/modules/messages/chats";
import {
  acceptChatRules,
  assertChatRulesAccepted,
  closeReport,
  countOpenReports,
  getChatRules,
  listReports,
  reportMessage,
  updateChatRulesAddition,
} from "@/modules/messages/reports";
import { messageFormSchema } from "@/modules/messages/schemas";
import { saveDraft, sendDraft } from "@/modules/messages/service";
import { prisma } from "@/server/db/client";
import { buildUserDataExport } from "@/server/privacy/export";
import { addUserToClub, contextFor, createClub } from "../helpers/factories";

/** Nachricht melden und Nutzungsregeln des Chats (ADR-0027) gegen die echte Datenbank. */

const failure = async (promise: Promise<unknown>) =>
  promise.then(
    () => "kein Fehler",
    (error: unknown) => (error as { code?: string }).code ?? String(error),
  );

async function setup(name = "Meldeverein") {
  const club = await createClub(name);
  const admin = await addUserToClub(club, "CLUB_ADMIN", { firstName: "Anna", lastName: "Admin" });
  const board = await addUserToClub(club, "BOARD", { firstName: "Bea", lastName: "Vorstand" });
  const helper = await addUserToClub(club, "HELPER", { firstName: "Hanna", lastName: "Helfer" });
  const member = await addUserToClub(club, "MEMBER", { firstName: "Max", lastName: "Mitglied" });
  const ctx = {
    admin: await contextFor(admin.user.id, club.id),
    board: await contextFor(board.user.id, club.id),
    helper: await contextFor(helper.user.id, club.id),
    member: await contextFor(member.user.id, club.id),
  };
  return { club, ctx, people: { admin, board, helper, member } };
}

type Ctx = Awaited<ReturnType<typeof setup>>["ctx"]["admin"];
const send = async (ctx: Ctx, body: string) => {
  const { id } = await saveDraft(
    ctx,
    messageFormSchema.parse({
      subject: body,
      body,
      audience: "ALL_MEMBERS",
      isAnnouncement: false,
      sendEmail: false,
    }),
  );
  await sendDraft(ctx, id);
  return id;
};

describe("Nachricht melden", () => {
  it("Mitglied meldet fremde Nachricht → Moderatoren benachrichtigt, meldende Person nirgends genannt", async () => {
    const { ctx, club, people } = await setup();
    const id = await send(ctx.helper, "Blöde Nachricht");
    const bubble = (await getChat(ctx.member, "alle"))!.messages.find((m) => m.id === id)!;
    expect(bubble.canReport).toBe(true);
    expect((await getChat(ctx.helper, "alle"))!.messages[0]!.canReport).toBe(false);

    await reportMessage(ctx.member, { messageId: id, reason: "OFFENSIVE", note: "Bitte prüfen" });
    expect(await failure(reportMessage(ctx.member, { messageId: id, reason: "SPAM" }))).toBe(
      "CONFLICT",
    );
    // Eigene Nachricht: nicht meldbar (als Empfängerin gibt es sie für Hanna gar nicht).
    expect(await failure(reportMessage(ctx.helper, { messageId: id, reason: "SPAM" }))).toBe(
      "NOT_FOUND",
    );

    const notes = await prisma.notification.findMany({
      where: { clubId: club.id, type: "MESSAGE_REPORTED" },
    });
    expect(notes.map((n) => n.userId).sort()).toEqual(
      [people.admin.user.id, people.board.user.id].sort(),
    );
    const reports = await listReports(ctx.board);
    expect(reports).toHaveLength(1);
    expect(JSON.stringify(reports)).not.toContain("Max");
    expect(reports[0]!.message.author).toBe("Hanna Helfer");
    const audit = await prisma.auditLog.findFirstOrThrow({
      where: { clubId: club.id, action: "message.reported" },
    });
    expect(audit.actorUserId).toBeNull();
    expect(await countOpenReports(ctx.admin)).toBe(1);
    // Datenschutz: eigene Meldungen im Export der meldenden Person.
    expect(JSON.stringify(await buildUserDataExport(people.member.user.id))).toContain(
      '"grund":"OFFENSIVE"',
    );
  });

  it("Ausblenden nutzt den Rückruf und schließt alle offenen Meldungen der Nachricht", async () => {
    const { ctx, club } = await setup();
    const id = await send(ctx.helper, "Spam");
    await reportMessage(ctx.member, { messageId: id, reason: "SPAM" });
    await reportMessage(ctx.board, { messageId: id, reason: "SPAM" });
    const [report] = await listReports(ctx.admin);
    await closeReport(ctx.admin, report!.id, { hide: true });
    expect((await prisma.message.findUniqueOrThrow({ where: { id } })).deletedAt).not.toBeNull();
    expect(await prisma.messageReport.count({ where: { clubId: club.id, status: "OPEN" } })).toBe(
      0,
    );
    expect((await listReports(ctx.admin, "CLOSED")).length).toBe(2);
  });

  it("Rechte: nur Moderatoren sehen Meldungen; eigene gemeldete Nachrichten sieht man nicht", async () => {
    const { ctx } = await setup();
    const id = await send(ctx.board, "Vom Vorstand");
    await reportMessage(ctx.member, { messageId: id, reason: "OTHER" });
    expect(await failure(listReports(ctx.member))).toBe("FORBIDDEN");
    expect(await failure(listReports(ctx.helper))).toBe("FORBIDDEN");
    expect(await listReports(ctx.board)).toEqual([]); // über die eigene Nachricht
    expect(await listReports(ctx.admin)).toHaveLength(1);
    const [report] = await listReports(ctx.admin);
    expect(await failure(closeReport(ctx.board, report!.id, { hide: false }))).toBe("NOT_FOUND");
  });

  it("Zwei Vereine: fremde Nachrichten und Meldungen sind „nicht gefunden“", async () => {
    const a = await setup("Verein A");
    const b = await setup("Verein B");
    const id = await send(a.ctx.helper, "Intern");
    expect(await failure(reportMessage(b.ctx.member, { messageId: id, reason: "SPAM" }))).toBe(
      "NOT_FOUND",
    );
    await reportMessage(a.ctx.member, { messageId: id, reason: "SPAM" });
    const [report] = await listReports(a.ctx.admin);
    expect(await listReports(b.ctx.admin)).toEqual([]);
    expect(await failure(closeReport(b.ctx.admin, report!.id, { hide: true }))).toBe("NOT_FOUND");
  });
});

describe("Nutzungsregeln des Chats", () => {
  it("einmal bestätigen; Zusatz des Vereins verlangt erneute Bestätigung; im Export", async () => {
    const { ctx, people } = await setup();
    expect(await failure(assertChatRulesAccepted(ctx.member))).toBe("BAD_REQUEST");
    const rules = await getChatRules(ctx.member);
    expect(rules.accepted).toBe(false);
    await acceptChatRules(ctx.member, rules.version);
    await assertChatRulesAccepted(ctx.member);

    expect(await failure(updateChatRulesAddition(ctx.member, "Kein Fußball am Sonntag"))).toBe(
      "FORBIDDEN",
    );
    await updateChatRulesAddition(ctx.admin, "Bitte nur Vereinsthemen.");
    const changed = await getChatRules(ctx.member);
    expect(changed.addition).toBe("Bitte nur Vereinsthemen.");
    expect(changed.accepted).toBe(false);
    expect(await failure(acceptChatRules(ctx.member, rules.version))).toBe("CONFLICT");
    await acceptChatRules(ctx.member, changed.version);
    const exported = JSON.stringify(await buildUserDataExport(people.member.user.id));
    expect(exported).toContain(changed.version);
  });
});
