import { describe, expect, it, vi } from "vitest";
import { setCircularEmail } from "@/modules/members/service";
import { getCircularLetters, getDeliveryOverview } from "@/modules/messages/offline";
import { messageFormSchema, type MessageFormInput } from "@/modules/messages/schemas";
import { deleteMessage, previewRecipients, saveDraft, sendDraft } from "@/modules/messages/service";
import { prisma } from "@/server/db/client";
import { sendPendingCircularEmails } from "@/server/jobs/mail-queue";
import type { MailMessage } from "@/server/mail";
import {
  getUnsubscribePreview,
  unsubscribeCircularEmail,
} from "@/server/messages/circular-unsubscribe";
import { anonymizeMemberData } from "@/server/privacy/anonymize";
import { buildUserDataExport } from "@/server/privacy/export";
import { hashToken } from "@/server/security/tokens";
import { addUserToClub, contextFor, createClub, createMember } from "../helpers/factories";

const input = (over: Partial<MessageFormInput> = {}) =>
  messageFormSchema.parse({
    subject: "Einladung zur Versammlung",
    body: "Liebe Mitglieder,\n\nwir laden herzlich ein.",
    audience: "ALL_MEMBERS",
    isAnnouncement: false,
    sendEmail: false,
    offlineEmail: true,
    offlineLetters: true,
    ...over,
  });

const address = { street: "Hauptstraße 1", postalCode: "12345", city: "Musterstadt" };

async function setup() {
  const club = await createClub("Rundschreibenverein");
  await prisma.club.update({
    where: { id: club.id },
    data: { contactEmail: "vorstand@verein.example", ...address },
  });
  const admin = await addUserToClub(club, "CLUB_ADMIN", { firstName: "Anna", lastName: "Admin" });
  const member = await addUserToClub(club, "MEMBER", { firstName: "Max", lastName: "Mitglied" });
  // Ohne Konto: nur E-Mail, E-Mail und Anschrift, nur Anschrift, gar nichts.
  const onlyMail = await createMember(club.id, {
    firstName: "Emil",
    lastName: "Mail",
    email: "emil@mail.example",
  });
  const both = await createMember(club.id, {
    firstName: "Berta",
    lastName: "Beides",
    email: "berta@mail.example",
  });
  await prisma.member.update({ where: { id: both.id }, data: address });
  const onlyPost = await createMember(club.id, { firstName: "Paul", lastName: "Post" });
  await prisma.member.update({ where: { id: onlyPost.id }, data: address });
  const nobody = await createMember(club.id, { firstName: "Nora", lastName: "Niemand" });
  return {
    club,
    people: { admin, member, onlyMail, both, onlyPost, nobody },
    ctx: {
      admin: await contextFor(admin.user.id, club.id),
      member: await contextFor(member.user.id, club.id),
    },
  };
}

type Ctx = Awaited<ReturnType<typeof setup>>["ctx"]["admin"];
const send = async (ctx: Ctx, over: Partial<MessageFormInput> = {}) => {
  const { id } = await saveDraft(ctx, input(over));
  return { id, ...(await sendDraft(ctx, id)) };
};
const channels = async (messageId: string) =>
  Object.fromEntries(
    (
      await prisma.messageRecipient.findMany({
        where: { messageId },
        select: { channel: true, emailStatus: true, member: { select: { lastName: true } } },
      })
    ).map((r) => [r.member.lastName, `${r.channel}/${r.emailStatus}`]),
  );

describe("Rundschreiben an Mitglieder ohne Konto", () => {
  it("Vorschau zählt Kontaktwege; Versand teilt E-Mail, Brief und nicht erreichbar ein", async () => {
    const { ctx } = await setup();
    const preview = await previewRecipients(
      ctx.admin,
      { audience: "ALL_MEMBERS" },
      { offline: true },
    );
    expect(preview).toMatchObject({
      reachable: 1,
      unreachable: 4,
      offline: { emailOnly: 1, emailAndAddress: 1, addressOnly: 1, neither: 1 },
    });

    const result = await send(ctx.admin);
    expect(result).toMatchObject({ recipients: 1, email: 2, letters: 1, unreachable: 1 });
    expect(await channels(result.id)).toEqual({
      Mitglied: "APP/NONE",
      Mail: "EMAIL/PENDING",
      Beides: "EMAIL/PENDING",
      Post: "LETTER/NONE",
      Niemand: "UNREACHABLE/NONE",
    });
    const audit = await prisma.auditLog.findFirstOrThrow({
      where: { entityId: result.id, action: "message.sent" },
    });
    expect(audit.summary).toContain("2 per E-Mail, 1 per Brief");
  });

  it("E-Mail abgeschaltet: wer eine Anschrift hat, bekommt einen Brief; Briefe aus: ausgelassen", async () => {
    const { ctx } = await setup();
    const noMail = await send(ctx.admin, { offlineEmail: false });
    expect(await channels(noMail.id)).toMatchObject({
      Mail: "SKIPPED/NONE",
      Beides: "LETTER/NONE",
      Post: "LETTER/NONE",
    });
    const noLetters = await send(ctx.admin, { offlineLetters: false, subject: "Nur Mail" });
    expect(await channels(noLetters.id)).toMatchObject({
      Beides: "EMAIL/PENDING",
      Post: "SKIPPED/NONE",
      Niemand: "UNREACHABLE/NONE",
    });
    // Beide aus: wie bisher – keine Zeilen für Mitglieder ohne Konto.
    const none = await send(ctx.admin, {
      offlineEmail: false,
      offlineLetters: false,
      subject: "Nur App",
    });
    expect(Object.keys(await channels(none.id))).toEqual(["Mitglied"]);
  });

  it("nur Verein/Leitung: einfache Mitglieder dürfen Mitglieder ohne Konto nicht anschreiben", async () => {
    const { ctx } = await setup();
    await expect(saveDraft(ctx.member, input())).rejects.toMatchObject({ code: "VALIDATION" });
    // Ohne die Schalter (wie aus dem Chat) geht es wie bisher.
    const plain = await send(ctx.member, { offlineEmail: false, offlineLetters: false });
    expect(plain.email + plain.letters).toBe(0);
  });

  it("Mail-Job: Absendername, Antwortadresse, Abmeldelink (nur Hash gespeichert), kein Zählpixel", async () => {
    const { ctx, people } = await setup();
    const result = await send(ctx.admin, { subject: "Mail-Job-Test" });
    const mails = vi.fn<(message: MailMessage) => Promise<void>>().mockResolvedValue(undefined);
    const outcome = await sendPendingCircularEmails({ send: mails });
    expect(outcome.sent).toBeGreaterThanOrEqual(2);
    const mine = mails.mock.calls.map(([m]) => m).filter((m) => m.subject === "Mail-Job-Test");
    expect(mine.map((m) => m.to).sort()).toEqual(["berta@mail.example", "emil@mail.example"]);
    const mail = mine[0]!;
    expect(mail.fromName).toBe("Rundschreibenverein über VereinsFlow");
    expect(mail.replyTo).toBe("vorstand@verein.example");
    expect(mail.text).toContain("wir laden herzlich ein.");
    expect(mail.html).not.toMatch(/<img/i);
    const token = /\/rundschreiben\/abmelden\/([A-Za-z0-9_-]+)/.exec(mail.text)?.[1];
    expect(token).toBeTruthy();
    expect(mail.listUnsubscribe).toContain(token);
    const row = await prisma.messageRecipient.findFirstOrThrow({
      where: { messageId: result.id, unsubscribeTokenHash: hashToken(token!) },
    });
    expect(row.emailStatus).toBe("SENT");
    expect(JSON.stringify(row)).not.toContain(token);

    // Abmelden über den Link: Einstellung am Mitglied, protokolliert, wiederholbar.
    const who = row.memberId;
    expect(await getUnsubscribePreview(token!)).toEqual({
      clubName: "Rundschreibenverein",
      optedOut: false,
    });
    expect(await unsubscribeCircularEmail(token!)).toBe(true);
    expect(await unsubscribeCircularEmail(token!)).toBe(true);
    const member = await prisma.member.findUniqueOrThrow({ where: { id: who } });
    expect(member.circularEmailOptOutAt).not.toBeNull();
    expect(
      await prisma.auditLog.count({
        where: { entityId: who, action: "member.circular_email_opt_out" },
      }),
    ).toBe(1);
    expect(await unsubscribeCircularEmail("x".repeat(43))).toBe(false);

    // Nächstes Rundschreiben: Abgemeldete mit Anschrift per Brief, ohne Anschrift nicht erreichbar.
    const next = await send(ctx.admin, { subject: "Zweites Rundschreiben" });
    const byName = await channels(next.id);
    const name = who === people.both.id ? "Beides" : "Mail";
    expect(byName[name]).toBe(name === "Beides" ? "LETTER/NONE" : "UNREACHABLE/NONE");
  });

  it("Mail-Job prüft vor dem Versand erneut: zurückgerufen oder inzwischen abbestellt → nicht gesendet", async () => {
    const { ctx, people } = await setup();
    const recalled = await send(ctx.admin, { subject: "Zurückgerufen" });
    await deleteMessage(ctx.admin, recalled.id);
    const later = await send(ctx.admin, { subject: "Später abbestellt" });
    await setCircularEmail(ctx.admin, people.onlyMail.id, false);
    const mails = vi.fn<(message: MailMessage) => Promise<void>>().mockResolvedValue(undefined);
    await sendPendingCircularEmails({ send: mails });
    const subjects = mails.mock.calls.map(([m]) => `${m.subject}|${m.to}`);
    expect(subjects.filter((s) => s.startsWith("Zurückgerufen"))).toEqual([]);
    expect(subjects.filter((s) => s.startsWith("Später"))).toEqual([
      "Später abbestellt|berta@mail.example",
    ]);
    expect(await channels(later.id)).toMatchObject({
      Mail: "EMAIL/NONE",
      Beides: "EMAIL/SENT",
    });
  });

  it("Mail-Job wiederholt Fehlschläge und gibt nach sechs Stunden auf", async () => {
    const { ctx } = await setup();
    const result = await send(ctx.admin, { subject: "Fehlschlag" });
    const failing = vi
      .fn<(message: MailMessage) => Promise<void>>()
      .mockRejectedValue(new Error("SMTP"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await sendPendingCircularEmails({ send: failing });
    expect(Object.values(await channels(result.id))).toContain("EMAIL/PENDING");
    await sendPendingCircularEmails({
      send: failing,
      now: new Date(Date.now() + 7 * 60 * 60 * 1000),
    });
    expect(await channels(result.id)).toMatchObject({
      Mail: "EMAIL/FAILED",
      Beides: "EMAIL/FAILED",
    });
  });

  it("Zustellübersicht und Serienbrief (protokolliert); Mitglieder ohne Verwaltungsrecht: nicht gefunden", async () => {
    const { ctx } = await setup();
    const result = await send(ctx.admin);
    const overview = await getDeliveryOverview(ctx.admin, result.id);
    expect(overview).toMatchObject({
      app: { total: 1, read: 0 },
      email: { pending: 2, sent: 0, failed: 0 },
      letters: 1,
      unreachable: [{ name: "Nora Niemand" }],
      canPrint: true,
    });
    const letters = await getCircularLetters(ctx.admin, result.id, "letters");
    expect(letters.recipients).toEqual([
      expect.objectContaining({ name: "Paul Post", street: "Hauptstraße 1" }),
    ]);
    expect(letters.club).toMatchObject({ name: "Rundschreibenverein", city: "Musterstadt" });
    expect(
      await prisma.auditLog.count({
        where: { entityId: result.id, action: "message.letters_printed" },
      }),
    ).toBe(1);
    await expect(getDeliveryOverview(ctx.member, result.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(getCircularLetters(ctx.member, result.id, "labels")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("Zwei Vereine: fremde Nachrichten und Mitglieder sind nicht gefunden", async () => {
    const a = await setup();
    const b = await setup();
    const result = await send(a.ctx.admin);
    await expect(getDeliveryOverview(b.ctx.admin, result.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(getCircularLetters(b.ctx.admin, result.id, "letters")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(setCircularEmail(b.ctx.admin, a.people.onlyMail.id, false)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    // Die Empfänger von A tauchen nicht in B auf.
    const other = await send(b.ctx.admin, { subject: "Nur B" });
    const ids = (await prisma.messageRecipient.findMany({ where: { messageId: other.id } })).map(
      (r) => r.memberId,
    );
    expect(ids).not.toContain(a.people.onlyMail.id);
  });

  it("Verwaltung ändert die Einstellung (Rechte, Protokoll); einfache Mitglieder nicht", async () => {
    const { ctx, people } = await setup();
    await setCircularEmail(ctx.admin, people.onlyMail.id, false);
    await setCircularEmail(ctx.admin, people.onlyMail.id, false); // keine Änderung, kein zweiter Eintrag
    expect(
      (await prisma.member.findUniqueOrThrow({ where: { id: people.onlyMail.id } }))
        .circularEmailOptOutAt,
    ).not.toBeNull();
    await setCircularEmail(ctx.admin, people.onlyMail.id, true);
    expect(
      await prisma.auditLog.count({
        where: { entityId: people.onlyMail.id, action: "member.circular_email_changed" },
      }),
    ).toBe(2);
    await expect(setCircularEmail(ctx.member, people.onlyMail.id, false)).rejects.toMatchObject({
      code: expect.stringMatching(/NOT_FOUND|FORBIDDEN/),
    });
  });

  it("Datenschutz: Auskunft nennt Abmeldung und Zustellweg; Anonymisierung entwertet den Abmeldelink", async () => {
    const { ctx, club, people } = await setup();
    const result = await send(ctx.admin, { subject: "Datenschutz-Test" });
    const mails = vi.fn<(message: MailMessage) => Promise<void>>().mockResolvedValue(undefined);
    await sendPendingCircularEmails({ send: mails });
    const mail = mails.mock.calls
      .map(([m]) => m)
      .find((m) => m.to === "emil@mail.example" && m.subject === "Datenschutz-Test")!;
    const token = /\/rundschreiben\/abmelden\/([A-Za-z0-9_-]+)/.exec(mail.text)![1]!;

    // Emil bekommt später ein Konto: Die Auskunft zeigt auch die frühere E-Mail.
    const user = await prisma.user.create({
      data: {
        email: `emil-${Date.now()}@mail.example`,
        firstName: "Emil",
        lastName: "Mail",
        passwordHash: "x",
      },
    });
    const role = await prisma.role.findFirstOrThrow({ where: { clubId: club.id, key: "MEMBER" } });
    await prisma.clubMembership.create({
      data: { clubId: club.id, userId: user.id, roleId: role.id, status: "ACTIVE" },
    });
    await prisma.member.update({
      where: { id: people.onlyMail.id },
      data: { userId: user.id, circularEmailOptOutAt: new Date() },
    });
    const data = await buildUserDataExport(user.id);
    const text = JSON.stringify(data);
    expect(text).toContain("rundschreibenPerEmailAbbestelltAm");
    expect(text).toContain("per E-Mail");
    expect(text).toContain("Datenschutz-Test");

    await prisma.$transaction((tx) =>
      anonymizeMemberData(tx, club.id, people.onlyMail.id, new Date()),
    );
    expect(await getUnsubscribePreview(token)).toBeNull();
    const member = await prisma.member.findUniqueOrThrow({ where: { id: people.onlyMail.id } });
    expect(member.circularEmailOptOutAt).toBeNull();
    expect(result.id).toBeTruthy();
  });
});
