import type { Metadata } from "next";
import Link from "next/link";
import { FlagIcon } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { BackLink } from "@/components/shared/back-link";
import { EmptyState } from "@/components/shared/empty-state";
import { NoAccess } from "@/components/shared/no-access";
import { PageHeader } from "@/components/shared/page-header";
import { PageStack } from "@/components/shared/page-section";
import { ToneBadge } from "@/components/shared/status-badge";
import { REPORT_REASON_LABEL } from "@/lib/chat-rules";
import { formatDateTime } from "@/lib/dates";
import { param, type RawSearchParams } from "@/lib/search-params";
import { cn } from "@/lib/utils";
import { ReportControls } from "@/modules/messages/components/report-controls";
import { canModerateMessages, listReports } from "@/modules/messages/reports";
import { requirePageContext } from "@/server/tenancy/context";

export const metadata: Metadata = { title: "Gemeldete Nachrichten" };

/**
 * Gemeldete Chat-Nachrichten (ADR-0027) – für alle, die Nachrichten des ganzen Vereins verwalten. Wer gemeldet hat, steht hier
 * bewusst nicht: So bleibt die Person auch dann geschützt, wenn die gemeldete Person selbst moderiert.
 */
export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const ctx = await requirePageContext();
  if (!canModerateMessages(ctx)) return <NoAccess what="die gemeldeten Nachrichten" />;
  const closed = param(await searchParams, "ansicht") === "erledigt";
  const reports = await listReports(ctx, closed ? "CLOSED" : "OPEN");

  return (
    <PageStack>
      <BackLink href="/nachrichten">Nachrichten</BackLink>
      <PageHeader
        title="Gemeldete Nachrichten"
        description="Mitglieder können Nachrichten melden, die gegen die Regeln des Chats verstoßen. Wer gemeldet hat, wird nicht angezeigt."
      />
      <nav aria-label="Meldungen anzeigen" className="flex gap-2">
        {[
          { label: "Offen", href: "/nachrichten/meldungen", current: !closed },
          {
            label: "Erledigt",
            href: "/nachrichten/meldungen?ansicht=erledigt",
            current: closed,
          },
        ].map((tab) => (
          <Link
            key={tab.label}
            href={tab.href}
            aria-current={tab.current ? "page" : undefined}
            className={cn(
              "rounded-full border px-3 py-1 text-sm",
              tab.current ? "bg-primary text-primary-foreground" : "hover:bg-accent",
            )}
          >
            {tab.label}
          </Link>
        ))}
      </nav>
      {reports.length === 0 ? (
        <EmptyState
          icon={<FlagIcon />}
          title={closed ? "Keine erledigten Meldungen" : "Keine offenen Meldungen"}
          description="Gemeldete Nachrichten erscheinen hier."
        />
      ) : (
        <div className="grid max-w-3xl gap-4">
          {reports.map((report) => (
            <Card key={report.id}>
              <CardContent className="grid gap-3">
                <p className="flex flex-wrap items-center gap-2 text-sm">
                  <ToneBadge tone="warning">{REPORT_REASON_LABEL[report.reason]}</ToneBadge>
                  <span className="text-muted-foreground">
                    gemeldet am {formatDateTime(report.createdAt)}
                  </span>
                  {report.message.hidden && <ToneBadge tone="neutral">ausgeblendet</ToneBadge>}
                </p>
                {report.note && (
                  <p className="text-sm whitespace-pre-wrap">
                    <span className="font-medium">Hinweis: </span>
                    {report.note}
                  </p>
                )}
                <blockquote className="rounded-md border-l-4 bg-muted/50 px-3 py-2 text-sm">
                  <p className="mb-1 text-xs text-muted-foreground">
                    {report.message.author ?? "Früheres Mitglied"}
                    {report.message.sentAt && ` · ${formatDateTime(report.message.sentAt)}`}
                  </p>
                  <p className="break-words whitespace-pre-wrap">{report.message.body}</p>
                </blockquote>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {!report.message.hidden ? (
                    <Link
                      href={`/nachrichten?chat=${encodeURIComponent(report.message.chatKey)}#nachricht-${report.message.id}`}
                      className="text-sm underline underline-offset-4"
                    >
                      Im Chat ansehen
                    </Link>
                  ) : (
                    <span />
                  )}
                  {report.status === "OPEN" && (
                    <ReportControls id={report.id} hidden={report.message.hidden} />
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </PageStack>
  );
}
