import {
  PageHeaderSkeleton,
  PageLoading,
  PageSectionSkeleton,
  lineWidth,
} from "@/components/shared/page-skeletons";
import { Skeleton } from "@/components/ui/skeleton";
import { CARD_SURFACE } from "@/components/ui/surface";
import { cn } from "@/lib/utils";

/**
 * Ladezustand der Systemadministration: Kopf mit Satz und „Verein anlegen“, darunter „Alle Vereine“ als Liste – je Verein
 * Name und eine Zeile mit dem Stand, rechts der Menüknopf. „Das steht an“ fehlt bewusst: Ob es etwas gibt, weiß erst die Seite.
 */
export default function SystemLoading() {
  return (
    <PageLoading label="Systemadministration wird geladen …">
      <PageHeaderSkeleton actions={1} />
      <PageSectionSkeleton titleWidth="w-32">
        <div className={cn(CARD_SURFACE, "divide-y px-4")}>
          {Array.from({ length: 6 }, (_, index) => (
            <div key={index} className="flex items-start gap-3 py-3.5">
              <div className="grid min-w-0 flex-1 gap-2">
                <Skeleton className={cn("h-5", lineWidth(index))} />
                <Skeleton className={cn("h-4", lineWidth(index + 2))} />
              </div>
              <Skeleton className="size-8 shrink-0 rounded-lg" />
            </div>
          ))}
        </div>
      </PageSectionSkeleton>
    </PageLoading>
  );
}
