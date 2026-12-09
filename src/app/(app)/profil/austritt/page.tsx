import type { Metadata } from "next";
import { LogOutIcon } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { BackLink } from "@/components/shared/back-link";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { PageSection, PageStack } from "@/components/shared/page-section";
import { ToneBadge } from "@/components/shared/status-badge";
import { formatCalendarDate, formatDateTime } from "@/lib/dates";
import {
  DeclareResignationForm,
  WithdrawResignationButton,
} from "@/modules/members/components/resignation-forms";
import { getMyResignation } from "@/modules/members/resignation";
import { requirePageContext } from "@/server/tenancy/context";

export const metadata: Metadata = { title: "Austritt erklären" };

/**
 * Austritt selbst erklären (ADR-0026): zeigt das berechnete Austrittsdatum, nimmt die Erklärung entgegen und zeigt danach
 * den Stand (eingegangen, bestätigt) – mit „Zurücknehmen“, solange der Verein noch nicht bestätigt hat.
 */
export default async function ResignationPage() {
  const ctx = await requirePageContext();
  const mine = await getMyResignation(ctx);

  const header = (
    <>
      <BackLink href="/profil">Mein Profil</BackLink>
      <PageHeader title="Austritt erklären" description={mine?.memberName} />
    </>
  );
  if (!mine || (!mine.enabled && !mine.current))
    return (
      <PageStack>
        {header}
        <EmptyState
          icon={<LogOutIcon />}
          title="Austritt bitte beim Vorstand"
          description="Dein Verein nimmt den Austritt nicht in der App entgegen. Bitte wende dich schriftlich an den Vorstand."
        />
      </PageStack>
    );

  const current = mine.current;
  return (
    <PageStack>
      {header}
      {current ? (
        <PageSection title="Deine Erklärung">
          <Card className="max-w-3xl">
            <CardContent className="grid gap-3 text-sm">
              <p>
                {current.status === "PENDING" ? (
                  <ToneBadge tone="warning">eingegangen, noch nicht bestätigt</ToneBadge>
                ) : (
                  <ToneBadge tone="success">vom Verein bestätigt</ToneBadge>
                )}
              </p>
              <dl className="grid gap-1 sm:grid-cols-[auto_1fr] sm:gap-x-4">
                <dt className="text-muted-foreground">Erklärt am</dt>
                <dd className="font-medium tabular-nums">
                  {formatDateTime(current.declaredAt)} Uhr
                </dd>
                <dt className="text-muted-foreground">Mitgliedschaft endet mit dem</dt>
                <dd className="font-medium tabular-nums">
                  {formatCalendarDate(current.effectiveOn)}
                </dd>
                <dt className="text-muted-foreground">Regel</dt>
                <dd>Austritt {current.rule}</dd>
                {current.reason && (
                  <>
                    <dt className="text-muted-foreground">Dein Grund</dt>
                    <dd className="break-words whitespace-pre-line">{current.reason}</dd>
                  </>
                )}
              </dl>
              {current.status === "PENDING" && (
                <div className="grid gap-2">
                  <p className="text-muted-foreground">
                    Du hast es dir anders überlegt? Solange der Verein nicht bestätigt hat, kannst
                    du die Erklärung zurücknehmen.
                  </p>
                  <div>
                    <WithdrawResignationButton />
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </PageSection>
      ) : mine.alreadyLeft ? (
        <EmptyState
          icon={<LogOutIcon />}
          title="Austritt schon eingetragen"
          description="Für dich ist bereits ein Austritt eingetragen. Bei Fragen hilft der Vorstand."
        />
      ) : (
        <PageSection title="So gilt der Austritt">
          <Card className="max-w-3xl">
            <CardContent className="grid gap-4 text-sm">
              <p>
                In deinem Verein gilt der Austritt {mine.rule}. Wenn du heute erklärst, endet deine
                Mitgliedschaft mit dem{" "}
                <strong className="tabular-nums">
                  {formatCalendarDate(mine.previewEffectiveOn)}
                </strong>
                . Bis dahin bleibst du Mitglied.
              </p>
              {mine.note && (
                <p className="rounded-lg bg-muted p-3 break-words whitespace-pre-line">
                  <span className="font-medium">Hinweis des Vereins: </span>
                  {mine.note}
                </p>
              )}
              <p className="text-muted-foreground">
                Du bekommst sofort eine Eingangsbestätigung per E-Mail und hier in der App. Der
                Verein bestätigt den Austritt danach.
              </p>
              <DeclareResignationForm
                effectiveLabel={formatCalendarDate(mine.previewEffectiveOn)}
              />
            </CardContent>
          </Card>
        </PageSection>
      )}
    </PageStack>
  );
}
