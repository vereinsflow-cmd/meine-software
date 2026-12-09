import "server-only";
import { todayCalendarDate } from "@/lib/dates";
import { prisma } from "@/server/db/client";

/**
 * Bestätigte Austrittserklärungen wirksam machen (ADR-0026): Ist der letzte Tag der Mitgliedschaft (`leftAt`) vorbei,
 * bekommt das Mitglied den Status „ausgetreten“ – wie beim Ändern von Hand: offene Einladungen verfallen, der Zugang zum
 * Verein wird gesperrt. Der letzte Vereinsadministrator wird nie ausgesperrt (dann bleibt alles, wie es ist, und der Fall
 * steht beim nächsten Lauf wieder an). Idempotent: Bedingung im UPDATE.
 */
export async function applyDueResignations(now: Date = new Date()): Promise<number> {
  const today = todayCalendarDate(now);
  const due = await prisma.member.findMany({
    where: {
      status: { not: "LEFT" },
      deletedAt: null,
      leftAt: { lt: today },
      resignations: { some: { status: "CONFIRMED" } },
    },
    select: { id: true, clubId: true, userId: true, firstName: true, lastName: true },
    take: 500,
  });
  let done = 0;
  for (const member of due) {
    const applied = await prisma.$transaction(async (tx) => {
      if (member.userId) {
        const isAdmin = await tx.clubMembership.findFirst({
          where: {
            clubId: member.clubId,
            userId: member.userId,
            status: "ACTIVE",
            role: { key: "CLUB_ADMIN" },
          },
          select: { id: true },
        });
        if (isAdmin) {
          const others = await tx.clubMembership.count({
            where: {
              clubId: member.clubId,
              userId: { not: member.userId },
              status: "ACTIVE",
              role: { key: "CLUB_ADMIN" },
            },
          });
          if (others === 0) return false;
        }
      }
      const { count } = await tx.member.updateMany({
        where: { id: member.id, clubId: member.clubId, status: { not: "LEFT" } },
        data: { status: "LEFT" },
      });
      if (count === 0) return false;
      await tx.invitation.updateMany({
        where: { clubId: member.clubId, memberId: member.id, acceptedAt: null, revokedAt: null },
        data: { revokedAt: now },
      });
      if (member.userId)
        await tx.clubMembership.updateMany({
          where: { clubId: member.clubId, userId: member.userId },
          data: { status: "SUSPENDED" },
        });
      await tx.auditLog.create({
        data: {
          clubId: member.clubId,
          actorType: "SYSTEM",
          action: "member.left_by_resignation",
          entityType: "Member",
          entityId: member.id,
          summary: `Austritt von ${member.firstName} ${member.lastName} wirksam – Status „ausgetreten“`,
        },
      });
      return true;
    });
    if (applied) done += 1;
  }
  return done;
}
