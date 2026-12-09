import type { Metadata } from "next";
import Link from "next/link";
import { BadgeCheckIcon } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { BackLink } from "@/components/shared/back-link";
import { EmptyState } from "@/components/shared/empty-state";
import { NoAccess } from "@/components/shared/no-access";
import { PageHeader } from "@/components/shared/page-header";
import { PageStack } from "@/components/shared/page-section";
import { ToneBadge } from "@/components/shared/status-badge";
import { calendarDateToInputValue, formatCalendarDate } from "@/lib/dates";
import { DeleteOfficeButton, OfficeFormDialog } from "@/modules/offices/components/office-controls";
import { emptyOffice } from "@/modules/offices/schemas";
import {
  canManageOffices,
  canSeeOffices,
  listOfficeMemberOptions,
  listOffices,
  type OfficeDto,
} from "@/modules/offices/service";
import { requirePageContext } from "@/server/tenancy/context";

export const metadata: Metadata = { title: "Ämter" };

function TermBadge({ office }: { office: OfficeDto }) {
  if (office.state === "ended") return <ToneBadge tone="danger">Amtszeit abgelaufen</ToneBadge>;
  if (office.state === "ending")
    return (
      <ToneBadge tone="warning">
        Endet {office.daysLeft === 0 ? "heute" : `in ${office.daysLeft} Tagen`}
      </ToneBadge>
    );
  return null;
}

/** Ämter mit Amtszeit (ADR-0027). */
export default async function OfficesPage() {
  const ctx = await requirePageContext();
  if (!canSeeOffices(ctx)) return <NoAccess what="die Ämter" />;
  const manage = canManageOffices(ctx);
  const [offices, members] = await Promise.all([
    listOffices(ctx),
    manage ? listOfficeMemberOptions(ctx) : Promise.resolve([]),
  ]);

  return (
    <PageStack>
      <BackLink href="/mitglieder">Alle Mitglieder</BackLink>
      <PageHeader
        title="Ämter"
        description="Wer im Verein welches Amt hat – mit Amtszeit. 90 Tage vor dem Ende erinnern wir an die Wahl."
        actions={manage ? <OfficeFormDialog defaults={emptyOffice} members={members} /> : undefined}
      />
      {offices.length === 0 ? (
        <EmptyState
          icon={<BadgeCheckIcon />}
          title="Noch keine Ämter eingetragen"
          description="Tragt Vorsitz, Kasse, Schriftführung und weitere Ämter mit Amtszeit ein."
        />
      ) : (
        <Card className="max-w-4xl">
          <CardContent className="p-0">
            <ul className="divide-y">
              {offices.map((office) => (
                <li
                  key={office.id}
                  className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      {office.title} <TermBadge office={office} />
                    </p>
                    <p className="text-sm text-muted-foreground">
                      <Link
                        href={`/mitglieder/${office.member.id}`}
                        className="underline underline-offset-4"
                      >
                        {office.member.name}
                      </Link>
                      {office.electedOn && ` · gewählt am ${formatCalendarDate(office.electedOn)}`}
                      {office.termEndsOn
                        ? ` · Amtszeit bis ${formatCalendarDate(office.termEndsOn)}`
                        : " · ohne festes Ende"}
                    </p>
                  </div>
                  {manage && (
                    <div className="flex flex-wrap gap-2">
                      <OfficeFormDialog
                        officeId={office.id}
                        label={office.title}
                        members={members}
                        defaults={{
                          title: office.title,
                          memberId: office.member.id,
                          electedOn: calendarDateToInputValue(office.electedOn),
                          termEndsOn: calendarDateToInputValue(office.termEndsOn),
                        }}
                      />
                      <DeleteOfficeButton id={office.id} title={office.title} />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </PageStack>
  );
}
