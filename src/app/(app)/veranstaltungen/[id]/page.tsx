import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarPlusIcon, MapPinIcon, PrinterIcon, UserCheckIcon } from "lucide-react";
import { AREA_ICON } from "@/components/shared/area-icons";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { DescriptionList } from "@/components/shared/description-list";
import { EventStatusBadge, ToneBadge } from "@/components/shared/status-badge";
import { PageHeader } from "@/components/shared/page-header";
import { PageStack } from "@/components/shared/page-section";
import { BackLink } from "@/components/shared/back-link";
import { formatDateLong, formatDateTime, formatTimeRange } from "@/lib/dates";
import { EVENT_TYPE_LABEL } from "@/lib/labels";
import { phoneHref } from "@/lib/phone";
import { EventDocumentsCard } from "@/modules/documents/components/event-documents-card";
import { getEventAttendanceSummary } from "@/modules/events/attendance";
import { EventActions } from "@/modules/events/components/event-actions";
import { ParticipantsPanel } from "@/modules/events/components/participants-panel";
import { RsvpPanel } from "@/modules/events/components/rsvp-panel";
import { listParticipantCandidates, listParticipants } from "@/modules/events/participants";
import { countSeriesDrafts, getEvent } from "@/modules/events/service";
import { EventTasksCard } from "@/modules/tasks/components/event-tasks-card";
import { isAppError } from "@/server/errors";
import { requirePageContext } from "@/server/tenancy/context";

export const metadata: Metadata = { title: "Veranstaltung" };

export default async function EventDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requirePageContext();

  const event = await getEvent(ctx, id).catch((error: unknown) => {
    if (isAppError(error) && error.code === "NOT_FOUND") return null;
    throw error;
  });
  if (!event) notFound();

  const participants = await listParticipants(ctx, id);
  const candidates =
    participants && event.can.manageParticipants
      ? await listParticipantCandidates(ctx, id).catch(() => [])
      : [];
  // Anwesenheit (nur für Veranstalter): sichtbar, sobald erfasst werden kann oder schon erfasst wurde – bei Trainings auch
  // vorher mit dem Hinweis, ab wann es geht. Für Feste o. Ä. in der Zukunft bleibt die Karte ruhig.
  const attendanceInfo = await getEventAttendanceSummary(ctx, {
    id: event.id,
    status: event.status,
    startsAt: event.startsAt,
    departmentId: event.department?.id ?? null,
  });
  const showAttendance =
    attendanceInfo !== null &&
    (attendanceInfo.total > 0 ||
      attendanceInfo.window.open ||
      (event.type === "TRAINING" && event.status === "PUBLISHED"));
  const full = event.maxParticipants !== null && event.acceptedCount >= event.maxParticipants;
  const openShifts = event.shiftSummary.required - event.shiftSummary.filled;
  const whenLong = event.allDay ? "ganztägig" : formatTimeRange(event.startsAt, event.endsAt);

  // Karten der Seitenspalte. Am Handy stehen sie an anderer Stelle als am Desktop und werden deshalb unten zweimal
  // eingesetzt; je nach Breite ist genau eine Fassung zu sehen, die andere ist per `display: none` ausgeblendet (auch
  // für Screenreader und Tastatur). Darum keine festen `id`s darin – sie stünden sonst doppelt im Dokument.
  const participation = event.can.participate && event.status !== "DRAFT" && (
    <Card>
      <CardHeader>
        <CardTitle role="heading" aria-level={2}>
          Deine Teilnahme
        </CardTitle>
        <CardDescription>
          {event.registrationRequired ? "Anmeldung erforderlich" : "Anmeldung optional"}
          {event.registrationDeadline && ` bis ${formatDateTime(event.registrationDeadline)} Uhr`}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <RsvpPanel
          eventId={id}
          myStatus={event.myStatus}
          open={event.registration.open}
          reason={event.registration.reason}
          full={full}
          waitlistEnabled={event.waitlistEnabled}
        />
      </CardContent>
    </Card>
  );

  const participantCount = (
    <Card>
      <CardHeader>
        <CardTitle role="heading" aria-level={2}>
          Teilnehmerzahl
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-1 text-sm">
        <p>
          <span className="text-2xl font-semibold tabular-nums">{event.acceptedCount}</span>
          {event.maxParticipants !== null && (
            <span className="text-muted-foreground"> von {event.maxParticipants} Plätzen</span>
          )}
        </p>
        {event.waitlistCount > 0 && (
          <p className="text-muted-foreground">{event.waitlistCount} auf der Warteliste</p>
        )}
        {full && (
          <ToneBadge tone="warning" className="w-fit">
            Ausgebucht
          </ToneBadge>
        )}
        {showAttendance && attendanceInfo && (
          // Anwesenheit ist getrennt von Zu- und Absagen: Wer abgesagt hat, kann trotzdem da gewesen sein.
          <div className="mt-3 grid gap-2 border-t pt-3">
            <h3 className="font-medium">Anwesenheit</h3>
            {attendanceInfo.total > 0 ? (
              <p>
                Anwesend:{" "}
                <span className="font-semibold tabular-nums">{attendanceInfo.counts.present}</span>{" "}
                von <span className="tabular-nums">{attendanceInfo.total}</span>
                {attendanceInfo.counts.excused > 0 && (
                  <span className="text-muted-foreground">
                    {" "}
                    · {attendanceInfo.counts.excused} entschuldigt
                  </span>
                )}
              </p>
            ) : (
              <p className="text-muted-foreground">Noch nicht erfasst.</p>
            )}
            {attendanceInfo.window.open || attendanceInfo.total > 0 ? (
              <Button asChild variant="outline" className="w-fit">
                <Link href={`/veranstaltungen/${id}/anwesenheit`}>
                  <UserCheckIcon />{" "}
                  {attendanceInfo.window.open ? "Anwesenheit erfassen" : "Anwesenheit ansehen"}
                </Link>
              </Button>
            ) : (
              <p className="text-muted-foreground">
                {event.status === "PUBLISHED"
                  ? `Erfassen geht ab ${formatDateTime(attendanceInfo.window.opensAt)} Uhr.`
                  : attendanceInfo.window.reason}
              </p>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );

  const helpers = (
    <Card>
      <CardHeader>
        <CardTitle role="heading" aria-level={2}>
          Helfer
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3 text-sm">
        {event.shiftSummary.shifts === 0 ? (
          <p className="text-muted-foreground">
            Für diese Veranstaltung sind keine Helferschichten geplant.
          </p>
        ) : (
          <p>
            <span className="text-2xl font-semibold tabular-nums">{event.shiftSummary.filled}</span>
            <span className="text-muted-foreground">
              {" "}
              von {event.shiftSummary.required} Helfern in {event.shiftSummary.shifts}{" "}
              {event.shiftSummary.shifts === 1 ? "Schicht" : "Schichten"}
            </span>
          </p>
        )}
        {openShifts > 0 && event.status === "PUBLISHED" && (
          <ToneBadge tone="warning" className="w-fit">
            {openShifts} {openShifts === 1 ? "Platz" : "Plätze"} noch frei
          </ToneBadge>
        )}
        <Button asChild variant="outline">
          <Link href={`/helferplanung/${id}`}>
            <AREA_ICON.helferplanung />{" "}
            {event.can.manageShifts ? "Helferplanung öffnen" : "Schichten ansehen"}
          </Link>
        </Button>
      </CardContent>
    </Card>
  );

  // Entwurf einer Terminserie: „Veröffentlichen“ bietet an, alle Entwürfe der Serie auf einmal zu veröffentlichen.
  const seriesDrafts =
    event.status === "DRAFT" && event.seriesId && event.can.publish
      ? await countSeriesDrafts(ctx, event.seriesId)
      : 0;

  return (
    <PageStack>
      <BackLink href="/veranstaltungen">Alle Veranstaltungen</BackLink>
      <PageHeader
        title={event.title}
        description={
          <span className="flex flex-wrap items-center gap-2">
            {formatDateLong(event.startsAt)} · {whenLong}
            <EventStatusBadge status={event.status} />
            <ToneBadge tone="neutral">{EVENT_TYPE_LABEL[event.type]}</ToneBadge>
            {event.visibility === "PUBLIC" && <ToneBadge tone="info">Öffentlich</ToneBadge>}
          </span>
        }
        actions={
          <EventActions
            id={id}
            title={event.title}
            status={event.status}
            can={event.can}
            seriesDrafts={seriesDrafts}
          />
        }
      />

      {event.status === "CANCELLED" && (
        <Alert variant="destructive">
          <AlertTitle>Diese Veranstaltung wurde abgesagt</AlertTitle>
          <AlertDescription>{event.cancelReason}</AlertDescription>
        </Alert>
      )}

      {/*
        Ab lg zwei Spalten: links Details und alles Weitere, rechts Teilnahme, Teilnehmerzahl und Helfer – jede Spalte
        stapelt ihre Karten für sich. Schmaler (Handy, Tablet) steht alles in einer Spalte, zuerst das, was der Einzelne
        tun will: Teilnahme, dann Details, Helfer und Teilnehmerzahl, danach der Rest. Die Karten der Seitenspalte
        stehen dort als eigene Fassung an ihrem Platz (`lg:hidden`), die Seitenspalte selbst erscheint erst ab lg. Nur
        umsortieren (`order`) reicht nicht: Tastatur und Screenreader folgten weiter der alten Reihenfolge. Ein
        gemeinsames Raster würde die Zeilen beider Spalten koppeln und am Desktop Lücken reißen.
      */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="grid content-start gap-6 lg:col-span-2">
          {participation && <div className="lg:hidden">{participation}</div>}

          <Card>
            <CardHeader>
              <CardTitle role="heading" aria-level={2}>
                Details
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-5">
              {event.description && (
                <p className="text-sm whitespace-pre-wrap">{event.description}</p>
              )}
              <DescriptionList
                items={[
                  { label: "Beginn", value: `${formatDateTime(event.startsAt)} Uhr` },
                  { label: "Ende", value: `${formatDateTime(event.endsAt)} Uhr` },
                  {
                    label: "Ort",
                    value: (event.locationName || event.address) && (
                      <span className="inline-flex items-start gap-1">
                        <MapPinIcon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                        <span>
                          {event.locationName}
                          {event.address && (
                            <span className="block text-muted-foreground">{event.address}</span>
                          )}
                        </span>
                      </span>
                    ),
                  },
                  { label: "Abteilung", value: event.department?.name ?? "Ganzer Verein" },
                  { label: "Zielgruppe", value: event.targetAudience },
                  {
                    label: "Ansprechpartner",
                    value: event.contact.name && (
                      <span>
                        {event.contact.name}
                        {event.contact.email && (
                          <a
                            className="block text-primary underline-offset-4 hover:underline"
                            href={`mailto:${event.contact.email}`}
                          >
                            {event.contact.email}
                          </a>
                        )}
                        {event.contact.phone && (
                          <a
                            className="block text-primary underline-offset-4 hover:underline"
                            href={phoneHref(event.contact.phone)}
                          >
                            {event.contact.phone}
                          </a>
                        )}
                      </span>
                    ),
                  },
                ]}
              />
              {event.status !== "DRAFT" && (
                <Button asChild variant="outline" size="sm" className="w-fit">
                  <a href={`/api/calendar/event/${id}`} download>
                    <CalendarPlusIcon /> Zum Kalender hinzufügen (.ics)
                  </a>
                </Button>
              )}
            </CardContent>
          </Card>

          {/* Ab 640 px stehen die beiden kurzen Karten nebeneinander. */}
          <div className="grid gap-6 sm:grid-cols-2 lg:hidden">
            {helpers}
            {participantCount}
          </div>

          {event.internalNotes && (
            <Card>
              <CardHeader>
                <CardTitle role="heading" aria-level={2}>
                  Interne Notizen
                </CardTitle>
                <CardDescription>Nur für Veranstalter sichtbar.</CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-sm whitespace-pre-wrap">{event.internalNotes}</p>
              </CardContent>
            </Card>
          )}

          <EventTasksCard ctx={ctx} eventId={id} />
          <EventDocumentsCard ctx={ctx} eventId={id} />

          {participants && (
            <section aria-labelledby="event-teilnehmer">
              <Card>
                <CardHeader>
                  <CardTitle id="event-teilnehmer" role="heading" aria-level={2}>
                    Teilnehmer
                  </CardTitle>
                  <CardDescription>
                    {event.acceptedCount} Zusagen
                    {event.maxParticipants !== null ? ` von ${event.maxParticipants}` : ""}
                    {event.waitlistCount > 0 ? ` · ${event.waitlistCount} auf der Warteliste` : ""}
                  </CardDescription>
                  <CardAction>
                    <Button asChild variant="outline" size="sm">
                      <Link href={`/veranstaltungen/${id}/teilnehmer`}>
                        <PrinterIcon /> Teilnehmerliste drucken
                      </Link>
                    </Button>
                  </CardAction>
                </CardHeader>
                <CardContent>
                  <ParticipantsPanel
                    eventId={id}
                    editable={
                      event.can.manageParticipants &&
                      event.status !== "CANCELLED" &&
                      event.status !== "ARCHIVED"
                    }
                    candidates={candidates}
                    rows={participants.map((p) => ({
                      ...p,
                      respondedAt: p.respondedAt.toISOString(),
                    }))}
                  />
                </CardContent>
              </Card>
            </section>
          )}
        </div>

        <div className="hidden content-start gap-6 lg:grid">
          {participation}
          {participantCount}
          {helpers}
        </div>
      </div>
    </PageStack>
  );
}
