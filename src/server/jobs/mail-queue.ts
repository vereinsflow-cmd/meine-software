import "server-only";
import { env } from "@/server/env";
import { prisma } from "@/server/db/client";
import { sendMail, type MailMessage } from "@/server/mail";
import { circularEmail, notificationEmail } from "@/server/mail/templates";
import { generateToken, hashToken } from "@/server/security/tokens";

/**
 * Versendet die E-Mails zu Benachrichtigungen, die mit `emailStatus = PENDING` vorgemerkt wurden.
 *
 * - Nur an Personen, die E-Mails nicht abgeschaltet haben und deren Konto und Verein aktiv sind – das wird HIER erneut
 *   geprüft, denn zwischen Vormerken und Versand kann sich das ändern.
 * - Scheitert der Versand (z. B. Mailserver nicht erreichbar), bleibt die Nachricht vorgemerkt und wird beim nächsten
 *   Lauf erneut versucht – höchstens sechs Stunden lang; danach gilt sie als fehlgeschlagen. Die Benachrichtigung in der
 *   Anwendung ist davon unberührt.
 * - Im Protokoll stehen weder Empfänger noch Inhalt.
 */
export const MAIL_RETRY_HOURS = 6;

export interface MailQueueResult {
  sent: number;
  failed: number;
  skipped: number;
  retry: number;
}

export async function sendPendingEmails(
  options: { now?: Date; batchSize?: number; send?: (message: MailMessage) => Promise<void> } = {},
): Promise<MailQueueResult> {
  const now = options.now ?? new Date();
  const send = options.send ?? sendMail;
  const result: MailQueueResult = { sent: 0, failed: 0, skipped: 0, retry: 0 };

  const rows = await prisma.notification.findMany({
    where: { emailStatus: "PENDING" },
    orderBy: { createdAt: "asc" },
    take: options.batchSize ?? 100,
    select: {
      id: true,
      title: true,
      body: true,
      linkUrl: true,
      createdAt: true,
      membership: {
        select: {
          status: true,
          club: { select: { name: true, status: true } },
          user: {
            select: { email: true, emailNotifications: true, disabledAt: true, deletedAt: true },
          },
        },
      },
    },
  });

  const mark = (id: string, emailStatus: "SENT" | "FAILED" | "NONE") =>
    prisma.notification.updateMany({
      where: { id, emailStatus: "PENDING" },
      data: { emailStatus, emailSentAt: emailStatus === "SENT" ? now : null },
    });

  for (const row of rows) {
    const { user, club } = row.membership;
    if (
      !user.emailNotifications ||
      user.disabledAt ||
      user.deletedAt ||
      row.membership.status !== "ACTIVE" ||
      club.status !== "ACTIVE"
    ) {
      await mark(row.id, "NONE");
      result.skipped += 1;
      continue;
    }
    try {
      await send(
        notificationEmail({
          to: user.email,
          clubName: club.name,
          title: row.title,
          body: row.body,
          url: row.linkUrl ? `${env.APP_URL}${row.linkUrl}` : null,
        }),
      );
      await mark(row.id, "SENT");
      result.sent += 1;
    } catch (error) {
      console.error(
        `[mail-queue] Versand fehlgeschlagen: ${error instanceof Error ? error.name : "Fehler"}`,
      );
      if (now.getTime() - row.createdAt.getTime() > MAIL_RETRY_HOURS * 3_600_000) {
        await mark(row.id, "FAILED");
        result.failed += 1;
      } else {
        result.retry += 1;
      }
    }
  }
  return result;
}

/**
 * Rundschreiben per E-Mail an Mitglieder ohne Konto (ADR-0031): Empfängerzeilen mit Weg EMAIL und `emailStatus = PENDING`.
 *
 * - Gedrosselt: höchstens `batchSize` Mails je Lauf (Standard 200); der Rest geht beim nächsten Lauf.
 * - Unmittelbar vor dem Versand wird erneut geprüft: Nachricht nicht zurückgerufen, Verein aktiv, Mitglied nicht gelöscht,
 *   E-Mail vorhanden und Rundschreiben per E-Mail nicht abbestellt – sonst „nicht gesendet“ (NONE).
 * - Je Mail ein frischer Abmeldelink; gespeichert wird nur sein Hash.
 * - Fehlschläge werden wie bei den Benachrichtigungen bis zu sechs Stunden nach dem Senden der Nachricht wiederholt.
 * - Kein Tracking: keine Zählpixel, keine umgeschriebenen Links. Im Protokoll stehen weder Empfänger noch Inhalt.
 */
export async function sendPendingCircularEmails(
  options: { now?: Date; batchSize?: number; send?: (message: MailMessage) => Promise<void> } = {},
): Promise<MailQueueResult> {
  const now = options.now ?? new Date();
  const send = options.send ?? sendMail;
  const result: MailQueueResult = { sent: 0, failed: 0, skipped: 0, retry: 0 };

  const rows = await prisma.messageRecipient.findMany({
    where: { channel: "EMAIL", emailStatus: "PENDING" },
    orderBy: { id: "asc" },
    take: options.batchSize ?? 200,
    select: {
      id: true,
      message: {
        select: {
          subject: true,
          body: true,
          sentAt: true,
          deletedAt: true,
          club: { select: { name: true, status: true, contactEmail: true } },
        },
      },
      member: {
        select: {
          email: true,
          circularEmailOptOutAt: true,
          deletedAt: true,
          anonymizedAt: true,
        },
      },
    },
  });

  const mark = (id: string, emailStatus: "SENT" | "FAILED" | "NONE", tokenHash?: string | null) =>
    prisma.messageRecipient.updateMany({
      where: { id, emailStatus: "PENDING" },
      data: {
        emailStatus,
        emailSentAt: emailStatus === "SENT" ? now : null,
        ...(tokenHash !== undefined ? { unsubscribeTokenHash: tokenHash } : {}),
      },
    });

  for (const row of rows) {
    const { message, member } = row;
    const email = member.email?.trim();
    if (
      message.deletedAt ||
      message.club.status !== "ACTIVE" ||
      member.deletedAt ||
      member.anonymizedAt ||
      member.circularEmailOptOutAt ||
      !email
    ) {
      await mark(row.id, "NONE");
      result.skipped += 1;
      continue;
    }
    const token = generateToken();
    try {
      await send(
        circularEmail({
          to: email,
          clubName: message.club.name,
          replyTo: message.club.contactEmail?.trim() || null,
          subject: message.subject,
          body: message.body,
          unsubscribeUrl: `${env.APP_URL}/rundschreiben/abmelden/${token}`,
        }),
      );
      await mark(row.id, "SENT", hashToken(token));
      result.sent += 1;
    } catch (error) {
      console.error(
        `[mail-queue] Rundschreiben nicht versendet: ${error instanceof Error ? error.name : "Fehler"}`,
      );
      const since = message.sentAt ?? now;
      if (now.getTime() - since.getTime() > MAIL_RETRY_HOURS * 3_600_000) {
        await mark(row.id, "FAILED");
        result.failed += 1;
      } else {
        result.retry += 1;
      }
    }
  }
  return result;
}
