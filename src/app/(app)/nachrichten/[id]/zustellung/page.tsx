import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MailIcon, PrinterIcon, SmartphoneIcon, TagIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { BackLink } from "@/components/shared/back-link";
import { DescriptionList } from "@/components/shared/description-list";
import { NoAccess } from "@/components/shared/no-access";
import { PageHeader } from "@/components/shared/page-header";
import { PageStack } from "@/components/shared/page-section";
import { formatDateTime } from "@/lib/dates";
import { chatKeyOf } from "@/modules/messages/chat-format";
import { getDeliveryOverview } from "@/modules/messages/offline";
import { isAppError } from "@/server/errors";
import { can } from "@/server/permissions/policy";
import { requirePageContext } from "@/server/tenancy/context";

export const metadata: Metadata = { title: "Zustellung" };

const people = (n: number) => `${n} ${n === 1 ? "Person" : "Personen"}`;

/**
 * Zustellübersicht einer gesendeten Nachricht (ADR-0031): in der App, per E-Mail (zugestellt/fehlgeschlagen), per Brief
 * und wer nicht erreichbar ist. Ohne Öffnungs-Tracking – „zugestellt“ heißt: an den Mailserver übergeben.
 */
export default async function DeliveryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requirePageContext();
  if (!can(ctx, "messages:send")) return <NoAccess what="die Zustellung" />;
  const overview = await getDeliveryOverview(ctx, id).catch((error: unknown) => {
    if (isAppError(error) && error.code === "NOT_FOUND") return null;
    throw error;
  });
  if (!overview) notFound();
  const { app, email, letters, skipped, unreachable } = overview;
  const chat = chatKeyOf({
    audience: overview.message.audience,
    departmentId: overview.departmentId,
    eventId: overview.eventId,
  });
  const emailTotal = email.pending + email.sent + email.failed + email.notSent;

  return (
    <PageStack>
      <BackLink href={`/nachrichten?chat=${chat}#nachricht-${overview.message.id}`}>
        Zum Chat
      </BackLink>
      <PageHeader
        title={`Zustellung: ${overview.message.subject}`}
        description={
          overview.message.sentAt
            ? `Gesendet am ${formatDateTime(overview.message.sentAt)} Uhr`
            : undefined
        }
      />
      <div className="grid max-w-3xl gap-4">
        <Card>
          <CardHeader>
            <CardTitle role="heading" aria-level={2}>
              Überblick
            </CardTitle>
          </CardHeader>
          <CardContent>
            <DescriptionList
              items={[
                {
                  label: "In der App",
                  value: (
                    <span className="inline-flex items-center gap-1.5">
                      <SmartphoneIcon className="size-4" aria-hidden="true" />
                      {people(app.total)} · {app.read} gelesen
                    </span>
                  ),
                },
                {
                  label: "Per E-Mail",
                  value: (
                    <span className="inline-flex flex-wrap items-center gap-1.5">
                      <MailIcon className="size-4" aria-hidden="true" />
                      {people(emailTotal)}: {email.sent} zugestellt
                      {email.pending > 0 && `, ${email.pending} in Warteschlange`}
                      {email.failed > 0 && `, ${email.failed} fehlgeschlagen`}
                      {email.notSent > 0 && `, ${email.notSent} nicht gesendet`}
                    </span>
                  ),
                },
                {
                  label: "Per Brief",
                  value: (
                    <span className="inline-flex items-center gap-1.5">
                      <PrinterIcon className="size-4" aria-hidden="true" />
                      {people(letters)}
                    </span>
                  ),
                },
                {
                  label: "Nicht erreichbar",
                  value: `${people(unreachable.length)}${skipped > 0 ? ` · ${skipped} ausgelassen (Weg abgeschaltet)` : ""}`,
                },
              ]}
            />
            <p className="mt-4 text-xs text-muted-foreground">
              „Zugestellt“ heißt: an den Mailserver übergeben. Ob jemand die E-Mail öffnet, wird
              nicht erfasst. „Nicht gesendet“: inzwischen abbestellt oder ohne Adresse.
            </p>
          </CardContent>
        </Card>

        {letters > 0 && (
          <Card>
            <CardHeader>
              <CardTitle role="heading" aria-level={2}>
                Briefe drucken
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3">
              {overview.canPrint ? (
                <div className="flex flex-wrap gap-2">
                  <Button asChild>
                    <Link href={`/nachrichten/${overview.message.id}/briefe`}>
                      <PrinterIcon /> Serienbrief öffnen
                    </Link>
                  </Button>
                  <Button asChild variant="outline">
                    <Link href={`/nachrichten/${overview.message.id}/etiketten`}>
                      <TagIcon /> Etiketten
                    </Link>
                  </Button>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Briefe druckt, wer Anschriften der Mitglieder sehen darf (z. B. die
                  Geschäftsstelle).
                </p>
              )}
            </CardContent>
          </Card>
        )}

        {unreachable.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle role="heading" aria-level={2}>
                Nicht erreichbar
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-2">
              <p className="text-sm text-muted-foreground">
                Ohne E-Mail-Adresse und ohne vollständige Anschrift. Bitte auf anderem Weg
                informieren oder die Daten ergänzen.
              </p>
              <ul className="grid gap-1 text-sm">
                {unreachable.map((person) => (
                  <li key={person.memberId}>
                    <Link
                      href={`/mitglieder/${person.memberId}`}
                      className="text-primary underline-offset-4 hover:underline"
                    >
                      {person.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        )}
      </div>
    </PageStack>
  );
}
