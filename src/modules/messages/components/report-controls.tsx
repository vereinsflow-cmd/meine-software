"use client";

import { useRouter } from "next/navigation";
import { CheckIcon, EyeOffIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmAction } from "@/components/shared/confirm-dialog";
import { closeReportAction } from "../report-actions";

/** Meldung bearbeiten (ADR-0027): Nachricht ausblenden (Rückruf für alle) oder Meldung ohne Folgen schließen. */
export function ReportControls({ id, hidden }: { id: string; hidden: boolean }) {
  const router = useRouter();
  return (
    <div className="flex flex-wrap gap-2">
      {!hidden && (
        <ConfirmAction
          trigger={
            <Button variant="destructive" size="sm">
              <EyeOffIcon /> Ausblenden und schließen
            </Button>
          }
          title="Nachricht ausblenden?"
          description="Die Nachricht verschwindet bei allen aus dem Chat. Schon verschickte E-Mails lassen sich nicht zurückholen. Die Meldung wird geschlossen."
          confirmLabel="Ausblenden"
          destructive
          action={() => closeReportAction({ id, hide: true })}
          successMessage="Nachricht ausgeblendet, Meldung geschlossen."
          onSuccess={() => router.refresh()}
        />
      )}
      <ConfirmAction
        trigger={
          <Button variant="outline" size="sm">
            <CheckIcon /> {hidden ? "Meldung schließen" : "Nachricht lassen und schließen"}
          </Button>
        }
        title="Meldung schließen?"
        description={
          hidden
            ? "Die Nachricht ist schon ausgeblendet. Die Meldung wird geschlossen."
            : "Die Nachricht bleibt im Chat sichtbar. Die Meldung wird geschlossen."
        }
        confirmLabel="Schließen"
        action={() => closeReportAction({ id, hide: false })}
        successMessage="Meldung geschlossen."
        onSuccess={() => router.refresh()}
      />
    </div>
  );
}
