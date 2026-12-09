import { toCsv } from "@/lib/csv";
import { formatDateTime, toDateInputValue } from "@/lib/dates";
import { recordAudit } from "@/server/audit/audit";
import { forbidden } from "@/server/errors";
import { auditActor, type TenantContext } from "@/server/tenancy/context-core";
import { listParticipants } from "./participants";
import { loadVisibleEvent } from "./service";

/**
 * Teilnehmerliste einer Veranstaltung zum Drucken und als CSV (ADR-0026): nur Zusagen, dasselbe Recht wie die
 * Teilnehmeransicht der Veranstaltung (`events:manage_participants` für ihre Abteilung). Jeder Abruf wird protokolliert.
 */
export async function eventParticipantList(
  ctx: TenantContext,
  eventId: string,
  how: "Druckansicht" | "CSV",
) {
  const event = await loadVisibleEvent(ctx, eventId);
  const participants = await listParticipants(ctx, eventId);
  if (!participants) throw forbidden();
  const accepted = participants
    .filter((p) => p.status === "ACCEPTED")
    .sort((a, b) => a.name.localeCompare(b.name, "de"));
  await recordAudit(ctx.db, auditActor(ctx), {
    action: "event.participants_exported",
    entityType: "Event",
    entityId: event.id,
    summary: `Teilnehmerliste „${event.title}“ (${how}) mit ${accepted.length} ${accepted.length === 1 ? "Zusage" : "Zusagen"}`,
    changes: { anzahl: { to: accepted.length } },
  });
  return {
    event: {
      id: event.id,
      title: event.title,
      startsAt: event.startsAt,
      location: event.locationName,
    },
    rows: accepted.map((p) => ({ memberId: p.memberId, name: p.name, note: p.note })),
  };
}

export async function eventParticipantCsv(
  ctx: TenantContext,
  eventId: string,
  withSignature: boolean,
) {
  const { event, rows } = await eventParticipantList(ctx, eventId, "CSV");
  const header = ["Nr.", "Name", "Notiz", ...(withSignature ? ["Unterschrift"] : [])];
  return {
    csv: toCsv(
      header,
      rows.map((row, index) => [
        String(index + 1),
        row.name,
        row.note,
        ...(withSignature ? [""] : []),
      ]),
    ),
    filename: `teilnehmer-${toDateInputValue(event.startsAt)}.csv`,
    title: `${event.title} – ${formatDateTime(event.startsAt)}`,
  };
}
