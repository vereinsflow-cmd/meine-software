"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDownIcon, FlagIcon, SendIcon, TrashIcon } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ConfirmAction } from "@/components/shared/confirm-dialog";
import { useMoreActions } from "@/components/shared/more-actions";
import { deleteMessageAction } from "../actions";
import { ReportMessageDialog } from "./report-dialog";

/**
 * Kleiner Pfeil oben in der Blase (wie bei WhatsApp). „Zurückrufen“ – nur, wo man die Nachricht verwalten darf – blendet sie
 * bei allen Empfängern aus; bereits verschickte E-Mails bleiben. „Melden“ (ADR-0027) – an fremden Nachrichten – gibt sie an
 * den Verein; wer gemeldet hat, erfährt die gemeldete Person nicht.
 */
export function BubbleActions({
  id,
  subject,
  canRecall,
  canReport,
}: {
  id: string;
  subject: string;
  canRecall: boolean;
  canReport: boolean;
}) {
  const router = useRouter();
  const { triggerRef, show, dialog } = useMoreActions<"recall" | "report">();
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            ref={triggerRef}
            type="button"
            aria-label={`Aktionen für „${subject}“`}
            className="absolute top-1 right-1 flex size-7 items-center justify-center rounded-full text-current/70 transition-colors outline-none hover:bg-black/5 hover:text-current focus-visible:ring-2 focus-visible:ring-ring dark:hover:bg-white/10"
          >
            <ChevronDownIcon className="size-4" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" collisionPadding={16} className="min-w-44">
          {/* Wer die Nachricht verwaltet, sieht, wie sie zugestellt wurde (App, E-Mail, Brief – ADR-0031). */}
          {canRecall && (
            <DropdownMenuItem asChild className="py-1.5">
              <Link href={`/nachrichten/${id}/zustellung`}>
                <SendIcon /> Zustellung
              </Link>
            </DropdownMenuItem>
          )}
          {canReport && (
            <DropdownMenuItem className="py-1.5" onSelect={() => show("report")}>
              <FlagIcon /> Melden
            </DropdownMenuItem>
          )}
          {canRecall && (
            <DropdownMenuItem
              variant="destructive"
              className="py-1.5"
              onSelect={() => show("recall")}
            >
              <TrashIcon /> Zurückrufen
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {canRecall && (
        <ConfirmAction
          destructive
          {...dialog("recall")}
          title="Nachricht zurückrufen?"
          description={`„${subject}“ verschwindet bei allen Empfängern aus dem Posteingang. Bereits verschickte E-Mails lassen sich nicht zurückholen.`}
          confirmLabel="Zurückrufen"
          action={() => deleteMessageAction({ id })}
          successMessage="Nachricht zurückgerufen."
          onSuccess={() => router.refresh()}
        />
      )}
      {canReport && <ReportMessageDialog messageId={id} {...dialog("report")} />}
    </>
  );
}
