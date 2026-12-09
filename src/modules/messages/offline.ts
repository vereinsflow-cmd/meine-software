import "server-only";
import type { MessageAudience, MessageChannel } from "@/generated/prisma/enums";
import type { LabelRecipient } from "@/lib/address-labels";
import { canPrintContactLists } from "@/modules/members/lists";
import { recordAudit } from "@/server/audit/audit";
import { forbidden, notFound } from "@/server/errors";
import { scopeOf } from "@/server/permissions/policy";
import { auditActor, type TenantContext } from "@/server/tenancy/context-core";

/**
 * Rundschreiben an Mitglieder ohne Konto (ADR-0031): Zustellübersicht, Serienbrief und Etiketten, Abmeldelink.
 *
 * Wer die Nachricht verwaltet (Verein: alle; sonst der Verfasser), sieht die Übersicht. Briefe und Etiketten zeigen
 * Anschriften – dafür braucht es zusätzlich das Recht für Kontaktlisten (wie bei den Adressetiketten der Mitglieder);
 * der Abruf wird protokolliert. Fremde oder zurückgerufene Nachrichten sind „nicht gefunden“.
 */

async function loadManagedMessage(ctx: TenantContext, id: string) {
  const scope = scopeOf(ctx, "messages:send");
  if (!scope) throw notFound("Die Nachricht");
  const row = await ctx.db.message.findFirst({
    where: {
      id,
      deletedAt: null,
      status: "SENT",
      ...(scope === "CLUB" ? {} : { authorUserId: ctx.userId }),
    },
    select: {
      id: true,
      subject: true,
      body: true,
      sentAt: true,
      audience: true,
      departmentId: true,
      eventId: true,
      offlineEmail: true,
      offlineLetters: true,
      recipientCount: true,
    },
  });
  if (!row) throw notFound("Die Nachricht");
  return row;
}

export interface DeliveryOverview {
  message: { id: string; subject: string; sentAt: Date | null; audience: MessageAudience };
  departmentId: string | null;
  eventId: string | null;
  app: { total: number; read: number };
  email: { pending: number; sent: number; failed: number; notSent: number };
  letters: number;
  skipped: number;
  /** Ohne E-Mail und ohne vollständige Anschrift – die Verwaltung muss selbst einen Weg finden. */
  unreachable: { memberId: string; name: string }[];
  /** Darf Briefe und Etiketten drucken (Anschriften sehen)? */
  canPrint: boolean;
}

/** Zustellübersicht: in der App x, per E-Mail y (zugestellt/fehlgeschlagen), per Brief z, nicht erreichbar. */
export async function getDeliveryOverview(
  ctx: TenantContext,
  id: string,
): Promise<DeliveryOverview> {
  const message = await loadManagedMessage(ctx, id);
  const [groups, read, unreachable] = await Promise.all([
    ctx.db.messageRecipient.groupBy({
      by: ["channel", "emailStatus"],
      where: { messageId: id },
      _count: { _all: true },
    }),
    ctx.db.messageRecipient.count({
      where: { messageId: id, channel: "APP", readAt: { not: null } },
    }),
    ctx.db.messageRecipient.findMany({
      where: { messageId: id, channel: "UNREACHABLE" },
      select: { member: { select: { id: true, firstName: true, lastName: true } } },
      orderBy: [{ member: { lastName: "asc" } }, { member: { firstName: "asc" } }],
      take: 500,
    }),
  ]);
  const count = (channel: MessageChannel, status?: string) =>
    groups
      .filter((g) => g.channel === channel && (status === undefined || g.emailStatus === status))
      .reduce((sum, g) => sum + g._count._all, 0);
  return {
    message: {
      id: message.id,
      subject: message.subject,
      sentAt: message.sentAt,
      audience: message.audience,
    },
    departmentId: message.departmentId,
    eventId: message.eventId,
    app: { total: count("APP"), read },
    email: {
      pending: count("EMAIL", "PENDING"),
      sent: count("EMAIL", "SENT"),
      failed: count("EMAIL", "FAILED"),
      notSent: count("EMAIL", "NONE"),
    },
    letters: count("LETTER"),
    skipped: count("SKIPPED"),
    unreachable: unreachable.map((r) => ({
      memberId: r.member.id,
      name: `${r.member.firstName} ${r.member.lastName}`,
    })),
    canPrint: canPrintContactLists(ctx),
  };
}

export interface CircularLetters {
  message: { id: string; subject: string; body: string; sentAt: Date | null };
  club: {
    name: string;
    street: string | null;
    postalCode: string | null;
    city: string | null;
    contactEmail: string | null;
    phone: string | null;
    website: string | null;
  };
  recipients: LabelRecipient[];
}

/**
 * Empfänger „per Brief“ mit ihrer heutigen Anschrift (für Serienbrief und Etiketten). `kind` steht im Protokoll.
 * Wer inzwischen gelöscht oder anonymisiert ist, fällt heraus.
 */
export async function getCircularLetters(
  ctx: TenantContext,
  id: string,
  kind: "letters" | "labels",
): Promise<CircularLetters> {
  const message = await loadManagedMessage(ctx, id);
  if (!canPrintContactLists(ctx)) throw forbidden();
  const [club, rows] = await Promise.all([
    ctx.db.club.findFirstOrThrow({
      select: {
        name: true,
        street: true,
        postalCode: true,
        city: true,
        contactEmail: true,
        phone: true,
        website: true,
      },
    }),
    ctx.db.messageRecipient.findMany({
      where: {
        messageId: id,
        channel: "LETTER",
        member: { deletedAt: null, anonymizedAt: null },
      },
      select: {
        member: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            street: true,
            postalCode: true,
            city: true,
            country: true,
          },
        },
      },
      orderBy: [{ member: { lastName: "asc" } }, { member: { firstName: "asc" } }],
      take: 5000,
    }),
  ]);
  await recordAudit(ctx.db, auditActor(ctx), {
    action: "message.letters_printed",
    entityType: "Message",
    entityId: id,
    summary: `${kind === "letters" ? "Serienbrief" : "Etiketten"} zu „${message.subject}“ mit ${rows.length} ${rows.length === 1 ? "Anschrift" : "Anschriften"} geöffnet`,
  });
  return {
    message: {
      id: message.id,
      subject: message.subject,
      body: message.body,
      sentAt: message.sentAt,
    },
    club,
    recipients: rows.map(({ member }) => ({
      id: member.id,
      name: `${member.firstName} ${member.lastName}`,
      street: member.street,
      postalCode: member.postalCode,
      city: member.city,
      country: member.country,
    })),
  };
}
