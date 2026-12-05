import type { Metadata } from "next";
import Link from "next/link";
import { CircleCheckIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { EmptyState } from "@/components/shared/empty-state";
import { NoAccess } from "@/components/shared/no-access";
import { PageSection, PageStack } from "@/components/shared/page-section";
import { TableCard } from "@/components/shared/table-card";
import { formatCalendarDate, formatEuroFromCents } from "@/lib/dates";
import { centsToInput } from "@/lib/money";
import { canFinance } from "@/modules/finance/access";
import { FinanceHeader } from "@/modules/finance/components/finance-header";
import { financeTabCounts } from "@/modules/finance/overview";
import { FeesNav } from "@/modules/fees/components/fees-nav";
import {
  ReminderSettingsForm,
  SendRemindersButton,
} from "@/modules/fees/components/reminder-controls";
import { REMINDER_LEVEL_LABEL } from "@/modules/fees/reminder-text";
import { dueReminders } from "@/modules/fees/reminders";
import { MemberLink } from "@/modules/finance/components/member-link";
import { scopeOf } from "@/server/permissions/policy";
import { requirePageContext } from "@/server/tenancy/context";

export const metadata: Metadata = { title: "Erinnerungen" };

/**
 * Erinnerungen (Etappe 14): Wer mit überfälligen Beiträgen dran ist – je Zahler eine Nachricht mit allen Beiträgen, per
 * E-Mail oder als Brief. Darunter die Einstellungen (wann erinnern, wann die nächste Stufe, Mahngebühr).
 */
export default async function RemindersPage() {
  const ctx = await requirePageContext();
  if (!canFinance(ctx, "finance:read")) return <NoAccess what="die Finanzen" />;
  // Links zur Mitgliederseite nur für den, der sie öffnen darf (der Kassenprüfer sieht die Namen ohne Link).
  const memberLinks = scopeOf(ctx, "members:read") === "CLUB";
  const canManage = canFinance(ctx, "finance:manage");
  const [due, counts] = await Promise.all([dueReminders(ctx), financeTabCounts(ctx)]);
  const payers = due?.payers ?? [];
  const withEmail = payers.filter((p) => p.hasEmail).length;
  const letters = payers.length - withEmail;
  return (
    <PageStack>
      <FinanceHeader
        description={
          payers.length > 0
            ? `${payers.length} ${payers.length === 1 ? "Zahler ist" : "Zahler sind"} mit einer Erinnerung dran`
            : "Erinnerungen und Mahnungen für überfällige Beiträge"
        }
        counts={counts}
      />
      <FeesNav />
      {!due ? (
        <EmptyState
          icon={<CircleCheckIcon />}
          title="Erst das Kassenbuch einrichten"
          description="Erinnerungen gibt es für Beiträge aus dem Beitragslauf."
        />
      ) : payers.length === 0 ? (
        <EmptyState
          icon={<CircleCheckIcon />}
          title="Niemand ist dran"
          description={`Erinnert wird, wenn ein Beitrag ${due.settings.afterDays} Tage überfällig ist – die nächste Stufe frühestens ${due.settings.intervalDays} Tage später.`}
        />
      ) : (
        <div className="grid gap-4">
          {canManage && (
            <div className="flex flex-wrap gap-2">
              {withEmail > 0 && <SendRemindersButton count={withEmail} />}
              {letters > 0 && (
                <Button asChild variant="outline">
                  <Link href="/finanzen/beitraege/erinnerungen/briefe">
                    {letters} {letters === 1 ? "Brief" : "Briefe"} drucken
                  </Link>
                </Button>
              )}
            </div>
          )}
          <TableCard>
            <Table>
              <caption className="sr-only">Zahler mit überfälligen Beiträgen</caption>
              <TableHeader>
                <TableRow>
                  <TableHead>Zahler</TableHead>
                  <TableHead className="hidden sm:table-cell">Beiträge</TableHead>
                  <TableHead>Nächste Stufe</TableHead>
                  <TableHead className="text-right">Offen</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {payers.map((payer) => (
                  <TableRow key={payer.payerMemberId}>
                    <TableCell className="align-top whitespace-normal">
                      <MemberLink
                        memberId={payer.payerMemberId}
                        linked={memberLinks}
                        className="font-medium underline-offset-4 hover:underline"
                      >
                        {payer.payerName}
                      </MemberLink>
                      <span className="block text-sm text-muted-foreground">
                        {payer.hasEmail ? "per E-Mail" : "per Brief (keine E-Mail-Adresse)"}
                      </span>
                    </TableCell>
                    <TableCell className="hidden align-top whitespace-normal sm:table-cell">
                      {payer.charges.map((charge) => (
                        <span key={charge.id} className="block">
                          <Link
                            href={`/finanzen/beitraege/${charge.id}`}
                            className="tabular-nums underline-offset-4 hover:underline"
                          >
                            {charge.number}
                          </Link>{" "}
                          <span className="text-muted-foreground">
                            fällig {formatCalendarDate(charge.dueDate)}
                          </span>
                        </span>
                      ))}
                    </TableCell>
                    <TableCell className="align-top">{REMINDER_LEVEL_LABEL[payer.level]}</TableCell>
                    <TableCell className="text-right align-top font-medium tabular-nums">
                      {formatEuroFromCents(payer.totalCents)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableCard>
        </div>
      )}
      {due && canManage && (
        <PageSection
          id="erinnerungen-einstellungen"
          title="Einstellungen"
          description="Drei Stufen: Zahlungserinnerung, Mahnung, letzte Mahnung. Danach entscheidet der Vorstand (z. B. ausbuchen)."
          className="max-w-3xl"
        >
          <Card>
            <CardContent>
              <ReminderSettingsForm
                defaults={{
                  afterDays: String(due.settings.afterDays),
                  intervalDays: String(due.settings.intervalDays),
                  dunningFee:
                    due.settings.dunningFeeCents > 0
                      ? centsToInput(due.settings.dunningFeeCents)
                      : "",
                }}
              />
            </CardContent>
          </Card>
        </PageSection>
      )}
    </PageStack>
  );
}
