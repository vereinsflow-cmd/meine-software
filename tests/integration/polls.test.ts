import { describe, expect, it } from "vitest";
import { addBerlinDays, toDateInputValue } from "@/lib/dates";
import { pollFormSchema, type PollFormInput } from "@/modules/polls/schemas";
import {
  closePoll,
  countOpenPollsForMe,
  createPoll,
  deletePoll,
  getPoll,
  getPollFormOptions,
  listPolls,
  vote,
} from "@/modules/polls/service";
import { prisma } from "@/server/db/client";
import { purgeOldPolls } from "@/server/jobs/retention";
import { anonymizeMemberData } from "@/server/privacy/anonymize";
import { buildUserDataExport } from "@/server/privacy/export";
import { addUserToClub, contextFor, createClub, createDepartment } from "../helpers/factories";

/** Umfragen und Terminfindung (ADR-0032) gegen die echte Datenbank. */

const inDays = (days: number) => toDateInputValue(addBerlinDays(new Date(), days));
const failure = async (promise: Promise<unknown>) =>
  promise.then(
    () => "kein Fehler",
    (error: unknown) => (error as { code?: string }).code ?? String(error),
  );

const choice = (over: Partial<PollFormInput> = {}) =>
  pollFormSchema.parse({
    kind: "CHOICE",
    title: "Wohin geht der Vereinsausflug?",
    description: "",
    audience: "ALL_MEMBERS",
    departmentId: "",
    eventId: "",
    multipleChoice: false,
    anonymous: false,
    resultVisibility: "ALWAYS",
    closesDate: inDays(7),
    closesTime: "18:00",
    options: [
      { label: "Zoo", date: "", time: "" },
      { label: "Kletterpark", date: "", time: "" },
      { label: "", date: "", time: "" },
    ],
    ...over,
  });

async function setup(name = "Umfrageverein") {
  const club = await createClub(name);
  const department = await createDepartment(club.id, "Fußball");
  const admin = await addUserToClub(club, "CLUB_ADMIN", { firstName: "Ada", lastName: "Admin" });
  const lead = await addUserToClub(club, "DEPARTMENT_LEAD", {
    firstName: "Lea",
    lastName: "Leitung",
    ledDepartmentIds: [department.id],
  });
  const anna = await addUserToClub(club, "MEMBER", { firstName: "Anna", lastName: "Alt" });
  const bert = await addUserToClub(club, "MEMBER", { firstName: "Bert", lastName: "Berg" });
  return {
    club,
    department,
    anna,
    bert,
    ctx: {
      admin: await contextFor(admin.user.id, club.id),
      lead: await contextFor(lead.user.id, club.id),
      anna: await contextFor(anna.user.id, club.id),
      bert: await contextFor(bert.user.id, club.id),
    },
  };
}

const optionIds = async (ctx: Awaited<ReturnType<typeof setup>>["ctx"]["anna"], id: string) =>
  (await getPoll(ctx, id)).options.map((o) => o.id);

describe("Umfragen", () => {
  it("erstellen, benachrichtigen, abstimmen, ändern, Ergebnis namentlich; Protokoll ohne Stimmen", async () => {
    const { ctx, club } = await setup();
    const { id } = await createPoll(ctx.admin, choice());
    const notes = await prisma.notification.count({
      where: { clubId: club.id, type: "POLL_CREATED" },
    });
    expect(notes).toBe(3); // alle mit Konto außer dem Ersteller
    expect(await countOpenPollsForMe(ctx.anna)).toBe(1);

    const [zoo, park] = await optionIds(ctx.anna, id);
    await vote(ctx.anna, { pollId: id, answers: [{ optionId: zoo!, answer: "YES" }] });
    await vote(ctx.bert, { pollId: id, answers: [{ optionId: zoo!, answer: "YES" }] });
    // Doppelklick/zwei Tabs: gleichzeitige Stimmabgaben laufen nacheinander, keine scheitert.
    await Promise.all([
      vote(ctx.anna, { pollId: id, answers: [{ optionId: zoo!, answer: "YES" }] }),
      vote(ctx.anna, { pollId: id, answers: [{ optionId: zoo!, answer: "YES" }] }),
      vote(ctx.anna, { pollId: id, answers: [{ optionId: zoo!, answer: "YES" }] }),
    ]);
    // Antwort ändern
    await vote(ctx.anna, { pollId: id, answers: [{ optionId: park!, answer: "YES" }] });
    expect(await countOpenPollsForMe(ctx.anna)).toBe(0);

    const poll = await getPoll(ctx.bert, id);
    expect(poll.options.map((o) => o.counts?.YES)).toEqual([1, 1]);
    expect(poll.options[1]?.names?.YES).toEqual(["Anna Alt"]);
    expect(poll.voterCount).toBe(2);
    expect(poll.options[0]?.myAnswer).toBe("YES");

    // nur eine Antwort erlaubt
    expect(
      await failure(
        vote(ctx.anna, {
          pollId: id,
          answers: [
            { optionId: zoo!, answer: "YES" },
            { optionId: park!, answer: "YES" },
          ],
        }),
      ),
    ).toBe("VALIDATION");

    const actions = await prisma.auditLog.findMany({
      where: { clubId: club.id, action: { startsWith: "poll." } },
      select: { action: true },
    });
    expect(actions.map((a) => a.action)).toEqual(["poll.created"]);
  });

  it("anonym: nur Zahlen – auch für den Ersteller keine Namen; Doppelabgabe unmöglich", async () => {
    const { ctx } = await setup();
    const { id } = await createPoll(ctx.admin, choice({ anonymous: true, multipleChoice: true }));
    const [zoo, park] = await optionIds(ctx.anna, id);
    await vote(ctx.anna, {
      pollId: id,
      answers: [
        { optionId: zoo!, answer: "YES" },
        { optionId: park!, answer: "YES" },
      ],
    });
    await vote(ctx.anna, { pollId: id, answers: [{ optionId: zoo!, answer: "YES" }] });
    const forAdmin = await getPoll(ctx.admin, id);
    expect(forAdmin.options.map((o) => o.counts?.YES)).toEqual([1, 0]);
    expect(forAdmin.options.every((o) => o.names === null)).toBe(true);
    expect(JSON.stringify(forAdmin)).not.toContain("Anna");
    expect(await prisma.pollVote.count({ where: { pollId: id } })).toBe(1);
  });

  it("Ergebnis-Sichtbarkeit: nach eigener Abstimmung, nach Ende, nur Ersteller", async () => {
    const { ctx } = await setup();
    const afterVote = await createPoll(ctx.admin, choice({ resultVisibility: "AFTER_VOTE" }));
    expect((await getPoll(ctx.anna, afterVote.id)).showResults).toBe(false);
    const [zoo] = await optionIds(ctx.anna, afterVote.id);
    await vote(ctx.anna, { pollId: afterVote.id, answers: [{ optionId: zoo!, answer: "YES" }] });
    expect((await getPoll(ctx.anna, afterVote.id)).showResults).toBe(true);
    expect((await getPoll(ctx.bert, afterVote.id)).showResults).toBe(false);

    const afterClose = await createPoll(ctx.admin, choice({ resultVisibility: "AFTER_CLOSE" }));
    expect((await getPoll(ctx.anna, afterClose.id)).options[0]?.counts).toBeNull();
    expect((await getPoll(ctx.admin, afterClose.id)).showResults).toBe(true);
    await closePoll(ctx.admin, afterClose.id);
    expect((await getPoll(ctx.anna, afterClose.id)).showResults).toBe(true);
    // beendet: keine Stimmen mehr
    const [first] = await optionIds(ctx.anna, afterClose.id);
    expect(
      await failure(
        vote(ctx.anna, { pollId: afterClose.id, answers: [{ optionId: first!, answer: "YES" }] }),
      ),
    ).toBe("CONFLICT");

    const creatorOnly = await createPoll(ctx.admin, choice({ resultVisibility: "CREATOR_ONLY" }));
    await closePoll(ctx.admin, creatorOnly.id);
    expect((await getPoll(ctx.anna, creatorOnly.id)).showResults).toBe(false);
    expect((await listPolls(ctx.anna)).find((p) => p.id === creatorOnly.id)?.voterCount).toBeNull();
  });

  it("Terminfindung: ja / vielleicht / nein je Termin, sortiert nach Zeit", async () => {
    const { ctx } = await setup();
    const { id } = await createPoll(
      ctx.admin,
      choice({
        kind: "SCHEDULING",
        title: "Termin für das Sommerfest",
        options: [
          { label: "", date: inDays(30), time: "15:00" },
          { label: "", date: inDays(20), time: "14:00" },
        ],
      }),
    );
    const poll = await getPoll(ctx.anna, id);
    expect(poll.options[0]!.startsAt! < poll.options[1]!.startsAt!).toBe(true);
    const [a, b] = poll.options.map((o) => o.id);
    await vote(ctx.anna, {
      pollId: id,
      answers: [
        { optionId: a!, answer: "YES" },
        { optionId: b!, answer: "MAYBE" },
      ],
    });
    await vote(ctx.bert, { pollId: id, answers: [{ optionId: b!, answer: "NO" }] });
    const result = await getPoll(ctx.admin, id);
    expect(result.options.map((o) => o.counts)).toEqual([
      { YES: 1, MAYBE: 0, NO: 0 },
      { YES: 0, MAYBE: 1, NO: 1 },
    ]);
  });

  it("Rechte: Mitglieder erstellen nicht, Abteilungsleitung nur für die eigene Abteilung; Zielgruppe stimmt ab", async () => {
    const { ctx, department, club, anna } = await setup();
    expect(await getPollFormOptions(ctx.anna)).toBeNull();
    expect(await failure(createPoll(ctx.anna, choice()))).toBe("FORBIDDEN");
    expect(await failure(createPoll(ctx.lead, choice()))).toBe("VALIDATION");
    const other = await createDepartment(club.id, "Tennis");
    expect(
      await failure(
        createPoll(ctx.lead, choice({ audience: "DEPARTMENT", departmentId: other.id })),
      ),
    ).toBe("VALIDATION");
    const options = await getPollFormOptions(ctx.lead);
    expect(options?.departments.map((d) => d.label)).toEqual(["Fußball"]);

    const { id } = await createPoll(
      ctx.lead,
      choice({ audience: "DEPARTMENT", departmentId: department.id }),
    );
    // Bert gehört nicht zur Abteilung: sieht die Umfrage nicht.
    expect(await failure(getPoll(ctx.bert, id))).toBe("NOT_FOUND");
    expect(await failure(closePoll(ctx.anna, id))).toBe("NOT_FOUND");
    await prisma.memberDepartment.create({
      data: { clubId: club.id, memberId: anna.member.id, departmentId: department.id },
    });
    const poll = await getPoll(ctx.anna, id);
    expect(poll.canVote).toBe(true);
    expect(poll.canManage).toBe(false);
    expect(await failure(deletePoll(ctx.anna, id))).toBe("FORBIDDEN");
    // Admin verwaltet alles
    expect((await getPoll(ctx.admin, id)).canManage).toBe(true);
    expect((await getPoll(ctx.admin, id)).canVote).toBe(false);
    await deletePoll(ctx.lead, id);
    expect(await prisma.poll.count({ where: { id } })).toBe(0);
  });

  it("Zwei Vereine: fremde Umfragen gibt es nicht", async () => {
    const a = await setup("Verein A");
    const b = await setup("Verein B");
    const { id } = await createPoll(a.ctx.admin, choice());
    const [zoo] = await optionIds(a.ctx.anna, id);
    expect(await failure(getPoll(b.ctx.admin, id))).toBe("NOT_FOUND");
    expect(
      await failure(vote(b.ctx.anna, { pollId: id, answers: [{ optionId: zoo!, answer: "YES" }] })),
    ).toBe("NOT_FOUND");
    expect(await failure(closePoll(b.ctx.admin, id))).toBe("NOT_FOUND");
    expect(await failure(deletePoll(b.ctx.admin, id))).toBe("NOT_FOUND");
    expect(await listPolls(b.ctx.admin)).toEqual([]);
    // Fremde Option in eigener Umfrage
    const own = await createPoll(b.ctx.admin, choice());
    expect(
      await failure(
        vote(b.ctx.anna, { pollId: own.id, answers: [{ optionId: zoo!, answer: "YES" }] }),
      ),
    ).toBe("VALIDATION");
    // Fremde Abteilung als Zielgruppe
    expect(
      await failure(
        createPoll(b.ctx.admin, choice({ audience: "DEPARTMENT", departmentId: a.department.id })),
      ),
    ).toBe("VALIDATION");
  });

  it("Datenschutz: Auskunft, Anonymisierung, Kontolöschung, Aufbewahrung", async () => {
    const { ctx, club, anna } = await setup();
    const { id } = await createPoll(ctx.admin, choice({ anonymous: true }));
    const [zoo] = await optionIds(ctx.anna, id);
    await vote(ctx.anna, { pollId: id, answers: [{ optionId: zoo!, answer: "YES" }] });

    const text = JSON.stringify(await buildUserDataExport(anna.user.id));
    expect(text).toContain("umfrageStimmen");
    expect(text).toContain("Wohin geht der Vereinsausflug?");

    await prisma.$transaction((tx) => anonymizeMemberData(tx, club.id, anna.member.id));
    expect(await prisma.pollVote.count({ where: { pollId: id } })).toBe(0);

    // Aufbewahrung: 12 Monate nach dem Ende gelöscht (samt Stimmen)
    await vote(ctx.bert, { pollId: id, answers: [{ optionId: zoo!, answer: "YES" }] });
    await closePoll(ctx.admin, id);
    const later = new Date();
    later.setUTCMonth(later.getUTCMonth() + 13);
    expect(await purgeOldPolls(new Date())).toBe(0);
    expect(await purgeOldPolls(later)).toBeGreaterThanOrEqual(1);
    expect(await prisma.poll.count({ where: { id } })).toBe(0);
    expect(await prisma.pollVote.count({ where: { pollId: id } })).toBe(0);
    expect(
      await prisma.auditLog.count({ where: { clubId: club.id, action: "poll.retention_purged" } }),
    ).toBe(1);
  });
});
