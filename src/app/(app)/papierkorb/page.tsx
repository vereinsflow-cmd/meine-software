import type { Metadata } from "next";
import { Trash2Icon } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/empty-state";
import { NoAccess } from "@/components/shared/no-access";
import { PageHeader } from "@/components/shared/page-header";
import { PageSection, PageStack } from "@/components/shared/page-section";
import { formatDate } from "@/lib/dates";
import { TrashItemActions } from "@/modules/trash/components/trash-actions";
import { canUseTrash, listTrash, TRASH_DAYS, type TrashItem } from "@/modules/trash/service";
import { requirePageContext } from "@/server/tenancy/context";

export const metadata: Metadata = { title: "Papierkorb" };

const SECTIONS: { kind: TrashItem["kind"]; title: string }[] = [
  { kind: "document", title: "Dokumente" },
  { kind: "event", title: "Veranstaltungen" },
  { kind: "task", title: "Aufgaben" },
];

/**
 * Papierkorb für Dokumente, Veranstaltungen und Aufgaben (ADR-0027). Gelöschte Mitglieder stehen weiter im Papierkorb der
 * Mitgliederliste. Es erscheint nur, was die Person auch löschen dürfte.
 */
export default async function TrashPage() {
  const ctx = await requirePageContext();
  if (!canUseTrash(ctx)) return <NoAccess what="den Papierkorb" />;
  const items = await listTrash(ctx);

  return (
    <PageStack>
      <PageHeader
        title="Papierkorb"
        description={`Gelöschte Dokumente, Veranstaltungen und Aufgaben bleiben ${TRASH_DAYS} Tage hier. Danach werden sie automatisch endgültig gelöscht. Gelöschte Mitglieder findest du in der Mitgliederliste unter „Papierkorb“.`}
      />
      {items.length === 0 ? (
        <EmptyState
          icon={<Trash2Icon />}
          title="Der Papierkorb ist leer"
          description="Was du löschst, landet zuerst hier. So kannst du es noch zurückholen."
        />
      ) : (
        SECTIONS.map(({ kind, title }) => {
          const list = items.filter((item) => item.kind === kind);
          if (list.length === 0) return null;
          return (
            <PageSection key={kind} title={`${title} (${list.length})`}>
              <Card>
                <CardContent className="p-0">
                  <ul className="divide-y">
                    {list.map((item) => (
                      <li
                        key={item.id}
                        className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0">
                          <p className="font-medium break-words">{item.title}</p>
                          <p className="text-sm text-muted-foreground">
                            {item.detail ? `${item.detail} · ` : ""}
                            gelöscht am {formatDate(item.deletedAt)} · endgültig ab{" "}
                            {formatDate(item.purgeOn)}
                          </p>
                        </div>
                        <TrashItemActions kind={item.kind} id={item.id} title={item.title} />
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            </PageSection>
          );
        })
      )}
    </PageStack>
  );
}
