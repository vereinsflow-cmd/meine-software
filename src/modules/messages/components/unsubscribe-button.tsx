"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { unsubscribeCircularAction } from "../unsubscribe-actions";

/** Knopf „Keine Rundschreiben mehr per E-Mail“ auf der Abmeldeseite (ADR-0031). */
export function UnsubscribeButton({ token, done }: { token: string; done: boolean }) {
  const [state, setState] = useState<"open" | "done" | "error">(done ? "done" : "open");
  const [pending, start] = useTransition();
  if (state === "done")
    return (
      <p role="status" className="text-sm">
        Erledigt: Du bekommst Rundschreiben dieses Vereins nicht mehr per E-Mail. Wichtige Post
        schickt dir der Verein künftig per Brief. Ändern kannst du das jederzeit beim Verein.
      </p>
    );
  return (
    <div className="grid gap-3">
      {state === "error" && (
        <p role="alert" className="text-sm text-destructive">
          Das hat nicht geklappt. Der Link ist ungültig oder abgelaufen.
        </p>
      )}
      <Button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const result = await unsubscribeCircularAction({ token });
            setState(result.ok ? "done" : "error");
          })
        }
      >
        {pending ? "Wird gespeichert …" : "Keine Rundschreiben mehr per E-Mail"}
      </Button>
    </div>
  );
}
