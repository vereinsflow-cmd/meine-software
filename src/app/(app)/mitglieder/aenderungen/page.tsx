import type { Metadata } from "next";
import Link from "next/link";
import { UserRoundPenIcon } from "lucide-react";
import { BackLink } from "@/components/shared/back-link";
import { EmptyState } from "@/components/shared/empty-state";
import { NoAccess } from "@/components/shared/no-access";
import { PageHeader } from "@/components/shared/page-header";
import { PageStack } from "@/components/shared/page-section";
import { ToneBadge } from "@/components/shared/status-badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime } from "@/lib/dates";
import { ChangeList } from "@/modules/members/components/change-list";
import { ChangeRequestDecision } from "@/modules/members/components/change-request-forms";
import {
  canHandleChangeRequests,
  listPendingChangeRequests,
} from "@/modules/members/change-requests";
import { requirePageContext } from "@/server/tenancy/context";

export const metadata: Metadata = { title: "Änderungsanträge" };

/**
 * Änderungsanträge der Mitglieder (ADR-0029): alt → neu, übernehmen oder ablehnen. Kontaktdaten sieht, wer Mitglieder ändern
 * darf (im eigenen Bereich), Kontowechsel, wer Finanzen verwaltet. Eigene Anträge entscheidet immer jemand anderes.
 */
export default async function ChangeRequestsPage() {
  const ctx = await requirePageContext();
  if (!canHandleChangeRequests(ctx)) return <NoAccess what="die Änderungsanträge" />;
  const requests = await listPendingChangeRequests(ctx);
  return (
    <PageStack>
      <BackLink href="/mitglieder">Mitglieder</BackLink>
      <PageHeader
        title="Änderungsanträge"
        description="Mitglieder haben ihre Daten geändert. Prüfe die Angaben und übernimm sie oder lehne sie mit Begründung ab."
      />
      {requests.length === 0 ? (
        <EmptyState
          icon={<UserRoundPenIcon />}
          title="Keine offenen Anträge"
          description="Neue Anträge erscheinen hier. Du bekommst dazu eine Benachrichtigung."
        />
      ) : (
        <div className="grid max-w-4xl gap-4">
          {requests.map((request) => (
            <Card key={request.id} id={`antrag-${request.id}`}>
              <CardHeader>
                <CardTitle
                  role="heading"
                  aria-level={2}
                  className="flex flex-wrap items-center gap-2"
                >
                  <Link
                    href={`/mitglieder/${request.memberId}`}
                    className="underline-offset-4 hover:underline"
                  >
                    {request.memberName}
                  </Link>
                  <ToneBadge tone={request.kind === "BANK" ? "info" : "neutral"}>
                    {request.kind === "BANK" ? "Kontowechsel" : "Kontaktdaten"}
                  </ToneBadge>
                </CardTitle>
                <p className="text-sm text-muted-foreground">
                  Eingegangen am {formatDateTime(request.createdAt)} Uhr
                </p>
              </CardHeader>
              <CardContent className="grid gap-4">
                {request.kind === "BANK" ? (
                  <dl className="grid gap-1 text-sm sm:grid-cols-[minmax(0,12rem)_1fr] sm:gap-x-4">
                    <dt className="font-medium">Bisheriges Mandat</dt>
                    <dd>
                      {request.currentMandate
                        ? `${request.currentMandate.reference} (${request.currentMandate.ibanMasked})`
                        : "keines"}
                    </dd>
                    <dt className="font-medium">Neues Konto</dt>
                    <dd>
                      {request.ibanMasked} – {request.accountHolder}
                    </dd>
                    <dt className="font-medium">Zustimmung</dt>
                    <dd>
                      {request.consentedAt ? `${formatDateTime(request.consentedAt)} Uhr` : "–"}
                      {request.consentVersion ? ` (Text Fassung ${request.consentVersion})` : ""}
                    </dd>
                  </dl>
                ) : (
                  <ChangeList changes={request.changes} />
                )}
                <ChangeRequestDecision
                  id={request.id}
                  memberName={request.memberName}
                  bank={request.kind === "BANK"}
                />
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </PageStack>
  );
}
