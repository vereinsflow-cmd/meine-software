import {
  formatCalendarDate,
  formatEuroFromCents,
  toDateInputValue,
  todayCalendarDate,
} from "@/lib/dates";
import type { TenantContext } from "@/server/tenancy/context-core";
import { assertFinance, canFinance } from "./access";
import { dueText } from "./invoice-format";
import {
  countsAsIncome,
  dailyBookingSums,
  getLedgerSetup,
  listAccounts,
  listEntries,
  missingReceiptCount,
  yearSummary,
  type FinanceAccountDto,
  type LedgerPage,
  type LedgerSetup,
  type YearSummary,
} from "./ledger";
import { curveStart, dailyBalances, type BalanceCurve } from "./balance-curve";
import { overdueClose } from "./closing";
import { monthLabel } from "./ledger-format";
import { getDonationsPage } from "@/modules/donations/service";
import { openBankCount } from "@/modules/bank/service";
import { creditToApply } from "@/modules/fees/payments";
import { dueReminders } from "@/modules/fees/reminders";
import { feeRunDue } from "@/modules/fees/run";
import { whoPays } from "@/modules/fees/service";
import { getOpenPayments, unbookedPaidInvoiceCount, type OpenPayments } from "./service";
import { potStatus, type PotStatus } from "./budget-status";
import { eventPotAlerts } from "./budgets";

/** So viele Buchungen zeigt „Zuletzt gebucht“ auf der Übersicht. */
export const RECENT_ENTRIES = 6;

/**
 * Daten der Finanz-Übersicht (seit 21.10.2026 „Wie eine Banking-App“): Kontostand mit Verlauf je Tag, Konten, offene
 * Rechnungen, Monats- und Jahreszahlen, Spenden, „Zuletzt gebucht“, „Das steht an“ und Ausgaben je Abteilung.
 * Jeder Bereich der Finanzen trägt seine Aufgaben zu „Das steht an“ bei (Rechnungen jetzt; Beiträge, Bank, Lastschrift,
 * Abschluss folgen mit ihren Ausbaustufen).
 */

export type DueTone = "danger" | "warning" | "neutral" | "success";

export interface DueItem {
  key: string;
  /** Kleiner = wichtiger (Sortierung). */
  urgency: number;
  title: string;
  detail: string;
  /** Kurzer Status in der Zeile („seit 3 Tagen überfällig“). */
  statusText?: string;
  tone: DueTone;
  href: string;
  actionLabel: string;
  /** Unter „Demnächst“ statt oben (nichts zu tun, nur zur Kenntnis). */
  later?: boolean;
  /** Reine Info (z. B. „Bescheid gültig bis …“) – zählt nicht als Punkt „für dich“. */
  info?: boolean;
}

export interface DepartmentSpending {
  departmentId: string;
  name: string;
  expenseCents: number;
  incomeCents: number;
  /** Topf des Jahres (Etappe 19) – `null` ohne Topf. */
  budgetCents: number | null;
  pot: PotStatus;
}

export interface FinanceOverview {
  setup: LedgerSetup | null;
  canManage: boolean;
  accounts: FinanceAccountDto[];
  totalBalanceCents: number;
  /**
   * Gesamtstand am Ende jedes Tages seit Jahresbeginn (mindestens 90 Tage, nie vor Beginn des Kassenbuchs) bis heute –
   * `null` ohne Kassenbuch.
   */
  balanceCurve: BalanceCurve | null;
  year: YearSummary | null;
  /**
   * Spenden des Jahres – dieselben Zahlen wie die Seite „Spenden“ (`getDonationsPage`): alle nicht stornierten Spenden
   * (Geld, Sach, Aufwand) und Spenden-Buchungen ohne Spender. `donors`: verschiedene Spender; `withoutEntryCents`: davon
   * Sach- und Aufwandsspenden, die nicht im Kassenbuch stehen („Überschuss“ zählt nur Gebuchtes).
   */
  donations: {
    totalCents: number;
    count: number;
    donors: number;
    withoutEntryCents: number;
  };
  departments: DepartmentSpending[];
  /** Die neuesten Buchungen („Zuletzt gebucht“, `RECENT_ENTRIES` Stück) – `null` ohne Kassenbuch. */
  recent: LedgerPage | null;
  payments: OpenPayments;
  due: DueItem[];
}

/** Einnahmen und Ausgaben je Abteilung im Jahr (Storno zählt dorthin, wohin das Original gehörte). */
async function departmentSpending(ctx: TenantContext, year: number): Promise<DepartmentSpending[]> {
  const from = new Date(Date.UTC(year, 0, 1));
  const to = new Date(Date.UTC(year, 11, 31));
  const lines = await ctx.db.ledgerLine.findMany({
    where: {
      bookingDate: { gte: from, lte: to },
      sphere: { not: "NEUTRAL" },
      departmentId: { not: null },
    },
    select: {
      amountCents: true,
      departmentId: true,
      department: { select: { name: true } },
      entry: { select: { kind: true } },
      category: { select: { direction: true } },
    },
  });
  const departments = new Map<string, Omit<DepartmentSpending, "budgetCents" | "pot">>();
  for (const line of lines) {
    if (!line.departmentId || !line.department) continue;
    const entry = departments.get(line.departmentId) ?? {
      departmentId: line.departmentId,
      name: line.department.name,
      expenseCents: 0,
      incomeCents: 0,
    };
    if (countsAsIncome(line)) entry.incomeCents += line.amountCents;
    else entry.expenseCents -= line.amountCents;
    departments.set(line.departmentId, entry);
  }
  // Abteilungen mit Topf zeigen sich auch ohne Buchung (der Topf ist dann noch voll).
  const budgets = await ctx.db.financeBudget.findMany({
    where: { year, departmentId: { not: null } },
    select: {
      departmentId: true,
      amountCents: true,
      includeIncome: true,
      department: { select: { name: true } },
    },
  });
  for (const budget of budgets)
    if (!departments.has(budget.departmentId!))
      departments.set(budget.departmentId!, {
        departmentId: budget.departmentId!,
        name: budget.department!.name,
        expenseCents: 0,
        incomeCents: 0,
      });
  return [...departments.values()]
    .map((d) => {
      const budget = budgets.find((b) => b.departmentId === d.departmentId) ?? null;
      return {
        ...d,
        budgetCents: budget?.amountCents ?? null,
        pot: potStatus({
          budgetCents: budget?.amountCents ?? null,
          includeIncome: budget?.includeIncome ?? false,
          expenseCents: d.expenseCents,
          incomeCents: d.incomeCents,
        }),
      };
    })
    .filter((d) => d.expenseCents > 0 || d.incomeCents > 0 || d.budgetCents !== null)
    .sort((a, b) => b.expenseCents - a.expenseCents || a.name.localeCompare(b.name, "de"));
}

/** Spenden der Jahreszeile und Punkte zum Bescheid: aus `getDonationsPage` (eine Quelle mit der Seite „Spenden“). */
async function donationOverview(
  ctx: TenantContext,
  year: number,
): Promise<{ donations: FinanceOverview["donations"]; due: DueItem[] }> {
  const page = await getDonationsPage(ctx, year);
  const { kpi, tax } = page;
  const due: DueItem[] = [];
  // Nur der Bescheid – mitten im Jahr keine weiteren Spenden-Punkte auf der Übersicht (kein Rauschen). Dringlichkeit auf
  // der Skala der Übersicht (10 = überfällige Rechnung, 20 = Abschluss, 40 = Belege).
  if (tax.state === "EXPIRED" || tax.state === "EXPIRING") {
    const item = page.due.find(
      (d) => d.key === (tax.state === "EXPIRED" ? "tax-expired" : "tax-expiring"),
    );
    if (item) due.push({ ...item, urgency: tax.state === "EXPIRED" ? 15 : 45 });
  }
  return {
    donations: {
      totalCents: kpi.totalCents,
      count: kpi.count,
      donors: kpi.donorCount,
      withoutEntryCents: kpi.byKind.IN_KIND + kpi.byKind.EXPENSE_WAIVER,
    },
    due,
  };
}

/** Rechnungen: überfällige oben (dringend), bald fällige unter „Demnächst“. */
function invoiceItems(payments: OpenPayments, canManage: boolean): DueItem[] {
  const items: DueItem[] = [];
  for (const invoice of payments.items) {
    if (invoice.amountCents === null) continue;
    const amount = formatEuroFromCents(invoice.amountCents);
    if (invoice.overdue) {
      items.push({
        key: `invoice-${invoice.id}`,
        urgency: 10 + (invoice.dueInDays ?? 0) / 100, // ältere Überfällige zuerst
        title: `„${invoice.name}“ bezahlen`,
        detail: `${amount}, war am ${formatCalendarDate(invoice.dueDate)} fällig –`,
        statusText: dueText(invoice.dueInDays) ?? undefined,
        tone: "danger",
        href: "/finanzen/rechnungen?stand=offen",
        actionLabel: canManage ? "Rechnung ansehen" : "Ansehen",
      });
    } else if (invoice.dueInDays !== null && invoice.dueInDays <= 14) {
      items.push({
        key: `invoice-${invoice.id}`,
        urgency: 60 + invoice.dueInDays,
        title: `„${invoice.name}“ bezahlen`,
        detail: `${amount}, fällig am ${formatCalendarDate(invoice.dueDate)}`,
        statusText:
          invoice.dueInDays === 0
            ? "(heute)"
            : invoice.dueInDays === 1
              ? "(morgen)"
              : `(in ${invoice.dueInDays} Tagen)`,
        tone: "neutral",
        href: "/finanzen/rechnungen?stand=offen",
        actionLabel: "Rechnung ansehen",
        later: true,
      });
    }
  }
  return items;
}

export async function getFinanceOverview(ctx: TenantContext): Promise<FinanceOverview> {
  assertFinance(ctx, "finance:read");
  const canManage = canFinance(ctx, "finance:manage");
  const today = todayCalendarDate();
  const thisYear = today.getUTCFullYear();
  const [setup, payments, fees, runDue] = await Promise.all([
    getLedgerSetup(ctx),
    getOpenPayments(ctx, { limit: 20 }),
    whoPays(ctx),
    feeRunDue(ctx),
  ]);
  const due: DueItem[] = invoiceItems(payments, canManage);
  // Beitragslauf: für den laufenden Zeitraum noch keiner – bzw. der nächste beginnt in höchstens drei Wochen.
  if (runDue && canManage)
    due.push({
      key: "fee-run",
      urgency: runDue.next ? 60 : 30,
      title: `Beitragslauf ${runDue.period.label} ist bereit`,
      detail: "Erst prüfen, dann die Vorschau ansehen, dann die Beiträge erstellen.",
      tone: runDue.next ? "neutral" : "warning",
      href: `/finanzen/beitraege/lauf?zeitraum=${toDateInputValue(runDue.period.start)}`,
      actionLabel: "Vorschau ansehen",
      later: runDue.next,
    });
  // Beiträge: Hinweise der Vorschau (ohne Geburtsdatum, keine passende Beitragsart …), bevor Geld angefordert wird.
  // Nur, was sich beheben lässt (ein Geburtstag im Zeitraum ist bloß ein Hinweis, keine Aufgabe).
  const actionable = new Set([
    "NO_BIRTH_DATE",
    "NO_BIRTH_DATE_SKIPPED",
    "NO_FEE_TYPE",
    "NO_JOIN_DATE",
    "LEFT_WITHOUT_DATE",
    "PAYER_NOT_MEMBER",
    "FAMILY_NOT_APPLIED",
  ]);
  // Je Mitglied bzw. Familie einmal gezählt.
  const feeWarnings = new Set(
    fees.warnings
      .filter((w) => actionable.has(w.code))
      .map((w) => (w.familyId ? `f:${w.familyId}` : `m:${w.memberId}`)),
  ).size;
  if (fees.feeTypeCount > 0 && feeWarnings > 0)
    due.push({
      key: "fee-warnings",
      urgency: 35,
      title:
        feeWarnings === 1
          ? "Beiträge: 1 Hinweis prüfen"
          : `Beiträge: ${feeWarnings} Hinweise prüfen`,
      detail:
        "Zum Beispiel fehlt ein Geburtsdatum, es passt keine Beitragsart oder ein Familienbeitrag greift nicht.",
      tone: "warning",
      href: "/finanzen/beitraege",
      actionLabel: "Hinweise ansehen",
    });

  if (!setup) {
    due.push({
      key: "setup",
      urgency: 50,
      title: "Kassenbuch einrichten",
      detail:
        "Girokonto und Barkasse mit Anfangsbestand anlegen – danach siehst du hier Kontostände und Zahlen.",
      tone: "neutral",
      href: "/finanzen/kassenbuch",
      actionLabel: canManage ? "Jetzt einrichten" : "Ansehen",
    });
    return {
      setup: null,
      canManage,
      accounts: [],
      totalBalanceCents: 0,
      balanceCurve: null,
      year: null,
      donations: { totalCents: 0, count: 0, donors: 0, withoutEntryCents: 0 },
      departments: [],
      recent: null,
      payments,
      due: due.sort((a, b) => a.urgency - b.urgency),
    };
  }

  const [
    accounts,
    daySums,
    year,
    departments,
    donationInfo,
    missingReceipts,
    unbookedInvoices,
    recent,
    credit,
    bankOpen,
    reminders,
    eventPots,
  ] = await Promise.all([
    listAccounts(ctx),
    dailyBookingSums(ctx, today),
    yearSummary(ctx, thisYear),
    departmentSpending(ctx, thisYear),
    donationOverview(ctx, thisYear),
    missingReceiptCount(ctx),
    // Seit Beginn des Kassenbuchs – auch Zahlungen aus abgeschlossenen Monaten (die bucht „Ins Kassenbuch“ im offenen Zeitraum).
    unbookedPaidInvoiceCount(ctx, setup.ledgerStartDate),
    listEntries(ctx, { pageSize: RECENT_ENTRIES }),
    creditToApply(ctx),
    openBankCount(ctx),
    dueReminders(ctx),
    eventPotAlerts(ctx, thisYear),
  ]);
  // Töpfe: fast leer oder überschritten (Abteilungen des Jahres, Veranstaltungen des Jahres).
  const potAlerts = [
    ...departments
      .filter((d) => d.pot.state === "WARN" || d.pot.state === "OVER")
      .map((d) => ({ target: `a:${d.departmentId}`, name: d.name, status: d.pot })),
    ...eventPots,
  ];
  for (const pot of potAlerts) {
    const over = pot.status.state === "OVER";
    due.push({
      key: `pot-${pot.target}`,
      urgency: over ? 28 : 45,
      title: over ? `Topf ${pot.name} überschritten` : `Topf ${pot.name} fast leer`,
      detail: over
        ? `${formatEuroFromCents(-(pot.status.remainingCents ?? 0))} mehr ausgegeben als geplant.`
        : `${pot.status.usedPercent} % verbraucht – noch ${formatEuroFromCents(pot.status.remainingCents ?? 0)} übrig.`,
      tone: "warning",
      href: "/finanzen/toepfe",
      actionLabel: "Töpfe ansehen",
    });
  }
  due.push(...donationInfo.due);
  // Erinnerungen: Zahler mit überfälligen Beiträgen.
  const remindCount = reminders?.payers.length ?? 0;
  if (remindCount > 0)
    due.push({
      key: "reminders",
      urgency: 32,
      title:
        remindCount === 1
          ? "1 Zahler an Beiträge erinnern"
          : `${remindCount} Zahler an Beiträge erinnern`,
      detail: "Überfällige Beiträge – eine freundliche Nachricht je Zahler, per E-Mail oder Brief.",
      tone: "warning",
      href: "/finanzen/beitraege/erinnerungen",
      actionLabel: canManage ? "Erinnerungen ansehen" : "Ansehen",
    });
  // Kontoauszug: eingelesene Umsätze, die noch ins Kassenbuch gehören.
  if (bankOpen > 0)
    due.push({
      key: "bank-open",
      urgency: 25,
      title:
        bankOpen === 1
          ? "1 Umsatz vom Kontoauszug prüfen"
          : `${bankOpen} Umsätze vom Kontoauszug prüfen`,
      detail: "Eingelesen, aber noch nicht im Kassenbuch – oft genügt ein Klick auf den Vorschlag.",
      tone: "warning",
      href: "/finanzen/bank",
      actionLabel: canManage ? "Umsätze prüfen" : "Ansehen",
    });
  // Beiträge: Guthaben aus früheren Zahlungen, das offene Beiträge desselben Zahlers decken kann.
  if (credit.payers > 0)
    due.push({
      key: "credit-apply",
      urgency: 38,
      title:
        credit.payers === 1
          ? "Guthaben von 1 Zahler verrechnen"
          : `Guthaben von ${credit.payers} Zahlern verrechnen`,
      detail: `${formatEuroFromCents(credit.cents)} aus früheren Zahlungen decken offene Beiträge – ohne neue Buchung.`,
      tone: "neutral",
      href: "/finanzen/beitraege/offen",
      actionLabel: canManage ? "Verrechnen" : "Ansehen",
    });
  if (unbookedInvoices > 0)
    due.push({
      key: "invoices-unbooked",
      urgency: 30,
      title:
        unbookedInvoices === 1
          ? "1 bezahlte Rechnung ins Kassenbuch übernehmen"
          : `${unbookedInvoices} bezahlte Rechnungen ins Kassenbuch übernehmen`,
      detail: "Bezahlt, aber noch nicht gebucht – ein Klick, die Rechnung hängt dann als Beleg an.",
      tone: "neutral",
      href: "/finanzen/rechnungen?stand=bezahlt",
      actionLabel: canManage ? "Rechnungen buchen" : "Ansehen",
    });
  const closeMonth = overdueClose(setup);
  if (closeMonth)
    due.push({
      key: "close",
      urgency: 20,
      title: `${monthLabel(closeMonth)} abschließen`,
      detail:
        "Der Monat ist vorbei: Checkliste durchgehen und festschreiben – danach bleibt er, wie er ist.",
      tone: "warning",
      href: "/finanzen/abschluss",
      actionLabel: canManage ? "Zum Monatsabschluss" : "Ansehen",
    });
  if (missingReceipts > 0)
    due.push({
      key: "receipts-missing",
      urgency: 40,
      title:
        missingReceipts === 1 ? "1 Buchung ohne Beleg" : `${missingReceipts} Buchungen ohne Beleg`,
      detail: "Zu jeder Einnahme und Ausgabe gehört ein Beleg – ein Foto der Quittung genügt.",
      tone: "warning",
      href: "/finanzen/kassenbuch?beleg=fehlt",
      actionLabel: canManage ? "Belege nachreichen" : "Ansehen",
    });
  return {
    setup,
    canManage,
    accounts,
    totalBalanceCents: accounts.reduce((sum, a) => sum + a.balanceCents, 0),
    balanceCurve: dailyBalances(daySums, curveStart(today, setup.ledgerStartDate), today),
    year,
    donations: donationInfo.donations,
    departments,
    recent,
    payments,
    due: due.sort((a, b) => a.urgency - b.urgency),
  };
}

/** Kleine Zahlen an der Leiste der Finanzen (auf jeder Finanzseite gleich): überfällige Rechnungen. */
export async function financeTabCounts(
  ctx: TenantContext,
): Promise<Partial<Record<string, number>>> {
  if (!canFinance(ctx, "finance:read")) return {};
  const [overdue, setup, bank] = await Promise.all([
    ctx.db.invoice.count({
      where: {
        status: "OPEN",
        dueDate: { lt: todayCalendarDate() },
        document: { is: { deletedAt: null, archivedAt: null } },
      },
    }),
    getLedgerSetup(ctx),
    openBankCount(ctx),
  ]);
  return {
    "/finanzen/rechnungen": overdue,
    // Umsätze vom Kontoauszug, die noch zu prüfen sind.
    "/finanzen/bank": bank,
    // Ein Monat, der seit dem 10. des Folgemonats auf den Abschluss wartet.
    "/finanzen/abschluss": setup && overdueClose(setup) ? 1 : 0,
  };
}
