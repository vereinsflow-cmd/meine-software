import type { Metadata } from "next";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { BackLink } from "@/components/shared/back-link";
import { NoAccess } from "@/components/shared/no-access";
import { PageSection, PageStack } from "@/components/shared/page-section";
import { ToneBadge, type Tone } from "@/components/shared/status-badge";
import { TableCard } from "@/components/shared/table-card";
import { formatDate, formatEuroFromCents, todayCalendarDate } from "@/lib/dates";
import { param, type RawSearchParams } from "@/lib/search-params";
import { cn } from "@/lib/utils";
import { donationYears, YearSwitch } from "@/modules/donations/components/year-switch";
import { canFinance } from "@/modules/finance/access";
import type { PotState } from "@/modules/finance/budget-status";
import { getPotsPage, type PotRow } from "@/modules/finance/budgets";
import { BudgetDialog, EventBudgetDialog } from "@/modules/finance/components/budget-dialog";
import { FinanceHeader } from "@/modules/finance/components/finance-header";
import { getLedgerSetup } from "@/modules/finance/ledger";
import { financeTabCounts } from "@/modules/finance/overview";
import { requirePageContext } from "@/server/tenancy/context";

export const metadata: Metadata = { title: "Töpfe" };

const BASE = "/finanzen/toepfe";

const STATE: Record<Exclude<PotState, "NONE">, { label: string; tone: Tone }> = {
  OK: { label: "im Plan", tone: "success" },
  WARN: { label: "fast leer", tone: "warning" },
  OVER: { label: "überschritten", tone: "danger" },
};

/**
 * Töpfe (Etappe 19): Plan und Verbrauch je Abteilung (Geschäftsjahr) und je Veranstaltung des Jahres – was geplant ist, was
 * ausgegeben und eingenommen wurde, was übrig ist. Festlegen, ändern und entfernen mit `finance:manage`, ansehen mit
 * `finance:read`. Erreichbar über „Töpfe planen“ bei den Abteilungen der Übersicht.
 */
export default async function PotsPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const params = await searchParams;
  const ctx = await requirePageContext();
  if (!canFinance(ctx, "finance:read")) return <NoAccess what="die Finanzen" />;
  const today = todayCalendarDate();
  const [setup, counts] = await Promise.all([getLedgerSetup(ctx), financeTabCounts(ctx)]);
  const { years, year } = donationYears(
    setup?.ledgerStartDate ?? null,
    today,
    param(params, "jahr"),
  );
  // Töpfe plant man oft fürs nächste Jahr schon im Herbst.
  const allYears = [...years, today.getUTCFullYear() + 1];
  const asked = Number(param(params, "jahr"));
  const shown = asked === today.getUTCFullYear() + 1 ? asked : year;
  const page = await getPotsPage(ctx, shown);
  const yearHref = (target: number) =>
    target === today.getUTCFullYear() ? BASE : `${BASE}?jahr=${target}`;

  return (
    <PageStack>
      <BackLink href="/finanzen">Finanzen</BackLink>
      <FinanceHeader
        description={`Töpfe ${shown}: Plan und Verbrauch je Abteilung und Veranstaltung`}
        counts={counts}
        actions={<YearSwitch years={allYears} current={shown} href={yearHref} />}
      />
      <p className="max-w-3xl text-sm text-muted-foreground">
        Ein Topf ist ein Plan: Buchungen mit der Abteilung bzw. Veranstaltung zählen dagegen.
        Gesperrt wird nichts – fast leer (ab 90 %) und überschritten stehen unter „Das steht an“.
      </p>

      <PageSection title="Abteilungen" description={`Geschäftsjahr ${shown}`}>
        <PotTable
          rows={page.departments}
          first="Abteilung"
          caption={`Töpfe der Abteilungen ${shown}`}
          year={shown}
          canManage={page.canManage}
        />
      </PageSection>

      <PageSection
        title="Veranstaltungen"
        description={`Veranstaltungen ${shown} mit Topf oder Buchungen`}
        actions={
          page.canManage && page.eventOptions.length > 0 ? (
            <EventBudgetDialog options={page.eventOptions} year={shown} />
          ) : undefined
        }
      >
        {page.events.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Noch keine Veranstaltung mit Topf oder Buchungen in {shown}.
          </p>
        ) : (
          <PotTable
            rows={page.events}
            first="Veranstaltung"
            caption={`Töpfe der Veranstaltungen ${shown}`}
            year={shown}
            canManage={page.canManage}
          />
        )}
      </PageSection>
    </PageStack>
  );
}

function PotTable({
  rows,
  first,
  caption,
  year,
  canManage,
}: {
  rows: PotRow[];
  first: string;
  caption: string;
  year: number;
  canManage: boolean;
}) {
  if (rows.length === 0)
    return <p className="text-sm text-muted-foreground">Noch keine Abteilungen.</p>;
  return (
    <TableCard>
      <Table stack>
        <caption className="sr-only">{caption}</caption>
        <TableHeader>
          <TableRow>
            <TableHead scope="col">{first}</TableHead>
            <TableHead scope="col" className="text-right">
              Topf
            </TableHead>
            <TableHead scope="col" className="text-right">
              Ausgegeben
            </TableHead>
            <TableHead scope="col" className="text-right">
              Eingenommen
            </TableHead>
            <TableHead scope="col">Übrig</TableHead>
            {canManage && (
              <TableHead scope="col">
                <span className="sr-only">Aktion</span>
              </TableHead>
            )}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => {
            const { status } = row;
            const state = status.state === "NONE" ? null : STATE[status.state];
            return (
              <TableRow key={row.target}>
                <TableCell className="align-top whitespace-normal">
                  <p className="font-medium break-words">{row.name}</p>
                  {row.startsAt && (
                    <p className="text-xs text-muted-foreground">{formatDate(row.startsAt)}</p>
                  )}
                  {row.budget?.note && (
                    <p className="text-xs break-words text-muted-foreground">{row.budget.note}</p>
                  )}
                </TableCell>
                <TableCell
                  label="Topf"
                  className="text-right align-top whitespace-nowrap tabular-nums"
                >
                  {row.budget ? (
                    <>
                      {formatEuroFromCents(row.budget.amountCents)}
                      {row.budget.includeIncome && (
                        <span className="block text-xs text-muted-foreground">+ Einnahmen</span>
                      )}
                    </>
                  ) : (
                    <span className="text-muted-foreground">kein Topf</span>
                  )}
                </TableCell>
                <TableCell
                  label="Ausgegeben"
                  className="text-right align-top whitespace-nowrap tabular-nums"
                >
                  {formatEuroFromCents(row.expenseCents)}
                </TableCell>
                <TableCell
                  label="Eingenommen"
                  className="text-right align-top whitespace-nowrap tabular-nums"
                >
                  {formatEuroFromCents(row.incomeCents)}
                </TableCell>
                <TableCell label="Übrig" className="min-w-40 align-top">
                  {state ? (
                    <div className="grid gap-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={cn(
                            "font-semibold whitespace-nowrap tabular-nums",
                            status.state === "OVER" && "text-destructive",
                          )}
                        >
                          {status.state === "OVER"
                            ? `−${formatEuroFromCents(-(status.remainingCents ?? 0))}`
                            : formatEuroFromCents(status.remainingCents ?? 0)}
                        </span>
                        <ToneBadge tone={state.tone}>{state.label}</ToneBadge>
                      </div>
                      <span
                        role="img"
                        aria-label={`${status.usedPercent} % verbraucht`}
                        className="block h-1.5 overflow-hidden rounded-full bg-muted"
                      >
                        <span
                          className={cn(
                            "block h-full rounded-full",
                            status.state === "OVER"
                              ? "bg-destructive"
                              : status.state === "WARN"
                                ? "bg-amber-500"
                                : "bg-emerald-500",
                          )}
                          style={{
                            width: `${Math.max(2, Math.min(100, status.usedPercent ?? 0))}%`,
                          }}
                        />
                      </span>
                    </div>
                  ) : (
                    <span className="text-sm text-muted-foreground">–</span>
                  )}
                </TableCell>
                {canManage && (
                  <TableCell className="text-right align-top max-md:mt-1">
                    <BudgetDialog
                      target={row.target}
                      name={row.name}
                      year={year}
                      budget={row.budget}
                    />
                  </TableCell>
                )}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </TableCard>
  );
}
