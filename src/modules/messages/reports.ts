import { createHash } from "node:crypto";
import type { MessageReportReason, MessageReportStatus } from "@/generated/prisma/enums";
import {
  CHAT_RULES,
  CHAT_RULES_VERSION,
  readChatRulesAddition,
  REPORT_REASON_LABEL,
} from "@/lib/chat-rules";
import { chatKeyOf } from "@/modules/messages/chat-format";
import { notifyUsers } from "@/modules/notifications/service";
import { diffChanges, recordAudit } from "@/server/audit/audit";
import { badRequest, conflict, forbidden, notFound } from "@/server/errors";
import { assertCan, can, scopeOf } from "@/server/permissions/policy";
import { auditActor, type TenantContext } from "@/server/tenancy/context-core";
import { authorNames, deleteMessage } from "./service";
import type { ReportMessageInput } from "./report-schemas";

/**
 * Nachricht melden und Nutzungsregeln des Chats (ADR-0027).
 *
 * Melden darf jede Person eine fremde Nachricht, die sie lesen kann. Die Meldung geht an alle, die Nachrichten des ganzen
 * Vereins verwalten (`messages:send` mit Reichweite Verein – dasselbe Recht wie „Zurückrufen“; Standard: Vereinsadmin und
 * Vorstand). Wer gemeldet hat, zeigt die App niemandem an – auch das Änderungsprotokoll nennt die Person nicht. Meldungen
 * über eigene Nachrichten sieht ein Moderator nicht. Ausblenden nutzt den vorhandenen Rückruf (`deleteMessage`).
 *
 * Nutzungsregeln: Vor dem ersten Schreiben bestätigt jede Person die Regeln (Zeitpunkt und Fassung an der Mitgliedschaft).
 * Die Fassung setzt sich aus {@link CHAT_RULES_VERSION} und dem Zusatz des Vereins zusammen – ändert sich eins davon, wird
 * erneut gefragt.
 */
export const canModerateMessages = (ctx: TenantContext) => scopeOf(ctx, "messages:send") === "CLUB";

// ---------------------------------------------------------------------------------------------
// Nutzungsregeln
// ---------------------------------------------------------------------------------------------

export interface ChatRules {
  rules: readonly string[];
  addition: string | null;
  version: string;
  accepted: boolean;
}

const versionOf = (addition: string | null) =>
  addition
    ? `${CHAT_RULES_VERSION}+${createHash("sha256").update(addition).digest("hex").slice(0, 8)}`
    : CHAT_RULES_VERSION;

export async function getChatRules(ctx: TenantContext): Promise<ChatRules> {
  const [club, membership] = await Promise.all([
    ctx.db.club.findFirstOrThrow({ select: { settings: true } }),
    ctx.db.clubMembership.findFirst({
      where: { id: ctx.membershipId },
      select: { chatRulesVersion: true },
    }),
  ]);
  const addition = readChatRulesAddition(club.settings);
  const version = versionOf(addition);
  return {
    rules: CHAT_RULES,
    addition,
    version,
    accepted: membership?.chatRulesVersion === version,
  };
}

export async function acceptChatRules(ctx: TenantContext, version: string): Promise<void> {
  assertCan(ctx, "messages:send");
  const current = await getChatRules(ctx);
  if (current.version !== version)
    throw conflict("Die Nutzungsregeln wurden gerade geändert. Bitte lies sie noch einmal.");
  if (current.accepted) return;
  await ctx.db.$transaction(async (tx) => {
    await tx.clubMembership.update({
      where: { id: ctx.membershipId },
      data: { chatRulesAcceptedAt: new Date(), chatRulesVersion: version },
    });
    await recordAudit(tx, auditActor(ctx), {
      action: "message.chat_rules_accepted",
      entityType: "ClubMembership",
      entityId: ctx.membershipId,
      summary: `Nutzungsregeln des Chats bestätigt (Fassung ${version})`,
    });
  });
}

/** Vor dem Senden (Server Action): ohne bestätigte Regeln kein Schreiben. */
export async function assertChatRulesAccepted(ctx: TenantContext): Promise<void> {
  if (!(await getChatRules(ctx)).accepted)
    throw badRequest("Bitte bestätige zuerst die Nutzungsregeln des Chats.");
}

export async function updateChatRulesAddition(
  ctx: TenantContext,
  addition: string | undefined,
): Promise<void> {
  assertCan(ctx, "club:update");
  await ctx.db.$transaction(async (tx) => {
    const club = await tx.club.findFirstOrThrow({ select: { settings: true } });
    const previous = (club.settings as Record<string, unknown> | null) ?? {};
    const before = readChatRulesAddition(previous);
    const after = addition ?? null;
    if (before === after) return;
    await tx.club.update({
      where: { id: ctx.clubId },
      data: { settings: { ...previous, chatRules: { addition: after } } },
    });
    await recordAudit(tx, auditActor(ctx), {
      action: "message.chat_rules_updated",
      entityType: "Club",
      entityId: ctx.clubId,
      summary: after
        ? "Zusatz zu den Nutzungsregeln des Chats gespeichert"
        : "Zusatz zu den Nutzungsregeln entfernt",
      changes: diffChanges({ zusatz: before }, { zusatz: after }),
    });
  });
}

// ---------------------------------------------------------------------------------------------
// Melden
// ---------------------------------------------------------------------------------------------

export async function reportMessage(
  ctx: TenantContext,
  input: Omit<ReportMessageInput, "note"> & { note?: string },
): Promise<void> {
  assertCan(ctx, "messages:read");
  const message = await ctx.db.message.findFirst({
    where: {
      id: input.messageId,
      status: "SENT",
      deletedAt: null,
      kind: "TEXT",
      ...(canModerateMessages(ctx) ? {} : { recipients: { some: { userId: ctx.userId } } }),
    },
    select: { id: true, authorUserId: true },
  });
  if (!message) throw notFound("Die Nachricht");
  if (message.authorUserId === ctx.userId)
    throw badRequest("Eigene Nachrichten kannst du zurückrufen, aber nicht melden.");
  const open = await ctx.db.messageReport.findFirst({
    where: { messageId: message.id, reporterUserId: ctx.userId, status: "OPEN" },
    select: { id: true },
  });
  if (open) throw conflict("Du hast diese Nachricht schon gemeldet. Der Verein sieht sie sich an.");

  const moderators = await ctx.db.clubMembership.findMany({
    where: {
      status: "ACTIVE",
      role: { permissions: { some: { permissionKey: "messages:send", scope: "CLUB" } } },
    },
    select: { userId: true },
  });
  await ctx.db.$transaction(async (tx) => {
    const report = await tx.messageReport.create({
      data: {
        clubId: ctx.clubId,
        messageId: message.id,
        reporterUserId: ctx.userId,
        reason: input.reason,
        note: input.note ?? null,
      },
    });
    // Ohne Akteur: Die meldende Person bleibt auch im Änderungsprotokoll ungenannt.
    await tx.auditLog.create({
      data: {
        clubId: ctx.clubId,
        actorType: "SYSTEM",
        action: "message.reported",
        entityType: "MessageReport",
        entityId: report.id,
        summary: `Nachricht gemeldet (${REPORT_REASON_LABEL[input.reason]})`,
      },
    });
    await notifyUsers(tx, ctx.clubId, {
      // Nie an die meldende oder die gemeldete Person.
      userIds: moderators
        .map((m) => m.userId)
        .filter((id) => id !== ctx.userId && id !== message.authorUserId),
      type: "MESSAGE_REPORTED",
      title: `Eine Nachricht wurde gemeldet (${REPORT_REASON_LABEL[input.reason]})`,
      body: "Bitte sieh sie dir unter „Gemeldete Nachrichten“ an.",
      linkUrl: "/nachrichten/meldungen",
      dedupeKey: (userId) => `message-report:${report.id}:${userId}`,
    });
  });
}

export interface ReportDto {
  id: string;
  reason: MessageReportReason;
  note: string | null;
  status: MessageReportStatus;
  createdAt: Date;
  closedAt: Date | null;
  message: {
    id: string;
    subject: string;
    body: string;
    author: string | null;
    sentAt: Date | null;
    /** Schon ausgeblendet (zurückgerufen)? */
    hidden: boolean;
    chatKey: string;
  };
}

export async function listReports(
  ctx: TenantContext,
  status: MessageReportStatus = "OPEN",
): Promise<ReportDto[]> {
  if (!canModerateMessages(ctx)) throw forbidden();
  const rows = await ctx.db.messageReport.findMany({
    where: {
      status,
      // Meldungen über eigene Nachrichten sieht man nicht (die meldende Person bleibt so auch hier geschützt).
      message: { OR: [{ authorUserId: null }, { authorUserId: { not: ctx.userId } }] },
    },
    include: {
      message: {
        select: {
          id: true,
          subject: true,
          body: true,
          authorUserId: true,
          sentAt: true,
          deletedAt: true,
          audience: true,
          departmentId: true,
          eventId: true,
        },
      },
    },
    orderBy: { createdAt: status === "OPEN" ? "asc" : "desc" },
    take: 200,
  });
  const names = await authorNames(
    ctx,
    rows.map((r) => r.message),
  );
  return rows.map((r) => ({
    id: r.id,
    reason: r.reason,
    note: r.note,
    status: r.status,
    createdAt: r.createdAt,
    closedAt: r.closedAt,
    message: {
      id: r.message.id,
      subject: r.message.subject,
      body: r.message.body,
      author: r.message.authorUserId ? (names.get(r.message.authorUserId) ?? null) : null,
      sentAt: r.message.sentAt,
      hidden: r.message.deletedAt !== null,
      chatKey: chatKeyOf({
        audience: r.message.audience,
        departmentId: r.message.departmentId,
        eventId: r.message.eventId,
      }),
    },
  }));
}

export async function countOpenReports(ctx: TenantContext): Promise<number> {
  if (!canModerateMessages(ctx)) return 0;
  return ctx.db.messageReport.count({
    where: {
      status: "OPEN",
      message: { OR: [{ authorUserId: null }, { authorUserId: { not: ctx.userId } }] },
    },
  });
}

/**
 * Meldung schließen – auf Wunsch mit Ausblenden der Nachricht (Rückruf für alle). Beim Ausblenden werden alle offenen
 * Meldungen derselben Nachricht mit geschlossen.
 */
export async function closeReport(
  ctx: TenantContext,
  id: string,
  options: { hide: boolean },
): Promise<void> {
  if (!canModerateMessages(ctx)) throw forbidden();
  const report = await ctx.db.messageReport.findFirst({
    where: { id, message: { OR: [{ authorUserId: null }, { authorUserId: { not: ctx.userId } }] } },
    select: { id: true, status: true, messageId: true, message: { select: { deletedAt: true } } },
  });
  if (!report) throw notFound("Die Meldung");
  if (options.hide && !report.message.deletedAt) await deleteMessage(ctx, report.messageId);
  if (report.status === "CLOSED") return;
  await ctx.db.$transaction(async (tx) => {
    await tx.messageReport.updateMany({
      where: options.hide
        ? { messageId: report.messageId, status: "OPEN" }
        : { id, status: "OPEN" },
      data: { status: "CLOSED", closedAt: new Date(), closedById: ctx.userId },
    });
    await recordAudit(tx, auditActor(ctx), {
      action: "message.report_closed",
      entityType: "MessageReport",
      entityId: id,
      summary: options.hide
        ? "Meldung geschlossen, Nachricht ausgeblendet"
        : "Meldung geschlossen, Nachricht bleibt",
    });
  });
}

/** Für die Chat-Blase: darf ich diese Nachricht melden? */
export const mayReport = (
  ctx: TenantContext,
  row: { authorUserId: string | null; kind: string },
): boolean => can(ctx, "messages:read") && row.kind === "TEXT" && row.authorUserId !== ctx.userId;
