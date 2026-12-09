import type { Prisma } from "@/generated/prisma/client";
import { DOCUMENT_TRASH_DAYS } from "@/lib/uploads";
import { addBerlinDays, formatDate } from "@/lib/dates";
import { allowedAccessLevels, canManageDocument } from "@/modules/documents/service";
import { taskInclude, taskResource } from "@/modules/tasks/service";
import { recordAudit } from "@/server/audit/audit";
import { conflict, forbidden, notFound } from "@/server/errors";
import { can, scopeOf } from "@/server/permissions/policy";
import { deleteFile } from "@/server/storage/files";
import { auditActor, type TenantContext } from "@/server/tenancy/context-core";

/**
 * Papierkorb für Dokumente, Veranstaltungen und Aufgaben (ADR-0027) – nach dem Muster der Mitglieder:
 * Löschen setzt `deletedAt` (weich); hier lässt sich ein Eintrag wiederherstellen oder endgültig löschen. Nach
 * {@link TRASH_DAYS} Tagen löscht der Aufbewahrungsjob endgültig (src/server/jobs/retention.ts).
 *
 * Rechte: Wiederherstellen und endgültig löschen darf nur, wer den Eintrag auch löschen darf – Dokumente
 * (`documents:manage` oder eigene mit `documents:upload`, nur sichtbare Zugriffsstufen), Veranstaltungen (`events:archive`
 * in der Abteilung), Aufgaben (`tasks:manage` für die Aufgabe). Alles andere ist „nicht gefunden“.
 *
 * Veranstaltungen: Schichten, Eintragungen und Zusagen bleiben beim Löschen unverändert und kommen mit dem Wiederherstellen
 * zurück. Endgültig gelöscht werden Schichten, Zusagen und Aufgaben der Veranstaltung mit; angehängte Dokumente bleiben in den
 * Dokumenten (nur die Verknüpfung entfällt), damit keine Datei ohne Datensatz im Speicher zurückbleibt. Verweisen Nachrichten,
 * Buchungen, Töpfe oder Spenden auf die Veranstaltung, bleibt sie im Papierkorb (die Nachweise gehen vor).
 */
export const TRASH_DAYS = DOCUMENT_TRASH_DAYS;

export type TrashKind = "document" | "event" | "task";

export interface TrashItem {
  kind: TrashKind;
  id: string;
  title: string;
  /** Zusatz, z. B. Datum der Veranstaltung oder Kategorie. */
  detail: string | null;
  deletedAt: Date;
  /** Ab diesem Tag löscht der Aufbewahrungsjob endgültig. */
  purgeOn: Date;
}

const purgeOn = (deletedAt: Date) => addBerlinDays(deletedAt, TRASH_DAYS);

function eventTrashWhere(ctx: TenantContext): Prisma.EventWhereInput | null {
  const scope = scopeOf(ctx, "events:archive");
  if (scope === "CLUB") return { deletedAt: { not: null } };
  if (scope === "DEPARTMENT")
    return { deletedAt: { not: null }, departmentId: { in: [...ctx.ledDepartmentIds] } };
  return null;
}

const documentTrashWhere = (ctx: TenantContext): Prisma.DocumentWhereInput | null => {
  if (!can(ctx, "documents:manage") && !can(ctx, "documents:upload")) return null;
  return {
    deletedAt: { not: null },
    access: { in: allowedAccessLevels(ctx) },
    ...(can(ctx, "documents:manage") ? {} : { uploadedById: ctx.userId }),
  };
};

/** Darf der Benutzer überhaupt etwas im Papierkorb sehen? (Für Menü und Seite.) */
export function canUseTrash(ctx: TenantContext): boolean {
  return (
    documentTrashWhere(ctx) !== null ||
    eventTrashWhere(ctx) !== null ||
    scopeOf(ctx, "tasks:manage") !== null
  );
}

export async function listTrash(ctx: TenantContext): Promise<TrashItem[]> {
  const docWhere = documentTrashWhere(ctx);
  const eventWhere = eventTrashWhere(ctx);
  const manageTasks = scopeOf(ctx, "tasks:manage") !== null;
  const [documents, events, tasks] = await Promise.all([
    docWhere
      ? ctx.db.document.findMany({
          where: docWhere,
          select: { id: true, name: true, category: true, deletedAt: true },
          orderBy: { deletedAt: "desc" },
          take: 200,
        })
      : [],
    eventWhere
      ? ctx.db.event.findMany({
          where: eventWhere,
          select: { id: true, title: true, startsAt: true, deletedAt: true },
          orderBy: { deletedAt: "desc" },
          take: 200,
        })
      : [],
    manageTasks
      ? ctx.db.task.findMany({
          where: { deletedAt: { not: null } },
          include: taskInclude,
          orderBy: { deletedAt: "desc" },
          take: 500,
        })
      : [],
  ]);
  const items: TrashItem[] = [
    ...documents.map((d) => ({
      kind: "document" as const,
      id: d.id,
      title: d.name,
      detail: d.category,
      deletedAt: d.deletedAt!,
      purgeOn: purgeOn(d.deletedAt!),
    })),
    ...events.map((e) => ({
      kind: "event" as const,
      id: e.id,
      title: e.title,
      detail: formatDate(e.startsAt),
      deletedAt: e.deletedAt!,
      purgeOn: purgeOn(e.deletedAt!),
    })),
    ...tasks
      .filter((t) => can(ctx, "tasks:manage", taskResource(t)))
      .map((t) => ({
        kind: "task" as const,
        id: t.id,
        title: t.title,
        detail: t.event?.title ?? null,
        deletedAt: t.deletedAt!,
        purgeOn: purgeOn(t.deletedAt!),
      })),
  ];
  return items.sort((a, b) => b.deletedAt.getTime() - a.deletedAt.getTime());
}

// ---------------------------------------------------------------------------------------------
// Laden mit Rechteprüfung
// ---------------------------------------------------------------------------------------------

async function loadDeletedDocument(ctx: TenantContext, id: string) {
  const where = documentTrashWhere(ctx);
  const row = where
    ? await ctx.db.document.findFirst({
        where: { AND: [{ id }, where] },
        select: { id: true, name: true, storageKey: true, uploadedById: true },
      })
    : null;
  if (!row) throw notFound("Das Dokument");
  if (!canManageDocument(ctx, row)) throw notFound("Das Dokument");
  return row;
}

async function loadDeletedEvent(ctx: TenantContext, id: string) {
  const where = eventTrashWhere(ctx);
  const row = where
    ? await ctx.db.event.findFirst({
        where: { AND: [{ id }, where] },
        select: { id: true, title: true, departmentId: true },
      })
    : null;
  if (!row) throw notFound("Die Veranstaltung");
  return row;
}

async function loadDeletedTask(ctx: TenantContext, id: string) {
  if (scopeOf(ctx, "tasks:manage") === null) throw notFound("Die Aufgabe");
  const row = await ctx.db.task.findFirst({
    where: { id, deletedAt: { not: null } },
    include: taskInclude,
  });
  if (!row || !can(ctx, "tasks:manage", taskResource(row))) throw notFound("Die Aufgabe");
  return row;
}

// ---------------------------------------------------------------------------------------------
// Wiederherstellen
// ---------------------------------------------------------------------------------------------

export async function restoreFromTrash(
  ctx: TenantContext,
  kind: TrashKind,
  id: string,
): Promise<void> {
  if (kind === "document") {
    const row = await loadDeletedDocument(ctx, id);
    await ctx.db.$transaction(async (tx) => {
      await tx.document.update({ where: { id }, data: { deletedAt: null } });
      await recordAudit(tx, auditActor(ctx), {
        action: "document.restored",
        entityType: "Document",
        entityId: id,
        summary: `Dokument „${row.name}“ aus dem Papierkorb wiederhergestellt`,
      });
    });
    return;
  }
  if (kind === "event") {
    const row = await loadDeletedEvent(ctx, id);
    await ctx.db.$transaction(async (tx) => {
      // Status bleibt (Entwurf bzw. archiviert) – Schichten und Zusagen waren nie verändert.
      await tx.event.update({ where: { id }, data: { deletedAt: null } });
      await recordAudit(tx, auditActor(ctx), {
        action: "event.restored_from_trash",
        entityType: "Event",
        entityId: id,
        summary: `Veranstaltung „${row.title}“ aus dem Papierkorb wiederhergestellt`,
      });
    });
    return;
  }
  const row = await loadDeletedTask(ctx, id);
  await ctx.db.$transaction(async (tx) => {
    await tx.task.update({ where: { id }, data: { deletedAt: null } });
    await recordAudit(tx, auditActor(ctx), {
      action: "task.restored",
      entityType: "Task",
      entityId: id,
      summary: `Aufgabe „${row.title}“ aus dem Papierkorb wiederhergestellt`,
    });
  });
}

// ---------------------------------------------------------------------------------------------
// Endgültig löschen
// ---------------------------------------------------------------------------------------------

/** Was eine Veranstaltung im Papierkorb festhält (Nachweise gehen vor). */
export const eventPurgeBlockers = {
  messages: { none: {} },
  ledgerLines: { none: {} },
  budgets: { none: {} },
  donations: { none: {} },
} satisfies Prisma.EventWhereInput;

export async function purgeFromTrash(
  ctx: TenantContext,
  kind: TrashKind,
  id: string,
): Promise<void> {
  if (kind === "document") {
    const row = await loadDeletedDocument(ctx, id);
    const blocked = await ctx.db.document.count({
      where: {
        id,
        OR: [
          { ledgerAttachments: { some: {} } },
          { donationAttachments: { some: {} } },
          { invoice: { is: { ledgerLines: { some: {} } } } },
        ],
      },
    });
    if (blocked > 0)
      throw conflict(
        `„${row.name}“ ist ein Nachweis in den Finanzen und bleibt erhalten, solange er dort gebraucht wird.`,
      );
    // Erst die Datei, dann der Datensatz: scheitert das Entfernen der Datei, bleibt der Eintrag im Papierkorb.
    await deleteFile(ctx.clubId, row.storageKey);
    await ctx.db.$transaction(async (tx) => {
      await tx.document.delete({ where: { id } });
      await recordAudit(tx, auditActor(ctx), {
        action: "document.purged",
        entityType: "Document",
        entityId: id,
        summary: `Dokument „${row.name}“ endgültig gelöscht`,
      });
    });
    return;
  }
  if (kind === "event") {
    const row = await loadDeletedEvent(ctx, id);
    const free = await ctx.db.event.count({ where: { id, ...eventPurgeBlockers } });
    if (free === 0)
      throw conflict(
        `„${row.title}“ bleibt im Papierkorb: Nachrichten, Buchungen oder Spenden verweisen noch darauf.`,
      );
    await ctx.db.$transaction(async (tx) => {
      await detachEventDocuments(tx, id);
      await tx.event.delete({ where: { id } });
      await recordAudit(tx, auditActor(ctx), {
        action: "event.purged",
        entityType: "Event",
        entityId: id,
        summary: `Veranstaltung „${row.title}“ endgültig gelöscht`,
      });
    });
    return;
  }
  const row = await loadDeletedTask(ctx, id);
  await ctx.db.$transaction(async (tx) => {
    await tx.document.updateMany({ where: { taskId: id }, data: { taskId: null } });
    await tx.task.delete({ where: { id } });
    await recordAudit(tx, auditActor(ctx), {
      action: "task.purged",
      entityType: "Task",
      entityId: id,
      summary: `Aufgabe „${row.title}“ endgültig gelöscht`,
    });
  });
}

type DocumentDetachDb = {
  document: { updateMany: (args: Prisma.DocumentUpdateManyArgs) => Promise<unknown> };
};

/** Dokumente einer Veranstaltung (und ihrer Aufgaben) bleiben erhalten – nur die Verknüpfung entfällt. */
export async function detachEventDocuments(db: DocumentDetachDb, eventId: string): Promise<void> {
  await db.document.updateMany({ where: { eventId }, data: { eventId: null } });
  await db.document.updateMany({ where: { task: { eventId } }, data: { taskId: null } });
}

/** Fehlt das Recht ganz, ist das kein „nicht gefunden“ für die Seite, sondern ein Hinweis. */
export function assertTrashAccess(ctx: TenantContext): void {
  if (!canUseTrash(ctx)) throw forbidden();
}
