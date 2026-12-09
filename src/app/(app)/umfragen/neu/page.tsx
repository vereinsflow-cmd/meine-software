import type { Metadata } from "next";
import { BackLink } from "@/components/shared/back-link";
import { NoAccess } from "@/components/shared/no-access";
import { PageHeader } from "@/components/shared/page-header";
import { PageStack } from "@/components/shared/page-section";
import { addBerlinDays, toDateInputValue } from "@/lib/dates";
import { param, type RawSearchParams } from "@/lib/search-params";
import { PollForm } from "@/modules/polls/components/poll-form";
import { emptyPoll } from "@/modules/polls/schemas";
import { getPollFormOptions } from "@/modules/polls/service";
import { requirePageContext } from "@/server/tenancy/context";

export const metadata: Metadata = { title: "Neue Umfrage" };

export default async function NewPollPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const params = await searchParams;
  const ctx = await requirePageContext();
  const choices = await getPollFormOptions(ctx);
  if (!choices) return <NoAccess what="das Erstellen von Umfragen" />;
  const defaults = emptyPoll(
    toDateInputValue(addBerlinDays(new Date(), 7)),
    param(params, "art") === "termin" ? "SCHEDULING" : "CHOICE",
  );
  if (choices.scope !== "CLUB") {
    defaults.audience = choices.departments.length > 0 ? "DEPARTMENT" : "EVENT_PARTICIPANTS";
  }

  return (
    <PageStack>
      <BackLink href="/umfragen">Alle Umfragen</BackLink>
      <PageHeader
        title="Neue Umfrage"
        description="Fragt nach Meinungen oder findet einen Termin. Alle aus der Zielgruppe werden benachrichtigt."
      />
      <PollForm defaults={defaults} choices={choices} />
    </PageStack>
  );
}
