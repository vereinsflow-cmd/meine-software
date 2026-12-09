import "server-only";
import { formatCalendarDate, todayCalendarDate } from "@/lib/dates";
import { OFFICE_REMINDER_DAYS, TASK_DUE_REMINDER_DAYS } from "@/lib/club-duties";
import { notifyUsers } from "@/modules/notifications/service";
import { prisma } from "@/server/db/client";
import { createTenantDb } from "@/server/db/tenant";

/**
 * Erinnerungen an Vereinspflichten (ADR-0027), Teil des Jobs „reminders“:
 *  - Amtszeit endet in {@link OFFICE_REMINDER_DAYS} Tagen → Benachrichtigung an die Vereinsverwaltung (vereinsweit
 *    `members:update` oder `club:update`).
 *  - Frist einer Aufgabe in {@link TASK_DUE_REMINDER_DAYS} Tagen → Benachrichtigung an die zuständige Person.
 * Idempotent wie die übrigen Erinnerungen: Zeitstempel am Datensatz (`reminderSentAt` bzw. `dueReminderSentAt`, beim Ändern
 * von Ende bzw. Frist geleert) und eindeutiger `dedupeKey` mit dem Datum.
 */
const DAY = 86_400_000;

export async function sendOfficeTermReminders(now: Date = new Date()): Promise<number> {
  const today = todayCalendarDate(now);
  const until = new Date(today.getTime() + OFFICE_REMINDER_DAYS * DAY);
  const offices = await prisma.clubOffice.findMany({
    where: {
      reminderSentAt: null,
      termEndsOn: { gte: today, lte: until },
      member: { deletedAt: null },
      club: { status: "ACTIVE" },
    },
    select: { id: true, clubId: true, title: true, termEndsOn: true },
    take: 500,
  });
  for (const office of offices) {
    const managers = await prisma.clubMembership.findMany({
      where: {
        clubId: office.clubId,
        status: "ACTIVE",
        role: {
          permissions: {
            some: {
              OR: [
                { permissionKey: "members:update", scope: "CLUB" },
                { permissionKey: "club:update" },
              ],
            },
          },
        },
      },
      select: { userId: true },
    });
    await notifyUsers(createTenantDb(office.clubId), office.clubId, {
      userIds: managers.map((m) => m.userId),
      type: "OFFICE_TERM_ENDING",
      title: `Amtszeit endet am ${formatCalendarDate(office.termEndsOn)}: ${office.title}`,
      body: "Bitte die Wahl auf die nächste Mitgliederversammlung setzen.",
      linkUrl: "/mitglieder/aemter",
      email: true,
      dedupeKey: (userId) =>
        `office-term:${office.id}:${office.termEndsOn!.toISOString().slice(0, 10)}:${userId}`,
    });
    await prisma.clubOffice.updateMany({
      where: { id: office.id, reminderSentAt: null },
      data: { reminderSentAt: now },
    });
  }
  return offices.length;
}

export async function sendTaskDueReminders(now: Date = new Date()): Promise<number> {
  const today = todayCalendarDate(now);
  const until = new Date(today.getTime() + TASK_DUE_REMINDER_DAYS * DAY);
  const tasks = await prisma.task.findMany({
    where: {
      deletedAt: null,
      dueReminderSentAt: null,
      status: { not: "DONE" },
      dueDate: { gte: today, lte: until },
      club: { status: "ACTIVE" },
    },
    select: {
      id: true,
      clubId: true,
      title: true,
      dueDate: true,
      assignee: { select: { userId: true } },
    },
    take: 1000,
  });
  let sent = 0;
  for (const task of tasks) {
    const userId = task.assignee?.userId;
    if (userId) {
      sent += await notifyUsers(createTenantDb(task.clubId), task.clubId, {
        userIds: [userId],
        type: "TASK_DUE",
        title: `Bald fällig: ${task.title}`,
        body: `Fällig am ${formatCalendarDate(task.dueDate)}`,
        linkUrl: "/aufgaben?zustaendig=me",
        email: true,
        dedupeKey: (user) =>
          `task-due:${task.id}:${task.dueDate!.toISOString().slice(0, 10)}:${user}`,
      });
    }
    // Auch ohne zuständige Person als erledigt markieren – sonst prüft jeder Lauf dieselbe Aufgabe erneut.
    await prisma.task.updateMany({
      where: { id: task.id, dueReminderSentAt: null },
      data: { dueReminderSentAt: now },
    });
  }
  return sent;
}
