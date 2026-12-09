import type { Metadata } from "next";
import Link from "next/link";
import { PlusIcon, VoteIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { PageSection, PageStack } from "@/components/shared/page-section";
import { ToneBadge } from "@/components/shared/status-badge";
import { formatDateTime } from "@/lib/dates";
import { POLL_KIND_LABEL } from "@/modules/polls/schemas";
import { canCreatePolls, listPolls, type PollListItem } from "@/modules/polls/service";
import { requirePageContext } from "@/server/tenancy/context";

export const metadata: Metadata = { title: "Umfragen" };

function PollRow({ poll }: { poll: PollListItem }) {
  return (
    <li className="flex flex-col gap-1 px-4 py-3">
      <Link
        href={`/umfragen/${poll.id}`}
        className="font-medium underline-offset-4 hover:underline"
      >
        {poll.title}
      </Link>
      <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <span>
          {POLL_KIND_LABEL[poll.kind]} · {poll.audienceLabel} ·{" "}
          {poll.open
            ? `läuft bis ${formatDateTime(poll.closesAt)} Uhr`
            : `beendet am ${formatDateTime(poll.closedAt ?? poll.closesAt)} Uhr`}
          {poll.voterCount !== null &&
            ` · ${poll.voterCount === 1 ? "1 Stimme" : `${poll.voterCount} Stimmen`}`}
        </span>
        {poll.anonymous && <ToneBadge tone="neutral">Anonym</ToneBadge>}
        {poll.open && poll.canVote && !poll.votedByMe && (
          <ToneBadge tone="warning">Noch nicht abgestimmt</ToneBadge>
        )}
        {poll.votedByMe && <ToneBadge tone="success">Abgestimmt</ToneBadge>}
      </p>
    </li>
  );
}

function PollList({ polls }: { polls: PollListItem[] }) {
  return (
    <Card className="max-w-4xl">
      <CardContent className="p-0">
        <ul className="divide-y">
          {polls.map((poll) => (
            <PollRow key={poll.id} poll={poll} />
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

/** Umfragen und Terminfindung (ADR-0032). */
export default async function PollsPage() {
  const ctx = await requirePageContext();
  const polls = await listPolls(ctx);
  const open = polls.filter((p) => p.open);
  const closed = polls.filter((p) => !p.open);
  const create = canCreatePolls(ctx);

  return (
    <PageStack>
      <PageHeader
        title="Umfragen"
        description="Meinungen einholen und gemeinsam einen Termin finden. Umfragen sind unverbindlich."
        actions={
          create ? (
            <Button asChild>
              <Link href="/umfragen/neu">
                <PlusIcon /> Neue Umfrage
              </Link>
            </Button>
          ) : undefined
        }
      />
      {polls.length === 0 ? (
        <EmptyState
          icon={<VoteIcon />}
          title="Noch keine Umfragen"
          description={
            create
              ? "Fragt eure Mitglieder nach ihrer Meinung oder findet einen Termin, der möglichst vielen passt."
              : "Sobald dein Verein eine Umfrage an dich richtet, findest du sie hier."
          }
        />
      ) : (
        <>
          <PageSection title="Offen">
            {open.length === 0 ? (
              <p className="text-sm text-muted-foreground">Gerade läuft keine Umfrage.</p>
            ) : (
              <PollList polls={open} />
            )}
          </PageSection>
          {closed.length > 0 && (
            <PageSection title="Beendet">
              <PollList polls={closed} />
            </PageSection>
          )}
        </>
      )}
    </PageStack>
  );
}
