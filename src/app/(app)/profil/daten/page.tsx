import type { Metadata } from "next";
import { UserRoundPenIcon } from "lucide-react";
import { BackLink } from "@/components/shared/back-link";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { PageSection, PageStack } from "@/components/shared/page-section";
import { ToneBadge } from "@/components/shared/status-badge";
import { Card, CardContent } from "@/components/ui/card";
import { readSelfServiceSettings } from "@/lib/change-requests";
import { formatDateTime } from "@/lib/dates";
import { GENDER_LABEL } from "@/lib/labels";
import { ChangeList } from "@/modules/members/components/change-list";
import {
  BankChangeForm,
  ContactRequestForm,
  WithdrawChangeRequestButton,
} from "@/modules/members/components/change-request-forms";
import { getMyMemberData, type ChangeRequestView } from "@/modules/members/change-requests";
import { requirePageContext } from "@/server/tenancy/context";
import type { Gender } from "@/generated/prisma/enums";

export const metadata: Metadata = { title: "Meine Mitgliedsdaten" };

const STATUS = {
  APPROVED: { tone: "success", label: "übernommen" },
  REJECTED: { tone: "danger", label: "abgelehnt" },
  WITHDRAWN: { tone: "neutral", label: "zurückgenommen" },
  PENDING: { tone: "warning", label: "wartet auf den Verein" },
} as const;

/** Werte im Antrag lesbar (Geschlecht ausgeschrieben). */
const readable = (request: ChangeRequestView) =>
  Object.fromEntries(
    Object.entries(request.changes).map(([key, c]) => [
      key,
      key === "gender"
        ? {
            ...c,
            from: c.from ? GENDER_LABEL[c.from as Gender] : null,
            to: c.to ? GENDER_LABEL[c.to as Gender] : null,
          }
        : c,
    ]),
  );

/**
 * Meine Mitgliedsdaten (ADR-0029): eigene Angaben im Verein ansehen, Änderung beantragen, Kontowechsel für die Lastschrift.
 * Der Verein gibt frei; offene Anträge kann das Mitglied zurücknehmen.
 */
export default async function MyMemberDataPage() {
  const ctx = await requirePageContext();
  const [data, club] = await Promise.all([
    getMyMemberData(ctx),
    ctx.db.club.findFirstOrThrow({ select: { settings: true } }),
  ]);
  const header = (
    <>
      <BackLink href="/profil">Mein Profil</BackLink>
      <PageHeader
        title="Meine Mitgliedsdaten"
        description="Deine Angaben im Verein. Änderungen prüft der Verein, bevor sie gelten."
      />
    </>
  );
  if (!data)
    return (
      <PageStack>
        {header}
        <EmptyState
          icon={<UserRoundPenIcon />}
          title="Kein Mitgliedsprofil"
          description="Dein Zugang ist mit keinem Mitglied verknüpft. Bitte wende dich an die Vereinsverwaltung."
        />
      </PageStack>
    );
  const autoApply = readSelfServiceSettings(club.settings).autoApplyContact;
  const pending = [data.pendingContact, data.pendingBank].filter(
    (r): r is ChangeRequestView => r !== null,
  );

  return (
    <PageStack>
      {header}
      {pending.length > 0 && (
        <PageSection title="Offene Anträge">
          <div className="grid max-w-3xl gap-4">
            {pending.map((request) => (
              <Card key={request.id}>
                <CardContent className="grid gap-3">
                  <p className="flex flex-wrap items-center gap-2 text-sm">
                    <ToneBadge tone="warning">wartet auf den Verein</ToneBadge>
                    <span className="text-muted-foreground">
                      {request.kind === "BANK" ? "Kontowechsel" : "Änderung"} vom{" "}
                      {formatDateTime(request.createdAt)} Uhr
                    </span>
                  </p>
                  {request.kind === "BANK" ? (
                    <p className="text-sm">
                      Neues Konto: {request.ibanMasked} ({request.accountHolder})
                    </p>
                  ) : (
                    <ChangeList changes={readable(request)} />
                  )}
                  <div>
                    <WithdrawChangeRequestButton id={request.id} />
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </PageSection>
      )}

      <PageSection title="Anschrift und Kontakt">
        <Card className="max-w-3xl">
          <CardContent>
            {data.pendingContact ? (
              <p className="text-sm text-muted-foreground">
                Solange dein Antrag offen ist, kannst du keinen weiteren stellen. Nimm ihn zurück,
                wenn du etwas ändern möchtest.
              </p>
            ) : (
              <ContactRequestForm
                values={data.values}
                customFields={data.customFields}
                autoApply={autoApply}
              />
            )}
          </CardContent>
        </Card>
      </PageSection>

      {data.customFields.some((f) => !f.editable) && (
        <PageSection title="Weitere Angaben">
          <Card className="max-w-3xl">
            <CardContent>
              <dl className="grid gap-1 text-sm sm:grid-cols-[auto_1fr] sm:gap-x-4">
                {data.customFields
                  .filter((f) => !f.editable)
                  .map((f) => (
                    <div key={f.id} className="contents">
                      <dt className="font-medium">{f.label}</dt>
                      <dd>{f.display}</dd>
                    </div>
                  ))}
              </dl>
              <p className="mt-3 text-sm text-muted-foreground">Diese Angaben pflegt der Verein.</p>
            </CardContent>
          </Card>
        </PageSection>
      )}

      {data.bank && (
        <PageSection title="Kontowechsel für die Lastschrift">
          <Card className="max-w-3xl">
            <CardContent className="grid gap-3">
              <p className="text-sm">
                {data.bank.currentMandate
                  ? `Bisher: ${data.bank.currentMandate.ibanMasked} (Mandat ${data.bank.currentMandate.reference}).`
                  : "Für dich ist noch kein Lastschriftmandat eingetragen."}{" "}
                Für ein neues Konto braucht der Verein ein neues Mandat. Sobald er es übernimmt,
                endet das bisherige.
              </p>
              {data.pendingBank ? (
                <p className="text-sm text-muted-foreground">
                  Dein Kontowechsel ist eingegangen und wartet auf den Verein.
                </p>
              ) : (
                <BankChangeForm consentText={data.bank.consentText} />
              )}
            </CardContent>
          </Card>
        </PageSection>
      )}

      {data.recent.length > 0 && (
        <PageSection title="Frühere Anträge">
          <ul className="grid max-w-3xl gap-2 text-sm">
            {data.recent.map((request) => (
              <li key={request.id} className="flex flex-wrap items-center gap-2">
                <ToneBadge tone={STATUS[request.status].tone}>
                  {STATUS[request.status].label}
                </ToneBadge>
                <span>
                  {request.kind === "BANK" ? "Kontowechsel" : "Änderung"} vom{" "}
                  {formatDateTime(request.createdAt)} Uhr
                  {request.rejectionReason ? ` – Begründung: ${request.rejectionReason}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </PageSection>
      )}
    </PageStack>
  );
}
