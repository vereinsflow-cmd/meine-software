import type { Prisma } from "@/generated/prisma/client";
import { parseBerlinDateTime } from "@/lib/dates";
import { ACTIVE_STATUSES, audienceWhere } from "@/modules/messages/service";
import { notifyUsers } from "@/modules/notifications/service";
import { recordAudit } from "@/server/audit/audit";
import { lockUntilCommit } from "@/server/db/tenant";
import { conflict, forbidden, notFound, validationFailed } from "@/server/errors";
import { scopeOf } from "@/server/permissions/policy";
import { auditActor, type TenantContext } from "@/server/tenancy/context-core";
import type {
  PollAnswer,
  PollAudience,
  PollInput,
  PollKind,
  PollResultVisibility,
  VoteInput,
} from "./schemas";

/**
 * Umfragen und Terminfindung (ADR-0032). Unverbindlich – nicht für Beschlüsse und Wahlen.
 *
 * Rechte:
 * - Erstellen: `polls:create` (Verein = alle Zielgruppen; Abteilung = nur geleitete Abteilungen und deren Veranstaltungen).
 * - Abstimmen: jedes Mitglied der Zielgruppe mit aktivem Konto (die Zielgruppe wird beim Abstimmen neu ermittelt).
 * - Sehen: wer abstimmen darf, wer die Umfrage erstellt hat und wer sie verwalten darf.
 * - Verwalten (Ergebnis immer sehen, vorzeitig schließen, löschen): Ersteller, `polls:create` mit Reichweite Verein, bei
 *   Reichweite Abteilung die Leitung der Abteilung bzw. der Abteilung der Veranstaltung.
 *
 * Anonym: Andere sehen nur Zahlen. Gespeichert wird trotzdem, wer abgestimmt hat (nur gegen Doppelabgabe) – Namen werden nie
 * ausgegeben, auch nicht an den Ersteller, im Export der Umfrage oder im Protokoll. Abstimmungen werden nie protokolliert.
 */

export interface PollListItem {
  id: string;
  kind: PollKind;
  title: string;
  audienceLabel: string;
  anonymous: boolean;
  closesAt: Date;
  closedAt: Date | null;
  open: boolean;
  votedByMe: boolean;
  canVote: boolean;
  /** Wie viele Personen abgestimmt haben – nur, wenn man das Ergebnis sehen darf. */
  voterCount: number | null;
}

export interface PollOptionResult {
  id: string;
  label: string | null;
  startsAt: Date | null;
  /** Eigene Antwort zu dieser Option. */
  myAnswer: PollAnswer | null;
  /** Zählung – nur, wenn man das Ergebnis sehen darf. */
  counts: Record<PollAnswer, number> | null;
  /** Namen je Antwort – nur namentlich und mit sichtbarem Ergebnis. */
  names: Record<PollAnswer, string[]> | null;
}

export interface PollDetail {
  id: string;
  kind: PollKind;
  title: string;
  description: string | null;
  audience: PollAudience;
  audienceLabel: string;
  multipleChoice: boolean;
  anonymous: boolean;
  resultVisibility: PollResultVisibility;
  closesAt: Date;
  closedAt: Date | null;
  createdAt: Date;
  author: string | null;
  open: boolean;
  votedByMe: boolean;
  canVote: boolean;
  canManage: boolean;
  showResults: boolean;
  voterCount: number | null;
  options: PollOptionResult[];
}

type Db = TenantContext["db"];

export const canCreatePolls = (ctx: TenantContext) => scopeOf(ctx, "polls:create") !== null;

const isOpen = (poll: { closesAt: Date; closedAt: Date | null }, now = new Date()) =>
  poll.closedAt === null && poll.closesAt > now;

/** Das eigene Mitglied im Verein (aktiv, mit aktivem Konto) samt Abteilungen und zugesagten Veranstaltungen. */
async function myMembership(ctx: TenantContext) {
  return ctx.db.member.findFirst({
    where: {
      userId: ctx.userId,
      archivedAt: null,
      deletedAt: null,
      status: { in: [...ACTIVE_STATUSES] },
      membership: { is: { status: "ACTIVE" } },
    },
    select: {
      id: true,
      departments: { select: { departmentId: true } },
      participations: { where: { status: "ACCEPTED" }, select: { eventId: true } },
    },
  });
}

type Me = Awaited<ReturnType<typeof myMembership>>;

/** Umfragen, deren Zielgruppe ich angehöre. */
function audienceFilter(me: Me): Prisma.PollWhereInput[] {
  if (!me) return [];
  return [
    { audience: "ALL_MEMBERS" },
    { audience: "DEPARTMENT", departmentId: { in: me.departments.map((d) => d.departmentId) } },
    { audience: "EVENT_PARTICIPANTS", eventId: { in: me.participations.map((p) => p.eventId) } },
  ];
}

/** Umfragen, die ich verwalten darf. */
function manageFilter(ctx: TenantContext): Prisma.PollWhereInput[] {
  const scope = scopeOf(ctx, "polls:create");
  const own: Prisma.PollWhereInput = { authorUserId: ctx.userId };
  if (scope === "DEPARTMENT" && ctx.ledDepartmentIds.length > 0)
    return [
      own,
      { departmentId: { in: [...ctx.ledDepartmentIds] } },
      { event: { departmentId: { in: [...ctx.ledDepartmentIds] } } },
    ];
  return [own];
}

function visibleWhere(ctx: TenantContext, me: Me): Prisma.PollWhereInput {
  // Reichweite Verein: alle Umfragen des Vereins (ein leeres `{}` im OR wertet Prisma nicht als „immer wahr“).
  if (scopeOf(ctx, "polls:create") === "CLUB") return {};
  return { OR: [...audienceFilter(me), ...manageFilter(ctx)] };
}

const pollInclude = {
  department: { select: { name: true } },
  event: { select: { title: true, departmentId: true } },
} satisfies Prisma.PollInclude;
type PollRow = Prisma.PollGetPayload<{ include: typeof pollInclude }>;

function inAudience(me: Me, poll: PollRow): boolean {
  if (!me) return false;
  if (poll.audience === "ALL_MEMBERS") return true;
  if (poll.audience === "DEPARTMENT")
    return me.departments.some((d) => d.departmentId === poll.departmentId);
  if (poll.audience === "EVENT_PARTICIPANTS")
    return me.participations.some((p) => p.eventId === poll.eventId);
  return false;
}

function canManagePoll(ctx: TenantContext, poll: PollRow): boolean {
  if (poll.authorUserId === ctx.userId) return true;
  const scope = scopeOf(ctx, "polls:create");
  if (scope === "CLUB") return true;
  if (scope !== "DEPARTMENT") return false;
  const led = (id: string | null | undefined) => !!id && ctx.ledDepartmentIds.includes(id);
  return led(poll.departmentId) || led(poll.event?.departmentId);
}

function resultsVisible(
  poll: PollRow,
  manage: boolean,
  votedByMe: boolean,
  open: boolean,
): boolean {
  if (manage) return true;
  switch (poll.resultVisibility) {
    case "ALWAYS":
      return true;
    case "AFTER_VOTE":
      return votedByMe || !open;
    case "AFTER_CLOSE":
      return !open;
    case "CREATOR_ONLY":
      return false;
  }
}

function audienceLabel(poll: PollRow): string {
  if (poll.audience === "DEPARTMENT") return `Abteilung ${poll.department?.name ?? ""}`.trim();
  if (poll.audience === "EVENT_PARTICIPANTS")
    return `Teilnehmer von „${poll.event?.title ?? "Veranstaltung"}“`;
  return "Alle Mitglieder";
}

// ---------------------------------------------------------------------------------------------
// Lesen
// ---------------------------------------------------------------------------------------------

export async function listPolls(ctx: TenantContext, now = new Date()): Promise<PollListItem[]> {
  const me = await myMembership(ctx);
  const rows = await ctx.db.poll.findMany({
    where: visibleWhere(ctx, me),
    include: pollInclude,
    orderBy: [{ closesAt: "desc" }],
    take: 200,
  });
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const [mine, voters] = await Promise.all([
    ctx.db.pollVote.findMany({
      where: { pollId: { in: ids }, userId: ctx.userId },
      select: { pollId: true },
      distinct: ["pollId"],
    }),
    ctx.db.pollVote.findMany({
      where: { pollId: { in: ids } },
      select: { pollId: true, userId: true },
      distinct: ["pollId", "userId"],
    }),
  ]);
  const voted = new Set(mine.map((v) => v.pollId));
  const voterCount = new Map<string, number>();
  for (const v of voters) voterCount.set(v.pollId, (voterCount.get(v.pollId) ?? 0) + 1);

  const items = rows.map((row): PollListItem => {
    const open = isOpen(row, now);
    const votedByMe = voted.has(row.id);
    const manage = canManagePoll(ctx, row);
    return {
      id: row.id,
      kind: row.kind,
      title: row.title,
      audienceLabel: audienceLabel(row),
      anonymous: row.anonymous,
      closesAt: row.closesAt,
      closedAt: row.closedAt,
      open,
      votedByMe,
      canVote: open && inAudience(me, row),
      voterCount: resultsVisible(row, manage, votedByMe, open)
        ? (voterCount.get(row.id) ?? 0)
        : null,
    };
  });
  // Offene zuerst (früheste Frist oben), danach beendete (zuletzt beendete oben).
  return [
    ...items.filter((i) => i.open).sort((a, b) => a.closesAt.getTime() - b.closesAt.getTime()),
    ...items.filter((i) => !i.open),
  ];
}

/** Offene Umfragen, bei denen ich abstimmen darf und es noch nicht getan habe (Hinweis im Dashboard). */
export async function countOpenPollsForMe(ctx: TenantContext, now = new Date()): Promise<number> {
  const me = await myMembership(ctx);
  if (!me) return 0;
  return ctx.db.poll.count({
    where: {
      OR: audienceFilter(me),
      closedAt: null,
      closesAt: { gt: now },
      votes: { none: { userId: ctx.userId } },
    },
  });
}

async function namesOf(db: Db, userIds: string[]): Promise<Map<string, string>> {
  if (userIds.length === 0) return new Map();
  const people = await db.clubMembership.findMany({
    where: { userId: { in: [...new Set(userIds)] } },
    select: { userId: true, user: { select: { firstName: true, lastName: true } } },
  });
  return new Map(people.map((p) => [p.userId, `${p.user.firstName} ${p.user.lastName}`]));
}

async function loadVisiblePoll(ctx: TenantContext, id: string) {
  const me = await myMembership(ctx);
  const poll = await ctx.db.poll.findFirst({
    where: { AND: [{ id }, visibleWhere(ctx, me)] },
    include: pollInclude,
  });
  if (!poll) throw notFound("Die Umfrage");
  return { poll, me };
}

export async function getPoll(
  ctx: TenantContext,
  id: string,
  now = new Date(),
): Promise<PollDetail> {
  const { poll, me } = await loadVisiblePoll(ctx, id);
  const [options, votes] = await Promise.all([
    ctx.db.pollOption.findMany({ where: { pollId: poll.id }, orderBy: { position: "asc" } }),
    ctx.db.pollVote.findMany({
      where: { pollId: poll.id },
      select: { optionId: true, userId: true, answer: true },
    }),
  ]);
  const open = isOpen(poll, now);
  const votedByMe = votes.some((v) => v.userId === ctx.userId);
  const manage = canManagePoll(ctx, poll);
  const showResults = resultsVisible(poll, manage, votedByMe, open);
  // Namen nur namentlich – bei anonymen Umfragen auch nicht für den Ersteller.
  const names =
    showResults && !poll.anonymous
      ? await namesOf(
          ctx.db,
          votes.map((v) => v.userId),
        )
      : null;
  const [author] = poll.authorUserId
    ? [(await namesOf(ctx.db, [poll.authorUserId])).get(poll.authorUserId) ?? null]
    : [null];

  return {
    id: poll.id,
    kind: poll.kind,
    title: poll.title,
    description: poll.description,
    audience: poll.audience as PollAudience,
    audienceLabel: audienceLabel(poll),
    multipleChoice: poll.multipleChoice,
    anonymous: poll.anonymous,
    resultVisibility: poll.resultVisibility,
    closesAt: poll.closesAt,
    closedAt: poll.closedAt,
    createdAt: poll.createdAt,
    author,
    open,
    votedByMe,
    canVote: open && inAudience(me, poll),
    canManage: manage,
    showResults,
    voterCount: showResults ? new Set(votes.map((v) => v.userId)).size : null,
    options: options.map((option) => {
      const own = votes.find((v) => v.optionId === option.id && v.userId === ctx.userId);
      const forOption = votes.filter((v) => v.optionId === option.id);
      const count = (answer: PollAnswer) => forOption.filter((v) => v.answer === answer).length;
      const named = (answer: PollAnswer) =>
        forOption
          .filter((v) => v.answer === answer)
          .map((v) => names?.get(v.userId) ?? "Früheres Mitglied")
          .sort((a, b) => a.localeCompare(b, "de"));
      return {
        id: option.id,
        label: option.label,
        startsAt: option.startsAt,
        myAnswer: own?.answer ?? null,
        counts: showResults ? { YES: count("YES"), MAYBE: count("MAYBE"), NO: count("NO") } : null,
        names: names ? { YES: named("YES"), MAYBE: named("MAYBE"), NO: named("NO") } : null,
      };
    }),
  };
}

// ---------------------------------------------------------------------------------------------
// Formular-Auswahl
// ---------------------------------------------------------------------------------------------

export interface PollFormOptions {
  scope: "CLUB" | "DEPARTMENT";
  departments: { value: string; label: string }[];
  events: { value: string; label: string }[];
}

/** Abteilungen und Veranstaltungen, an die man eine Umfrage richten darf; `null` ohne Recht. */
export async function getPollFormOptions(
  ctx: TenantContext,
  now = new Date(),
): Promise<PollFormOptions | null> {
  const scope = scopeOf(ctx, "polls:create");
  if (scope !== "CLUB" && scope !== "DEPARTMENT") return null;
  const led = scope === "DEPARTMENT" ? { in: [...ctx.ledDepartmentIds] } : undefined;
  const since = new Date(now.getTime() - 30 * 86_400_000);
  const [departments, events] = await Promise.all([
    ctx.db.department.findMany({
      where: { isActive: true, ...(led ? { id: led } : {}) },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    ctx.db.event.findMany({
      where: {
        deletedAt: null,
        startsAt: { gte: since },
        ...(led ? { departmentId: led } : {}),
      },
      select: { id: true, title: true, startsAt: true },
      orderBy: { startsAt: "asc" },
      take: 200,
    }),
  ]);
  const day = new Intl.DateTimeFormat("de-DE", {
    timeZone: "Europe/Berlin",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
  return {
    scope,
    departments: departments.map((d) => ({ value: d.id, label: d.name })),
    events: events.map((e) => ({ value: e.id, label: `${e.title} (${day.format(e.startsAt)})` })),
  };
}

// ---------------------------------------------------------------------------------------------
// Schreiben
// ---------------------------------------------------------------------------------------------

/** Prüft die Zielgruppe gegen die Reichweite des Rechts; fremde/unbekannte Einträge = nicht verfügbar. */
async function checkTarget(ctx: TenantContext, input: PollInput) {
  const scope = scopeOf(ctx, "polls:create");
  if (scope !== "CLUB" && scope !== "DEPARTMENT") throw forbidden();
  const led = (id: string | null | undefined) => !!id && ctx.ledDepartmentIds.includes(id);
  if (input.audience === "ALL_MEMBERS") {
    if (scope !== "CLUB")
      throw validationFailed({
        audience: [
          "Du kannst Umfragen nur an deine Abteilungen und deren Veranstaltungen richten.",
        ],
      });
    return { departmentId: null, eventId: null };
  }
  if (input.audience === "DEPARTMENT") {
    const department = await ctx.db.department.findFirst({
      where: { id: input.departmentId, isActive: true },
      select: { id: true },
    });
    if (!department || (scope === "DEPARTMENT" && !led(department.id)))
      throw validationFailed({ departmentId: ["Diese Abteilung ist nicht verfügbar."] });
    return { departmentId: department.id, eventId: null };
  }
  const event = await ctx.db.event.findFirst({
    where: { id: input.eventId, deletedAt: null },
    select: { id: true, departmentId: true },
  });
  if (!event || (scope === "DEPARTMENT" && !led(event.departmentId)))
    throw validationFailed({ eventId: ["Diese Veranstaltung ist nicht verfügbar."] });
  return { departmentId: null, eventId: event.id };
}

export async function createPoll(
  ctx: TenantContext,
  input: PollInput,
  now = new Date(),
): Promise<{ id: string }> {
  const target = await checkTarget(ctx, input);
  const closesAt = parseBerlinDateTime(input.closesDate, input.closesTime);
  if (!closesAt) throw validationFailed({ closesDate: ["Bitte gib ein gültiges Datum ein."] });
  if (closesAt <= now)
    throw validationFailed({ closesDate: ["Das Ende muss in der Zukunft liegen."] });

  const options =
    input.kind === "CHOICE"
      ? input.options.filter((o) => o.label).map((o) => ({ label: o.label, startsAt: null }))
      : input.options
          .filter((o) => o.date)
          .map((o) => {
            const startsAt = parseBerlinDateTime(o.date, o.time);
            if (!startsAt) throw validationFailed({ options: ["Bitte prüfe die Termine."] });
            return { label: null, startsAt };
          })
          .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());

  return ctx.db.$transaction(async (tx) => {
    const poll = await tx.poll.create({
      data: {
        clubId: ctx.clubId,
        authorUserId: ctx.userId,
        kind: input.kind,
        title: input.title,
        description: input.description ?? null,
        audience: input.audience,
        departmentId: target.departmentId,
        eventId: target.eventId,
        multipleChoice: input.kind === "CHOICE" && input.multipleChoice,
        anonymous: input.anonymous,
        resultVisibility: input.resultVisibility,
        closesAt,
      },
    });
    await tx.pollOption.createMany({
      data: options.map((o, position) => ({
        clubId: ctx.clubId,
        pollId: poll.id,
        position,
        label: o.label,
        startsAt: o.startsAt,
      })),
    });
    // Benachrichtigen: alle aus der Zielgruppe mit aktivem Konto (außer dem Ersteller).
    const recipients = await tx.member.findMany({
      where: {
        AND: [
          audienceWhere(input.audience, {
            departmentId: target.departmentId ?? undefined,
            eventId: target.eventId ?? undefined,
          }),
          { userId: { not: null }, membership: { is: { status: "ACTIVE" } } },
        ],
      },
      select: { userId: true },
    });
    await notifyUsers(tx, ctx.clubId, {
      userIds: recipients
        .map((r) => r.userId)
        .filter((id): id is string => id !== null && id !== ctx.userId),
      type: "POLL_CREATED",
      title: `${input.kind === "SCHEDULING" ? "Neue Terminfindung" : "Neue Umfrage"}: ${input.title}`,
      body: "Du kannst jetzt abstimmen.",
      linkUrl: `/umfragen/${poll.id}`,
    });
    await recordAudit(tx, auditActor(ctx), {
      action: "poll.created",
      entityType: "Poll",
      entityId: poll.id,
      summary: `${input.kind === "SCHEDULING" ? "Terminfindung" : "Umfrage"} erstellt – ${input.title}`,
      changes: {
        anonym: input.anonymous,
        optionen: options.length,
        ende: closesAt.toISOString(),
      },
    });
    return { id: poll.id };
  });
}

/**
 * Abstimmen oder die eigene Antwort ändern (bis zum Ende). Leere Auswahl nimmt die eigene Stimme zurück.
 * Abstimmungen werden bewusst NICHT protokolliert (bei anonymen Umfragen stünde sonst im Protokoll, wer abgestimmt hat).
 */
export async function vote(ctx: TenantContext, input: VoteInput, now = new Date()): Promise<void> {
  const { poll, me } = await loadVisiblePoll(ctx, input.pollId);
  if (!inAudience(me, poll)) throw forbidden("Du gehörst nicht zur Zielgruppe dieser Umfrage.");
  if (!isOpen(poll, now)) throw conflict("Die Umfrage ist beendet. Abstimmen geht nicht mehr.");

  const options = await ctx.db.pollOption.findMany({
    where: { pollId: poll.id },
    select: { id: true },
  });
  const known = new Set(options.map((o) => o.id));
  const seen = new Set<string>();
  for (const answer of input.answers) {
    if (!known.has(answer.optionId) || seen.has(answer.optionId))
      throw validationFailed({ answers: ["Bitte prüfe deine Auswahl."] });
    seen.add(answer.optionId);
  }
  if (poll.kind === "CHOICE") {
    if (input.answers.some((a) => a.answer !== "YES"))
      throw validationFailed({ answers: ["Bitte prüfe deine Auswahl."] });
    if (!poll.multipleChoice && input.answers.length > 1)
      throw validationFailed({ answers: ["Bei dieser Umfrage ist nur eine Antwort möglich."] });
  }

  await ctx.db.$transaction(async (tx) => {
    // Doppelklick/zwei Tabs: Stimmabgaben derselben Person für diese Umfrage nacheinander ausführen.
    await lockUntilCommit(tx, ctx.clubId, `poll-vote:${poll.id}:${ctx.userId}`);
    await tx.pollVote.deleteMany({ where: { pollId: poll.id, userId: ctx.userId } });
    if (input.answers.length > 0)
      await tx.pollVote.createMany({
        data: input.answers.map((a) => ({
          clubId: ctx.clubId,
          pollId: poll.id,
          optionId: a.optionId,
          userId: ctx.userId,
          answer: a.answer,
        })),
      });
  });
}

async function loadManagedPoll(ctx: TenantContext, id: string) {
  const { poll } = await loadVisiblePoll(ctx, id);
  if (!canManagePoll(ctx, poll)) throw forbidden();
  return poll;
}

export async function closePoll(ctx: TenantContext, id: string, now = new Date()): Promise<void> {
  const poll = await loadManagedPoll(ctx, id);
  if (!isOpen(poll, now)) throw conflict("Die Umfrage ist schon beendet.");
  await ctx.db.$transaction(async (tx) => {
    await tx.poll.update({ where: { id: poll.id }, data: { closedAt: now } });
    await recordAudit(tx, auditActor(ctx), {
      action: "poll.closed",
      entityType: "Poll",
      entityId: poll.id,
      summary: `Umfrage vorzeitig beendet – ${poll.title}`,
    });
  });
}

/** Löscht die Umfrage samt Optionen und Stimmen endgültig. */
export async function deletePoll(ctx: TenantContext, id: string): Promise<void> {
  const poll = await loadManagedPoll(ctx, id);
  await ctx.db.$transaction(async (tx) => {
    await tx.poll.delete({ where: { id: poll.id } });
    await recordAudit(tx, auditActor(ctx), {
      action: "poll.deleted",
      entityType: "Poll",
      entityId: poll.id,
      summary: `Umfrage gelöscht – ${poll.title}`,
    });
  });
}
