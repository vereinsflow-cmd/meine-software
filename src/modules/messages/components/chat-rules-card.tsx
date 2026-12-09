"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ShieldCheckIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/shared/form-fields";
import { acceptChatRulesAction } from "../report-actions";

/** Nutzungsregeln vor dem ersten Schreiben (ADR-0027) – einmal bestätigen, dann erscheint das Eingabefeld. */
export function ChatRulesCard({
  rules,
  addition,
  version,
  className,
}: {
  rules: readonly string[];
  addition: string | null;
  version: string;
  className?: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <section
      aria-labelledby="chat-regeln"
      className={className ?? "border-t bg-card px-4 py-3 text-sm"}
    >
      <h2 id="chat-regeln" className="flex items-center gap-2 font-semibold">
        <ShieldCheckIcon className="size-4" aria-hidden="true" /> Bevor du schreibst: unsere Regeln
      </h2>
      <ul className="mt-2 list-disc space-y-0.5 pl-5 text-muted-foreground">
        {rules.map((rule) => (
          <li key={rule}>{rule}</li>
        ))}
      </ul>
      {addition && (
        <p className="mt-2 whitespace-pre-wrap text-muted-foreground">
          <span className="font-medium text-foreground">Ergänzung eures Vereins: </span>
          {addition}
        </p>
      )}
      <FormError message={error} />
      <Button
        className="mt-3"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            setError(null);
            const result = await acceptChatRulesAction({ version }).catch(() => null);
            if (!result || !result.ok) {
              setError(
                result?.error.message ?? "Das hat nicht geklappt. Bitte versuche es erneut.",
              );
              return;
            }
            router.refresh();
          })
        }
      >
        {pending ? "Einen Moment …" : "Verstanden – ich halte mich daran"}
      </Button>
    </section>
  );
}
