import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarPlusIcon, InfoIcon } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { BackLink } from "@/components/shared/back-link";
import { PageHeader } from "@/components/shared/page-header";
import { PageSection, PageStack } from "@/components/shared/page-section";
import { ToneBadge } from "@/components/shared/status-badge";
import {
  formatDateTime,
  formatDateWithWeekday,
  formatTime,
  toDateInputValue,
  toTimeInputValue,
} from "@/lib/dates";
import {
  ClosePollButton,
  DeletePollButton,
  VoteForm,
} from "@/modules/polls/components/poll-controls";
import { POLL_KIND_LABEL, POLL_RESULT_LABEL } from "@/modules/polls/schemas";
import { getPoll, type PollDetail, type PollOptionResult } from "@/modules/polls/service";
import { isAppError } from "@/server/errors";
import { can } from "@/server/permissions/policy";
import { requirePageContext } from "@/server/tenancy/context";

export const metadata: Metadata = { title: "Umfrage" };

const optionText = (option: PollOptionResult) =>
  option.startsAt
    ? `${formatDateWithWeekday(option.startsAt)}, ${formatTime(option.startsAt)} Uhr`
    : (option.label ?? "");

const plural = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);

/** Bester Termin (während der Abstimmung „Aktuell vorn“): die meisten „Ja“, bei Gleichstand die meisten „Vielleicht“. */
function bestOption(poll: PollDetail): string | null {
  if (poll.kind !== "SCHEDULING") return null;
  let best: PollOptionResult | null = null;
  for (const option of poll.options) {
    if (!option.counts || option.counts.YES + option.counts.MAYBE === 0) continue;
    if (
      !best?.counts ||
      option.counts.YES > best.counts.YES ||
      (option.counts.YES === best.counts.YES && option.counts.MAYBE > best.counts.MAYBE)
    )
      best = option;
  }
  return best?.id ?? null;
}

function Results({ poll }: { poll: PollDetail }) {
  const voters = poll.voterCount ?? 0;
  const best = bestOption(poll);
  return (
    <Card className="max-w-3xl">
      <CardContent className="p-0">
        <ul className="divide-y">
          {poll.options.map((option) => {
            const counts = option.counts ?? { YES: 0, MAYBE: 0, NO: 0 };
            const share = voters > 0 ? Math.round((counts.YES / voters) * 100) : 0;
            return (
              <li key={option.id} className="grid gap-2 px-4 py-3">
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  {optionText(option)}
                  {best === option.id && (
                    <ToneBadge tone="success">
                      {poll.open ? "Aktuell vorn" : "Bester Termin"}
                    </ToneBadge>
                  )}
                </p>
                <div aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-primary" style={{ width: `${share}%` }} />
                </div>
                <p className="text-sm text-muted-foreground">
                  {poll.kind === "SCHEDULING"
                    ? `Ja: ${counts.YES} · Vielleicht: ${counts.MAYBE} · Nein: ${counts.NO}`
                    : `${plural(counts.YES, "Stimme", "Stimmen")} (${share} %)`}
                </p>
                {option.names && (
                  <div className="grid gap-0.5 text-sm">
                    {(["YES", "MAYBE", "NO"] as const)
                      .filter((answer) => option.names![answer].length > 0)
                      .map((answer) => (
                        <p key={answer}>
                          <span className="text-muted-foreground">
                            {poll.kind === "SCHEDULING"
                              ? { YES: "Ja", MAYBE: "Vielleicht", NO: "Nein" }[answer]
                              : "Gewählt von"}
                            :
                          </span>{" "}
                          {option.names![answer].join(", ")}
                        </p>
                      ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}

function resultHint(poll: PollDetail): string {
  switch (poll.resultVisibility) {
    case "AFTER_VOTE":
      return "Das Ergebnis siehst du, sobald du abgestimmt hast.";
    case "AFTER_CLOSE":
      return "Das Ergebnis ist nach dem Ende der Umfrage zu sehen.";
    default:
      return "Das Ergebnis sieht nur, wer die Umfrage erstellt hat.";
  }
}

/** Eine Umfrage oder Terminfindung: abstimmen, Ergebnis, verwalten (ADR-0032). */
export default async function PollPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requirePageContext();
  const poll = await getPoll(ctx, id).catch((error: unknown) => {
    if (isAppError(error) && error.code === "NOT_FOUND") return null;
    throw error;
  });
  if (!poll) notFound();
  const createEvents = poll.kind === "SCHEDULING" && !poll.open && can(ctx, "events:create");

  return (
    <PageStack>
      <BackLink href="/umfragen">Alle Umfragen</BackLink>
      <PageHeader
        title={poll.title}
        description={
          <span className="flex flex-wrap items-center gap-2">
            {POLL_KIND_LABEL[poll.kind]} · {poll.audienceLabel} ·{" "}
            {poll.author ? `von ${poll.author}` : "von einem früheren Mitglied"}
            {poll.open ? (
              <ToneBadge tone="info">Läuft bis {formatDateTime(poll.closesAt)} Uhr</ToneBadge>
            ) : (
              <ToneBadge tone="ended">
                Beendet am {formatDateTime(poll.closedAt ?? poll.closesAt)} Uhr
              </ToneBadge>
            )}
            {poll.anonymous ? (
              <ToneBadge tone="neutral">Anonym</ToneBadge>
            ) : (
              <ToneBadge tone="neutral">Namentlich</ToneBadge>
            )}
          </span>
        }
        actions={
          poll.canManage ? (
            <div className="flex flex-wrap gap-2">
              {poll.open && <ClosePollButton id={poll.id} />}
              <DeletePollButton id={poll.id} title={poll.title} />
            </div>
          ) : undefined
        }
      />
      {poll.description && <p className="max-w-3xl whitespace-pre-line">{poll.description}</p>}
      <Alert className="max-w-3xl">
        <InfoIcon aria-hidden="true" />
        <AlertDescription>
          Unverbindlich – für Beschlüsse und Wahlen nicht geeignet.{" "}
          {poll.anonymous
            ? "Anonym: Alle sehen nur Zahlen, keine Namen. Gespeichert wird nur, dass du abgestimmt hast – damit niemand doppelt abstimmt."
            : "Namentlich: Wer das Ergebnis sieht, sieht auch, wer wie abgestimmt hat."}
        </AlertDescription>
      </Alert>

      {poll.canVote && (
        <PageSection title={poll.votedByMe ? "Deine Antwort" : "Abstimmen"}>
          <Card className="max-w-3xl">
            <CardContent>
              <VoteForm
                pollId={poll.id}
                kind={poll.kind}
                multipleChoice={poll.multipleChoice}
                votedByMe={poll.votedByMe}
                options={poll.options.map((o) => ({
                  id: o.id,
                  text: optionText(o),
                  myAnswer: o.myAnswer,
                }))}
              />
            </CardContent>
          </Card>
        </PageSection>
      )}

      <PageSection
        title="Ergebnis"
        description={
          poll.showResults
            ? `${plural(poll.voterCount ?? 0, "Person hat", "Personen haben")} abgestimmt. Sichtbar: ${POLL_RESULT_LABEL[poll.resultVisibility]}.`
            : undefined
        }
      >
        {poll.showResults ? (
          <Results poll={poll} />
        ) : (
          <p className="text-sm text-muted-foreground">{resultHint(poll)}</p>
        )}
      </PageSection>

      {createEvents && (
        <PageSection
          title="Veranstaltung anlegen"
          description="Übernehmt einen Termin in eine neue Veranstaltung – Titel, Datum und Uhrzeit sind schon eingetragen."
        >
          <ul className="flex max-w-3xl flex-col gap-2">
            {poll.options
              .filter((o) => o.startsAt)
              .map((option) => (
                <li key={option.id}>
                  <Button asChild variant="outline">
                    <Link
                      href={`/veranstaltungen/neu?${new URLSearchParams({
                        titel: poll.title,
                        datum: toDateInputValue(option.startsAt!),
                        uhrzeit: toTimeInputValue(option.startsAt!),
                      }).toString()}`}
                    >
                      <CalendarPlusIcon /> Veranstaltung am {optionText(option)} anlegen
                    </Link>
                  </Button>
                </li>
              ))}
          </ul>
        </PageSection>
      )}
    </PageStack>
  );
}
