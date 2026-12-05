import type { Metadata } from "next";
import { AREA_ICON } from "@/components/shared/area-icons";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { PageSection, PageStack } from "@/components/shared/page-section";
import { Button } from "@/components/ui/button";
import { CARD_SURFACE } from "@/components/ui/surface";
import { cn } from "@/lib/utils";
import { attentionOrder } from "@/modules/platform/club-state";
import {
  ClubRowActions,
  CreateClubDialog,
  ReinviteDialog,
} from "@/modules/platform/components/platform-controls";
import { StateDot } from "@/modules/platform/components/state-dot";
import { clubLine, clubTask, platformFootnote, platformSummary } from "@/modules/platform/display";
import { INVITATION_TTL_DAYS } from "@/server/auth/invitations";
import { getPlatformStats, listPlatformClubs } from "@/server/platform/clubs";
import { requirePlatformAdminPage } from "@/server/tenancy/context";

export const metadata: Metadata = { title: "Systemadministration" };

/**
 * Systemadministration als „Ruhige Liste“ (Entwurf 1, 05.12.2026): ein Satz mit den Zahlen der Plattform statt sechs
 * Kacheln, darüber „Das steht an“ (Einladungen, die abgelaufen oder noch offen sind – mit „Neu einladen“), darunter jeder
 * Verein als Zeile mit seinem Stand in Worten. Die folgenreiche Aktion „Deaktivieren“ steckt im Menü „⋯“.
 * Datenschutz: nur Zähler und Vereinsstammdaten, keine Mitgliederdaten (server/platform/clubs.ts).
 */
export default async function SystemPage() {
  const user = await requirePlatformAdminPage();
  const [stats, clubs] = await Promise.all([getPlatformStats(user), listPlatformClubs(user)]);

  // „Das steht an“: nur, wo die Plattformverwaltung selbst etwas tun kann (erster Administrator fehlt noch).
  const tasks = clubs
    .flatMap((club) => {
      const task = club.canReinvite ? clubTask(club) : null;
      return task ? [{ club, task }] : [];
    })
    .sort((a, b) => attentionOrder(a.club.state) - attentionOrder(b.club.state));

  return (
    <PageStack>
      <PageHeader
        title="Vereine"
        description={platformSummary(stats)}
        actions={<CreateClubDialog validDays={INVITATION_TTL_DAYS} />}
      />

      {tasks.length > 0 && (
        <PageSection title="Das steht an">
          <ul className={cn(CARD_SURFACE, "divide-y px-4")}>
            {tasks.map(({ club, task }) => (
              <li key={club.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                <p className="min-w-0 flex-1 basis-full text-sm sm:basis-0">
                  <StateDot tone={task.tone} className="mr-2.5" />
                  <span className="font-semibold">{club.name}:</span> {task.text}
                </p>
                <ReinviteDialog
                  club={{
                    id: club.id,
                    name: club.name,
                    lastEmail: club.adminInvitation?.email ?? null,
                  }}
                  title={task.actionLabel}
                  validDays={INVITATION_TTL_DAYS}
                  trigger={
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={`${task.actionLabel}: ${club.name}`}
                    >
                      {task.actionLabel}
                    </Button>
                  }
                />
              </li>
            ))}
          </ul>
        </PageSection>
      )}

      <PageSection title="Alle Vereine">
        {clubs.length === 0 ? (
          <EmptyState
            icon={<AREA_ICON.system />}
            title="Noch kein Verein"
            description="Lege den ersten Verein an. Sein Administrator bekommt eine Einladung per E-Mail und richtet den Verein danach selbst ein."
            action={
              <CreateClubDialog
                validDays={INVITATION_TTL_DAYS}
                trigger={<Button variant="outline">Ersten Verein anlegen</Button>}
              />
            }
          />
        ) : (
          <ul className={cn(CARD_SURFACE, "divide-y px-4")}>
            {clubs.map((club) => {
              const line = clubLine(club);
              const task = club.canReinvite ? clubTask(club) : null;
              return (
                <li
                  key={club.id}
                  className={cn(
                    "flex items-start gap-3 py-3.5",
                    // „Reaktivieren“ ist breiter als „⋯“: am Handy unter den Text statt daneben.
                    !club.active && "max-sm:flex-col max-sm:gap-2",
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <p
                      className={cn(
                        "font-semibold break-words",
                        !club.active && "text-muted-foreground",
                      )}
                    >
                      {club.name}
                      {club.city && (
                        <span className="ml-2 text-sm font-normal text-muted-foreground">
                          {club.city}
                        </span>
                      )}
                    </p>
                    <p className="mt-0.5 text-sm break-words text-muted-foreground">
                      <StateDot tone={line.tone} className="mr-1.5" />
                      <span className="font-medium text-foreground">{line.label}</span>
                      {line.details.map((detail) => (
                        <span key={detail}> · {detail}</span>
                      ))}
                    </p>
                  </div>
                  <div className="shrink-0">
                    <ClubRowActions
                      club={{
                        id: club.id,
                        name: club.name,
                        active: club.active,
                        lastEmail: club.adminInvitation?.email ?? null,
                        reinviteLabel: task?.actionLabel ?? null,
                      }}
                      validDays={INVITATION_TTL_DAYS}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </PageSection>

      <p className="text-xs text-muted-foreground">{platformFootnote(stats)}</p>
    </PageStack>
  );
}
