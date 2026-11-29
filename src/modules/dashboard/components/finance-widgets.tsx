import Link from "next/link";
import {
  CircleCheckBigIcon,
  HandCoinsIcon,
  HandHeartIcon,
  LandmarkIcon,
  PiggyBankIcon,
  TrendingUpIcon,
} from "lucide-react";
import { CompactEmpty } from "@/components/shared/compact-empty";
import { Skeleton } from "@/components/ui/skeleton";
import { formatEuroFromCents } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { DueList } from "@/modules/finance/components/due-list";
import type { FinanceOverview } from "@/modules/finance/overview";
import type { BlockSize } from "../layout-prefs";
import { StatCard } from "./kpi-cards";
import { KpiCarousel } from "./kpi-carousel";
import { Widget } from "./widgets";

/**
 * Reiter „Finanzen“ des Dashboards (Etappe 20): die Zahlen der Übersicht der Finanzen (`getFinanceOverview` – eine Quelle,
 * dieselben Zahlen wie /finanzen) als Farbkarten, „Das steht an“ und die Töpfe der Abteilungen. Die Daten laden nach
 * (`Suspense`), damit das Dashboard als Startseite nicht auf die Finanzen wartet. Nur mit „Finanzen ansehen“.
 */

export interface FinanceDashboard {
  overview: FinanceOverview;
  openCharges: { cents: number; count: number; overdue: number };
}

const plural = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);

export async function FinanceKpis({
  data,
  size,
}: {
  data: Promise<FinanceDashboard>;
  size: BlockSize;
}) {
  const { overview, openCharges } = await data;
  if (!overview.setup || !overview.year)
    return (
      <CompactEmpty
        card
        icon={<LandmarkIcon />}
        accent="teal"
        title="Erst das Kassenbuch einrichten"
      >
        Danach stehen hier Kontostand, offene Beiträge, Überschuss und Spenden.{" "}
        <Link
          href="/finanzen/kassenbuch"
          className="font-medium text-primary underline-offset-4 hover:underline"
        >
          Zum Kassenbuch
        </Link>
      </CompactEmpty>
    );
  const year = overview.year;
  const surplus = year.surplusCents;
  return (
    <KpiCarousel size={size} label="Finanzen in Zahlen">
      <StatCard
        density={size}
        label="Kontostand"
        accent="blue"
        value={formatEuroFromCents(overview.totalBalanceCents)}
        hint={`${plural(overview.accounts.length, "Konto", "Konten")}, Stand heute`}
        href="/finanzen"
        icon={<PiggyBankIcon />}
      />
      <StatCard
        density={size}
        label="Offene Beiträge"
        accent="amber"
        value={formatEuroFromCents(openCharges.cents)}
        hint={
          openCharges.count === 0
            ? "Alles bezahlt"
            : `${plural(openCharges.count, "Beitrag", "Beiträge")}, davon ${openCharges.overdue} überfällig`
        }
        href="/finanzen/beitraege/offen"
        icon={<HandCoinsIcon />}
      />
      <StatCard
        density={size}
        label={`${surplus >= 0 ? "Überschuss" : "Fehlbetrag"} ${year.year}`}
        accent="emerald"
        value={formatEuroFromCents(Math.abs(surplus))}
        hint={`Einnahmen ${formatEuroFromCents(year.incomeCents)}, Ausgaben ${formatEuroFromCents(year.expenseCents)}`}
        href="/finanzen/berichte"
        icon={<TrendingUpIcon />}
      />
      <StatCard
        density={size}
        label={`Spenden ${year.year}`}
        accent="violet"
        value={formatEuroFromCents(overview.donations.totalCents)}
        hint={
          overview.donations.count === 0
            ? "Noch keine Spenden"
            : `${plural(overview.donations.count, "Spende", "Spenden")} von ${plural(overview.donations.donors, "Spender", "Spendern")}`
        }
        href="/finanzen/spenden"
        icon={<HandHeartIcon />}
      />
    </KpiCarousel>
  );
}

export async function FinanceDueCard({
  data,
  size,
  canManage,
}: {
  data: Promise<FinanceDashboard>;
  size: BlockSize;
  canManage: boolean;
}) {
  const { overview } = await data;
  return (
    <Widget
      id="w-finanzen-steht-an"
      size={size}
      title="Das steht an"
      icon={<LandmarkIcon />}
      accent="teal"
      emphasis={overview.due.some((item) => !item.later && !item.info)}
      description="Aus den Finanzen – dieselben Punkte wie in der Übersicht"
      more={{ href: "/finanzen", label: "Zur Übersicht der Finanzen" }}
    >
      <DueList items={overview.due} canManage={canManage} />
    </Widget>
  );
}

export async function PotsCard({
  data,
  size,
}: {
  data: Promise<FinanceDashboard>;
  size: BlockSize;
}) {
  const { overview } = await data;
  const pots = overview.departments.filter((d) => d.budgetCents !== null);
  return (
    <Widget
      id="w-toepfe"
      size={size}
      title="Töpfe"
      icon={<PiggyBankIcon />}
      accent="teal"
      emphasis={pots.some((d) => d.pot.state === "OVER")}
      description="Plan und Verbrauch der Abteilungen in diesem Jahr"
      more={{ href: "/finanzen/toepfe", label: "Alle Töpfe" }}
    >
      {pots.length === 0 ? (
        <p className="flex items-start gap-3 text-sm text-muted-foreground">
          <CircleCheckBigIcon
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-emerald-600"
          />
          <span>
            <span className="font-semibold text-foreground">Noch keine Töpfe.</span> Unter „Alle
            Töpfe“ legst du fest, wie viel jede Abteilung ausgeben soll.
          </span>
        </p>
      ) : (
        <ul className="grid gap-3.5" aria-label="Töpfe der Abteilungen">
          {pots.map((d) => (
            <li key={d.departmentId} className="grid gap-1.5">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                <span className="font-medium break-words">{d.name}</span>
                <span
                  className={cn(
                    "font-semibold tabular-nums",
                    d.pot.state === "OVER"
                      ? "text-destructive"
                      : d.pot.state === "WARN"
                        ? "text-amber-700 dark:text-amber-300"
                        : "text-foreground",
                  )}
                >
                  {d.pot.state === "OVER"
                    ? `${formatEuroFromCents(-(d.pot.remainingCents ?? 0))} drüber`
                    : `${formatEuroFromCents(d.pot.remainingCents ?? 0)} übrig`}
                </span>
              </div>
              <span
                role="img"
                aria-label={`${d.pot.usedPercent} % von ${formatEuroFromCents(d.pot.availableCents ?? 0)} verbraucht`}
                className="block h-1.5 overflow-hidden rounded-full bg-muted"
              >
                <span
                  className={cn(
                    "block h-full rounded-full",
                    d.pot.state === "OVER"
                      ? "bg-destructive"
                      : d.pot.state === "WARN"
                        ? "bg-amber-500"
                        : "bg-emerald-500",
                  )}
                  style={{ width: `${Math.max(2, Math.min(100, d.pot.usedPercent ?? 0))}%` }}
                />
              </span>
            </li>
          ))}
        </ul>
      )}
    </Widget>
  );
}

/** Platzhalter, solange die Finanzen laden. */
export function FinanceSkeleton({ label }: { label: string }) {
  return (
    <div aria-busy="true" className="grid gap-3">
      <Skeleton className="h-28 w-full rounded-3xl" />
      <p className="sr-only" role="status">
        {label} werden geladen …
      </p>
    </div>
  );
}
