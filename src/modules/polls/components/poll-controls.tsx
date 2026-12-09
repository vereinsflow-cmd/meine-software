"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { LockIcon, TrashIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmAction } from "@/components/shared/confirm-dialog";
import { closePollAction, deletePollAction, votePollAction } from "../actions";
import { POLL_ANSWER_LABEL, POLL_ANSWERS, type PollAnswer, type PollKind } from "../schemas";

interface VoteOption {
  id: string;
  text: string;
  myAnswer: PollAnswer | null;
}

/**
 * Abstimmen (ADR-0032): Umfrage = eine Antwort (Auswahlknöpfe) oder mehrere (Kästchen); Terminfindung = je Termin
 * Ja / Vielleicht / Nein. Die Antwort lässt sich bis zum Ende ändern oder zurücknehmen.
 */
export function VoteForm({
  pollId,
  kind,
  multipleChoice,
  options,
  votedByMe,
}: {
  pollId: string;
  kind: PollKind;
  multipleChoice: boolean;
  options: VoteOption[];
  votedByMe: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [answers, setAnswers] = useState<Record<string, PollAnswer | undefined>>(() =>
    Object.fromEntries(options.map((o) => [o.id, o.myAnswer ?? undefined])),
  );

  const submit = (list: { optionId: string; answer: PollAnswer }[], message: string) =>
    start(async () => {
      const result = await votePollAction({ pollId, answers: list });
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      toast.success(message);
      router.refresh();
    });

  const chosen = Object.entries(answers)
    .filter((entry): entry is [string, PollAnswer] => entry[1] !== undefined)
    .map(([optionId, answer]) => ({ optionId, answer }));

  return (
    <form
      method="post"
      onSubmit={(event) => {
        event.preventDefault();
        if (chosen.length === 0) {
          toast.error("Bitte wähle zuerst eine Antwort.");
          return;
        }
        submit(chosen, votedByMe ? "Deine Antwort ist geändert." : "Danke für deine Stimme.");
      }}
      className="grid gap-4"
    >
      {kind === "CHOICE" ? (
        <fieldset className="grid gap-2">
          <legend className="mb-1 text-sm text-muted-foreground">
            {multipleChoice ? "Mehrere Antworten möglich." : "Eine Antwort wählen."}
          </legend>
          {options.map((option) => (
            <label
              key={option.id}
              className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border px-3 py-2 has-[:checked]:border-primary"
            >
              <input
                type={multipleChoice ? "checkbox" : "radio"}
                name="choice"
                className="size-4 accent-primary"
                checked={answers[option.id] === "YES"}
                onChange={(event) =>
                  setAnswers((current) =>
                    multipleChoice
                      ? { ...current, [option.id]: event.target.checked ? "YES" : undefined }
                      : Object.fromEntries(
                          options.map((o) => [o.id, o.id === option.id ? "YES" : undefined]),
                        ),
                  )
                }
              />
              <span>{option.text}</span>
            </label>
          ))}
        </fieldset>
      ) : (
        <div className="grid gap-3">
          {options.map((option) => (
            <fieldset
              key={option.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2"
            >
              <legend className="sr-only">{option.text}</legend>
              <span aria-hidden="true" className="font-medium">
                {option.text}
              </span>
              <span className="flex flex-wrap gap-1">
                {POLL_ANSWERS.map((answer) => (
                  <label
                    key={answer}
                    className="flex min-h-10 cursor-pointer items-center gap-2 rounded-md border px-3 has-[:checked]:border-primary has-[:checked]:bg-accent"
                  >
                    <input
                      type="radio"
                      name={`answer-${option.id}`}
                      value={answer}
                      className="size-4 accent-primary"
                      checked={answers[option.id] === answer}
                      onChange={() =>
                        setAnswers((current) => ({ ...current, [option.id]: answer }))
                      }
                    />
                    {POLL_ANSWER_LABEL[answer]}
                  </label>
                ))}
              </span>
            </fieldset>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>
          {votedByMe ? "Antwort ändern" : "Abstimmen"}
        </Button>
        {votedByMe && (
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() => {
              setAnswers({});
              submit([], "Deine Stimme ist zurückgenommen.");
            }}
          >
            Stimme zurücknehmen
          </Button>
        )}
      </div>
    </form>
  );
}

export function ClosePollButton({ id }: { id: string }) {
  const router = useRouter();
  return (
    <ConfirmAction
      trigger={
        <Button variant="outline">
          <LockIcon /> Vorzeitig beenden
        </Button>
      }
      title="Umfrage jetzt beenden?"
      description="Danach kann niemand mehr abstimmen oder seine Antwort ändern."
      confirmLabel="Beenden"
      action={() => closePollAction({ id })}
      successMessage="Umfrage beendet."
      onSuccess={() => router.refresh()}
    />
  );
}

export function DeletePollButton({ id, title }: { id: string; title: string }) {
  const router = useRouter();
  return (
    <ConfirmAction
      trigger={
        <Button variant="ghost">
          <TrashIcon /> Löschen
        </Button>
      }
      title="Umfrage löschen?"
      description={`„${title}“ wird mit allen Stimmen endgültig gelöscht. Das lässt sich nicht rückgängig machen.`}
      confirmLabel="Endgültig löschen"
      destructive
      action={() => deletePollAction({ id })}
      successMessage="Umfrage gelöscht."
      onSuccess={() => {
        router.push("/umfragen");
        router.refresh();
      }}
    />
  );
}
