import { ArrowRightIcon } from "lucide-react";
import type { ChangeSet } from "@/lib/change-requests";

/** Beantragte Änderungen als „Feld: alt → neu“ (Mitglied und Verwaltung, ADR-0029). */
export function ChangeList({ changes }: { changes: ChangeSet }) {
  return (
    <dl className="grid gap-2 text-sm sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)] sm:gap-x-4">
      {Object.entries(changes).map(([key, change]) => (
        <div key={key} className="contents">
          <dt className="font-medium">{change.label}</dt>
          <dd className="flex min-w-0 flex-wrap items-center gap-x-2 break-words">
            <span className="text-muted-foreground line-through decoration-1">
              <span className="sr-only">bisher: </span>
              {change.from ?? "leer"}
            </span>
            <ArrowRightIcon aria-hidden="true" className="size-3.5 shrink-0" />
            <span>
              <span className="sr-only">neu: </span>
              {change.to ?? "leer"}
            </span>
          </dd>
        </div>
      ))}
    </dl>
  );
}
