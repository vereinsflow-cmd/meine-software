"use client";

import { useRouter } from "next/navigation";
import { Trash2Icon, Undo2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmAction } from "@/components/shared/confirm-dialog";
import { purgeTrashItemAction, restoreTrashItemAction } from "../actions";

type Kind = "document" | "event" | "task";

const WHAT: Record<Kind, string> = {
  document: "Dokument",
  event: "Veranstaltung",
  task: "Aufgabe",
};

/** „Wiederherstellen“ und „Endgültig löschen“ für einen Eintrag im Papierkorb. Der Server prüft beides erneut. */
export function TrashItemActions({ kind, id, title }: { kind: Kind; id: string; title: string }) {
  const router = useRouter();
  const refresh = () => router.refresh();
  return (
    <div className="flex flex-wrap gap-2">
      <ConfirmAction
        trigger={
          <Button variant="outline" size="sm" aria-label={`${title} wiederherstellen`}>
            <Undo2Icon /> Wiederherstellen
          </Button>
        }
        title={`${WHAT[kind]} wiederherstellen?`}
        description={`„${title}“ ist danach wieder an der gewohnten Stelle zu finden.`}
        confirmLabel="Wiederherstellen"
        action={() => restoreTrashItemAction({ kind, id })}
        successMessage={`${WHAT[kind]} wiederhergestellt.`}
        onSuccess={refresh}
      />
      <ConfirmAction
        trigger={
          <Button variant="ghost" size="sm" aria-label={`${title} endgültig löschen`}>
            <Trash2Icon /> Endgültig löschen
          </Button>
        }
        title={`${WHAT[kind]} endgültig löschen?`}
        description={`„${title}“ wird sofort und für immer gelöscht. Das lässt sich nicht rückgängig machen.`}
        confirmLabel="Endgültig löschen"
        destructive
        action={() => purgeTrashItemAction({ kind, id })}
        successMessage={`${WHAT[kind]} endgültig gelöscht.`}
        onSuccess={refresh}
      />
    </div>
  );
}
