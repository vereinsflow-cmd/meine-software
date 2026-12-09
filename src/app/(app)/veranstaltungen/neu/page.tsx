import type { Metadata } from "next";
import { NoAccess } from "@/components/shared/no-access";
import { BackLink } from "@/components/shared/back-link";
import { PageHeader } from "@/components/shared/page-header";
import { PageStack } from "@/components/shared/page-section";
import { toDateInputValue } from "@/lib/dates";
import { addBerlinDays } from "@/lib/dates";
import { param, type RawSearchParams } from "@/lib/search-params";
import { EventForm } from "@/modules/events/components/event-form";
import { newEventFormDefaults } from "@/modules/events/schemas";
import { getEventFormOptions } from "@/modules/events/service";
import { can } from "@/server/permissions/policy";
import { requirePageContext } from "@/server/tenancy/context";

export const metadata: Metadata = { title: "Neue Veranstaltung" };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Vorbefüllt aus einer Terminfindung (ADR-0032): `?titel=…&datum=JJJJ-MM-TT&uhrzeit=HH:MM`. Ungültige Angaben werden
 * ignoriert; Ende zwei Stunden nach Beginn (am selben Tag, höchstens 23:59).
 */
function prefill(params: RawSearchParams, nextWeek: string) {
  const defaults = newEventFormDefaults(nextWeek);
  const title = param(params, "titel")?.trim().slice(0, 200);
  const date = param(params, "datum");
  const time = param(params, "uhrzeit");
  if (title) defaults.title = title;
  if (date && DATE_RE.test(date)) {
    defaults.startDate = date;
    defaults.endDate = date;
  }
  if (time && TIME_RE.test(time)) {
    const [hour, minute] = time.split(":").map(Number) as [number, number];
    defaults.startTime = time;
    defaults.endTime =
      hour + 2 <= 23
        ? `${String(hour + 2).padStart(2, "0")}:${String(minute).padStart(2, "0")}`
        : "23:59";
  }
  return defaults;
}

export default async function NewEventPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const params = await searchParams;
  const ctx = await requirePageContext();
  if (!can(ctx, "events:create")) return <NoAccess what="das Erstellen von Veranstaltungen" />;
  const options = await getEventFormOptions(ctx);
  const nextWeek = toDateInputValue(addBerlinDays(new Date(), 7));

  return (
    <PageStack>
      <BackLink href="/veranstaltungen">Alle Veranstaltungen</BackLink>
      <PageHeader
        title="Neue Veranstaltung"
        description="Die Veranstaltung wird zunächst als Entwurf gespeichert und ist erst nach dem Veröffentlichen für Mitglieder sichtbar."
      />
      <EventForm
        mode="create"
        departments={options.departments}
        members={options.members}
        departmentRequired={options.departmentRequired}
        defaultValues={prefill(params, nextWeek)}
      />
    </PageStack>
  );
}
