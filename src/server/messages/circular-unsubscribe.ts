import "server-only";
import { recordSystemAudit } from "@/server/audit/audit";
import { prisma } from "@/server/db/client";
import { hashToken } from "@/server/security/tokens";

/**
 * Abmelden über den Link in der Rundschreiben-Mail (ADR-0031) – ohne Anmeldung und ohne Vereinskontext: Das Token (256 Bit,
 * nur als SHA-256 gespeichert) bestimmt Verein und Mitglied. Wirkt nur auf die Einstellung „Rundschreiben per E-Mail“.
 */

/** Token prüfen: Verein und ob schon abbestellt. `null` = Link ungültig (unbekannt, Person gelöscht). */
export async function getUnsubscribePreview(
  token: string,
): Promise<{ clubName: string; optedOut: boolean } | null> {
  if (token.length < 20 || token.length > 100) return null;
  const row = await prisma.messageRecipient.findUnique({
    where: { unsubscribeTokenHash: hashToken(token) },
    select: {
      member: {
        select: {
          circularEmailOptOutAt: true,
          deletedAt: true,
          anonymizedAt: true,
          club: { select: { name: true } },
        },
      },
    },
  });
  if (!row || row.member.deletedAt || row.member.anonymizedAt) return null;
  return {
    clubName: row.member.club.name,
    optedOut: row.member.circularEmailOptOutAt !== null,
  };
}

/** Rundschreiben per E-Mail abbestellen. Wiederholbar (zweiter Klick ändert nichts). `false` = Link ungültig. */
export async function unsubscribeCircularEmail(token: string): Promise<boolean> {
  if (token.length < 20 || token.length > 100) return false;
  const row = await prisma.messageRecipient.findUnique({
    where: { unsubscribeTokenHash: hashToken(token) },
    select: {
      clubId: true,
      member: {
        select: { id: true, circularEmailOptOutAt: true, deletedAt: true, anonymizedAt: true },
      },
    },
  });
  if (!row || row.member.deletedAt || row.member.anonymizedAt) return false;
  if (row.member.circularEmailOptOutAt) return true;
  const updated = await prisma.member.updateMany({
    where: { id: row.member.id, clubId: row.clubId, circularEmailOptOutAt: null },
    data: { circularEmailOptOutAt: new Date() },
  });
  if (updated.count > 0)
    await recordSystemAudit({
      clubId: row.clubId,
      action: "member.circular_email_opt_out",
      entityType: "Member",
      entityId: row.member.id,
      summary: "Rundschreiben per E-Mail über den Abmeldelink abbestellt",
    });
  return true;
}
